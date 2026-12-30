---
name: meka-flujo
description: Flujo de trabajo de Project MEKA para Claude Code (backend) junto a Antigravity/Gemini (frontend). Úsala al empezar o retomar una sesión, al perder contexto, antes de commitear y al crear o cerrar tareas del tablero (coordinacion/). Críticas y seguridad primero.
---

# MEKA · Flujo de trabajo (Claude Code)

La guía completa y compartida con Antigravity está en **`.agents/skills/meka-flujo/SKILL.md`**:
léela entera la primera vez en cada sesión. Aquí solo lo propio de Claude Code.

## Al empezar

1. El hook `SessionStart` ya muestra lo abierto, las críticas y las últimas cerradas.
2. `python scripts/tareas.py tablero` y `git status --short` para ver en qué quedó todo.
3. Si retomas algo: `python scripts/tareas.py buscar <tema>` (busca también en lo archivado).

## Lo propio de Claude Code

- **Responde siempre en español.**
- Área: `core/`, `ai/`, `server/`, `channels/`, `personas/`, `scripts/`, `run.py`, `config.yml`,
  `tests/` (menos `test_pet_skins.py`), `.claude/`. El hook `PreToolUse` bloquea `Edit`/`Write`
  en archivos de Antigravity: no lo esquives; crea una tarea para ella o, si el usuario pide
  expresamente que lo hagas tú, díselo y anótalo en la tarea.
- **Críticas primero** (`--prioridad critica`): compilación, arranque, seguridad, privacidad.
  Al revisar el trabajo de Gemini, comprueba ejecutando el código real (no solo leyéndolo) y
  deja en la tarea qué se probó y cómo.
- Ningún `.py` del backend pasa de 300 líneas (`tests/test_modularidad.py`). Todo archivo de código: máx. 500 (`scripts/limite_lineas.py`; el hook `pre-commit` lo comprueba; tras reducir un archivo enorme, `ajustar`).
- Cierra tareas desde el commit: `cierra T-XXX` en el mensaje (el `post-commit` las pasa a `hecha`); solo mencionarla no cambia el estado. Detalle en la skill compartida.
- Commits por área, autor Nekimu, trailer `Co-Authored-By` del modelo. Sin `--no-verify`, sin push
  ni PR salvo petición. No cambiar de rama si Gemini tiene cambios sin commitear en `pet/`.
- Pedir permiso antes de descargar modelos o herramientas (nombre, origen y tamaño).
- Las notas de la tarea son la memoria del proyecto: al cerrar, qué cambió, cómo se verificó y
  qué queda. La memoria personal de Claude (`~/.claude/projects/.../memory/`) solo guarda
  preferencias del usuario, no el estado del trabajo.

## Hooks

`pre-commit` revisa el índice y `pre-push` los commits que se suben (detalle en `CONTRIBUTING.md`).
Si fallan, arregla la causa con la orden que indican; no uses `--no-verify` ni `MEKA_PUSH_RAPIDO`.

## Verificación mínima antes de decir «hecho»

```bash
venv/Scripts/python.exe -m ruff check . && venv/Scripts/python.exe -m ruff format --check .
venv/Scripts/python.exe -m pytest -q
```

Y una prueba real cuando aplique (Core con la configuración de verdad, Ollama, endpoints).
