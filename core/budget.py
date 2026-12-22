"""Presupuesto mensual de la API en la nube (T-010).

Cuenta tokens de entrada y salida por proveedor de nube y mes (nunca el contenido), los
multiplica por el precio configurado y compara con el límite. No consulta ninguna API de
facturación: es una **estimación** con los precios de `config.yml`.

    cloud:
      budget:
        monthly_usd: 10        # 0 o ausente = sin límite (solo se cuenta)
        warn_at: 0.8           # `budget.low` al cruzar este % (y otra vez al 100 %)
        prices:                # USD por millón de tokens
          claude: {input_per_mtok: 5.0, output_per_mtok: 25.0}

Al llegar al 100 % el router deja de usar la nube y responde con el modelo local
(`AIService._within_budget`): el presupuesto nunca hace fallar una respuesta.
"""

import sqlite3
import threading
import time
from collections.abc import Callable
from pathlib import Path

from core.logger import setup_logger

logger = setup_logger("Budget")

SCHEMA = """
CREATE TABLE IF NOT EXISTS cloud_usage (
    month         TEXT NOT NULL,          -- AAAA-MM (hora local)
    provider      TEXT NOT NULL,
    calls         INTEGER NOT NULL DEFAULT 0,
    input_tokens  INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (month, provider)
);
CREATE TABLE IF NOT EXISTS budget_alerts (
    month TEXT NOT NULL,
    level INTEGER NOT NULL,               -- Porcentaje del umbral (80, 100)
    at    REAL NOT NULL,
    PRIMARY KEY (month, level)
);
"""


class Budget:
    def __init__(
        self,
        db_path: str | Path,
        config: dict | None = None,
        *,
        publish: Callable[..., object] | None = None,
        clock: Callable[[], float] = time.time,
    ):
        """`config` es la sección `cloud.budget`. `publish(**datos)` emite `budget.low`."""
        config = config or {}
        self.limit = max(0.0, float(config.get("monthly_usd") or 0))
        self.warn_at = min(1.0, max(0.01, float(config.get("warn_at") or 0.8)))
        self.prices = config.get("prices") or {}
        self.publish = publish
        self.clock = clock
        Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(db_path), check_same_thread=False)
        self._lock = threading.Lock()
        self._unpriced: set[str] = set()  # Proveedores sin precio ya avisados
        with self._lock, self._db:
            self._db.executescript(SCHEMA)

    def close(self):
        self._db.close()

    @property
    def enabled(self) -> bool:
        return self.limit > 0

    def month(self) -> str:
        return time.strftime("%Y-%m", time.localtime(self.clock()))

    def cost(self, provider: str, input_tokens: int, output_tokens: int) -> float:
        price = self.prices.get(provider) or {}
        return (
            input_tokens * float(price.get("input_per_mtok") or 0)
            + output_tokens * float(price.get("output_per_mtok") or 0)
        ) / 1_000_000

    def usage(self, month: str | None = None) -> dict[str, dict]:
        """Por proveedor de nube en el mes: llamadas, tokens y coste estimado."""
        with self._lock:
            rows = self._db.execute(
                "SELECT provider, calls, input_tokens, output_tokens FROM cloud_usage"
                " WHERE month = ?",
                (month or self.month(),),
            ).fetchall()
        return {
            p: {
                "calls": calls,
                "input_tokens": tin,
                "output_tokens": tout,
                "cost_usd": round(self.cost(p, tin, tout), 6),
            }
            for p, calls, tin, tout in rows
        }

    def spent(self, month: str | None = None) -> float:
        return sum(u["cost_usd"] for u in self.usage(month).values())

    def exhausted(self) -> bool:
        return self.enabled and self.spent() >= self.limit

    def status(self) -> dict:
        providers = self.usage()
        spent = round(sum(u["cost_usd"] for u in providers.values()), 6)
        return {
            "month": self.month(),
            "enabled": self.enabled,
            "limit_usd": self.limit,
            "spent_usd": spent,
            "percent": round(spent / self.limit * 100, 1) if self.enabled else 0.0,
            "exhausted": self.enabled and spent >= self.limit,
            "warn_at": self.warn_at,
            "providers": providers,
        }

    def record(self, provider: str, input_tokens: int | None, output_tokens: int | None):
        """Suma una llamada a la nube y avisa (`budget.low`) si cruza un umbral."""
        if not self.prices.get(provider) and provider not in self._unpriced:
            self._unpriced.add(provider)
            logger.warning(
                f"'{provider}' está en la nube sin precio en cloud.budget.prices: su gasto "
                "cuenta como 0 USD y el límite mensual no lo frena"
            )
        month = self.month()
        with self._lock, self._db:
            self._db.execute(
                "INSERT INTO cloud_usage (month, provider, calls, input_tokens, output_tokens)"
                " VALUES (?, ?, 1, ?, ?) ON CONFLICT (month, provider) DO UPDATE SET"
                " calls = calls + 1, input_tokens = input_tokens + excluded.input_tokens,"
                " output_tokens = output_tokens + excluded.output_tokens",
                (month, provider, int(input_tokens or 0), int(output_tokens or 0)),
            )
        if self.enabled:
            self._check(month)

    def _check(self, month: str):
        spent = self.spent(month)
        fraction = spent / self.limit
        levels = sorted({round(self.warn_at * 100), 100})
        crossed = [lv for lv in levels if fraction * 100 >= lv]
        fresh = []
        for level in crossed:  # Una vez por mes y umbral
            with self._lock, self._db:
                cur = self._db.execute(
                    "INSERT OR IGNORE INTO budget_alerts (month, level, at) VALUES (?, ?, ?)",
                    (month, level, self.clock()),
                )
            if cur.rowcount:
                fresh.append(level)
        if not fresh:
            return
        exhausted = fraction >= 1
        logger.warning(
            f"Presupuesto de nube: {fraction * 100:.0f} % (~{spent:.2f} de {self.limit:.2f} USD)"
            + (": la nube se pausa hasta el mes que viene" if exhausted else "")
        )
        if self.publish is not None:
            try:
                self.publish(
                    percent=int(fraction * 100),
                    spent_usd=round(spent, 4),
                    limit_usd=self.limit,
                    exhausted=exhausted,
                    month=month,
                )
            except Exception as e:  # Avisar nunca debe impedir responder
                logger.warning(f"No se pudo publicar budget.low: {e}")
