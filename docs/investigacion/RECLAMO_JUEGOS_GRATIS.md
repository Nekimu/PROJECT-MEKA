# Viabilidad: reclamo automático de juegos gratis (Steam y Epic) en MEKA

Fecha de consulta: 2026-12-08. No es asesoría legal. Leyenda: **[V]** verificado en la fuente consultada; **[S]** fuente secundaria/resumen de búsqueda (no leí el texto oficial); **[I]** inferencia propia.

> Limitación: las herramientas de descarga fallaron con error de certificado en `store.steampowered.com`, `steamcommunity.com`, `epicgames.com` y `gamerpower.com`. El texto literal de los acuerdos de Steam y Epic **no pudo leerse**; hay que releerlo antes de decidir. GitHub sí fue accesible.

## 1. Términos y normativa

**Steam**
- El Steam Subscriber Agreement (SSA) tiene una sección de conducta en línea y automatización (en una versión "Online conduct, cheating and automation") y otra de "Term and termination" (sección 9 en esa versión). Prohíbe bots y software de terceros no autorizado que automatice procesos, y permite a Valve suspender o cancelar cuentas. [S] (https://store.steampowered.com/subscriber_agreement/ ; resumen en conductatlas.com). La numeración varía entre versiones.
- El FAQ de ArchiSteamFarm cita la regla ("no scripts, bots, macros u otros sistemas no controlados por humanos") y dice: "Valve may restrict or cancel your Account" y "no puedo garantizar que no te suspendan"; añade que no se banea por usar ASF, sino por cómo se usa. [V] (https://github.com/JustArchiNET/ArchiSteamFarm/wiki/FAQ)
- **No hay API oficial para añadir a la biblioteca.** Los "Free to Keep" los configura el desarrollador con el equipo de Steam y no son self-service [V/S] (https://partner.steamgames.com/doc/marketing/discounts/freetokeep). Existe un endpoint no documentado de la tienda (`/checkout/addfreelicense/<subid>`) que usan herramientas de terceros; requiere la sesión web del usuario [S]. La Steam Web API (con API key) es de lectura/datos; no ofrece "añadir licencia" [I]. Términos de la API: https://steamcommunity.com/dev/apiterms (no leído; se cita en foros un tope de 100 000 llamadas/día [S]).
- Límite práctico: Steam permite ~30 activaciones de paquetes gratis cada 1,5 h; el plugin FreePackages usa 25 por defecto. [V] (https://github.com/Citrinate/FreePackages)

**Epic Games**
- Los Terms of Service generales de Epic y varios EULA de juegos prohíben bots/scripts no autorizados, pero la búsqueda no confirmó una cláusula explícita en el EULA de la Store (que remite a los ToS) [S] (https://legal.epicgames.com/epicgames/tos ; https://legal.epicgames.com/store/eula). Epic puede suspender cuentas [I, práctica habitual].
- Captcha: vogler/free-games-claimer indica que en Docker "currently gives you a captcha challenge for epic-games" (issue #183) [V]. La conclusión: Epic puso hCaptcha en login/checkout y rompió los reclamadores clásicos. `epicgames-freebies-claimer` se reporta roto desde hCaptcha [S].
- La lista de promociones es pública vía el endpoint no documentado `.../freeGamesPromotions` (sin autenticación) [S]; puede cambiar sin aviso [I].

**Marco legal (breve) [I]**: reclamar un juego gratis con tu propia cuenta no es delito en UE/España/México; automatizarlo sería, como mucho, **incumplimiento contractual** (riesgo: suspensión de cuenta y pérdida de biblioteca), no ilegalidad penal. Eludir captchas o medidas técnicas de protección sí se acerca a terreno de acceso indebido/circunvención y debe evitarse. Verificar con un abogado si MEKA se distribuye a terceros.

## 2. Riesgos de seguridad
- Automatizar exige guardar credenciales o sesión: cookie `steamLoginSecure` (da control de la sesión web de Steam), refresh tokens de Epic, y a menudo secreto 2FA/Steam Guard. Un robo (malware, backup en la nube, log) implica toma de la cuenta. [I]
- vogler/free-games-claimer: activo (601 commits, 117 issues abiertos, no archivado), cubre Epic, Prime Gaming y GOG; su README avisa que guardar contraseñas/OTP en claro "may be a security risk" y afirma que es seguro ejecutarlo a diario; captcha de Epic en Docker sin resolver. [V] (https://github.com/vogler/free-games-claimer)
- claabs/epicgames-freegames-node: 1,9k estrellas, no archivado, usa Chromium y device code; guarda perfiles de navegador en un volumen y credenciales de notificadores en texto plano en `config.json`. Fecha de último commit no confirmada. [V] (https://github.com/claabs/epicgames-freegames-node)
- ArchiSteamFarm + plugin FreePackages: funciona vía cliente Steam propio con credenciales; advierte de límites de tasa que el plugin "no siempre puede detectar" y de congelamientos al activar mientras se juega. [V]
- Supply chain: son scripts/imágenes Docker de terceros con acceso a tus credenciales; una actualización maliciosa o dependencia comprometida lo expone. [I]
- **Bypass de captcha: inaceptable** (servicios de resolución, evasión de detección). Si aparece captcha, el flujo debe detenerse y pasar a un humano.

## 3. Alternativas (de menor a mayor riesgo)

| Opción | Riesgo de cuenta | Legal / ToS | Seguridad | Esfuerzo | Fricción |
|---|---|---|---|---|---|
| A. Solo notificar (feeds públicos, enlace) | Nulo | Sin conflicto con ToS de las tiendas; revisar términos de cada API/feed [I] | Sin credenciales | Bajo | 1 clic humano |
| B. Asistido: abrir tienda / `steam://openurl/...` o `com.epicgames.launcher://store/...` | Nulo | Acción humana final | Sin credenciales | Bajo-medio | 2 clics |
| C. Reclamo con ASF + FreePackages (Steam) | Medio-alto (viola regla anti-bot según FAQ de ASF) | Incumple SSA [S] | Credenciales en ASF | Alto | Ninguna |
| D. Navegador automatizado (Playwright, vogler/claabs) | Alto; captcha Epic | Incumple ToS [S/I] | Cookies/tokens persistentes | Alto + mantenimiento | Ninguna; frágil |

Fuentes para A (sin leer directamente, salvo lo marcado): Epic `freeGamesPromotions` [S], GamerPower API (https://www.gamerpower.com/api-read, no accesible), IsThereAnyDeal API (https://docs.isthereanydeal.com/, no leído), r/FreeGameFindings (RSS/JSON de Reddit; revisar términos de la API de Reddit), SteamDB (sin API oficial; evitar scraping) [I]. Para Steam, el filtro fiable es "100% descuento + free to keep"; los feeds de la comunidad sirven mejor que el scraping directo [I].

## 4. Recomendación para MEKA
Implementar **A y, opcionalmente, B**; **no** implementar C ni D. Coherente con "privacidad primero, nada sin permiso": MEKA no necesita ninguna credencial, el usuario conserva el control y no hay riesgo de baneo.

Esbozo (sin código):
- **Fuente**: Epic `freeGamesPromotions` (JSON público; solo `title`, ventana de `startDate/endDate`, slug) + una segunda fuente configurable para Steam (GamerPower o ITAD con API key del propio usuario, guardada localmente).
- **Frecuencia**: cada 6-12 h con caché y `If-Modified-Since`/backoff; las promos de Epic cambian semanalmente. Sin sondeos agresivos.
- **Evento al radar**: `free_game.available` con `{tienda, titulo, fin_oferta, url}`; la isla muestra aviso con botón "Abrir tienda" (acción B, solo tras clic). Aviso previo al vencimiento de la oferta. Desactivable, apagado por defecto (opt-in).
- **Deduplicación**: guardar solo IDs/slug de ofertas ya avisadas.
- **Nunca guardar**: contraseñas, cookies (`steamLoginSecure`), tokens de Epic, secretos 2FA/Steam Guard, ni historial de la biblioteca del usuario. No enviar datos del usuario a terceros; las consultas a feeds no deben incluir identificadores.
- **Honestidad en UI**: mostrar la fuente y la fecha de la última comprobación; aclarar que MEKA no reclama por el usuario.

## Pendientes de verificar antes de implementar
Leer los textos literales del SSA, Steam Web API Terms, Epic ToS/EULA de la Store, términos de GamerPower/ITAD/Reddit; confirmar la forma actual del JSON de `freeGamesPromotions`.

## Fuentes (consultadas el 2026-12-08)
- https://store.steampowered.com/subscriber_agreement/ (solo vía resultados de búsqueda; fetch falló)
- https://steamcommunity.com/dev/apiterms (no accesible)
- https://partner.steamgames.com/doc/marketing/discounts/freetokeep
- https://github.com/JustArchiNET/ArchiSteamFarm/wiki/FAQ
- https://github.com/Citrinate/FreePackages
- https://github.com/vogler/free-games-claimer
- https://github.com/claabs/epicgames-freegames-node
- https://legal.epicgames.com/epicgames/tos y https://legal.epicgames.com/store/eula (solo vía búsqueda)
- https://conductatlas.com/platform/steam/ (resumen de terceros)
- https://www.gamerpower.com/api-read (no accesible); https://docs.isthereanydeal.com/ (no leído)


## Implementación (T-096)

Se implementó solo la mitad segura: **avisar**, nunca reclamar. MEKA no toca cuentas, cookies ni credenciales.

- **Módulo**: `core/free_games.py`; arranca y se apaga con el ciclo de vida del Core (`server/app.py`). Con `radar_free_games.enabled: false` (por defecto) no hace nada.
- **Fuente**: solo Epic, `freeGamesPromotions` (`locale=es-ES`, país configurable). Es gratis ahora si hay una promoción activa (inicio ≤ ahora < fin) y `discountPrice == 0`. No se usan `verify=False` ni redirecciones; si el TLS falla, se registra y se salta el ciclo.
- **Descarga acotada**: timeout total 10 s (conexión 3 s), tope de 512 KB leído en *stream*, solo `Content-Type` JSON, máximo 20 juegos, User-Agent `MEKA/1.0`.
- **URL propia**: se reconstruye `https://store.epicgames.com/es-ES/p/{slug}` con un slug validado (`^[a-z0-9][a-z0-9-]{0,98}$`); nunca se copia una URL de la fuente. `safe_store_url` exige HTTPS, anfitrión exacto en `STORE_HOSTS`, sin usuario, puerto, `xn--`, query ni fragmento. `POST /v1/events` aplica la misma regla a `category: "Juegos gratis"`.
- **Texto**: título sin controles ni caracteres bidi/invisibles; el resumen lo escribe MEKA («Gratis en Epic Games hasta el …»). No se copia la descripción ni hay imágenes.
- **Aislamiento**: no importa `ai/`, memoria, Telegram ni MCP, y no usa `webbrowser`, `subprocess` ni `os.startfile`. Un test lo comprueba con `ast`.
- **Frecuencia**: cada 8 h (mínimo 6) con ±10 % de variación; backoff ×2 hasta 24 h tras errores o 429 (respeta `Retry-After`). Dedupe por `epic:{slug}:{endDate}` en `data/radar_free_games.json` (poda las vencidas).
- **Pendiente**: la isla (T-097) debe mostrar el aviso y abrir el enlace solo al hacer clic. Steam queda fuera de la v1.
