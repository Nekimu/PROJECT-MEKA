---
name: meka-icon-craft
description: Sistema de diseño y patrones visuales para crear, actualizar y verificar iconos SVG minimalistas de Project MEKA (`pet/web/icons.js`) sobre el Dynamic Island en modo oscuro/vidrio.
---

# MEKA Icon Craft (`meka-icon-craft`)

Guía oficial de diseño e implementación de iconos personalizados para **Project MEKA** (`pet/web/icons.js`), derivada de los activos de referencia aprobados para apps de Windows, plataformas de videojuegos, Radar de Novedades y controles de interfaz.

## Cuándo usar esta skill

Actívala cuando:
- Se agreguen o actualicen iconos en `BRAND_ICONS`, `UI_ICONS`, `PARTICLE_ICONS`, `SETTINGS_ICONS` o `MOOD_ICONS` dentro de `PROJECT-MEKA/pet/web/icons.js`.
- Se reciban nuevas imágenes PNG o SVG de referencia para marcas (tiendas, launchers, navegadores, IDEs, mensajería) o símbolos de interfaz.
- Se necesite garantizar legibilidad sub-píxel en tamaños compactos (`14 px`–`24 px`) sobre fondo oscuro/translúcido.

---

## Patrones visuales detectados (Sistema de 2 Niveles en Grid `24×24`)

Todos los iconos se normalizan sobre `viewBox="0 0 24 24"` con un área óptica segura de `20×20` (`[2..22]` en ambos ejes).

### Nivel A · Glifos de Marca y Plataforma (`svgSolid` + espacio negativo)
Patrón observado en las referencias de **Antigravity**, **Brave**, **Epic Games**, **Minecraft**, **PlayStation**, **Steam**, **Twitch**, **Xbox** y **WhatsApp**:
1. **Silueta sólida de alto contraste (`fill="currentColor"`, `stroke="none"`)**: usar el helper `svgSolid(...)` en lugar de trazos delgados que pierden peso entre `14 px` y `18 px`.
2. **Recortes en espacio negativo (`fill-rule="evenodd"`)**: definir una placa o silueta exterior continua (p. ej. escudo redondeado en Epic Games, mosaico `rx="4.2"` en Steam, bloque Creeper en Minecraft, cuadro biselado en Twitch o rostro geométrico en Brave) y perforar los rasgos internos en un solo `<path fill-rule="evenodd">`.
3. **Despeje mínimo entre recortes**: dejar al menos `1.2` unidades de viewBox en huecos internos para que WebView2 no empaste detalles al rasterizar en `16×16`.
4. **Híbrido aro + forma**: cuando la marca lo requiere (como **Xbox** o **WhatsApp**), combinar un aro limpio de trazo firme (`stroke-width="2"` a `2.1`) con glifos interiores sólidos (`stroke="none"`).

### Nivel B · Controles UI, Estados de Ánimo y Partículas (Material Symbols Outlined)
Patrón observado en `stadia_controller_24dp_...FILL0_wght400_GRAD0_opsz24.svg` y `gamepad_down_24dp_...FILL0_wght400_GRAD0_opsz24.svg`:
1. **Un solo `<path>` geométrico continuo en `24×24`**: contorno uniforme equivalente a `wght400 / opsz24`, con esquinas suavizadas y proporciones simétricas.
2. **Coherencia con `svg(...)` existente**: para iconos de UI dibujados a mano sin asset externo, mantener `stroke="currentColor"`, `stroke-width="1.8"`, `stroke-linecap="round"` y `stroke-linejoin="round"`.

---

## Reglas de color, contraste y arquitectura

1. **Prohibido fijar colores absolutos dentro del SVG**: todo relleno o trazo debe usar `currentColor` (en lugar de tonos fijos de ejemplo claros u oscuros) para respetar el tema oscuro/claro y el tinte `--brand-color` dinámico en Dynamic Island, Brief, notificaciones apiladas y banner de Radar.
2. **Paleta declarativa en `BRAND_ICONS`**: cada marca declara `color` (acento principal neón/marca legible sobre fondo oscuro) y `secondary` (degradado o pulso).
3. **Cero dependencias externas ni rutas locales**: no insertar `<image>`, data URIs pesados ni rutas absolutas del equipo en `pet/web/icons.js`.
4. **Mantener intactos los contratos y aliases**: conservar las claves en `BRAND_ICONS`, `UI_ICONS`, `PARTICLE_ICONS`, `SETTINGS_ICONS`, `MOOD_ICONS` y las referencias heredadas (p. ej. `PARTICLE_ICONS.antigravity -> BRAND_ICONS.antigravity`).

---

## Flujo obligatorio tras actualizar iconos

1. **Sintaxis y VM**: ejecutar `node --check pet/web/icons.js`, `verify_meka_vm.js` (`VM_UNIVERSAL_SUITE_OK`) y `verify_radar_vm.js` (`RADAR_VM_SUITE_OK`).
2. **Contratos y pruebas**: ejecutar `pytest tests/test_pet_contract.py tests/test_pet_skins.py tests/test_tareas.py -q` y `go test -vet=off -count=1 ./...` en `pet/desktop`.
3. **Galería visual**: regenerar la galería HTML con todos los catálogos desde `pet/web/icons.js` para validar visualmente cada SVG en tema oscuro y claro.
4. **Compilación e instalación**: compilar `MEKA.exe`, correr `--install --silent`, verificar coincidencia `SHA-256` y `--self-test`.
