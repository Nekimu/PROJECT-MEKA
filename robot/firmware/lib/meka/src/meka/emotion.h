// Emociones del contrato de MEKA Core (core/contract.py) y las caras propias del robot.
#pragma once
#include <cstdint>
#include <cstring>

namespace meka {

enum class Look : uint8_t {
  Idle, Happy, Working, Thinking, Sleeping, Eating, Error, Celebrate, Sad,  // Contrato
  Listening, Offline,                                                      // Solo del robot
  Count
};

inline const char* name_of(Look look) {
  static const char* const names[] = {"idle",  "happy",     "working", "thinking",  "sleeping", "eating",
                                      "error", "celebrate", "sad",     "listening", "offline"};
  return names[static_cast<int>(look)];
}

// Emoción del contrato por su nombre; `fallback` si el núcleo es más nuevo que el robot.
// La consola pasa `last` = Offline: ahí valen también las caras propias del robot.
inline Look look_from(const char* name, Look fallback = Look::Idle, Look last = Look::Sad) {
  for (int i = 0; name && i <= static_cast<int>(last); ++i)
    if (!std::strcmp(name, name_of(static_cast<Look>(i)))) return static_cast<Look>(i);
  return fallback;
}

// Color (0xRRGGBB) de los ojos y de las luces. El mecha va sobrio: blanco cálido y bronce, y el
// rojo solo para los errores.
inline uint32_t color_of(Look look) {
#ifdef MEKA_MECHA
  switch (look) {
    case Look::Happy: return 0xFFE3BC;
    case Look::Thinking: case Look::Eating: return 0xD9A566;
    case Look::Sleeping: return 0x6E6455;
    case Look::Error: return 0xE0493A;
    case Look::Celebrate: return 0xFFC873;
    case Look::Sad: return 0x9AA9B8;
    case Look::Offline: return 0x737880;
    default: return 0xF4EEE3;
  }
#else
  switch (look) {
    case Look::Happy: return 0xFF7AC8;
    case Look::Working: return 0x7BA8FF;
    case Look::Thinking: return 0xB08CFF;
    case Look::Sleeping: return 0x3A5A8C;
    case Look::Eating: return 0xFFB45A;
    case Look::Error: return 0xFF5050;
    case Look::Celebrate: return 0xFFD54A;
    case Look::Sad: return 0x5A9CFF;
    case Look::Listening: return 0x5CFFB0;
    case Look::Offline: return 0x808890;
    default: return 0x7BE8FF;
  }
#endif
}

}  // namespace meka
