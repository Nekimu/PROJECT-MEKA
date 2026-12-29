# Cuánto cuesta MEKA Bot, y si conviene partir de un kit

Precios en pesos mexicanos vistos en tiendas de México en diciembre de 2026, sin envíos. Algunas fichas tienen meses: **confírmalos antes de comprar**.

## Opción 1: MEKA Bot completo (diseño propio)

| Componente | Cantidad | Total aproximado |
|---|---|---|
| ESP32-S3-DevKitC-1 N16R8 | 1 | [299](https://listado.mercadolibre.com.mx/esp32s3) |
| Pantalla SPI de 2,8" ILI9341 | 1 | 208–230 (deducido de [módulos parecidos](https://listado.mercadolibre.com.mx/st7789)) |
| Micrófono INMP441 | 1 | [254](https://listado.mercadolibre.com.mx/inmp441) (un solo anuncio) |
| Amplificador MAX98357A | 1 | [60–124](https://listado.mercadolibre.com.mx/max98357) |
| Altavoces de 40 mm, 4 Ω, 3 W | 2 | [80](https://agelectronica.com/detalle?busca=SPEAKER-4OHM-3W)–[135](https://listado.mercadolibre.com.mx/bocina-3w-4-ohm) |
| Servo SG90 | 4 | [168–283](https://uelectronics.com/producto/servomotor-sg90-rc-9g/) |
| Motor N20 de 6 V | 2 | [166–180](https://uelectronics.com/categoria-producto/robotica/motores/dc-y-motorreductores/) |
| Llanta de 43 mm para N20 | 2 | [30](https://uelectronics.com/producto/llanta-de-goma-para-motorreductor-n20-de-43x19mm/) |
| Driver DRV8833 | 1 | [60](https://www.tiendadeelectronica.mx/tienda/drv8833-driver-dual-pololu-de-2-canales-2a-pico/) |
| Sensor de distancia VL53L0X | 1 | [47](https://uelectronics.com/producto/vl53l0x-medidor-de-distancia-laser-i2c-940nm-tof/)–[101](https://electronica.mercadolibre.com.mx/vl53l0x) |
| Sensor de borde TCRT5000 (módulo) | 2 | [36](https://sandorobotics.com.mx/producto/hr0214-123b/)–[55](https://listado.mercadolibre.com.mx/sensor-tcrt5000) |
| Sensor de inclinación MPU-6050 | 1 | [87](https://uelectronics.com/producto/imu-mpu6050-6-grados-de-libertad/) |
| Batería externa de 5000 mAh | 1 | [160](https://listado.mercadolibre.com.mx/power-bank-5000-mah)–[575](https://www.xataka.com.mx/seleccion/nueva-power-bank-xiaomi-ultra-delgada-disponible-mercado-libre-potente-ligera-compatible-iphone-android) |
| LED, interruptor, condensador, regletas, tornillos, cables y visor | — | 250–400 (estimación propia) |
| **Electrónica y accesorios** | | **≈ 1.900–2.800** |

| Impresión (unos 435 g) | Total aproximado |
|---|---|
| Taller, a unos 2–2,7 por gramo ([anuncio](https://articulo.mercadolibre.com.mx/MLM-712223941-servicio-de-impresion-3d-asesoria-de-impresion-cdmx-_JM), [guía de un taller](https://volumen3dcdmx.com/guia-impresion-3d-cdmx/)) | ≈ 870–1.160 |
| Impresora propia, solo el filamento gastado (a 0,40–0,56 por gramo) | ≈ 175–245 |

**Total: unos 2.800–4.000 con taller, o 2.100–3.050 con impresora propia.** El precio del taller es para PLA; PETG y TPU pueden subirlo. La batería tiene que caber: mide el hueco del chasis antes de comprarla.

## Opción 2: adaptar un kit hexápodo (Steren K-720)

Es un robot de seis patas de [unos 16 × 17 × 12 cm, a 6 V con 4 pilas AAA](https://articulo.mercadolibre.com.mx/MLM-1489407867-kit-armar-robot-interactivo-smartbot-steren-k-720-juguete-_JM). Por aspecto y modos parece el mismo que se vende como *Tobbie*; es una deducción, no un dato del fabricante. De Tobbie se sabe que [anda con solo dos motores](https://medium.com/@cameroncoward/modifying-a-cheap-hexapod-robot-toy-to-run-on-a-raspberry-pi-479e181daf78), uno para caminar y otro para girar, y que alguien ya le puso una Raspberry Pi Zero W. Su versión para micro:bit [maneja los dos motores desde cuatro pines](https://kidzcancode-datastore.us-east-1.linodeobjects.com/kidzcancode_downloads/tobie_II_robot/Tobbie-II-Extensions-PCB-Pinout-.pdf), igual que nuestro DRV8833.

| Concepto | Total aproximado |
|---|---|
| Kit | [999](https://www.cyberpuerta.mx/Hogar/Juguetes/Steren-Kit-para-Armar-SmartBot-K-720-Negro-Amarillo.html)–1.101 |
| ESP32, micrófono, amplificador, un altavoz y DRV8833 | 713–819 |
| Sensores de distancia e inclinación | 134–188 |
| Pantalla más pequeña (referencia: 2,4") | 229 |
| Batería recargable y pequeño material | 310–825 |
| **Total** | **≈ 2.400–3.200** |

| | MEKA Bot propio | Kit adaptado |
|---|---|---|
| Aspecto | MEKA, con audífonos y diadema | El del kit; se puede pintar y añadirle piezas impresas |
| Gestos | Cabeza (giro e inclinación) y dos brazos | Giro sin saber el ángulo; brazos y cabeza no se mueven |
| Movimiento | Ruedas, con parada en el borde de la mesa | Patas, muy vistoso; sin sensores de borde, solo para el suelo |
| Espacio interior | Diseñado para estas placas | Justo y sin medir; la pantalla de 2,8" (86 mm) difícilmente cabe |
| Firmware | El actual | Se aprovechan voz, cara y red; hay que rehacer el movimiento |
| Trabajo | Imprimir y montar | Montar el kit, abrirlo, cortar plástico y diseñar soportes |

## Recomendación

**Seguir con el MEKA Bot propio.** El kit ahorra la mecánica y la impresión, pero no la electrónica, que es buena parte del gasto: la diferencia es pequeña y se pierden los gestos.

1. **Compra primero lo que sirve para las dos opciones** (unos 900–1.050): ESP32, pantalla, micrófono, amplificador y altavoces. Con eso MEKA ya escucha, habla y pone caras sobre la mesa.
2. **Imprime la probeta y la cabeza**, y decide entonces si sigues con el cuerpo.
3. **Compra el kit solo si quieres patas** o si ya te gusta como juguete. Antes de comprar electrónica para él, mide por dentro la cabeza y el torso: con esas medidas se diseñan los soportes.

No uses las 4 pilas AAA para todo: están pensadas para los motores del juguete, no para WiFi, pantalla y audio a la vez.
