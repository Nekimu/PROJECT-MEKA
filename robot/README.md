# 🤖 MEKA Bot

El cuerpo de MEKA: un mini robot de escritorio con cara, audífonos, brazos y ruedas. El ESP32-S3 pone el micrófono, la voz, los gestos y los reflejos; **pensar, recordar y hablar sigue siendo cosa de MEKA Core**, en tu PC.

- **Modelo 3D, piezas para imprimir, lista de compra y montaje:** [MEKA Bot](https://claude.ai/artifact/87UZ8WSX67swqYTohk2CBu)
- **Piezas para imprimir (STL):** [`piezas/`](piezas/README.md)
- **Cuánto cuesta y alternativa con un kit comprado:** [`COTIZACION.md`](COTIZACION.md)
- **Firmware:** [`firmware/`](firmware/) (PlatformIO, Arduino)
- **El otro cuerpo, MEKA Mecha** (dos placas, tres ruedas, pantalla de 1,9"): [`MECHA.md`](MECHA.md)

![Caras del robot](caras.png)

> [!WARNING]
> **Nadie ha montado este robot todavía.** El firmware compila y su lógica está probada en el PC, pero ni los pines ni los tiempos se han comprobado en una placa real. Antes de conectar la batería, pide a alguien con experiencia que revise el cableado.

## Cómo funciona

1. Tocas la **estrella**: deja de moverse y te escucha hasta que te callas (otro toque termina antes).
2. Envía la grabación a `POST /v1/voice` y pone cara de pensar.
3. Descarga cada frase en `GET /v1/audio/{id}?format=wav` y la dice moviendo la boca. Un toque la calla.
4. Por `WS /v1/events` le llegan las emociones y los avisos: celebra cuando un agente termina y dice en voz alta tus recordatorios.

| Luz del pecho | Significa |
|---|---|
| Color de la cara, respirando | Todo bien |
| Ámbar parpadeando | Un agente pide permiso. Reservado: por privacidad, el Core no envía hoy este aviso al robot |
| Gris | Sin conexión con MEKA Core |

## Preparar MEKA Core

1. En `config.yml`, abre el servidor a tu red local:

   ```yaml
   server:
     host: "0.0.0.0"
   ```

2. Crea un token solo para el robot; se muestra una vez y se puede revocar con `revocar robot`:

   ```bash
   python scripts/clientes.py crear robot --scopes chat,voz,memoria:leer,tareas:leer,tareas:escribir,avisos
   ```

   También vale el token remoto compartido (`data/api_token_remote`).
3. Si Windows pregunta por el cortafuegos, permite solo **redes privadas**.

> [!IMPORTANT]
> El tráfico va por HTTP sin cifrar: úsalo solo en tu WiFi de casa, nunca abriendo el puerto en el router. Usa el token del robot (o el remoto), nunca el completo. Con él, el robot no recibe notificaciones de Windows, tareas privadas ni recuerdos privados, y no puede aprobar permisos. Lo privado solo se lee en voz alta con un motor de voz local; sin él, esa respuesta llega sin audio.

## Grabar el firmware

Con [VS Code + PlatformIO](https://platformio.org/install/ide?install=vscode) o la línea de comandos (`pip install platformio`):

```bash
cd robot/firmware
cp include/secrets.example.h include/secrets.h   # WiFi, IP del PC y token (git lo ignora)
pio run -e meka -t upload
pio device monitor
```

La placa es una **ESP32-S3-DevKitC-1 N16R8** (16 MB de flash, 8 MB de PSRAM). Si no entra en modo de carga, mantén pulsado BOOT mientras tocas RST.

## Primera prueba, por partes

Alimenta la placa solo por USB, con los servos y los motores **sin conectar**, y ve añadiendo cosas. Escribe esto en el monitor serie:

| Orden | Qué debe pasar |
|---|---|
| `estado` | WiFi, conexión con el núcleo y memoria libre (PSRAM mayor que 0) |
| `caras` | Pasan las 11 caras. `cara happy` deja una fija y `cara auto` la suelta. Si sale del revés, `kScreenRotation = 3` |
| `tono` | Un pitido de un segundo en los audífonos |
| `eco` | Escucha, y al callar repite tu voz: prueba el micrófono sin WiFi ni núcleo |
| `sensores` | `borde izq=0 der=0` sobre la mesa y `1` al levantarlo; la distancia cambia con la mano; `de pie=sí` en la mesa y `no` al inclinarlo; `estrella` sube al tocarla |
| `servo 0 0` | Centra el giro. 0 giro, 1 cabeceo, 2 brazo derecho, 3 brazo izquierdo |
| `ruedas` | Avanza medio segundo (solo si están activadas) |
| `prueba` | Mueve cada servo un poco, uno detrás de otro |

Sin USB, los sensores también se ven en la pantalla: pulsa BOOT o mantén la estrella 6 segundos. Un toque vuelve a la cara; dos segundos y soltar lanza la prueba de los servos.

Los pines y ajustes están en [`include/config_bot.h`](firmware/include/config_bot.h); el volumen y la pantalla, en [`config.h`](firmware/include/config.h). Para calibrar un servo cambia su centro en `kTrim`; si gira al revés, pon negativo el segundo número.

**Las ruedas vienen apagadas.** Actívalas (`kWheels.enabled`) cuando `sensores` responda bien en el borde de tu mesa, con la mano cerca y el robot lejos del borde. Una mesa negra o de cristal puede engañar a los sensores.

## Lo que hace para no hacerse daño

- **Borde de la mesa:** una tarea propia lo mira cada 2 ms y para los motores sin esperar al WiFi. Un cable suelto cuenta como borde.
- **Obstáculos:** no avanza con algo a menos de 15 cm ni si falla el sensor de distancia.
- **Si lo levantas, se inclina o vuelca**, para las ruedas (MPU-6050 en el mismo I2C, dirección `0x68`). Espera casi un segundo en la mesa antes de volver a moverse. Sin ese sensor, las ruedas no se mueven.
- **Nunca va marcha atrás:** los sensores solo están delante.
- **Si el programa se cuelga**, las ruedas paran a los 150 ms.
- **Una cosa cada vez:** la batería da 2,4 A, así que nunca mueve dos servos juntos, ni ruedas mientras habla.

## Desarrollo

La lógica (`firmware/lib/meka`) no usa Arduino y se prueba en el PC, sin placa:

```bash
cmake -S robot/firmware/test -B build/robot && cmake --build build/robot
ctest --test-dir build/robot --output-on-failure
MEKA_ROBOT_BUILD=build/robot pytest tests/test_robot_firmware.py   # Habla con un MEKA Core real
build/robot/faces_bot caras.ppm                                     # Dibuja las caras (o faces_mecha)
```

Los dos robots comparten el código. Lo propio de cada cuerpo está en `bot/` y `mecha/`, y `-DMEKA_MECHA` elige cuál se compila.

| Archivo | Qué hace |
|---|---|
| `lib/meka/src/meka/brain.h` | Qué cara poner, cuándo escuchar, qué avisos decir |
| `motion.h` · `face.h` · `test_mode.h` | Movimientos de uno en uno; las caras; la pantalla de pruebas |
| `audio.h` · `client.h` | WAV, fin de la frase, HTTP con MEKA Core |
| `bot/` y `mecha/` | Articulaciones, gestos, cara y la última palabra sobre las ruedas |
| `mecha/power.h` · `link.h` · `base.h` | Corte de los servos y batería; cable entre placas; la base |
| `src/*.cpp` | Hardware común: pantalla, voz, red, sensores I2C y consola |
| `src/bot` · `src/mecha` · `src/mecha_base` | Hardware de cada cuerpo y programa de la placa de la base |

### Simulador

La primera prueba en la mesa, en el navegador: las caras, la conversación y los sensores con el mismo código que lleva la placa (`lib/meka` compilado a WebAssembly). La voz, la red y las respuestas son simuladas.

```bash
pip install ziglang
python robot/simulador/compilar.py build/robot/_deps/arduinojson-src/src   # Crea robot/simulador/index.html
```
