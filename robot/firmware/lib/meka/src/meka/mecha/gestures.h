// Los gestos de MEKA Mecha. De uno en uno, y cada articulación vuelve a su sitio: al terminar,
// los servos (menos el de inclinación) se quedan sin corriente y no sostienen nada.
#pragma once
#include "../emotion.h"
#include "../motion.h"

namespace meka {

inline void gesture(Motion& m, Look look) {
  switch (look) {
    case Look::Happy:
      m.play({move(ArmRight, 40, 140), move(ArmRight, 20, 140), move(ArmRight, 40, 140), move(ArmRight, 0, 90)});
      break;
    case Look::Celebrate:
      m.play({move(ArmRight, 42, 140), move(ArmLeft, 42, 140), move(Canopy, 28, 45), drive({0, 0, 45}, 700), wait(300),
              drive({0, 0, -45}, 700), wait(300), move(Canopy, 0, 40), move(ArmRight, 0, 90), move(ArmLeft, 0, 90)});
      break;
    case Look::Working:
      m.play({move(Tilt, 5, 30), wait(300), move(Turn, -10, 40), move(Turn, 10, 40), move(Turn, 0, 40), move(Tilt, 0, 30)});
      break;
    case Look::Thinking: m.play({move(Turn, 14, 50), move(Tilt, -4, 25)}); break;
    case Look::Error:
      m.play({move(Turn, -12, 120), move(Turn, 12, 120), move(Turn, -12, 120), move(Turn, 0, 120)});
      break;
    case Look::Sad: m.play({move(Tilt, 7, 15)}); break;
    case Look::Sleeping: m.play({move(Turn, 0, 40), move(Tilt, 8, 12)}); break;
    case Look::Eating: m.play({move(Tilt, 5, 40), move(Tilt, 0, 40), move(Tilt, 5, 40), move(Tilt, 0, 40)}); break;
    default: m.rest();
  }
}

// Al arrancar no se sabe dónde quedó cada servo: se centran de uno en uno.
inline void start(Motion& m) {
  m.halt();
  for (int i = 0; i < JointCount; ++i) m.add({move(static_cast<Joint>(i), kJoints[i].rest, 60), wait(500)});
}

// La prueba completa: cada servo; en el aire, cada motor; en el suelo, un paseo corto.
// Los pasos de ruedas que no tocan los anula safe_travel().
inline void self_test(Motion& m) {
  start(m);
  for (int i = 0; i < JointCount; ++i) {
    const Joint j = static_cast<Joint>(i);
    m.add({move(j, j == Tilt ? 5 : 15, 30), wait(400), move(j, kJoints[j].rest, 30), wait(500)});
  }
  for (uint8_t motor = 1; motor <= 3; ++motor) m.add({drive({0, 0, 0, motor}, 500), wait(700)});
  for (const Wheels w : {Wheels{50}, Wheels{-50}, Wheels{0, 50}, Wheels{0, -50}, Wheels{0, 0, 45}, Wheels{0, 0, -45}})
    m.add({drive(w, 800), wait(700)});
}

}  // namespace meka
