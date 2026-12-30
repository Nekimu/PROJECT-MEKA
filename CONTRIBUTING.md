# Cómo contribuir

¡Gracias por tu interés en Project MEKA! 💖

## Entorno de desarrollo

```bash
git clone https://github.com/Nekimu/PROJECT-MEKA.git
cd PROJECT-MEKA
python -m venv venv && source venv/bin/activate   # Windows: .\venv\Scripts\activate
pip install -r requirements-dev.txt
git config core.hooksPath .githooks   # activa los hooks del repositorio
```

Node 24 y Go (versión de `pet/desktop/go.mod`) solo hacen falta si tocas la isla.

## Hooks y CI

Ningún hook corrige nada ni hace `git add`: dicen la orden para arreglar lo que falle.

| Cuándo | Qué revisa |
|---|---|
| `pre-commit` (segundos) | El índice, no la copia de trabajo: `ruff check`, `ruff format --check`, `node --check` (`.js`/`.mjs`), `gofmt` y límite de líneas por archivo. En las líneas añadidas: secretos, rutas personales y marcadores de conflicto. Archivos: rutas prohibidas (`.env`, `config_local.yml`, `data/`, bases de datos, llaves, `*.exe`, `assets/`, `coordinacion/`) y nuevos de más de 1 MB |
| `commit-msg` / `post-commit` | Que no se mezclen las áreas de dos agentes y el tablero de tareas local |
| `pre-push` | Secretos de cada commit que se sube y, según lo cambiado: ruff y los tests de Python relacionados (`-m "not slow"`), tests de la isla web, `go vet` y `go test` |
| CI | Todo: ruff, escáner de secretos sobre los commits del PR, suite completa en Python 3.11, 3.12 y 3.13, isla web (node), app de escritorio (Go, Windows) y firmware del robot |

- El `pre-push` prueba la copia de trabajo, no el commit: si tienes cambios sin commitear, avisa.
- La suite completa tarda varios minutos, por eso el `pre-push` solo lanza los tests relacionados.
- Única vía de escape: `MEKA_PUSH_RAPIDO=1 git push` omite los tests (no el lint ni los secretos). La decide la persona, no un agente.
- Falso positivo del escáner: añade `permitido-secreto` en esa misma línea.
- Si faltan `ruff`, `node`, `gofmt` o `go`, el hook avisa y sigue; la CI lo revisará.

## Buenas prácticas

- Commits pequeños, de un solo tema, con su test.
- Los secretos falsos de los tests se construyen por concatenación.
- En ejemplos usa marcadores (`<usuario>`, `%USERPROFILE%`, `~`, `example.invalid`).

Antes de commitear, pregúntate:

1. ¿Qué pasa si esto falla (sin red, sin Ollama, archivo vacío, entrada rara)?
2. ¿Lo probé de verdad, ejecutándolo?
3. ¿Sale algún dato privado en el diff, los logs o los mensajes?
4. ¿Qué se puede borrar?
5. ¿Hay un test que falle sin el cambio?

## Antes de abrir un Pull Request

```bash
ruff check .          # lint
ruff format .         # formato
pytest                # suite completa
```

El CI ejecuta lo mismo en Python 3.11, 3.12 y 3.13.

## Convenciones

- **Commits** en español siguiendo [Conventional Commits](https://www.conventionalcommits.org/es/v1.0.0/): `feat:`, `fix:`, `docs:`, `refactor:`, `test:`...
- La lógica pura (texto, memoria, documentos) va en módulos sin dependencias de Telegram para poder testearla.
- Los canales (Telegram, MCP...) **solo hablan con MEKA Core** a través de `channels/client.py`: nunca importan `ai/` ni cargan modelos.
- Todo valor ajustable va en `config.yml`, nunca fijo en el código. Los secretos, en `.env`.
- Nunca subas tokens, `data/` (la base de datos de memoria), logs ni archivos enviados por usuarios.
- Un proveedor de IA nuevo implementa el protocolo `Provider` de `ai/providers/base.py` (`chat`, `check_health`, `unload`) y se registra en `build_provider`.

## Estructura

| Carpeta | Responsabilidad |
|---|---|
| `server/` | MEKA Core: `app.py` compone la app; `routes/` (una por dominio), `security.py` (token y origen), `schemas.py` y `deps.py` |
| `core/` | Motor (`engine.py`), bus de eventos, configuración, logging, memoria, documentos y personajes |
| `ai/` | Proveedores de IA (`ai/providers/`: Ollama, Claude, Gemini), STT, TTS (`ai/tts/`: un módulo por motor), prompts y utilidades de texto |
| `channels/` | Clientes del núcleo: `client.py` (HTTP), `telegram/` y `mcp/` |
| `personas/` | Paquetes de personaje |
| `scripts/` | Herramientas manuales de diagnóstico y el tablero de tareas (`tareas.py`, `tablero/`) |
| `tests/` | Tests automatizados (pytest) |
