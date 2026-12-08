"""radar.alert por POST /v1/events: la isla abre su enlace, así que el Core lo filtra."""

import pytest

from server.routes.events import safe_radar_url
from tests.test_server import make_client, make_engine

GOOD = [
    "https://example.com/novedades?event=1",
    "file:///C:/Radar/Novedades/index.html?event=ev-2",
    "file:///d:/radar/index.htm#ev",
]
BAD = [
    "http://example.com/",  # Sin cifrar
    "javascript:alert(1)",
    "data:text/html,<b>x</b>",
    "file:////equipo/compartido/index.html",  # UNC: filtra el hash NTLM
    "file://equipo/compartido/index.html",
    "file:///\\\\equipo\\compartido\\index.html",
    "file:///%5C%5Cequipo/compartido/index.html",
    "file:///C:/Radar/../Windows/x.html",
    "file:///C:/Radar/%2E%2E/x.html",
    "file:///C:/Radar/programa.exe",
    "file:///Radar/index.html",  # Sin unidad
    "https://",
    "https://usuario:clave@example.com/",
    "https://example.com/\nX",
]


@pytest.mark.parametrize("url", GOOD)
def test_enlaces_aceptados(url):
    assert safe_radar_url(url)


@pytest.mark.parametrize("url", BAD)
def test_enlaces_rechazados(url):
    assert not safe_radar_url(url)


def test_el_core_rechaza_alertas_peligrosas(tmp_path):
    engine = make_engine(tmp_path)
    events = engine.bus.subscribe()
    with make_client(engine) as client:

        def post(**extra):
            data = {"id": "ev", "title": "Novedad", **extra}
            return client.post("/v1/events", json={"type": "radar.alert", "data": data})

        assert post(url=GOOD[1], color="#3b82f6").status_code == 202
        for res, field in [
            (post(url="file:////equipo/x.html"), "radar.alert.url"),
            (post(url="http://example.com"), "radar.alert.url"),
            (post(color="red;background:url(x)"), "radar.alert.color"),
            (post(title="x" * 201), "radar.alert.title"),
            (post(summary="x" * 1001), "radar.alert.summary"),
        ]:
            assert res.status_code == 422 and field in res.json()["detail"]
    assert events.qsize() == 1  # Solo la buena llegó a la isla
