"""Cambios de las manos (T-005): permiso, punto de restauración y deshacer."""

import asyncio
import sys
import threading
import time
from dataclasses import replace

import pytest

from core.confirmations import ConfirmationRegistry
from core.events import EventBus
from core.hands import Hands, HandsError
from core.hands.restore import RestorePoints
from tests.test_server import make_client, make_engine

WAIT = 30  # Holgado: con la CPU cargada el permiso puede tardar en llegar

pytestmark = pytest.mark.skipif(not RestorePoints(".", ":memory:").git, reason="requiere git")


@pytest.fixture
def setup(tmp_path):
    folder = tmp_path / "ordenar"
    (folder / "docs").mkdir(parents=True)
    (folder / "docs" / "nota.txt").write_bytes(b"version original\r\ncon CRLF\n")
    (folder / "factura.pdf.txt").write_text("factura", encoding="utf-8")
    (folder / "solo-lectura").mkdir()
    (tmp_path / "fuera.txt").write_text("fuera", encoding="utf-8")
    bus = EventBus()
    config = {
        "hands": {
            # En Windows, con el aislamiento real (integridad baja); la CI (Linux) no lo tiene
            "sandbox": "low_integrity" if sys.platform == "win32" else "off",
            "folders": {
                "ordenar": {"path": str(folder), "writable": True},
                "leer": str(folder / "solo-lectura"),
            },
        }
    }
    hands = Hands(
        config,
        bus,
        confirmations=ConfirmationRegistry(bus, default_timeout=5),
        restore_points=RestorePoints(tmp_path / "data" / "hands", tmp_path / "meka.db"),
    )
    return hands, folder, tmp_path


def answer(hands, coro, approve: bool | None = True):
    """Ejecuta un cambio mientras el "usuario" responde en la mascota (None = no responde)."""

    async def scenario():
        task = asyncio.create_task(coro)
        limit = time.monotonic() + WAIT
        pending = []
        while not pending and not task.done() and time.monotonic() < limit:
            await asyncio.sleep(0.01)
            pending = hands.confirmations.pending()
        if pending and approve is not None:
            hands.confirmations.resolve(pending[0]["id"], approve, by="pet")
        return await task

    return asyncio.run(scenario())


# ---------------------------------------------------------------------- operaciones y deshacer


def test_write_new_file_and_undo(setup):
    hands, folder, _ = setup
    result = answer(hands, hands.write("ordenar", "notas/nueva.md", "# Hola"))
    assert (folder / "notas" / "nueva.md").read_text(encoding="utf-8") == "# Hola"
    assert result["op"] == "write" and result["paths"] == ["notas/nueva.md"]
    answer(hands, hands.undo("ordenar"))
    assert not (folder / "notas" / "nueva.md").exists()


def test_overwrite_and_undo_is_byte_exact(setup):
    hands, folder, _ = setup
    original = (folder / "docs" / "nota.txt").read_bytes()
    answer(hands, hands.write("ordenar", "docs/nota.txt", "nueva", overwrite=True))
    assert (folder / "docs" / "nota.txt").read_text(encoding="utf-8") == "nueva"
    answer(hands, hands.undo("ordenar"))
    assert (folder / "docs" / "nota.txt").read_bytes() == original  # CRLF incluido


@pytest.mark.slow
def test_move_delete_mkdir_and_undo(setup):
    hands, folder, _ = setup
    answer(hands, hands.move("ordenar", "factura.pdf.txt", "facturas/enero.txt"))
    assert (
        not (folder / "factura.pdf.txt").exists() and (folder / "facturas" / "enero.txt").exists()
    )
    answer(hands, hands.undo("ordenar"))
    assert (folder / "factura.pdf.txt").read_text(encoding="utf-8") == "factura"
    assert not (folder / "facturas" / "enero.txt").exists()

    answer(hands, hands.delete("ordenar", "docs/nota.txt"))
    assert not (folder / "docs" / "nota.txt").exists()
    answer(hands, hands.undo("ordenar"))
    assert (folder / "docs" / "nota.txt").exists()

    answer(hands, hands.mkdir("ordenar", "archivo/2026"))
    assert (folder / "archivo" / "2026").is_dir()
    answer(hands, hands.undo("ordenar"))
    assert not (folder / "archivo" / "2026").exists()


