"""Auditoría del bot: turnos por chat, solo chats privados, menú de comandos y /hoy."""

import asyncio
import datetime
import time
import typing
from types import SimpleNamespace

import pytest
from telegram import Chat, Message, MessageEntity, Update, User
from telegram.error import Conflict, NetworkError

from channels.client import CoreClient
from channels.telegram import alerts, app
from channels.telegram.handlers import TelegramSettings, chat_handler, reset_command
from channels.telegram.privacy import public_command
from tests.test_telegram import matching_callback

OWNER = User(1, "Owner", False)
GROUP = Chat(-100, Chat.GROUP)
CONFIG = {"telegram": {"allowed_user_ids": [1]}}


def run(coro):
    return asyncio.run(asyncio.wait_for(coro, 5))


# ---------------------------------------------------------------- 2. turnos por chat


class SlowCore:
    def __init__(self):
        self.release, self.sent, self.resets = asyncio.Event(), [], 0

    async def chat(self, session, user, text):
        self.sent.append(text)
        if text == "lento":
            await self.release.wait()
        return [{"text": f"re: {text}"}]

    async def reset(self, session):
        self.resets += 1

    async def is_private(self, session):
        return True


def chat_setup(core):
    out = []

    async def reply_text(text):
        out.append(text)

    async def action(*args):
        pass

    bot_data = {
        "core": core,
        "settings": TelegramSettings(typing_delay=0),
        "persona": SimpleNamespace(line=lambda key, **kw: key),
    }
    context = SimpleNamespace(
        application=SimpleNamespace(bot_data=bot_data),
        bot=SimpleNamespace(send_chat_action=action),
    )

    def update(text, chat_id=1):
        return SimpleNamespace(
            effective_chat=SimpleNamespace(id=chat_id, type="private"),
            effective_user=SimpleNamespace(id=1),
            effective_message=SimpleNamespace(text=text, reply_text=reply_text),
        )

    return context, update, out


def test_los_mensajes_no_frenan_el_resto_pero_van_en_orden():
    async def scenario():
        core = SlowCore()
        context, update, out = chat_setup(core)
        first = asyncio.create_task(chat_handler(update("lento"), context))
        second = asyncio.create_task(chat_handler(update("rápido"), context))
        await asyncio.sleep(0.05)
        assert core.sent == ["lento"] and out == []
        await chat_handler(update("otro chat", chat_id=2), context)  # Otro chat no espera
        core.release.set()
        await asyncio.gather(first, second)
        assert out == ["re: otro chat", "re: lento", "re: rápido"]

    run(scenario())


@pytest.mark.parametrize("command", [reset_command, public_command])
def test_reiniciar_descarta_lo_que_esperaba_turno(command):
    """Un mensaje escrito en modo privado no puede salir después, ya sin él."""

    async def scenario():
        core = SlowCore()
        context, update, out = chat_setup(core)
        first = asyncio.create_task(chat_handler(update("lento"), context))
        second = asyncio.create_task(chat_handler(update("secreto"), context))
        await asyncio.sleep(0.05)
        await command(update("/x"), context)
        core.release.set()
        await asyncio.gather(first, second)
        assert core.sent == ["lento"] and core.resets == 1
        assert any("sin contestar" in text for text in out)

    run(scenario())


def test_los_manejadores_lentos_no_bloquean_y_el_cliente_espera_como_ollama():
    built = app.build_application("123456:TEST", CONFIG)
    slow = {"chat_handler", "voice_handler", "photo_handler", "document_handler"}
    blocks = {h.callback.__name__: h.block for h in built.handlers[0]}
    assert all(blocks[name] is False for name in slow)
    assert CoreClient("http://127.0.0.1:1").http.timeout.read >= 600


# ---------------------------------------------------------------- 3. solo chats privados


@pytest.mark.parametrize("user", [OWNER, User(2, "Otro", False)])
@pytest.mark.parametrize("text", ["hola", "/tareas", "/reset"])
def test_en_un_grupo_silencio(user, text):
    built = app.build_application("123456:TEST", CONFIG)
    entities = [MessageEntity("bot_command", 0, len(text))] if text.startswith("/") else []
    message = Message(
        1, datetime.datetime.now(datetime.UTC), GROUP, from_user=user, text=text, entities=entities
    )
    message.set_bot(SimpleNamespace(username="meka"))
    assert matching_callback(built, Update(1, message=message)) is None


def test_el_boton_en_un_grupo_no_hace_nada():
    done, answers = [], []

    async def task_action(*args, **kwargs):
        done.append(args)

    async def answer(text=None):
        answers.append(text)

    query = SimpleNamespace(data="task:done:1", answer=answer, message=None)
    update = SimpleNamespace(callback_query=query, effective_user=OWNER, effective_chat=GROUP)
    core = SimpleNamespace(task_action=task_action)
    context = SimpleNamespace(
        application=SimpleNamespace(bot_data={"core": core, "allowed_ids": {1}})
    )
    run(alerts.task_button(update, context))
    assert done == [] and answers == [None]


