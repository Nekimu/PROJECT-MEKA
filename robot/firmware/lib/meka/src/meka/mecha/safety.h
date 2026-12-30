// Lo que la placa principal deja pedir a la base. Los bordes los vigila la propia base (base.h).
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>

#include "link.h"

namespace meka {

struct Sight {
  int distance_mm = -1;  // Sensor alto, hacia delante. -1 = sin lectura. El bajo lo mira la base
  bool upright = false;
  bool battery = false;
  bool base = false;  // La base contesta
  uint8_t edges = kAllEdges;
};

struct WheelLimits {
  bool enabled = false;
  float max_mm_s = 50;
  int stop_mm = 150;
};

constexpr float kWheelRadiusMm = 60;  // Del centro de la base a cada rueda
constexpr float kDegToRad = 3.14159265f / 180;

inline Wheels safe_travel(Wheels want, const Sight& s, const WheelLimits& lim) {
  if (!s.battery || !s.base || want.stopped()) return {};
  // Probar un motor suelto: solo con los seis sensores sin ver el suelo
  if (want.motor) return s.edges == kAllEdges && want.motor <= 3 ? Wheels{0, 0, 0, want.motor} : Wheels{};
  if (!lim.enabled || !s.upright || s.edges) return {};
  if (!std::isfinite(want.ahead) || !std::isfinite(want.side) || !std::isfinite(want.spin)) return {};
  if (want.ahead > 0 && (s.distance_mm < 0 || s.distance_mm < lim.stop_mm)) return {};
  const float fastest = std::hypot(want.ahead, want.side) + std::fabs(want.spin) * kDegToRad * kWheelRadiusMm;
  const float k = std::min(1.0f, lim.max_mm_s / fastest);
  return {want.ahead * k, want.side * k, want.spin * k, 0};
}

}  // namespace meka
