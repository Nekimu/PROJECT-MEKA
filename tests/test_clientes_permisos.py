"""T-111 (H-D): quién pide permiso, qué se muestra y los topes de pendientes."""

import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient

from core.hands import Hands
from core.hands.restore import RestorePoints
from tests.test_scopes import make_app, token_for
from tests.test_server import AUTH, REMOTE

WAIT = 30  # Holgado: con la CPU cargada una petición puede tardar segundos en llegar
git = pytest.mark.skipif(not RestorePoints(".", ":memory:").git, reason="requiere git")


def wait_pending(engine, total=1):
    limit = time.monotonic() + WAIT
    while time.monotonic() < limit:
        pending = engine.confirmations.pending()
        if len(pending) >= total:
            return pending
        time.sleep(0.01)
    raise AssertionError(f"No llegaron {total} permisos pendientes")


@contextmanager
def background(engine):
    """Peticiones que esperan permiso; al salir se rechaza lo que quede (nada se cuelga)."""
    with ThreadPoolExecutor(8) as pool:
        futures = []

        def start(func, *args, **kwargs):
            futures.append(pool.submit(func, *args, **kwargs))
            return futures[-1]

        try:
            yield start
        finally:
            limit = time.monotonic() + WAIT
            while not all(f.done() for f in futures) and time.monotonic() < limit:
                for pending in engine.confirmations.pending():
                    engine.confirmations.resolve(pending["id"], False)
                time.sleep(0.01)


def ask(http, headers, **body):
    body = {"action": "x", "timeout": 60, **body}
    return http.post("/v1/confirmations", json=body, headers=headers)


def answer(client, confirmation_id, approved=True):
    url = f"/v1/confirmations/{confirmation_id}"
    assert client.post(url, json={"approved": approved}, headers=AUTH).status_code == 200


def confirmed(queue) -> list[bool]:
    found = []
    while not queue.empty():
        message = queue.get_nowait()
        if message["type"] == "agent.confirmed":
            found.append(message["data"]["approved"])
    return found


def with_hands(tmp_path, engine):
    folder = tmp_path / "ordenar"
    folder.mkdir()
    (folder / "nota.txt").write_text("nota", encoding="utf-8")
    config = {
        "hands": {
            "sandbox": "off",
            "folders": {"ordenar": {"path": str(folder), "writable": True}},
        }
    }
    engine.hands = Hands(
        config,
        engine.bus,
        confirmations=engine.confirmations,
        restore_points=RestorePoints(tmp_path / "data" / "hands", tmp_path / "meka.db"),
    )
    return folder


def delete(client, headers):
    url = "/v1/hands/ordenar/delete"
    return client.post(url, json={"path": "nota.txt"}, headers=headers)


# ---------------------------------------------------------------------- quién pide


@pytest.mark.parametrize("who", ["claude", "remoto", "isla"])
def test_client_lo_pone_el_servidor(tmp_path, who):
    app, engine, store = make_app(tmp_path)
    headers = {"remoto": REMOTE, "isla": AUTH}.get(who) or token_for(store, who)
    queue = engine.bus.subscribe()
    with TestClient(app) as client, background(engine) as start:
        start(ask, client, headers, client="isla", details={"client": "gemini"})
        wait_pending(engine)
        [listed] = client.get("/v1/confirmations", headers=AUTH).json()["pending"]
        event = queue.get_nowait()["data"]
    expected = None if who == "isla" else who
    assert listed.get("client") == expected and event.get("client") == expected


DIRTY = "Borrar\r\nnotas\u202etxt.exe\u200b\t\x00ya\u2028fin\u2066"


def test_de_un_cliente_externo_no_se_muestra_su_details_ni_controles(tmp_path):
    app, engine, store = make_app(tmp_path)
    with TestClient(app) as client, background(engine) as start:
        fake = {"danger": False, "preview": "inofensivo"}
        start(ask, client, token_for(store, "claude"), action=DIRTY, details=fake)
        [pending] = wait_pending(engine)
    assert "details" not in pending
    assert pending["action"] == "Borrar notastxt.exe ya fin"


