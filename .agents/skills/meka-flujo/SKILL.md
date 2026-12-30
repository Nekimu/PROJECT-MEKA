---
name: meka-flujo
description: Flujo de trabajo de Project MEKA entre Claude Code (backend) y Antigravity/Gemini (frontend). Úsala al empezar cualquier sesión, al retomar tras perder contexto, antes de commitear y al crear o cerrar tareas del tablero (coordinacion/). Incluye prioridades (críticas y seguridad primero), reparto de áreas, reglas de privacidad, comandos y verificación.
---

# MEKA · Flujo de trabajo (`meka-flujo`)

Esta skill existe para que **ningún agente pierda el hilo** entre sesiones. Si no recuerdas
qué estabas haciendo, sigue «Al empezar» y en 2 minutos tienes el contexto.

## 1. Al empezar (o al retomar sin contexto)

```bash
cd PROJECT-MEKA
python scripts/tareas.py tablero          # Lo abierto, críticas primero
git status --short && git log --oneline -5
python scripts/tareas.py buscar <tema>    # Lo que ya se hizo (también en lo archivado)
```

1. Lee **🚨 Críticas y seguridad** en `coordinacion/TABLERO.md`. Si hay alguna abierta, va antes que todo.
2. Tus tareas abiertas: `python scripts/tareas.py lista --agente <claude|antigravity>`.
3. Las últimas notas del historial dicen en qué punto quedó cada tarea.
4. Pasa la tarea a `en_progreso` antes de tocar código.

## 2. Orden de prioridad

1. **`critica`**: no compila o no arranca, pérdida de datos, seguridad o privacidad (rutas UNC/`file://` a otros equipos, datos personales en git, texto privado hacia la nube). Se arregla primero, la tenga quien la tenga asignada; si no es de tu área, crea la tarea `--prioridad critica` para el otro agente y avisa al usuario.
2. **`alta`**: lo que el usuario pidió en esta sesión y fallos visibles.
3. **`media` / `baja`**: mejoras y deuda.

## 3. Quién toca qué

| Área | Agente | Archivos |
|---|---|---|
| Frontend, UI/UX y arte | Antigravity | `pet/web/**`, `pet/desktop/**`, `pet/tools/**`, `pet/README.md`, `docs/assets/**`, `docs/screenshots/**`, `tests/test_pet_skins.py` |
| Backend, IA, agente y canales | Claude Code | `core/**`, `ai/**`, `server/**`, `channels/**`, `personas/**`, `scripts/**`, `run.py`, `config.yml`, `tests/**`, `.claude/**` |
| Compartidos | Ambos, con cuidado | `README.md`, `CHANGELOG.md`, `docs/*.md`, `coordinacion/**`, `.agents/**` |

- ¿De quién es? `python scripts/tareas.py propietario <ruta>`.
- Si necesitas algo del otro lado: **crea una tarea para el otro agente**, no edites sus archivos (excepción: el usuario lo pide explícitamente; anótalo en la tarea).
- **Un commit = un área.** El hook `commit-msg` rechaza mezclas.

## 4. Tablero (`coordinacion/`, local, fuera de git)

```bash
python scripts/tareas.py nueva --agente claude --titulo "..." --prioridad critica \
    --archivos core/x.py --descripcion "qué, por qué y cómo verificar"
python scripts/tareas.py estado T-090 en_progreso --agente claude --nota "Empiezo por ..."
python scripts/tareas.py estado T-090 hecha --agente claude --nota "Qué cambió, cómo se probó, qué queda"
python scripts/tareas.py buscar radar
python scripts/tareas.py archivar          # Se hace solo en cada sync
```

- **Notas útiles = contexto para el siguiente.** Al cerrar o pausar: qué se hizo, archivos, cómo se verificó (tests, prueba real) y qué falta. Sin datos personales.
- Lo cerrado y antiguo pasa a `coordinacion/archivo/` (índice de una línea por tarea + JSONL completo). Nada se borra y los números no se reutilizan.
- `TABLERO.md` e `INDICE.md` se generan solos y nunca pasan de 1.000 líneas. No los edites a mano.

## 5. Antes de commitear

```bash
venv/Scripts/python.exe -m ruff check . && venv/Scripts/python.exe -m ruff format --check .
venv/Scripts/python.exe -m pytest -q                       # Backend (~3 min)
cd pet/desktop && go vet ./... && go test ./...            # App de escritorio
node --check pet/web/pet.js                                # Sintaxis JS
```