def test_undo_is_a_stack(setup):
    hands, folder, _ = setup
    answer(hands, hands.write("ordenar", "a.txt", "a"))
    answer(hands, hands.write("ordenar", "b.txt", "b"))
    assert [op["paths"][0] for op in hands.history("ordenar")] == ["b.txt", "a.txt"]
    answer(hands, hands.undo("ordenar"))
    assert not (folder / "b.txt").exists() and (folder / "a.txt").exists()
    answer(hands, hands.undo("ordenar"))
    assert not (folder / "a.txt").exists()
    with pytest.raises(HandsError) as error:
        answer(hands, hands.undo("ordenar"))
    assert error.value.status == 404


def test_undo_respects_a_folder_that_became_read_only(setup):
    """T-148: si se quita `writable`, tampoco se deshace (ni se pide permiso)."""
    hands, folder, _ = setup
    answer(hands, hands.write("ordenar", "a.txt", "a"))
    hands.folders["ordenar"] = replace(hands.folders["ordenar"], writable=False)
    with pytest.raises(HandsError) as error:
        asyncio.run(asyncio.wait_for(hands.undo("ordenar"), 5))
    assert error.value.status == 403 and "solo lectura" in str(error.value)
    assert (folder / "a.txt").read_text(encoding="utf-8") == "a"
    assert hands.history("ordenar")[0]["undone"] is False


def test_user_gitignore_does_not_block_backups(setup):
    hands, folder, _ = setup
    (folder / ".gitignore").write_text("*.txt\n", encoding="utf-8")
    answer(hands, hands.write("ordenar", "docs/nota.txt", "x", overwrite=True))
    answer(hands, hands.undo("ordenar"))
    assert b"version original" in (folder / "docs" / "nota.txt").read_bytes()


def test_shadow_repo_lives_outside_the_folder(setup):
    hands, folder, tmp_path = setup
    answer(hands, hands.write("ordenar", "a.txt", "a"))
    assert not (folder / ".git").exists()
    assert (tmp_path / "data" / "hands" / "ordenar.git").is_dir()


# ---------------------------------------------------------------------- permiso


@pytest.mark.parametrize("approve", [False, None])  # Rechazado o sin respuesta
def test_without_permission_nothing_changes(setup, approve):
    hands, folder, _ = setup
    hands.confirmations.default_timeout = 0.3
    with pytest.raises(HandsError) as error:
        answer(hands, hands.delete("ordenar", "docs/nota.txt"), approve=approve)
    assert error.value.status == 403
    assert (folder / "docs" / "nota.txt").exists()
    assert hands.history("ordenar") == []  # Ni siquiera hay punto de restauración


def test_permission_dialog_and_pet_events(setup):
    hands, _, _ = setup
    events = hands.bus.subscribe()
    answer(hands, hands.move("ordenar", "factura.pdf.txt", "facturas/enero.txt"))
    emitted = [events.get_nowait() for _ in range(events.qsize())]
    confirm = next(e for e in emitted if e["type"] == "agent.confirm")
    assert confirm["data"]["action"] == "Mover factura.pdf.txt → facturas/enero.txt en ordenar"
    details = confirm["data"]["details"]
    assert details["folder"] == "ordenar" and details["op"] == "move"
    assert details["paths"] == ["factura.pdf.txt", "facturas/enero.txt"]
    assert details["danger"] is False  # Campos aditivos (paquete B): danger y preview
    assert [e["type"] for e in emitted][-2:] == ["agent.working", "agent.done"]


# ---------------------------------------------------------------------- límites (sin preguntar)


@pytest.mark.parametrize(
    ("operation", "status"),
    [
        (lambda h: h.write("leer", "a.txt", "x"), 403),  # Carpeta de solo lectura
        (lambda h: h.write("ordenar", ".env", "TOKEN=1"), 403),  # Protegido
        (lambda h: h.write("ordenar", "../fuera.txt", "x", overwrite=True), 403),  # Escape
        (lambda h: h.write("ordenar", "docs/nota.txt", "x"), 409),  # Ya existe
        (lambda h: h.delete("ordenar", "docs"), 400),  # Nunca carpetas enteras
        (lambda h: h.move("ordenar", "docs/nota.txt", "factura.pdf.txt"), 409),  # Sin sobrescribir
        (lambda h: h.write("ordenar", "a.txt", "x" * 300_000), 413),
    ],
)
def test_limits_are_checked_before_asking(setup, operation, status):
    hands, _, tmp_path = setup
    with pytest.raises(HandsError) as error:
        answer(hands, operation(hands))
    assert error.value.status == status
    assert hands.confirmations.pending() == []
    assert (tmp_path / "fuera.txt").read_text(encoding="utf-8") == "fuera"


# ---------------------------------------------------------------------- API


