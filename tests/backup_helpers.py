"""Proyecto de mentira en una carpeta temporal para probar las copias (T-114)."""

import sqlite3
from pathlib import Path

from core.backup import Backups, KdfParams, keystore

CHEAP = KdfParams(log2n=10, r=8, p=1)  # scrypt barato: solo para los tests
PASSPHRASE = "una frase de prueba larga"
SECRET_TEXT = "conversacion-privada-que-no-debe-verse"
DAY = 86400.0


class Clock:
    def __init__(self, now: float = 1_800_000_000.0):
        self.now = now

    def __call__(self) -> float:
        return self.now


def add_row(db: Path, text: str):
    con = sqlite3.connect(db, timeout=30)
    with con:
        con.execute("CREATE TABLE IF NOT EXISTS notes(text TEXT)")
        con.execute("INSERT INTO notes VALUES (?)", (text,))
    con.close()


def make_project(root: Path) -> Path:
    data = root / "data"
    data.mkdir(parents=True)
    con = sqlite3.connect(data / "meka.db")
    con.execute("PRAGMA journal_mode=WAL")
    con.close()
    add_row(data / "meka.db", SECRET_TEXT)
    (root / "coordinacion" / "archivo").mkdir(parents=True)
    (root / "coordinacion" / "tareas.json").write_text(f'["{SECRET_TEXT}"]', encoding="utf-8")
    (root / "coordinacion" / "archivo" / "a.md").write_text("nota", encoding="utf-8")
    (root / "config_local.yml").write_text(
        "server: {token: TOKEN-SECRETO-1, port: 9000}\n"
        "ai:\n  providers:\n    x: {api_key: CLAVE-SECRETA-2, max_tokens: 100}\n"
        "extra: [{password: PASS-SECRETA-3}]\n",
        encoding="utf-8",
    )
    (root / ".env").write_text("TELEGRAM_TOKEN=ENV-SECRETO-4", encoding="utf-8")
    (data / "api_token").write_text("API-SECRETO-5", encoding="utf-8")
    (data / "clients.json").write_text("CLIENTES-SECRETO-6", encoding="utf-8")
    (data / "hands").mkdir()
    (data / "hands" / "punto").write_text("MANOS-SECRETO-7", encoding="utf-8")
    (root / "coordinacion" / ".env").write_text("ENV-SECRETO-8", encoding="utf-8")
    return root


def backups(root: Path, cloud: Path | None = None, clock=None, **options) -> Backups:
    section = {"enabled": True, "cloud_dir": str(cloud) if cloud else "", **options}
    return Backups({"backup": section}, root=root, params=CHEAP, clock=clock or Clock())


def with_key(store: Backups, passphrase: str = PASSPHRASE) -> Backups:
    keystore.save(store.key_path, keystore.from_passphrase(passphrase, CHEAP))
    return store