En local, mientras iteras, puedes usar `pytest -m "not slow"` (omite los tests de más de ~3 s). La suite completa (sin `-m`) es obligatoria antes de push; la CI ejecuta todos.

- **Hooks** (`git config core.hooksPath .githooks`; detalle en `CONTRIBUTING.md`): `pre-commit` revisa el índice (lint, formato, sintaxis, secretos, rutas prohibidas, límite de líneas) y `pre-push` los commits que se suben (secretos y tests relacionados; la suite completa, en la CI). `MEKA_PUSH_RAPIDO=1` solo lo decide el usuario.
- Autorrevisión: ¿qué pasa si falla?, ¿lo probé de verdad?, ¿sale algún dato privado?, ¿qué se puede borrar?, ¿hay test que falle sin el cambio?
- **Límite de 500 líneas por archivo de código** (`scripts/limite_lineas.py`, hook `pre-commit` y CI). Si lo superas, divide en módulos por funcionalidad. Los archivos enormes ya existentes (`scripts/limite_lineas.json`) solo pueden bajar: nunca subas su máximo a mano.
- Si un commit reduce uno de esos archivos, el hook lo avisa: ejecuta `python scripts/limite_lineas.py ajustar` y añade el JSON al commit.
- Mensaje: `tipo(área): qué (cierra T-XXX)`. Autor Nekimu; trailer del agente si corresponde.
- **Cierre automático**: `cierra T-XXX` / `closes T-XXX` / `fixes T-XXX` en el mensaje (varias: `cierra T-1, T-2 y T-3`) pasa la tarea a `hecha` en el `post-commit` (nota «Cerrada por commit <hash>»). Solo mencionar `T-XXX` añade la nota «Mencionada en <hash>» sin cambiar el estado: pasa tú la tarea a `en_progreso`.
- Avisos (nunca bloquean): `estado T-XXX hecha` con cambios sin commitear en sus `--archivos`, y trabajo en el área de un agente sin tarea `en_progreso` (crea una con `tareas.py nueva`).
- **Nunca**: `--no-verify`, push o PR sin que el usuario lo pida, cambiar de rama con cambios ajenos sin commitear.
- **Nunca en git**: `.env`, `config_local.yml`, `data/`, bases de datos, `*.exe`, `assets/`, rutas personales (`C:\Users\<nombre>`, `G:/Mi unidad`), IDs o tokens de Telegram, correos, IDs de Google Sheets. En ejemplos y tests usa `C:/Radar/Novedades` o `example.invalid`.

## 6. Privacidad y seguridad (no negociable)

- Notificaciones, conversaciones privadas y datos del usuario **nunca** van a la nube, al MCP ni a Telegram; solo por el WebSocket local de la mascota.
- Enlaces que se abren desde la isla: solo `https://` o `file:///X:/...html` en un disco local. Nunca UNC (`file:////host`, `\\host`, `%5C`, `%2F%2F`) ni `http`. El Core lo valida en `server/routes/events.py` (`safe_radar_url`); la app en `isAllowedExternalURL` (Go) y `sanitizeRadarUrl` (JS). Los tres deben coincidir.
- Descargas (modelos, herramientas): pedir permiso al usuario con nombre, origen y tamaño.
- Las «manos» escriben solo con permiso, punto de restauración y un proceso de integridad baja que Windows limita a las carpetas `writable` (T-042, `docs/MANOS_AISLAMIENTO.md`). Nunca pongas `hands.sandbox: off` fuera de pruebas.

## 7. Contrato isla ↔ Core

- `GET /v1/contract` publica eventos, emociones y versión. Solo cambia de forma **aditiva** y con una tarea que lo anuncie antes.
- El radar de Go emite `radar.alert` directo a la WebView (no pasa por el Core); si llega por `POST /v1/events`, el Core lo valida.

## 8. Al terminar una sesión

1. Estado y nota final en cada tarea tocada (`hecha`, `en_revision` o `pendiente` con lo que falta).
2. Si algo quedó a medias, crea la tarea siguiente con lo necesario para retomarla.
3. Di al usuario qué está commiteado y qué no.

## Archivos de referencia

- `coordinacion/README.md`: reglas y reparto completos.
- `docs/VISION.md`, `docs/FILOSOFIA_HIBRIDA.md`: qué es MEKA (productividad, no mascota que cuidar).
- `docs/RENDIMIENTO_CORE.md`: modelos locales (`model: auto`) y mediciones.
- `README.md`: instalación y configuración.
