// Los gestos de MEKA Bot.
#pragma once
#include "../emotion.h"
#include "../motion.h"

namespace meka {

// El gesto de cada emoción. Solo «celebrate» mueve las ruedas, y girando sobre sí mismo.
inline void gesture(Motion& m, Look look) {
  switch (look) {
    case Look::Happy:
      m.play({move(ArmRight, -20, 260), move(ArmRight, 5, 260), move(ArmRight, -20, 260), move(ArmRight, 28, 200)});
      break;
    case Look::Celebrate:
      m.play({move(ArmRight, -40, 280), move(ArmLeft, 40, 280), move(Tilt, -10, 120), drive({0.45f, -0.45f}, 350),
              wait(200), drive({-0.45f, 0.45f}, 350), move(Tilt, 0, 120), move(ArmRight, 28, 200),
              move(ArmLeft, -28, 200)});
      break;
    case Look::Working:
      m.play({move(Tilt, 8, 60), wait(300), move(Pan, -8, 40), move(Pan, 8, 40), move(Pan, 0, 40), move(Tilt, 0, 60)});
      break;
    case Look::Thinking: m.play({move(Pan, 14, 60), move(Tilt, -8, 50)}); break;
    case Look::Error:
      m.play({move(Pan, -14, 160), move(Pan, 14, 160), move(Pan, -14, 160), move(Pan, 0, 160)});
      break;
    case Look::Sad: m.play({move(Tilt, 12, 30)}); break;
    case Look::Sleeping: m.play({move(Pan, 0, 40), move(Tilt, 15, 20)}); break;
    case Look::Eating: m.play({move(Tilt, 6, 80), move(Tilt, 0, 80), move(Tilt, 6, 80), move(Tilt, 0, 80)}); break;
    default: m.rest();
  }
}

// Al arrancar: body.cpp ya centró los servos de uno en uno.
inline void start(Motion&) {}

// La prueba completa: cada servo, uno detrás de otro.
inline void self_test(Motion& m) {
  m.rest();
  for (int i = 0; i < JointCount; ++i) {
    const Joint j = static_cast<Joint>(i);
    m.add({move(j, kJoints[j].rest + (kJoints[j].rest > 0 ? -12 : 12), 60), wait(400), move(j, kJoints[j].rest, 60), wait(400)});
  }
}

}  // namespace meka
