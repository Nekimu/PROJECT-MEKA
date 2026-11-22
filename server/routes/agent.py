"""Agente de carpetas (Claude Agent SDK): tareas de varios pasos de solo lectura (core/agent.py)."""

from fastapi import APIRouter, HTTPException, Request

from core.agent import AgentError
from server.deps import AUTH, get_engine
from server.schemas import AgentTask

router = APIRouter(prefix="/v1/agent", tags=["agente"], dependencies=AUTH)


@router.get("")
def status(request: Request):
    """¿Está listo? Modelo, presupuesto por tarea y carpetas que puede usar (nunca las privadas)."""
    return get_engine(request).agent.status()


@router.post("/tasks")
async def run_task(body: AgentTask, request: Request):
    """Ejecuta una tarea y espera el resultado. La mascota ve agent.working → agent.done."""
    try:
        return await get_engine(request).agent.run(body.folder, body.task)
    except AgentError as e:
        raise HTTPException(e.status, str(e)) from e
