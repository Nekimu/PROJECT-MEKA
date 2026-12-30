// Avanzar recto: tres motores nunca empujan igual, y el rumbo dice cuánto se está torciendo.
#pragma once
#include <algorithm>
#include <cmath>

#include "shape.h"

namespace meka {

class Straight {
 public:
  float gain = 2;   // Grados/s por cada grado torcido
  float most = 15;  // Corrige sin que se note como un giro

  Wheels keep(Wheels want, float heading) {
    const bool travel = (want.ahead != 0 || want.side != 0) && want.spin == 0 && !want.motor;
    if (!travel || !std::isfinite(heading)) {
      on_ = false;
      return want;
    }
    if (!on_) on_ = true, hold_ = heading;
    want.spin = std::clamp((hold_ - heading) * gain, -most, most);
    return want;
  }

 private:
  bool on_ = false;
  float hold_ = 0;
};

}  // namespace meka
