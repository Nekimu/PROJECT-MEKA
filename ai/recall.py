"""Memoria en la conversación: guardar "recuerda esto: ..." y traer al prompt los recuerdos
que vengan al caso (por significado y por palabras).

Privacidad: lo dicho en una conversación privada se guarda como privado y solo vuelve a un
prompt si quien lo va a leer es un proveedor local.
"""

import re

from ai.prompts import MEMORY_CONTEXT_TEMPLATE
from core import caller
from core.memory import MemoryStore, normalize_text
from core.semantic import SemanticMemory

# Valores por defecto de la sección `memory` de config.yml
DEFAULT_REMEMBER_PATTERN = r"recuerda\s+esto\s*:\s*(.+)"
DEFAULT_RECALL_TRIGGERS = ("recuerdas", "te acuerdas", "sabes algo de", "que me dijiste de")
# Mensajes más cortos que esto ("hola", "ok", "gracias") no justifican cargar el modelo de embeddings
MIN_WORDS_AUTO_RECALL = 4
MIN_CHARS_AUTO_RECALL = 20
# Notas al cerebro para un cliente sin permiso: que no afirme lo que no pasó
NOT_SAVED = (
    "\n\n[SISTEMA: No se guardó el recuerdo: este cliente no tiene permiso para escribir en la"
    " memoria. Díselo en una frase y no afirmes que lo recordarás.]"
)
NOT_READABLE = (
    "\n\n[SISTEMA: Este cliente no tiene permiso para consultar la memoria. Díselo en una frase"
    " y no inventes recuerdos.]"
)


def is_trivial(text: str) -> bool:
    """¿Mensaje demasiado corto para buscar recuerdos por significado sin que se lo pidan?"""
    text = text.strip()
    return len(text.split()) < MIN_WORDS_AUTO_RECALL and len(text) < MIN_CHARS_AUTO_RECALL


class Recall:
    def __init__(self, memory: MemoryStore, semantic: SemanticMemory | None, memory_config: dict):
        self.memory = memory
        self.semantic = semantic
        self.remember_pattern = re.compile(
            memory_config.get("remember_pattern") or DEFAULT_REMEMBER_PATTERN,
            re.IGNORECASE | re.DOTALL,
        )
        self.triggers = tuple(
            normalize_text(t).strip()
            for t in memory_config.get("recall_triggers", DEFAULT_RECALL_TRIGGERS)
        )
        self.limit = memory_config.get("search_limit", 5)
        # Si el usuario pregunta por el pasado basta una similitud baja; sin pregunta
        # explícita, solo se añaden recuerdos muy relacionados (auto_recall)
        semantic_config = memory_config.get("semantic") or {}
        self.min_similarity = float(semantic_config.get("min_similarity", 0.35))
        self.auto_recall = float(semantic_config.get("auto_recall_similarity", 0.6))

    async def search(
        self,
        user_id,
        query: str,
        *,
        asked: bool = True,
        include_private: bool = True,
        private_query: bool = False,
    ) -> list[str]:
        """Recuerdos relevantes: primero por significado, después por palabras."""
        found: list[str] = []
        if self.semantic is not None:
            threshold = self.min_similarity if asked else self.auto_recall
            if threshold > 0:
                hits = await self.semantic.search(
                    user_id, query, self.limit,
                    include_private=include_private, private_query=private_query,
                )  # fmt: skip
                found = [fact for fact, similarity in hits if similarity >= threshold]
        if asked:
            for fact in self.memory.search(
                user_id, query, limit=self.limit, include_private=include_private
            ):
                if fact not in found:
                    found.append(fact)
        return found[: self.limit]

    def has_private(self, user_id, context: str) -> bool:
        """¿Lleva este contexto algún recuerdo privado?"""
        if not context:
            return False
        public = set(self.memory.get_facts(user_id, include_private=False))
        return any(f"- {f}" in context for f in self.memory.get_facts(user_id) if f not in public)

    async def context(self, user_id, user_text: str, *, private: bool, local: bool) -> str:
        """Texto para el prompt (o vacío). `private`: la conversación es privada; `local`:
        todos los proveedores que la atenderán son locales."""
        who = caller.current()  # Sin scope de memoria, el chat no la escribe ni la lee
        match = self.remember_pattern.search(user_text)
        if match:
            if not who.has("memoria:escribir"):  # Vía de envenenamiento de memoria
                return NOT_SAVED
            self.memory.add_fact(user_id, match.group(1).strip(), private=private)
            return ""  # Acaba de contarlo: no hace falta recordárselo

        normalized = normalize_text(user_text)
        asked = any(trigger in normalized for trigger in self.triggers)
        if not who.has("memoria:leer"):
            return NOT_READABLE if asked else ""
        if not asked:
            # Sin pregunta explícita: solo la búsqueda semántica automática, y solo si tiene
            # sentido (hay recuerdos del usuario y el mensaje no es trivial). Así un "hola" no
            # carga embeddinggemma en Ollama en cada mensaje.
            if self.semantic is None or is_trivial(user_text):
                return ""
            if not self.memory.has_facts(user_id):
                return ""
        memories = await self.search(
            user_id, user_text, asked=asked, include_private=local, private_query=private
        )
        if not memories:
            return ""
        return MEMORY_CONTEXT_TEMPLATE.format(memories="\n".join(f"- {m}" for m in memories))
