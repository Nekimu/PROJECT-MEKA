// La última palabra sobre las ruedas. Se ejecuta en el ESP32 cada 2 ms, sin esperar al WiFi.
//
// Los sensores de borde están solo delante: marcha atrás el robot va a ciegas, así que nunca
// retrocede. Cualquier duda (sensor suelto, sin lectura, orden vieja) es «parado».
#pragma once
#include <cmath>
#include <cstdint>

#include "motion.h"

namespace meka {

struct Surroundings {
  bool edge_left = true, edge_right = true;  // true = no ve la mesa (o el cable está suelto)
  int distance_mm = -1;                      // -1 = sin lectura
  uint32_t command_age_ms = UINT32_MAX;      // Desde la última orden de movimiento
  bool upright = false;                      // false = inclinado, zarandeado o sin lectura
};

// Decide si el robot está de pie sobre la mesa, con la aceleración en g. El eje Z
// del sensor mira hacia arriba. Al volver a la mesa espera un poco antes de fiarse.
class Upright {
 public:
  float min_cos = 0.90f;  // 26° de inclinación
  uint32_t settle_ms = 800;

  bool update(float x, float y, float z, uint32_t now) {
    const float g = std::sqrt(x * x + y * y + z * z);
    const bool good = std::isfinite(g) && g > 0.6f && g < 1.5f && z / g >= min_cos;
    if (!good) {
      steady_ = false;
      return false;
    }
    if (!steady_) {
      steady_ = true;
      since_ = now;
    }
    return now - since_ >= settle_ms;
  }
  void lost() { steady_ = false; }

 private:
  bool steady_ = false;
  uint32_t since_ = 0;
};

struct WheelLimits {
  bool enabled = false;
  float max_speed = 0.5f;
  int stop_mm = 150;
  uint32_t max_age_ms = 150;
};

inline Wheels safe_wheels(Wheels want, const Surroundings& s, const WheelLimits& lim) {
  if (!lim.enabled || want.stopped()) return {};
  if (!std::isfinite(want.left) || !std::isfinite(want.right)) return {};
  if (s.edge_left || s.edge_right || !s.upright) return {};
  if (s.command_age_ms > lim.max_age_ms) return {};
  const float advance = want.left + want.right;
  if (advance < -0.01f) return {};
  if (advance > 0.01f && (s.distance_mm < 0 || s.distance_mm < lim.stop_mm)) return {};
  return {std::clamp(want.left, -lim.max_speed, lim.max_speed), std::clamp(want.right, -lim.max_speed, lim.max_speed)};
}

}  // namespace meka
