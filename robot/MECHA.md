# 🤖 MEKA Mecha: firmware

El segundo cuerpo de MEKA: un mecha de escritorio de unos 30 cm con la cara en el visor, cinco servos y una base de tres ruedas omnidireccionales. Comparte con [MEKA Bot](README.md) el cerebro, la voz, la red y la forma de hablar con MEKA Core; aquí está solo lo que cambia.

![Caras del mecha](caras_mecha.png)

> [!WARNING]
> **Nadie ha montado este robot todavía.** El firmware compila y su lógica está probada en el PC, pero no en una placa. Lleva batería de litio y servos que pellizcan: antes de conectar la batería, pide a alguien con experiencia que revise el cableado.

## Dos placas

| Placa | Qué hace | Programa |
|---|---|---|
| **Principal**: ESP32-S3-DevKitC-1 N16R8, en el torso | Cara, voz, WiFi, servos, distancia, inclinación y batería | `mecha` |
| **Base**: Waveshare ESP32-S3-Zero, dentro de la base | Las tres ruedas, los seis sensores de borde y el de distancia bajo | `mecha_base` |

La principal pide; **la base decide**. Se hablan por un cable serie con tramas numeradas y comprobadas (CRC). La base se para sola ante un borde, un objeto bajo delante, un cable suelto o 0,2 s sin órdenes. Si cambia el formato del cable (`kLinkVersion`), **graba las dos placas**: con versiones distintas la base no obedece.

«Derecha» es siempre la de quien mira al robot de frente, igual que en la guía de montaje.

## Grabar