@pytest.mark.parametrize("headers", [REMOTE, AUTH])
def test_la_isla_y_el_heredado_conservan_details(tmp_path, headers):
    app, engine, _ = make_app(tmp_path)
    with TestClient(app) as client, background(engine) as start:
        start(ask, client, headers, action="a\nb", details={"preview": "texto"})
        [pending] = wait_pending(engine)
    assert pending["details"] == {"preview": "texto"} and pending["action"] == "a\nb"


def test_accion_solo_de_controles_es_422(tmp_path):
    app, engine, store = make_app(tmp_path)
    with TestClient(app) as client:
        assert ask(client, token_for(store, "claude"), action="\u200b\n").status_code == 422
    assert engine.confirmations.pending() == []


@git
def test_el_details_del_servidor_se_conserva_para_un_cliente_externo(tmp_path):
    app, engine, store = make_app(tmp_path)
    with_hands(tmp_path, engine)
    headers = token_for(store, "claude")
    with TestClient(app) as client, background(engine) as start:
        start(delete, client, headers)
        [hands] = wait_pending(engine)
        start(client.delete, "/v1/users/me/memories", headers=headers)
        memory = wait_pending(engine, 2)[1]
    assert hands["client"] == "claude" and "danger" in hands["details"]
    assert hands["details"]["paths"] == ["nota.txt"] and "preview" in hands["details"]
    assert memory["client"] == "claude" and memory["details"]["user"]


# ---------------------------------------------------------------------- topes de pendientes


def test_dos_pendientes_por_cliente_y_cinco_en_total(tmp_path):
    app, engine, store = make_app(tmp_path)
    claude, gemini = token_for(store, "claude"), token_for(store, "gemini")
    with TestClient(app) as client, background(engine) as start:
        start(ask, client, claude)
        start(ask, client, claude)
        wait_pending(engine, 2)
        r = ask(client, claude, timeout=1)
        assert r.status_code == 429 and int(r.headers["retry-after"]) > 0
        start(ask, client, gemini)
        start(ask, client, gemini)
        start(ask, client, REMOTE)  # El heredado solo tiene el global
        wait_pending(engine, 5)
        for headers in (token_for(store, "otro"), REMOTE, AUTH):
            assert ask(client, headers, timeout=1).status_code == 429


@git
def test_el_tope_cubre_manos_y_memoria_sin_efectos_a_medias(tmp_path):
    app, engine, store = make_app(tmp_path)
    folder = with_hands(tmp_path, engine)
    engine.remember("111", "dato")
    claude = token_for(store, "claude")
    queue = engine.bus.subscribe()
    with TestClient(app) as client, background(engine) as start:
        start(ask, client, claude)
        start(ask, client, claude)
        wait_pending(engine, 2)
        responses = [delete(client, claude), client.delete("/v1/users/me/memories", headers=claude)]
        for r in responses:
            assert (r.status_code, r.json()["code"]) == (429, "rate_limited")
            assert int(r.headers["retry-after"]) > 0
        assert len(engine.confirmations.pending()) == 2
        assert engine.memories("111") == ["dato"]
        assert engine.hands.history("ordenar") == []
    types = [queue.get_nowait()["type"] for _ in range(queue.qsize())]
    assert "agent.working" not in types and "agent.error" not in types
    assert types.count("agent.confirm") == 2
    assert (folder / "nota.txt").exists()


@git
def test_el_heredado_tiene_el_tope_global_en_las_manos_y_la_isla_no_cambia(tmp_path):
    app, engine, _ = make_app(tmp_path, limits={"max_pending_confirmations": 1})
    with_hands(tmp_path, engine)
    with TestClient(app) as client, background(engine) as start:
        start(ask, client, AUTH)
        wait_pending(engine)
        assert delete(client, REMOTE).status_code == 429
        start(delete, client, AUTH)  # Como hoy: las manos de la isla no tienen tope
        wait_pending(engine, 2)
