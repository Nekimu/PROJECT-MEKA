// ¿Está de pie sobre la mesa? Con el acelerómetro del MPU-6050.
#pragma once
#include <cmath>
#include <cstdint>

namespace meka {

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

}  // namespace meka
