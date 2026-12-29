"""Rutas de MEKA Core agrupadas por dominio. Una ruta nueva va al módulo de su dominio."""

from server.routes import (
    agent,
    budget,
    client,
    confirmations,
    contract,
    conversation,
    events,
    focus,
    hands,
    memory,
    runs,
    status,
    system,
    tasks,
    voice,
)

ROUTERS = [
    status.router,
    contract.router,
    client.router,
    runs.router,
    budget.router,
    conversation.router,
    voice.router,
    memory.router,
    events.router,
    confirmations.router,
    hands.router,
    agent.router,
    system.router,
    focus.router,
    tasks.router,
    tasks.proactive_router,
]
