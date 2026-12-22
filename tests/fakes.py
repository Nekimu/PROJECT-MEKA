"""Dobles de prueba compartidos: simulan Ollama, Whisper y el TTS sin cargar modelos."""

from types import SimpleNamespace

from ollama import Image, Message


class FakeClient:
    """Imita ollama.Client: registra las llamadas y devuelve respuestas programadas."""

    def __init__(self, *replies, fail=False):
        self.replies = list(replies)
        self.fail = fail
        self.calls = []

    def chat(self, **kwargs):
        # Igual que el cliente real: serializa los mensajes, lo que lee del disco cada imagen
        for message in kwargs["messages"]:
            images = [Image(value=image) for image in message.get("images") or []]
            Message(**{**message, "images": images or None}).model_dump()
        self.calls.append(kwargs)
        if self.fail:
            raise ConnectionError("Ollama caído")
        if not kwargs["messages"]:  # unload_model()
            return SimpleNamespace(message=SimpleNamespace(content=""))
        return SimpleNamespace(message=SimpleNamespace(content=self.replies.pop(0)))

    def show(self, model):
        return {}


class FakeSTT:
    def __init__(self, text="hola desde la voz"):
        self.text = text
        self.released = 0

    def transcribe(self, path):
        return self.text

    def release(self):
        self.released += 1

    def unload_model(self):
        return False

    def check_health(self):
        return True


class FakeTTS:
    def __init__(self, folder):
        self.folder = folder
        self.generated = []
        self.released = 0

    async def generate_audio(self, text, *, private=False):
        path = self.folder / f"audio_{len(self.generated)}.ogg"
        path.write_bytes(b"OggS" + text.encode())
        self.generated.append(text)
        return path

    def release(self):
        self.released += 1

    def unload(self):
        pass

    def check_health(self):
        return True


class FakeProvider:
    """Un proveedor de IA (Claude, Gemini...) con respuestas programadas."""

    def __init__(self, name, *replies, error=None, local=False, capabilities=("text", "vision")):
        self.name = name
        self.capabilities = frozenset(capabilities)
        self.model = f"{name}-test"
        self.local = local
        self.replies = list(replies)
        self.error = error
        self.calls = []

    async def chat(self, system, messages, *, vision=False):
        from ai.providers import ProviderReply

        self.calls.append({"system": system, "messages": messages, "vision": vision})
        if self.error:
            raise self.error
        return ProviderReply(self.replies.pop(0), input_tokens=10, output_tokens=5)

    def check_health(self):
        return True

    def unload(self):
        pass


class FakeEmbedder:
    """Embeddings de juguete: cada dimensión es un tema. Basta para probar el significado."""

    TOPICS = (
        {"perro", "toby", "mascota", "mascotas", "gato", "animal"},
        {"color", "azul", "rojo", "verde"},
        {"ramen", "comida", "sushi", "cenar", "comer"},
        {"overwatch", "juego", "jugar", "partida"},
    )

    def __init__(self, fail=False):
        self.model = "fake-embed"
        self.fail = fail
        self.calls = []

    def embed(self, texts):
        self.calls.append(list(texts))
        if self.fail:
            raise ConnectionError("Ollama caído")
        return [self._vector(text) for text in texts]

    def _vector(self, text):
        from core.memory import normalize_text

        words = set(normalize_text(text).split())
        return [float(len(words & topic)) for topic in self.TOPICS] + [0.1]

    def check_health(self):
        return not self.fail