def test_api_change_with_permission_from_another_client(setup):
    hands, folder, _ = setup
    engine = make_engine(setup[2])
    engine.hands = hands
    hands.confirmations = engine.confirmations
    with make_client(engine) as client:
        result = {}

        def agent():
            result["write"] = client.post(
                "/v1/hands/ordenar/write", json={"path": "hola.txt", "content": "hola"}
            )

        thread = threading.Thread(target=agent)
        thread.start()
        try:
            limit = time.monotonic() + WAIT
            pending = []
            while not pending and thread.is_alive() and time.monotonic() < limit:
                time.sleep(0.02)
                pending = client.get("/v1/confirmations").json()["pending"]
            assert pending, "No llegó el permiso"
            url = f"/v1/confirmations/{pending[0]['id']}"
            assert client.post(url, json={"approved": True}).json()
            thread.join(timeout=WAIT)
        finally:  # Si algo falló, se rechaza lo pendiente: el hilo nunca se queda esperando
            limit = time.monotonic() + WAIT
            while thread.is_alive() and time.monotonic() < limit:
                engine.confirmations.cancel_all()
                thread.join(timeout=0.1)
        assert result["write"].status_code == 200
        assert (folder / "hola.txt").read_text(encoding="utf-8") == "hola"
        history = client.get("/v1/hands/ordenar/history").json()["operations"]
        assert history[0]["op"] == "write" and history[0]["undone"] is False
        readonly = client.post("/v1/hands/leer/write", json={"path": "a.txt", "content": "x"})
        assert readonly.status_code == 403 and "solo lectura" in readonly.json()["detail"]


# ---------------------------------------------------------------------- nombres disfrazados

RLO = "\u202e"  # Invierte lo que sigue: «factura<RLO>fdp.exe» se lee «facturaexe.pdf»
HIDDEN = [0x202A, 0x202E, 0x2066, 0x2069, 0x200E, 0x200F, 0x061C, 0x200B, 0x2060, 0xFEFF]


@pytest.mark.parametrize("code", [*HIDDEN, 0x2028, 0x2029])
def test_destinations_with_hidden_characters_are_rejected(setup, code):
    hands, folder, _ = setup
    name = f"factura{chr(code)}fdp.exe"
    for coro in (
        hands.write("ordenar", name, "x"),
        hands.mkdir("ordenar", f"{name}/dentro"),
        hands.move("ordenar", "docs/nota.txt", name),
    ):
        with pytest.raises(HandsError) as error:
            answer(hands, coro)
        assert error.value.status == 400
    assert hands.confirmations.pending() == [] and (folder / "docs" / "nota.txt").exists()


def test_emoji_names_with_joiner_are_allowed(setup):
    hands, folder, _ = setup
    name = "\U0001f469\u200d\U0001f4bb \u2764\ufe0f.txt"
    answer(hands, hands.write("ordenar", name, "x"))
    assert (folder / name).exists()


def test_existing_disguised_file_can_be_cleaned_and_is_shown_explicitly(setup):
    hands, folder, _ = setup
    name = f"factura{RLO}fdp.txt"
    (folder / name).write_text("x", encoding="utf-8")
    events = hands.bus.subscribe()
    answer(hands, hands.delete("ordenar", name))
    assert not (folder / name).exists()
    answer(hands, hands.undo("ordenar"))
    assert (folder / name).exists()
    answer(hands, hands.move("ordenar", name, "factura.txt"))
    assert (folder / "factura.txt").exists()

    emitted = [events.get_nowait() for _ in range(events.qsize())]
    assert not any(RLO in str(v) for e in emitted for v in e["data"].values() if isinstance(v, str))
    confirms = [e["data"] for e in emitted if e["type"] == "agent.confirm"]
    assert all("factura\\u202efdp.txt" in c["action"] for c in confirms)
    assert confirms[0]["details"]["paths"] == ["factura\\u202efdp.txt"]
    assert all(RLO not in c["action"] for c in confirms)


def test_the_preview_shows_hidden_characters_without_changing_the_file(setup):
    hands, folder, _ = setup
    content = f"uno{RLO}dos\n\ttres\u200bfin"
    events = hands.bus.subscribe()
    answer(hands, hands.write("ordenar", "a.txt", content))
    emitted = [events.get_nowait() for _ in range(events.qsize())]
    [confirm] = [e["data"] for e in emitted if e["type"] == "agent.confirm"]
    assert confirm["details"]["preview"] == "uno\\u202edos\n\ttres\\u200bfin"
    assert (folder / "a.txt").read_text(encoding="utf-8") == content
