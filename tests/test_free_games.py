"""Aviso de juegos gratis de Epic (T-096): sin red, con httpx.MockTransport."""

import ast
import asyncio
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest

from core import free_games
from core.events import EventBus
from core.free_games import FetchError, FreeGamesRadar, clean_text, parse_epic, safe_store_url
from server.routes.events import RADAR_LIMITS
from tests.test_server import make_client, make_engine

NOW = datetime(2026, 12, 8, 12, 0, tzinfo=UTC)
JSON_HEADERS = {"content-type": "application/json; charset=utf-8"}


def iso(delta_days: float) -> str:
    return (NOW + timedelta(days=delta_days)).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def element(title, slug="juego-1", price=0, start=-1, end=3, **extra):
    offers = [
        {
            "promotionalOffers": [
                {
                    "startDate": iso(start),
                    "endDate": iso(end),
                    "discountSetting": {"discountPercentage": 0},
                }
            ]
        }
    ]
    return {
        "title": title,
        "id": "abc",
        "productSlug": f"{slug}/home",
        "urlSlug": "ignorado",
        "offerMappings": [{"pageSlug": slug}],
        "catalogNs": {"mappings": []},
        "price": {"totalPrice": {"discountPrice": price}},
        "promotions": {"promotionalOffers": offers, "upcomingPromotionalOffers": []},
        **extra,
    }


def payload(*elements):
    return {"data": {"Catalog": {"searchStore": {"elements": list(elements)}}}}


FIXTURE = payload(
    element("Gratis ahora", "gratis-ahora"),
    element("De pago", "de-pago", price=1999),
    element("Futuro", "futuro", start=5, end=12),
    element("Vencido", "vencido", start=-9, end=-2),
    {**element("Sin promo", "sin-promo"), "promotions": None},
)


class Bus(EventBus):
    def __init__(self):
        super().__init__()
        self.sent = []

    def publish(self, type_, **data):
        self.sent.append((type_, data))
        return True


def radar(tmp_path, handler, bus=None, **cfg):
    config = {"radar_free_games": {"enabled": True, **cfg}}
    return FreeGamesRadar(
        config,
        bus or Bus(),
        store_path=tmp_path / "vistos.json",
        transport=httpx.MockTransport(handler),
        clock=lambda: NOW.timestamp(),
    )


def ok(body=FIXTURE):
    return lambda request: httpx.Response(200, json=body, headers=JSON_HEADERS)


def test_parseo_solo_gratis_activos():
    games = parse_epic(FIXTURE, NOW)
    assert [g.title for g in games] == ["Gratis ahora"]
    assert games[0].url == "https://store.epicgames.com/es-ES/p/gratis-ahora"


def test_alert_forma_exacta(tmp_path):
    bus = Bus()
    assert asyncio.run(radar(tmp_path, ok(), bus).check_once()) == 1
    type_, data = bus.sent[0]
    assert type_ == "radar.alert"
    assert set(data) == {"id", "title", "summary", "category", "badge", "source", "url"}
    assert data["category"] == "Juegos gratis" and data["badge"] == "GRATIS"
    assert data["source"] == "epic" and data["id"].startswith("epic:gratis-ahora:")
    assert data["summary"].startswith("Gratis en Epic Games hasta el ")
    assert safe_store_url(data["url"])


RECHAZADAS = [
    "https://store.epicgames.com.evil.com/p/x",
    "https://evil.com/store.epicgames.com",
    "https://store.epicgames.com@evil.com/",
    "https://u:p@store.epicgames.com/p/x",
    "https://store.epicgames.com:8443/p/x",
    "https://store.epicgames.co/p/x",
    "https://xn--stre-epicgames-xyz.com/",
    "https://st\u043ere.epicgames.com/",
    "http://store.epicgames.com/p/x",
    "javascript:alert(1)",
    "data:text/html,x",
    "file:///C:/x.html",
    "com.epicgames.launcher://apps/x",
    "steam://run/730",
    "https://store.epicgames.com/p/x?redirect=https://evil.com",
    "https://store.epicgames.com/p/x#a",
    "https://bit.ly/abc",
    "https://store.epicgames.com/" + "a" * 3000,
    "https://store.epicgames.com/p/x y",
    "https://store.epicgames.com/p\\x",
]


@pytest.mark.parametrize("url", RECHAZADAS)
def test_url_rechazada(url):
    assert not safe_store_url(url)


@pytest.mark.parametrize(
    "url",
    ["https://store.epicgames.com/es-ES/p/juego-1", "https://store.steampowered.com/app/730/"],
)
def test_url_aceptada(url):
    assert safe_store_url(url)


@pytest.mark.parametrize("slug", ["../x", "A B", "", "a" * 200, "x/y"])
def test_slugs_malos_descartan_el_juego(slug):
    bad = element("Malo")
    bad.update(productSlug=slug, urlSlug=slug, offerMappings=[{"pageSlug": slug}])
    assert parse_epic(payload(bad), NOW) == []


def test_slug_con_sufijo_home_se_limpia():
    e = element("X")
    e.update(offerMappings=[], catalogNs={"mappings": []}, productSlug="mi-juego/home")
    assert parse_epic(payload(e), NOW)[0].slug == "mi-juego"


def test_titulo_se_limpia_y_html_queda_como_texto():
    raw = "<img src=x onerror=alert(1)>\u202eJuego\u200b\u2066\ufeff\x07"
    games = parse_epic(payload(element(raw)), NOW)
    assert games[0].title == "<img src=x onerror=alert(1)>Juego"
    assert len(clean_text("a" * 999, 200)) == 200


