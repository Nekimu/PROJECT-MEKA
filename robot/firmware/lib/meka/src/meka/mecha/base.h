// La placa de la base: tres ruedas omnidireccionales y la última palabra sobre si se mueven.
//
// Se ejecuta cada 2 ms. Cualquier duda es «parado»: un borde (o un cable suelto, que se lee igual),
// una orden vieja, ruedas no autorizadas o, si va hacia delante, algo bajo cerca (o el sensor bajo
// sin lectura). Después hay que soltar la orden y pedirla otra vez.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>

#include "link.h"
#include "safety.h"

namespace meka {

struct Drive {
  float duty[3] = {};  // -1..1: derecha, trasera, izquierda
  bool power = false;  // Pin SLP de los controladores
  bool brake = false;  // Las dos entradas en alto: el motor frena
};

// Velocidad (mm/s) de cada rueda. Están a -30, 90 y 210 grados; el frente mira a -90.
inline void wheel_speeds(const Wheels& w, float (&out)[3]) {
  constexpr float kSin[3] = {-0.5f, 1, -0.5f}, kCos[3] = {0.8660254f, 0, -0.8660254f};
  for (int i = 0; i < 3; ++i) out[i] = -w.side * kSin[i] - w.ahead * kCos[i] + w.spin * kDegToRad * kWheelRadiusMm;
}

class Base {
 public:
  float full_mm_s = 99.5f;  // A pleno PWM: 50 rpm con rueda de 38 mm. Con carga va algo más lento
  float max_mm_s = 100;
  float accel = 400;            // mm/s²: 0,04 g
  uint32_t max_age_ms = 200;    // Sin órdenes nuevas, parar
  uint32_t clear_ms = 500;      // Tiempo sin bordes antes de fiarse
  uint32_t brake_ms = 300;
  int front_stop_mm = 100;      // Tazas y objetos bajos. A 100 mm/s frena de sobra
  float test_duty = 0.4f;
  uint32_t test_ms = 600;

  Drive update(const Order& order, uint32_t age_ms, uint8_t edges, int front_mm, uint32_t now) {
    const float dt = std::min<uint32_t>(now - before_, 20) / 1000.0f;
    before_ = now;
    edges &= kAllEdges;
    if (edges != edges_) edges_at_ = now;
    edges_ = edges;
    const bool steady = now - edges_at_ >= clear_ms;
    const bool fresh = age_ms <= max_age_ms;
    const Wheels& w = order.wheels;
    if (fresh && w.stopped()) armed_ = true;

    if (w.motor) return test(w.motor, fresh && armed_ && steady && edges == kAllEdges, now);
    testing_ = false;

    const bool finite = std::isfinite(w.ahead) && std::isfinite(w.side) && std::isfinite(w.spin);
    const bool blocked = w.ahead > 0 && front_mm < front_stop_mm;  // -1, sin lectura, también
    if (!fresh || edges || !order.enabled || !finite || blocked) {
      if (!w.stopped()) armed_ = false;
      return halt(now);
    }
    float want[3] = {};
    if (armed_ && steady) wheel_speeds(w, want);
    const float fastest = std::max({std::fabs(want[0]), std::fabs(want[1]), std::fabs(want[2]), 1e-3f});
    const float k = std::min(1.0f, max_mm_s / fastest);
    float gap = 1e-6f;
    for (int i = 0; i < 3; ++i) gap = std::max(gap, std::fabs(want[i] * k - speed_[i]));
    const float step = std::min(1.0f, accel * dt / gap);  // Las tres a la vez: no se tuerce al acelerar
    bool moving = false;
    for (int i = 0; i < 3; ++i) {
      speed_[i] += (want[i] * k - speed_[i]) * step;
      if (std::fabs(speed_[i]) < 0.5f && want[i] == 0) speed_[i] = 0;
      moving |= speed_[i] != 0;
    }
    if (!moving) return halt(now);
    Drive d;
    for (int i = 0; i < 3; ++i) d.duty[i] = std::clamp(speed_[i] / full_mm_s, -1.0f, 1.0f);
    d.power = true;
    moved_at_ = now;
    moved_ = true;
    return d;
  }

 private:
  Drive halt(uint32_t now) {
    std::fill(speed_, speed_ + 3, 0.0f);
    Drive d;
    moved_ = moved_ && now - moved_at_ < brake_ms;
    d.brake = d.power = moved_;
    return d;
  }

  Drive test(uint8_t motor, bool allowed, uint32_t now) {
    if (!allowed || motor > 3) {
      armed_ = false;
      return halt(now);
    }
    if (!testing_) test_at_ = now;
    testing_ = true;
    if (now - test_at_ >= test_ms) {
      armed_ = false;
      return halt(now);
    }
    Drive d;
    d.duty[motor - 1] = test_duty;
    d.power = true;
    moved_at_ = now;
    moved_ = true;
    return d;
  }

  float speed_[3] = {};
  uint8_t edges_ = kAllEdges;
  bool armed_ = false, moved_ = false, testing_ = false;
  uint32_t before_ = 0, edges_at_ = 0, moved_at_ = 0, test_at_ = 0;
};

}  // namespace meka
