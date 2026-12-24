// La capa de hardware: cada módulo en su archivo. La lógica está en lib/meka (probada en el PC).
#pragma once
#include <Arduino.h>

#include <atomic>
#include <memory>
#include <string>

#include "config.h"

namespace body {  // body.cpp: servos, ruedas, sensores, estrella y luz del pecho
void begin();
void servo(meka::Joint joint, float deg);
void wheels(meka::Wheels want, bool allowed);  // Hay que repetirla: si caduca, el robot se para
meka::Surroundings surroundings();
bool star_touched();
uint32_t star_raw();
void chest(uint32_t rgb);
}  // namespace body

namespace screen {  // screen.cpp: la cara, en su propia tarea
bool begin();
void show(meka::Look look);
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
}  // namespace voice

namespace net {  // net.cpp: WiFi, WebSocket de eventos y conexiones HTTP
void begin();
bool online();
bool poll(meka::Event& event);
std::unique_ptr<meka::Stream> connect(const meka::Endpoint& endpoint, const std::atomic<bool>& cancel);
meka::Endpoint endpoint();
}  // namespace net
