"""Historial reciente de cada conversación (lo que el cerebro ve como contexto)."""

import threading
from collections import deque

from core.memory import MemoryStore


class ConversationStore:
    """Mensajes recientes separados por chat.

    Con `store` (la base de datos) sobrevive a los reinicios; sin él, vive en la RAM.
    """

    def __init__(
        self,
        max_messages: int = 20,
        store: MemoryStore | None = None,
        *,
        max_age_days: float = 90,
    ):
        self.max_messages = max_messages
        self.store = store
        self.max_age_days = max_age_days
        if store is not None:
            store.maybe_purge_sessions(max_age_days)  # Al arrancar
        self._chats: dict[str, deque] = {}
        self._private: set[str] = set()
        # Generación de cada conversación: sube con `clear`. Lo que empezó antes del reinicio
        # no escribe (ni marca privacidad) en la conversación nueva
        self._epochs: dict[str, int] = {}
        self._lock = threading.RLock()

    def epoch(self, chat_id: int | str) -> int:
        return self._epochs.get(str(chat_id), 0)

    def _stale(self, chat_id: int | str, epoch: int | None) -> bool:
        return epoch is not None and epoch != self.epoch(chat_id)

    def get(self, chat_id: int | str) -> list[dict]:
        if self.store is not None:
            return self.store.recent_messages(str(chat_id), self.max_messages)
        return list(self._chats.get(str(chat_id), ()))

    def add_exchange(
        self, chat_id: int | str, user_text: str, assistant_text: str, *, epoch: int | None = None
    ):
        with self._lock:
            if not self._stale(chat_id, epoch):
                self._add(chat_id, user_text, assistant_text)

    def _add(self, chat_id: int | str, user_text: str, assistant_text: str):
        if self.store is not None:
            self.store.add_messages(
                str(chat_id), [("user", user_text), ("assistant", assistant_text)]
            )
            self.store.prune_messages(str(chat_id), self.max_messages)
            self.store.maybe_purge_sessions(self.max_age_days)  # Como mucho una vez al día
            return
        history = self._chats.setdefault(str(chat_id), deque(maxlen=self.max_messages))
        history.append({"role": "user", "content": user_text})
        history.append({"role": "assistant", "content": assistant_text})

    def clear(self, chat_id: int | str):
        with self._lock:
            self._epochs[str(chat_id)] = self.epoch(chat_id) + 1
            if self.store is not None:
                self.store.clear_messages(str(chat_id))
            self._chats.pop(str(chat_id), None)
            self._private.discard(str(chat_id))

    # Privacidad persistente: si una conversación tuvo algo privado, su historial también lo
    # es, y no puede viajar a la nube en el siguiente mensaje "normal". Dura hasta el reset.

    def mark_private(self, chat_id: int | str, *, epoch: int | None = None):
        with self._lock:
            if self._stale(chat_id, epoch):
                return
            if self.store is not None:
                self.store.mark_private(str(chat_id))
            self._private.add(str(chat_id))

    def is_private(self, chat_id: int | str) -> bool:
        if str(chat_id) in self._private:
            return True
        return self.store is not None and self.store.is_private(str(chat_id))