Prepara `include/secrets.h` y MEKA Core como en la [guía de MEKA Bot](README.md#preparar-meka-core). Después, cada placa con su cable:

```bash
cd robot/firmware
pio run -e mecha_base -t upload    # La de la base, ANTES de cerrarla
pio run -e mecha -t upload         # La principal
pio device monitor
```

> [!IMPORTANT]
> **USB o batería, nunca los dos.** Conecta el USB solo con el interruptor apagado. Con la batería puesta se usa la pantalla de pruebas, que no necesita cable.

## 1. En la mesa, solo con USB

Para esta prueba basta con comprar:

- Placa ESP32-S3-DevKitC-1 **N16R8** con los pines soldados
- Pantalla IPS de 1,9", 170 × 320, ST7789 por SPI, de 8 pines (con BL)
- Micrófono INMP441 y amplificador MAX98357A
- Un altavoz de 40 mm, 4 Ω y 3 W (con el amplificador, **solo uno**)
- Sensores VL53L0X y MPU-6050 (GY-521)
- Protoboard de 830 puntos, unos 20 cables macho-hembra y otros tantos macho-macho

Sin servos, motores ni batería. De táctil sirve un cable suelto en el pin 2, y el pin 8 va a GND mientras no haya batería. El [simulador](README.md#simulador) enseña la misma prueba en el navegador.

| Orden en el monitor | Qué debe pasar |
|---|---|
| `estado` | Memoria PSRAM mayor que 0, dirección del WiFi y conexión con MEKA Core |
| `caras` | Pasan las 11 caras. Con `cara happy` se queda una, y con `cara auto` vuelve a seguir la conversación. Si sale girada, `kScreenRotation = 3` en `config.h`. Si sale desplazada o con los colores en negativo, ajusta `offset_x` o `invert` en `screen.cpp`: hay módulos distintos |
| `tono` | Un pitido de un segundo |
| `eco` | Escucha, y al callar repite tu voz: prueba el micrófono sin WiFi ni MEKA Core |
| `sensores` | Distancia, inclinación, rumbo y táctil. `bateria=0.00 V NO`, `base=NO CONTESTA` y `abajo=-1` son normales aquí. `rumbo` pasa de `nan` a `0` tras un segundo quieto, sube al girarlo contra el reloj y vuelve cerca de 0 al devolverlo a su sitio |

Toca el táctil y háblale: debe contestar, y las barras de bronce de la pantalla siguen su voz.

**La placa de la base** se prueba igual, con su propio USB: escribe el estado cada medio segundo y su luz es roja si algún sensor ve un borde o el de distancia bajo no contesta, azul si no le llegan órdenes y verde si todo va bien. Desconecta los sensores uno a uno: el suyo debe pasar a `1`. El de distancia bajo (VL53L0X, SDA 17 y SCL 18, en la **cara de abajo** de la placa) sale como `abajo=… mm`, y `-1` si se suelta.

## 2. El corte de los servos

Los servos de giro, brazos y cabina solo tienen corriente mientras el programa cambia el pin 38 sin parar. Si se cuelga, se quedan sin fuerza. Compruébalo **antes de montar nada**, con la placa de reparto alimentada por un cargador de 5 V aparte y el GND unido al del ESP32:

| Orden | Mide entre 5 V y GND en un enchufe de servo |
|---|---|
| (ninguna) | 0 V |
| `corte` | 5 V durante unos 5 segundos y luego 0 V |
| `colgar` | 5 V durante 3 segundos; al colgarse, 0 V en menos de un segundo. A los 5 segundos la placa se reinicia |

El enchufe del servo de inclinación siempre tiene 5 V: sostiene el torso.

## 3. Servos, de uno en uno

Sin brazos ni cabina puestos. El medidor de tensión (pin 8) tiene que ver los 5 V: sin él, el robot no se mueve.

- `servo N 0` centra: 0 giro, 1 inclinación, 2 brazo derecho, 3 brazo izquierdo, 4 cabina.
- `servo 2 20` y `servo 3 20` deben ir hacia **delante y arriba**; `servo 4 20`, hacia abrir. Si alguno va al revés, cambia el signo de su segundo número en `kTrim` (`config_mecha.h`). Montado al revés, un brazo chocaría con la pierna.

## 4. Motores, antes de cerrar la base

Con la base abierta, boca arriba y sostenida en el aire, une TX, RX y GND de las dos placas. La base toma los 5 V del cargador; la principal, los del USB, y del cargador solo recibe el GND y la señal del medidor de tensión.

- `sensores` debe decir `base=contesta` y `bordes=111111`.
- `prueba` mueve los servos y luego cada motor un momento: derecho, trasero, izquierdo. Visto desde arriba, los tres deben empujar la base en sentido **contrario al reloj**. Si uno va al revés, cruza sus dos cables o cambia `kReversed` en `src/mecha_base/main.cpp`: después habría que volver a abrir la base.

## 5. Montado, con la batería y sin USB

**Pantalla de pruebas:** mantén el dedo 6 segundos en el capó (o pulsa BOOT si la placa está a la vista). Sale la tensión, los seis bordes, la distancia y si la base contesta.

- **Un toque** vuelve a la cara.
- **Dos segundos y soltar** lanza la prueba: cada servo, y después las ruedas. Aparta las manos de la cabina y los hombros.
  - **Con la base en el aire** gira cada motor un momento.
  - **En el suelo**, y solo si las ruedas están activadas, da un paseo corto en cada dirección.

**Las ruedas vienen apagadas.** Actívalas en la placa principal (`kWheels` en `config_mecha.h`) cuando los seis bordes respondan bien. Prueba primero en el suelo, con cinta negra como borde y a 50 mm/s; no pases de 100.

**El giroscopio** mide los giros y corrige al avanzar, así que el robot no depende de que los tres motores empujen igual. Tras un segundo quieto, `girar 360` debe dejarlo donde empezó. El MPU-6050 puede errar un 3 % (unos 10 grados por vuelta): marca el frente con cinta, pide `girar 360` y, si de verdad giró 370, pon `kGyroScale = 370.0f / 360` en `config.h`. Mide giros, no el norte, y deriva poco a poco: cada maniobra cuenta desde donde empieza.

## Lo que hace para no hacerse daño

- **Bordes:** la base los mira cada 2 ms y frena sin preguntar a nadie. Después hay que pedirle otra vez que se mueva.
- **Si se cuelga la principal**, los cuatro servos se quedan sin corriente y la base se para.
- **Si se cuelga la base**, un temporizador por hardware suelta los motores a los 20-25 ms y la placa se reinicia.
- **Batería floja:** por debajo de 4,6 V deja de moverse y los faros parpadean en rojo.
- **Inclinado o en la mano**, o con algo a menos de 15 cm delante, no avanza. A los lados y atrás solo ve bordes, no obstáculos.
- **Tazas y objetos bajos:** un segundo sensor, a 2 cm de la mesa, lo mira la propia base: no avanza con algo a menos de 10 cm ni si ese sensor falla. Mira al frente en un cono estrecho y un poco hacia arriba: no ve un cable, un celular tumbado ni lo que queda a los lados.
- **Giro trabado:** si pasa 1,2 s empujando sin girar, lo deja.
- **Una cosa cada vez:** nunca pide dos servos a la vez, ni servos y ruedas.
- **La cabina no se mueve** con un dedo en el capó.

Nada de esto sustituye a estar cerca: es un programa sin probar en un robot de verdad.

## Pines

| Principal | Pines |
|---|---|
| Pantalla (SCK, MOSI, CS, DC, luz) | 12, 11, 10, 9, 13 |
| Micrófono (SCK, WS, SD) | 4, 5, 6 |
| Amplificador (BCLK, LRC, DIN) | 15, 16, 7 |
| Servos: giro, inclinación, brazo der., brazo izq., cabina | 21, 39, 40, 41, 14 |
| Permiso de los servos | 38 |
| I2C (SDA, SCL) | 1, 42 |
| Hacia la base (TX, RX) | 17, 18 |
| Táctil, tensión, LED de los faros | 2, 8, 47 |

| Base | Pines |
|---|---|
| Bordes, desde el delantero derecho y en sentido contrario al reloj | 1 a 6 |
| Motores: derecho, trasero, izquierdo | 7-8, 9-10, 11-12 |
| SLP de los controladores | 13 |
| Distancia baja, I2C (SDA, SCL), contactos de la cara de abajo | 17, 18 |
| Serie (TX, RX) | 43, 44 |
