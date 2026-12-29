"""Paquete C de rendimiento: embeddings solo cuando hacen falta, poda de las manos y purgas."""

import asyncio
import json
import time

import pytest

from ai.recall import Recall
from core.hands.policy import Folder, HandsError
from core.hands.restore import RestorePoints
from core.memory import MemoryStore
from core.runs import Run, RunLog
from core.semantic import OllamaEmbedder, SemanticMemory
from tests.fakes import FakeEmbedder

needs_git = pytest.mark.skipif(not RestorePoints(".", ":memory:").git, reason="requiere git")


def run(coro):
    return asyncio.run(coro)


# ---------------------------------------------------------------------- 1. embeddings a demanda


def make_recall(tmp_path, facts=()):
    store = MemoryStore(tmp_path / "meka.db")
    for fact in facts:
        store.add_fact(1, fact)
    embedder = FakeEmbedder()
    semantic = SemanticMemory(store, embedder)
    return Recall(store, semantic, {}), embedder, store


def test_sin_recuerdos_no_se_llama_al_modelo(tmp_path):
    recall, embedder, _ = make_recall(tmp_path)
    assert (
        run(recall.context(1, "cuéntame algo sobre mi mascota favorita", private=False, local=True))
        == ""
    )
    assert run(recall.context(1, "¿te acuerdas de mi mascota?", private=False, local=True)) == ""
    assert embedder.calls == []


def test_mensaje_trivial_no_se_llama_al_modelo(tmp_path):
    recall, embedder, _ = make_recall(tmp_path, ["mi perro se llama Toby"])
    for text in ("hola", "ok", "gracias", "vale, genial"):
        assert run(recall.context(1, text, private=False, local=True)) == ""
    assert embedder.calls == []


def test_mensaje_normal_con_recuerdos_si_busca(tmp_path):
    recall, embedder, _ = make_recall(tmp_path, ["mi perro se llama Toby"])
    run(recall.context(1, "voy a sacar a pasear a mi mascota ahora", private=False, local=True))
    assert embedder.calls  # Indexó el recuerdo y embebió la consulta


def test_pregunta_explicita_si_busca(tmp_path):
    recall, embedder, _ = make_recall(tmp_path, ["mi perro se llama Toby"])
    context = run(recall.context(1, "¿te acuerdas de mi mascota?", private=False, local=True))
    assert "Toby" in context and embedder.calls


def test_index_no_se_repite_sin_recuerdos_nuevos(tmp_path):
    _, embedder, store = make_recall(tmp_path, ["mi perro se llama Toby"])
    memory = SemanticMemory(store, embedder)
    assert run(memory.index(1)) == 1
    assert len(embedder.calls) == 1
    assert run(memory.index(1)) == 0 and run(memory.index(1)) == 0
    assert len(embedder.calls) == 1  # Sin recuerdos nuevos, ni una llamada más
    store.add_fact(1, "me gusta el ramen")
    assert run(memory.index(1)) == 1 and len(embedder.calls) == 2


def test_keep_alive_de_embeddings_por_defecto_2m():
    assert OllamaEmbedder({}, client=object()).keep_alive == "2m"
    assert OllamaEmbedder({"keep_alive": 0}, client=object()).keep_alive == 0


# ---------------------------------------------------------------------- 2. poda de las manos


@pytest.fixture
def points(tmp_path):
    root = tmp_path / "carpeta"
    root.mkdir()
    folder = Folder("carpeta", root, writable=True)
    return RestorePoints(tmp_path / "hands", tmp_path / "meka.db", keep=3), folder, root


def edit(points_, folder, root, text):
    """Una operación de escritura: respalda el estado actual y luego cambia el archivo."""
    operation = points_.snapshot(folder, "write", ["a.txt"])
    (root / "a.txt").write_text(text, encoding="utf-8")
    return operation


def refs(points_, folder):
    return points_._run(folder, "for-each-ref", "--format=%(refname)", "refs/meka").split()


@pytest.mark.slow
@needs_git
def test_poda_conserva_las_ultimas_n_y_lo_reciente_se_deshace(points):
    points_, folder, root = points
    (root / "a.txt").write_text("v0", encoding="utf-8")
    ops = [edit(points_, folder, root, f"v{i}") for i in range(1, 6)]
    assert [op.id for op in points_.history("carpeta", 50)] == [op.id for op in reversed(ops[2:])]
    assert len(refs(points_, folder)) == 3
    points_.restore(folder, points_.last_undoable("carpeta"))  # La última sigue deshaciéndose
    assert (root / "a.txt").read_text(encoding="utf-8") == "v4"
    points_.restore(folder, points_.last_undoable("carpeta"))
    assert (root / "a.txt").read_text(encoding="utf-8") == "v3"


