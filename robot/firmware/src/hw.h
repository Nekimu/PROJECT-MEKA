// La capa de hardware: cada módulo en su archivo; el cuerpo de cada robot, en su carpeta. La lógica está en lib/meka (probada en el PC).
#pragma once
#include <Arduino.h>

#include <atomic>
#include <memory>
#include <string>

#include "config.h"

namespace body {  // bot/body.cpp o mecha/body.cpp: servos, ruedas, sensores y luces
void begin();
bool awake();                  // Ya se puede hacer el primer movimiento
meka::Go ready(meka::Joint joint);  // ¿Se puede mover ahora? Wait: falta corriente. No: suelta el gesto
void apply(const meka::Motion& motion, bool may_drive);  // En cada ciclo: si deja de llamarse, se para
bool touched();                // true una vez por toque
bool touching();
bool battery_low();
void light(uint32_t rgb);      // Luz del pecho o faros
int report(char* text, size_t size);  // Sensores, para la consola y la pantalla de pruebas
meka::Step test_drive();
bool console(const char* line);  // Órdenes propias de este cuerpo; false si no la conoce
}  // namespace body

namespace senses {  // senses.cpp: distancia (VL53L0X), inclinación y rumbo (MPU-6050), en su propia tarea
void begin();
int distance();  // mm hacia delante; -1 sin lectura
bool upright();
float heading();        // Grados girados, + contra el reloj; NAN hasta estar un segundo quieto
void still(bool quiet);  // Nada se mueve: puede medir el error de cero del giroscopio
}  // namespace senses

namespace screen {  // screen.cpp: la cara, en su propia tarea
bool begin();
void show(meka::Look look);
void page(const char* text);  // Texto en vez de la cara; vacío para volver a ella
}  // namespace screen

namespace voice {  // voice.cpp: micrófono, altavoz y conversación, en su propia tarea
bool begin();
bool listen();
void end_listen();
void hush();
bool say(const std::string& text);
bool poll(meka::Voice& state);  // Cambios de estado, en orden
float level();                  // Volumen que suena ahora (0..1): mueve la boca
void test_tone();
void test_echo();
}  // namespace voice

namespace net {  // net.cpp: WiFi, WebSocket de eventos y conexiones HTTP
void begin();
bool online();
std::string wifi();  // Dirección y señal, o «sin conexión»
bool poll(meka::Event& event);
std::unique_ptr<meka::Stream> connect(const meka::Endpoint& endpoint, const std::atomic<bool>& cancel);
meka::Endpoint endpoint();
}  // namespace net
