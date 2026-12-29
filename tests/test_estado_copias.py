"""Estado de las copias de seguridad (T-125): ruta, evento `backup.status` y nube colgada."""

import asyncio
import threading
import time

import pytest

from core import contract
from core.backup import BackupService, service, status, store
from core.clients import ClientStore
from core.events import EventBus
from core.focus import FocusMode
from server.app import create_app
from server.remote_view import remote_view
from tests.backup_helpers import DAY, Clock, backups, make_project, with_key
from tests.test_server import AUTH, REMOTE, make_engine

ISLA_WS = ["meka.token.secreto"]


@pytest.fixture
def project(tmp_path):
    return make_project(tmp_path / "meka")


@pytest.fixture
def cloud(tmp_path):
    path = tmp_path / "drive"
    path.mkdir()
    return path


@pytest.fixture
def hung(monkeypatch):
    """Una nube que no contesta: listar sus copias se queda bloqueado hasta soltarlo."""
    release, real = threading.Event(), store.own_files

    def own_files(folder, suffix):
        if suffix == store.CLOUD:
            release.wait(30)
        return real(folder, suffix)

    monkeypatch.setattr(store, "own_files", own_files)
    monkeypatch.setattr(status, "PROBE_SECONDS", 0.2)
    yield release
    release.set()


def make_service(b, *, island=True):
    bus = EventBus()
    focus = FocusMode({}, bus)
    queue = bus.subscribe() if island else None
    return BackupService(b, bus, focus), queue


def received(queue) -> list[dict]:
    found = []
    while not queue.empty():
        message = queue.get_nowait()
        if message["type"] == "backup.status":
            assert contract.validate("backup.status", message["data"]) == []
            found.append(message["data"])
    return found


def summary(queue) -> list[tuple[str, str]]:
    return [(d["target"], d["state"]) for d in received(queue)]


def client_for(tmp_path, b, **options):
    config = {
        "server": {"token": "secreto", "remote_token": "remoto", "allowed_hosts": ["testserver"]}
    }
    app = create_app(
        config, make_engine(tmp_path), startup_checks=False, backups=b,
        clients=ClientStore(tmp_path / "clientes"), **options,
    )  # fmt: skip
    from fastapi.testclient import TestClient

    return TestClient(app)


# ---------------------------------------------------------------------- consulta


def test_estado_con_copia_local_y_nube(project, cloud):
    clock = Clock()
    b = with_key(backups(project, cloud, clock))
    b.create()
    data = asyncio.run(status.BackupStatus(b).snapshot())
    assert data == {
        "enabled": True,
        "local": {"last_ts": int(clock.now), "count": 1, "stale": False},
        "cloud": {
            "configured": True, "key_ready": True, "available": True,
            "last_ts": int(clock.now), "count": 1, "stale": False,
        },
    }  # fmt: skip


def test_estado_apagado_no_mira_el_disco(tmp_path):
    b = backups(tmp_path / "no-existe", enabled=False)
    data = asyncio.run(status.BackupStatus(b).snapshot())
    assert data["enabled"] is False and data["local"] == {"count": 0, "stale": False}
    assert data["cloud"]["configured"] is False
    assert not (tmp_path / "no-existe").exists()


def test_nube_colgada_responde_con_tope_y_sin_acumular_hilos(project, cloud, hung):
    b = with_key(backups(project, cloud))
    reader = status.BackupStatus(b)

    async def ask():
        return [await reader.snapshot() for _ in range(5)]

    start = time.monotonic()
    answers = asyncio.run(ask())
    assert time.monotonic() - start < 2
    for data in answers:
        assert data["cloud"]["available"] is False
        assert data["cloud"]["last_error"] == "timeout"
    assert sum(t.name == "backup-probe" and t.is_alive() for t in threading.enumerate()) == 1


def test_el_error_es_un_codigo_sin_rutas(project, cloud, monkeypatch):
    b = with_key(backups(project, cloud))
    real = store.write

    def write(folder, ts, suffix, data):
        if suffix == store.CLOUD:
            raise PermissionError(f"denegado en {folder}")
        return real(folder, ts, suffix, data)

    monkeypatch.setattr(store, "write", write)
    b.create()
    data = asyncio.run(status.BackupStatus(b).snapshot())
    assert data["cloud"]["last_error"] == "PermissionError"
    assert str(project.parent.name) not in str(data)


# ---------------------------------------------------------------------- evento


def test_frase_sin_crear_una_vez_al_dia(project, cloud):
    clock = Clock()
    service_, queue = make_service(backups(project, cloud, clock))

    async def run():
        for _ in range(3):
            await service_.run_once()
        first = received(queue)
        clock.now += DAY + 1
        await service_.run_once()
        return first, received(queue)

    first, second = asyncio.run(run())
    assert [(d["target"], d["state"]) for d in first] == [("cloud", "key_missing")]
    assert "python scripts/copia.py clave" in first[0]["message"]
    assert [d["state"] for d in second] == ["key_missing"]


def test_reiniciar_el_core_no_repite_el_aviso_del_dia(project, cloud):
    clock = Clock()
    b = backups(project, cloud, clock)
    one, queue = make_service(b)
    asyncio.run(one.run_once())
    assert summary(queue) == [("cloud", "key_missing")]
    two, queue = make_service(backups(project, cloud, clock))
    asyncio.run(two.run_once())
    assert summary(queue) == [] and two.pending_events() == []


