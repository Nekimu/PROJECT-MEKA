"""Ollama solo es «local» si la dirección es de este equipo y el modelo no es de nube; lo
privado (chat y embeddings) nunca va a otro sitio."""

import asyncio

import pytest

from ai.providers.ollama import OllamaProvider
from ai.providers.openai_compat import OpenAICompatProvider
from ai.recall import Recall
from ai.routing import PrivacyError, Router
from core.memory import MemoryStore
from core.semantic import SemanticMemory
from tests.fakes import FakeEmbedder, FakeProvider


def run(coro):
    return asyncio.run(coro)


@pytest.mark.parametrize(
    "settings, local",
    [
        ({}, True),
        ({"base_url": "http://127.0.0.1:11434"}, True),
        ({"base_url": "localhost:11434"}, True),
        ({"base_url": "http://[::1]:11434"}, True),
        ({"base_url": "http://192.168.1.20:11434"}, False),
        ({"base_url": "http://host.docker.internal:11434"}, False),
        ({"base_url": "https://ollama.com"}, False),
        ({"base_url": "http://192.168.1.20:11434", "local": True}, True),
        ({"local": False}, False),
        ({"model": "gpt-oss:120b-cloud"}, False),
        ({"model": "glm-4.6:cloud"}, False),
        ({"model": "gpt-oss:120b-cloud", "local": True}, False),
    ],
)
def test_ollama_local(settings, local):
    assert OllamaProvider(settings, client=object()).local is local


def test_openai_compat_pointing_to_a_cloud_model_is_not_local():
    settings = {"base_url": "http://127.0.0.1:11434", "model": "gpt-oss:20b-cloud"}
    assert not OpenAICompatProvider(settings, client=object()).local


def test_local_only_never_uses_a_remote_private_provider():
    providers = {"ollama": FakeProvider("ollama", local=False)}
    router = Router({"local_only": True}, providers)
    router.enforce_local()
    with pytest.raises(PrivacyError):
        router.order("chat")


def semantic(tmp_path, **ollama):
    config = {
        "memory": {"semantic": {"enabled": True}},
        "ai": {"providers": {"ollama": ollama}},
    }
    return SemanticMemory.from_config(MemoryStore(tmp_path / "meka.db"), config)


@pytest.mark.parametrize(
    "ollama, local",
    [
        ({}, True),
        ({"base_url": "http://nas:11434"}, False),
        ({"base_url": "http://nas:11434", "local": True}, True),
    ],
)
def test_embedder_local(tmp_path, ollama, local):
    assert semantic(tmp_path, **ollama).embedder.local is local


def test_private_data_never_reaches_a_remote_embedder(tmp_path):
    store = MemoryStore(tmp_path / "meka.db")
    store.add_fact(1, "mi perro es toby", private=True)
    store.add_fact(1, "me gusta el color azul")
    embedder = FakeEmbedder()
    embedder.local = False
    memory = SemanticMemory(store, embedder)
    run(memory.search(1, "de qué color", include_private=True))
    sent = " ".join(text for call in embedder.calls for text in call)
    assert "azul" in sent and "toby" not in sent

    embedder.calls.clear()
    recall = Recall(store, memory, {})
    context = run(recall.context(1, "te acuerdas de mi perro toby", private=True, local=True))
    assert embedder.calls == [] and "toby" in context  # Sigue la búsqueda por palabras
    run(memory.search(1, "mi contraseña es Abc12345"))
    assert embedder.calls == []
