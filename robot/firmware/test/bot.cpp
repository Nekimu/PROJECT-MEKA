// Lo propio de MEKA Bot: dos ruedas y dos sensores de borde delante.
#include <limits>

#include "check.h"
#include "meka.h"

using namespace meka;

static void safety() {
  const WheelLimits on{true, 0.5f, 150, 150};
  const Surroundings clear{false, false, 800, 10, true};
  const Wheels ahead{0.4f, 0.4f};
  CHECK(!safe_wheels(ahead, clear, on).stopped());
  CHECK(safe_wheels(ahead, clear, WheelLimits{}).stopped());      // Apagadas de fábrica
  CHECK(safe_wheels(ahead, Surroundings{}, on).stopped());        // Sin lecturas = parado
  CHECK(safe_wheels(ahead, {true, false, 800, 10, true}, on).stopped());
  CHECK(safe_wheels(ahead, {false, true, 800, 10, true}, on).stopped());
  CHECK(safe_wheels({0.4f, -0.4f}, {true, false, 800, 10, true}, on).stopped());  // Tampoco girar en el borde
  CHECK(safe_wheels(ahead, {false, false, 100, 10, true}, on).stopped());
  CHECK(safe_wheels(ahead, {false, false, -1, 10, true}, on).stopped());
  CHECK(!safe_wheels({0.4f, -0.4f}, {false, false, 100, 10, true}, on).stopped());  // Girar para apartarse, sí
  CHECK(safe_wheels(ahead, {false, false, 800, 500, true}, on).stopped());          // El programa se colgó
  CHECK(safe_wheels({-0.4f, -0.4f}, clear, on).stopped());
  CHECK(safe_wheels({std::numeric_limits<float>::quiet_NaN(), 1}, clear, on).stopped());
  CHECK(safe_wheels({1, 1}, clear, on).left == 0.5f);
  CHECK(safe_wheels(ahead, {false, false, 800, 10, false}, on).stopped());         // En la mano o volcado
  CHECK(safe_wheels({0.4f, -0.4f}, {false, false, 800, 10, false}, on).stopped());  // Ni girar
}

static void gestures() {
  for (int look = 0; look < static_cast<int>(Look::Count); ++look) {
    Motion m;
    gesture(m, static_cast<Look>(look));
    for (int ms = 0; m.busy() && ms < 20000; ms += 20) {
      m.update(20);
      CHECK(m.wheels().left + m.wheels().right >= 0);  // Nunca marcha atrás
    }
  }
}

void body_tests() {
  safety();
  gestures();
}
