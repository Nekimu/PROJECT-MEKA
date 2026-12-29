"""Herramientas del agente: las manos de MEKA (listar, leer, buscar) y la guardia PreToolUse.

Son las únicas que tiene el agente. Heredan las reglas de core/hands/policy.py: nada fuera de
la carpeta autorizada, archivos sensibles siempre denegados y límites de tamaño.
"""

import asyncio
import json

from core.events import EventBus
from core.hands import Hands, HandsError, reader
from core.hands.policy import Folder
from core.logger import setup_logger

logger = setup_logger("Agent")

SERVER = "meka"  # Las herramientas se llaman mcp__meka__<nombre>
TOOL_NAMES = ("listar", "leer", "buscar")
ALLOWED_TOOLS = tuple(f"mcp__{SERVER}__{name}" for name in TOOL_NAMES)


def _text(data) -> dict:
    return {"content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}]}


def _error(message: str) -> dict:
    return {"content": [{"type": "text", "text": message}], "is_error": True}


def hands_tools(hands: Hands, folder: Folder) -> list:
    """Las manos de MEKA como herramientas del agente, atadas a una sola carpeta."""
    from claude_agent_sdk import tool

    async def call(func, **kwargs) -> dict:
        try:
            result = await asyncio.to_thread(func, folder, denied=hands.denied, **kwargs)
        except HandsError as e:
            return _error(str(e))
        return _text(result)

    @tool("listar", "Lista archivos y carpetas. path relativo a la carpeta ('.' = raíz); "
          "pattern opcional tipo *.pdf", {"path": str, "pattern": str})  # fmt: skip
    async def listar(args):
        return await call(
            reader.list_dir, path=args.get("path") or ".",
            pattern=args.get("pattern") or None, limit=hands.max_results,
        )  # fmt: skip

    @tool("leer", "Lee un archivo de texto, PDF, DOCX o XLSX (path relativo)", {"path": str})
    async def leer(args):
        return await call(reader.read_file, path=args.get("path") or "", max_chars=hands.max_chars)

    @tool("buscar", "Busca por nombre y contenido de los archivos", {"query": str})
    async def buscar(args):
        return await call(
            reader.search, query=args.get("query") or "", content=True,
            limit=hands.max_results, max_files=hands.max_files,
        )  # fmt: skip

    return [listar, leer, buscar]


async def guard(bus: EventBus | None, input_data: dict) -> dict:
    """PreToolUse: solo las herramientas de MEKA. Lo demás se deniega aunque algo cambie."""
    name = input_data.get("tool_name", "")
    if name not in ALLOWED_TOOLS:
        logger.warning(f"Agente: herramienta denegada {name!r}")
        return {
            "hookSpecificOutput": {
                "hookEventName": input_data.get("hook_event_name", "PreToolUse"),
                "permissionDecision": "deny",
                "permissionDecisionReason": "En MEKA solo puedes listar, leer y buscar",
            }
        }
    if bus is not None:  # La mascota ve en qué anda el agente
        bus.publish("agent.working", task=f"Agente: {name.rsplit('__', 1)[-1]}")
    return {}