def test_los_avisos_no_se_envian_a_un_grupo():
    sent = []

    async def send_message(*args, **kwargs):
        sent.append(args)

    run(alerts._send(SimpleNamespace(send_message=send_message), -100, "⏰ x", None))
    assert sent == []


# ---------------------------------------------------------------- 5. menú de comandos


@pytest.mark.parametrize("fails", [False, True])
def test_el_menu_se_registra_al_arrancar_a_mano(monkeypatch, fails):
    registered = []

    async def set_my_commands(commands):
        registered.append([c.command for c in commands])
        if fails:
            raise NetworkError("sin red")

    class Updater:
        async def start_polling(self, *, error_callback, **kwargs):
            asyncio.get_running_loop().call_later(0.05, error_callback, Conflict("fin"))

        async def stop(self):
            pass

    class Application:
        updater = Updater()
        bot = SimpleNamespace(set_my_commands=set_my_commands)
        bot_data: typing.ClassVar = {"persona": SimpleNamespace(name="Hanna")}

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def start(self):
            pass

        async def stop(self):
            pass

    class Core:
        async def wait_ready(self):
            return SimpleNamespace(name="Hanna")

        async def close(self):
            pass

    monkeypatch.setattr(app.CoreClient, "from_config", lambda *a, **k: Core())
    monkeypatch.setattr(app, "build_application", lambda *a, **k: Application())
    monkeypatch.setattr(app, "_start_alerts", lambda *a: None)
    with pytest.raises(Conflict):  # Llegó a atender: el fallo del menú no lo impide
        run(app._serve_telegram({}, "t", {}))
    assert len(registered) == 1 and "tareas" in registered[0]


# ---------------------------------------------------------------- 12. /hoy


def agenda():
    now = datetime.datetime.now().astimezone()
    end = now.replace(hour=23, minute=59, second=59)
    return [
        {"id": 1, "title": "informe", "due_at": time.time() - 90_000},
        {"id": 2, "title": "llamar", "due_at": end.timestamp()},
        {"id": 3, "title": "pasaporte", "due_at": (end + datetime.timedelta(days=3)).timestamp()},
        {"id": 4, "title": "lejana", "due_at": (end + datetime.timedelta(days=30)).timestamp()},
        {"id": 5, "title": "sin fecha", "due_at": None},
    ]


def test_hoy_con_botones_y_sin_privadas():
    asked, sent = [], []

    async def tasks(user, *, include_private=True):
        asked.append(include_private)
        return agenda()

    async def reply_text(text, reply_markup=None):
        sent.append((text, reply_markup))

    update = SimpleNamespace(
        effective_user=OWNER, effective_message=SimpleNamespace(reply_text=reply_text)
    )
    core = SimpleNamespace(tasks=tasks)
    context = SimpleNamespace(application=SimpleNamespace(bot_data={"core": core}))
    run(alerts.today_command(update, context))
    [(text, markup)] = sent
    assert asked == [False] and "lejana" not in text and "sin fecha" not in text
    assert text.index("Vencidas") < text.index("informe") < text.index("Hoy")
    assert text.index("Hoy") < text.index("llamar") < text.index("Próximos 7 días")
    data = [row[0].callback_data for row in markup.inline_keyboard]
    assert data == ["task:done:1", "task:done:2", "task:done:3"]

    edits, done = [], []

    async def task_action(user, task_id, action):
        done.append(task_id)

    async def answer(note=None):
        pass

    async def edit(new, reply_markup=None):
        edits.append((new, reply_markup))

    query = SimpleNamespace(
        data="task:done:2",
        answer=answer,
        edit_message_text=edit,
        message=SimpleNamespace(text=text, reply_markup=markup),
    )
    press = SimpleNamespace(
        callback_query=query, effective_user=OWNER, effective_chat=Chat(1, Chat.PRIVATE)
    )
    button = SimpleNamespace(
        application=SimpleNamespace(
            bot_data={"core": SimpleNamespace(task_action=task_action), "allowed_ids": {1}}
        )
    )
    run(alerts.task_button(press, button))
    [(new, left)] = edits
    assert done == [2] and "llamar" in new.splitlines()[-1]
    assert [r[0].callback_data for r in left.inline_keyboard] == ["task:done:1", "task:done:3"]
    built = app.build_application("123456:TEST", CONFIG)
    assert "today_command" in {h.callback.__name__ for h in built.handlers[0]}
    assert "hoy" in {c.command for c in app.bot_commands("Hanna")}