def test_ok_solo_al_recuperarse(project, cloud):
    b = backups(project, cloud)
    service_, queue = make_service(b)

    async def run():
        await service_.run_once()
        with_key(b)
        await service_.run_once()
        await service_.run_once()

    asyncio.run(run())
    assert summary(queue) == [("cloud", "key_missing"), ("cloud", "ok")]


def test_una_copia_que_va_bien_no_avisa(project, cloud):
    service_, queue = make_service(with_key(backups(project, cloud)))
    asyncio.run(service_.run_once())
    assert summary(queue) == [] and service_.pending_events() == []


def test_fallo_de_copia_local_se_recuerda(project, monkeypatch):
    b = backups(project)
    service_, queue = make_service(b)
    real = b._package

    def boom():
        raise OSError("sin espacio en C:/secreto")

    monkeypatch.setattr(b, "_package", boom)
    asyncio.run(service_.run_once())
    events = received(queue)
    assert [(d["target"], d["state"]) for d in events] == [("local", "failed")]
    assert "secreto" not in str(events) and "OSError" in events[0]["message"]
    monkeypatch.setattr(b, "_package", real)
    asyncio.run(service_.run_once())
    assert summary(queue) == [("local", "ok")]


def test_copia_antigua_es_stale_con_dias(project, monkeypatch):
    clock = Clock()
    b = backups(project, clock=clock)
    service_, queue = make_service(b)
    b.create()
    monkeypatch.setattr(b, "create", lambda: None)
    clock.now += 9 * DAY
    asyncio.run(service_.run_once())
    events = received(queue)
    assert [(d["target"], d["state"], d["days_since"]) for d in events] == [("local", "stale", 9)]


def test_drive_ausente(project, tmp_path):
    service_, queue = make_service(with_key(backups(project, tmp_path / "sin-montar")))
    asyncio.run(service_.run_once())
    assert summary(queue) == [("cloud", "cloud_unavailable")]


def test_copia_colgada_en_drive_tambien_se_avisa(project, cloud, hung, monkeypatch):
    b = with_key(backups(project, cloud))
    monkeypatch.setattr(service, "PATIENCE_SECONDS", 0.2)
    service_, queue = make_service(b)

    async def run():
        task = asyncio.create_task(service_.run_once())
        deadline = time.monotonic() + 5
        while queue.empty() and time.monotonic() < deadline:
            await asyncio.sleep(0.05)
        found = summary(queue)
        hung.set()
        await task
        return found

    assert ("cloud", "cloud_unavailable") in asyncio.run(run())


def test_en_concentracion_espera(project, cloud):
    service_, queue = make_service(backups(project, cloud))

    async def run():
        focus = service_.notices.focus
        await focus.start(5)
        await service_.run_once()
        held = summary(queue), service_.pending_events()
        focus.stop()
        return held

    assert asyncio.run(run()) == ([], [])
    assert [d["state"] for d in service_.pending_events()] == ["key_missing"]


def test_el_evento_es_solo_del_nucleo_y_no_sale_del_equipo():
    assert "backup.status" in contract.CORE_ONLY_EVENTS
    message = {"type": "backup.status", "data": {"state": "stale", "target": "local"}}
    assert remote_view(message, tasks=True) is None


# ---------------------------------------------------------------------- servidor


def test_la_ruta_es_solo_del_token_completo(tmp_path, project):
    b = backups(project)
    with client_for(tmp_path, b) as client:
        assert client.get("/v1/backup/status").status_code == 401
        assert client.get("/v1/backup/status", headers=REMOTE).status_code == 403
        store_ = client.app.state.clients
        _, token = store_.create("movil", ["base", "estado", "avisos"])
        bearer = {"Authorization": f"Bearer {token}"}
        assert client.get("/v1/backup/status", headers=bearer).status_code == 403
        data = client.get("/v1/backup/status", headers=AUTH).json()
    assert data["enabled"] is True and data["cloud"]["configured"] is False
    assert str(project.parent.name) not in str(data)


def test_la_isla_que_llega_despues_lo_recibe_una_sola_vez(tmp_path, project, cloud):
    b = backups(project, cloud)
    with client_for(tmp_path, b) as client:
        engine = client.app.state.engine
        engine.system.initial_events = lambda: []
        deadline = time.monotonic() + 10
        while not client.app.state.backup.notices.current and time.monotonic() < deadline:
            time.sleep(0.05)

        def first_events(token):
            with client.websocket_connect("/v1/events", subprotocols=[token]) as ws:
                ws.send_json({"type": "client.hello", "data": {"client": "x"}})
                time.sleep(0.2)
                engine.bus.publish("reminder.due", id=1, title="x", text="x", remote=True)
                seen = []
                while "reminder.due" not in seen:
                    seen.append(ws.receive_json()["type"])
                return seen

        assert "backup.status" not in first_events("meka.token.remoto")
        assert "backup.status" in first_events(ISLA_WS[0])
        assert "backup.status" not in first_events(ISLA_WS[0])