@pytest.mark.slow
@needs_git
def test_deshacer_una_operacion_podada_da_error_claro(points):
    points_, folder, root = points
    (root / "a.txt").write_text("v0", encoding="utf-8")
    ops = [edit(points_, folder, root, f"v{i}") for i in range(1, 6)]
    with pytest.raises(HandsError, match="podó") as error:
        points_.restore(folder, ops[0])
    assert error.value.status == 410
    assert (root / "a.txt").read_text(encoding="utf-8") == "v5"  # No tocó nada


@pytest.mark.slow
@needs_git
def test_gc_corre_en_hilo_una_vez_y_libera_lo_podado(points):
    import threading

    points_, folder, root = points
    (root / "a.txt").write_text("v0", encoding="utf-8")
    for i in range(1, 8):
        edit(points_, folder, root, f"v{i}")
    for thread in threading.enumerate():
        if thread.name == "hands-gc":
            thread.join(30)
    stamp = points_.data_dir / "carpeta.git" / "meka-gc"
    assert stamp.exists()  # Hubo un gc; los siguientes esperan un día o 50 podadas
    first = stamp.stat().st_mtime
    edit(points_, folder, root, "v8")
    assert stamp.stat().st_mtime == first


@pytest.mark.slow
@needs_git
def test_repositorio_anterior_en_cadena_se_adopta_al_podar(points):
    points_, folder, root = points
    (root / "a.txt").write_text("v0", encoding="utf-8")
    # Una operación "antigua": commit encadenado en HEAD, como hacían las versiones anteriores
    points_._run(folder, "add", "--force", "--", "a.txt")
    points_._run(folder, "commit", "-q", "--allow-empty", "-m", "antes de write (viejo)")
    snapshot = points_._run(folder, "rev-parse", "HEAD")
    points_._db.execute(
        "INSERT INTO hands_ops VALUES ('viejo', 'carpeta', 'write', ?, ?, ?, ?, NULL)",
        (json.dumps(["a.txt"]), json.dumps({"a.txt": True}), snapshot, time.time() - 100),
    )
    (root / "a.txt").write_text("v1", encoding="utf-8")
    points_.keep = 2
    edit(points_, folder, root, "v2")  # 2 operaciones: nada que podar todavía
    edit(points_, folder, root, "v3")  # Poda 'viejo'
    ids = [op.id for op in points_.history("carpeta", 50)]
    assert "viejo" not in ids and len(ids) == 2
    assert points_._run(folder, "rev-parse", "--verify", "-q", "HEAD", _ok=True) == ""
    points_.restore(folder, points_.last_undoable("carpeta"))
    assert (root / "a.txt").read_text(encoding="utf-8") == "v2"


# ---------------------------------------------------------------------- 4. purgas


def test_purga_de_sesiones_viejas(tmp_path):
    store = MemoryStore(tmp_path / "meka.db")
    store.add_messages("vieja", [("user", "hola"), ("assistant", "hey")])
    store.add_messages("reciente", [("user", "hola"), ("assistant", "hey")])
    store.mark_private("vieja")
    store.db.execute(
        "UPDATE messages SET created_at = ? WHERE session = 'vieja'", (time.time() - 100 * 86400,)
    )
    store.db.execute("UPDATE private_sessions SET since = ?", (time.time() - 100 * 86400,))
    store.db.commit()
    assert store.maybe_purge_sessions(90) == 2
    assert store.recent_messages("vieja", 10) == [] and not store.is_private("vieja")
    assert len(store.recent_messages("reciente", 10)) == 2


def test_purga_de_sesiones_como_mucho_una_vez_al_dia(tmp_path):
    store = MemoryStore(tmp_path / "meka.db")
    now = time.time()
    store.add_messages("a", [("user", "x")])
    store.db.execute("UPDATE messages SET created_at = ?", (now - 200 * 86400,))
    store.db.commit()
    assert store.maybe_purge_sessions(90, now=now) == 1
    store.add_messages("b", [("user", "y")])
    store.db.execute("UPDATE messages SET created_at = ? WHERE session = 'b'", (now - 200 * 86400,))
    store.db.commit()
    assert store.maybe_purge_sessions(90, now=now + 3600) == 0  # Demasiado pronto
    assert store.maybe_purge_sessions(90, now=now + 90000) == 1
    assert store.maybe_purge_sessions(0, now=now + 999999) == 0  # 0 = desactivada


def test_poda_de_runs_cada_n_inserciones(tmp_path):
    log = RunLog(tmp_path / "meka.db", keep=3, prune_every=5)

    def count():
        return log._db.execute("SELECT COUNT(*) FROM runs").fetchone()[0]

    for _ in range(4):
        log.record(Run("chat", "ollama", "m", ok=True, latency_ms=1))
    assert count() == 4  # Solo la primera inserción podó; las siguientes esperan
    log.record(Run("chat", "ollama", "m", ok=True, latency_ms=1))
    log.record(Run("chat", "ollama", "m", ok=True, latency_ms=1))  # La 6.ª (1 + 5) poda
    assert count() == 3