def test_limites_coinciden_con_el_radar():
    assert RADAR_LIMITS["title"] == free_games.TITLE_MAX
    assert RADAR_LIMITS["summary"] == free_games.SUMMARY_MAX


def _fallos():
    def timeout(request):
        raise httpx.ConnectTimeout("lento")

    return {
        "1mb": lambda r: httpx.Response(
            200, content=b"[" + b" " * 1_000_000 + b"]", headers=JSON_HEADERS
        ),
        "malformado": lambda r: httpx.Response(200, content=b"{no", headers=JSON_HEADERS),
        "tipo": lambda r: httpx.Response(200, json=FIXTURE, headers={"content-type": "text/html"}),
        "timeout": timeout,
        "429": lambda r: httpx.Response(429, headers={"Retry-After": "7200"}),
        "302": lambda r: httpx.Response(302, headers={"Location": "https://evil.com/"}),
        "lista": lambda r: httpx.Response(200, json=[1], headers=JSON_HEADERS),
    }


@pytest.mark.parametrize("caso", list(_fallos()))
def test_fallos_no_publican_ni_explotan(tmp_path, caso):
    bus = Bus()
    r = radar(tmp_path, _fallos()[caso], bus)
    with pytest.raises(FetchError):
        asyncio.run(r.check_once())
    assert asyncio.run(r.run_once()) == 0
    assert bus.sent == [] and r.failures == 1


def test_redireccion_no_se_sigue(tmp_path):
    visitas = []

    def handler(request):
        visitas.append(str(request.url))
        return httpx.Response(302, headers={"Location": "https://evil.com/"})

    asyncio.run(radar(tmp_path, handler).run_once())
    assert len(visitas) == 1 and "evil.com" not in visitas[0]


def test_429_respeta_retry_after(tmp_path):
    r = radar(tmp_path, _fallos()["429"], interval_hours=6)
    asyncio.run(r.run_once())
    assert r.next_delay(jitter=False) == 12 * 3600  # El backoff ya supera Retry-After (2 h)
    r.failures, r._retry_after = 0, 20 * 3600
    assert r.next_delay(jitter=False) == 20 * 3600


def test_dedupe_y_nuevo_end_date(tmp_path):
    bus = Bus()
    r = radar(tmp_path, ok(), bus)
    assert asyncio.run(r.check_once()) == 1
    assert asyncio.run(r.check_once()) == 0
    otro = payload(element("Gratis ahora", "gratis-ahora", end=6))
    r2 = radar(tmp_path, ok(otro), bus)
    assert asyncio.run(r2.check_once()) == 1
    assert len(bus.sent) == 2
    guardado = json.loads((tmp_path / "vistos.json").read_text(encoding="utf-8"))
    assert all(k.startswith("epic:") for k in guardado)


def test_poda_las_vencidas(tmp_path):
    (tmp_path / "vistos.json").write_text(json.dumps({"epic:viejo:x": NOW.timestamp() - 5}))
    asyncio.run(radar(tmp_path, ok()).check_once())
    assert "epic:viejo:x" not in json.loads((tmp_path / "vistos.json").read_text())


def test_backoff_y_intervalo_minimo(tmp_path):
    r = radar(tmp_path, ok(), interval_hours=1)
    assert r.interval == 6 * 3600
    assert r.next_delay(jitter=False) == 6 * 3600
    r.failures = 1
    assert r.next_delay(jitter=False) == 12 * 3600
    r.failures = 5
    assert r.next_delay(jitter=False) == 24 * 3600
    assert 0.9 * 24 * 3600 <= r.next_delay() <= 24 * 3600 * 1.1
    r.failures = 0
    assert 0.9 * 6 * 3600 <= r.next_delay() <= 1.1 * 6 * 3600


def test_desactivado_no_arranca_tarea(tmp_path):
    async def go(enabled):
        r = radar(tmp_path, ok(), enabled=enabled)
        await r.start()
        started = r._task is not None
        await r.stop()
        return started

    assert asyncio.run(go(False)) is False
    assert asyncio.run(go(True)) is True


def test_post_events_juegos_gratis_exige_url_de_tienda(tmp_path):
    client = make_client(make_engine(tmp_path))
    base = {"id": "a", "title": "T", "category": "Juegos gratis"}

    def post(**extra):
        return client.post("/v1/events", json={"type": "radar.alert", "data": {**base, **extra}})

    assert post(url="https://evil.com/x").status_code == 422
    assert post().status_code == 422
    assert post(url="https://store.epicgames.com/es-ES/p/juego-1").status_code == 202
    manual = {"id": "m", "title": "T", "category": "Otra", "url": "https://example.com/x"}
    assert (
        client.post("/v1/events", json={"type": "radar.alert", "data": manual}).status_code == 202
    )


def test_aislamiento_de_imports():
    tree = ast.parse(Path(free_games.__file__).read_text(encoding="utf-8"))
    nombres = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            nombres |= {a.name.split(".")[0] for a in node.names}
        elif isinstance(node, ast.ImportFrom):
            nombres.add((node.module or "").split(".")[0])
            nombres |= {a.name for a in node.names}
    assert not nombres & {"ai", "channels", "webbrowser", "subprocess", "os", "server", "mcp"}
    assert "startfile" not in Path(free_games.__file__).read_text(encoding="utf-8")
