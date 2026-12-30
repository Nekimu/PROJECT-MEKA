// El rumbo: cuánto ha girado el robot, medido con el giroscopio del MPU-6050.
//
// Es un giro relativo, no una brújula: sirve para girar un ángulo y para avanzar recto. Deriva
// poco a poco, así que cada maniobra mide desde donde empezó.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>

namespace meka {

class Heading {
 public:
  float scale = 1;  // El MPU-6050 puede errar un 3 %: se ajusta con `girar 360`

  // `w`: grados/s en los tres ejes. `g`: aceleración, que dice dónde está arriba aunque el torso
  // se incline. `still`: nada se mueve por orden nuestra; solo entonces se aprende el error de cero.
  void update(const float (&w)[3], const float (&g)[3], float seconds, bool still) {
    const float up = std::sqrt(g[0] * g[0] + g[1] * g[1] + g[2] * g[2]);
    const float rate = (w[0] * g[0] + w[1] * g[1] + w[2] * g[2]) / up;
    if (!std::isfinite(rate) || up < 0.5f) return lost();
    if (still) learn(rate, seconds);
    else window_ = 0;
    const float now = rate - zero_;
    if (ready_ && seconds < 0.2f) deg_ += (now + last_) / 2 * seconds * scale;
    last_ = now;
  }
  void lost() { *this = Heading(scale); }

  // Grados, + en sentido contrario al reloj visto desde arriba. NAN hasta conocer el error de cero.
  float deg() const { return ready_ ? deg_ : NAN; }

  explicit Heading(float k = 1) : scale(k) {}

 private:
  // Un segundo entero sin vibrar: la media es el error de cero (de fábrica, hasta 20 grados/s).
  void learn(float rate, float seconds) {
    if (window_ <= 0) low_ = high_ = rate, sum_ = 0;
    low_ = std::min(low_, rate);
    high_ = std::max(high_, rate);
    sum_ += rate * seconds;
    window_ += seconds;
    if (high_ - low_ > 1.5f || std::fabs(rate) > 25) window_ = 0;  // Alguien lo está moviendo
    if (window_ < 1) return;
    zero_ = sum_ / window_;
    last_ = rate - zero_;
    ready_ = true;
    window_ = 0;
  }

  bool ready_ = false;
  float deg_ = 0, zero_ = 0, last_ = 0;
  float window_ = 0, low_ = 0, high_ = 0, sum_ = 0;
};

// Gira un ángulo y frena al llegar. Sin rumbo no gira; si no avanza (rueda trabada), lo deja.
class Turner {
 public:
  float gain = 2;           // Grados/s por cada grado que falta
  float slow = 20;          // Por debajo, un N20 puede no arrancar
  float close = 1.5f;       // Grados de margen
  uint32_t stuck_ms = 1200;

  // Devuelve los grados/s que pedir a las ruedas; 0 = terminado.
  float update(float deg, float speed, float heading, uint32_t ms) {
    if (!std::isfinite(heading)) return stop();
    if (!turning_) turning_ = true, from_ = heading, best_ = std::fabs(deg), idle_ = 0;
    const float left = deg - (heading - from_);
    if (std::fabs(left) <= close) return stop();
    if (std::fabs(left) < best_ - 1) best_ = std::fabs(left), idle_ = 0;
    else idle_ += ms;
    if (idle_ >= stuck_ms) return stop();
    const float least = slow + idle_ * 0.03f;  // Si no se mueve, empuja un poco más
    const float want = std::min(speed, std::max(least, std::fabs(left) * gain));
    return left > 0 ? want : -want;
  }
  bool turning() const { return turning_; }
  float stop() {
    turning_ = false;
    return 0;
  }

 private:
  bool turning_ = false;
  float from_ = 0, best_ = 0;
  uint32_t idle_ = 0;
};

}  // namespace meka
