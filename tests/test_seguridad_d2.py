"""Paquete D: registros sin datos sensibles y Telegram sin lista de usuarios."""

import datetime

from telegram import Chat, Message, Update, User

from ai import service as service_module
from channels.telegram.app import build_application
from channels.telegram.handlers import chat_handler, unauthorized_handler
from tests.fakes import FakeClient
from tests.test_ai_service import make_service, run

EXTRANO = User(2, "Extraño", False)
CHAT = Chat(2, Chat.PRIVATE)


def _update(texto="hola"):
    msg = Message(1, datetime.datetime.now(datetime.UTC), CHAT, from_user=EXTRANO, text=texto)
    return Update(1, message=msg)


def _destino(app, update):
    for handler in app.handlers[0]:
        if handler.check_update(update):
            return handler.callback
    return None


def test_lo_privado_o_sensible_no_se_imprime(tmp_path, monkeypatch):
    lineas = []
    monkeypatch.setattr(service_module, "log_conversation", lambda r, m: lineas.append(m))
    service = make_service(tmp_path, FakeClient("a", "b", "c"))
    service.log_conversations = True  # Apagado por defecto
    run(service.generate_response(1, 1, "hola normal"))
    assert any("hola normal" in m for m in lineas)
    lineas.clear()
    run(
        service.generate_response(
            2, 1, "mi tarjeta es 4111 1111 1111 1111 y mi clave", use_memory=False
        )
    )
    run(service.answer(3, 1, "dato secreto de verdad", private=True))
    assert lineas and all("4111" not in m and "secreto" not in m for m in lineas)


def test_telegram_sin_ids_no_atiende_a_nadie():
    app = build_application("123456:TEST", {"telegram": {}})
    assert _destino(app, _update()) is unauthorized_handler


def test_telegram_sin_ids_con_allow_everyone_explicito_es_publico():
    app = build_application("123456:TEST", {"telegram": {"allow_everyone": True}})
    assert _destino(app, _update()) is chat_handler


def test_telegram_con_ids_ignora_allow_everyone():
    config = {"telegram": {"allowed_user_ids": [1], "allow_everyone": True}}
    app = build_application("123456:TEST", config)
    assert _destino(app, _update()) is unauthorized_handler
