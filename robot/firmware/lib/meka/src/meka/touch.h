// La estrella táctil: en el ESP32-S3 la lectura SUBE al tocar. Sigue la deriva por humedad.
#pragma once
#include <cstdint>

namespace meka {

class TouchPad {
 public:
  explicit TouchPad(float on = 1.20f, float off = 1.10f, uint32_t debounce_ms = 40)
      : on_(on), off_(off), debounce_(debounce_ms) {}

  // true una vez por toque.
  bool update(uint32_t raw, uint32_t now_ms) {
    if (raw == 0) return false;
    if (base_ == 0) base_ = raw;
    const float ratio = raw / base_;
    const bool touching = down_ ? ratio > off_ : ratio > on_;
    if (touching != candidate_) {
      candidate_ = touching;
      since_ = now_ms;
    }
    if (!touching) base_ += (raw - base_) * 0.01f;
    // Un dedo (o una gota) que no se va en 15 s pasa a ser lo normal: si no, dejaría de responder
    if (down_ && now_ms - pressed_ > 15000) {
      base_ = raw;
      down_ = candidate_ = false;
      return false;
    }
    if (candidate_ == down_ || now_ms - since_ < debounce_) return false;
    down_ = candidate_;
    if (down_) pressed_ = now_ms;
    return down_;
  }

  bool down() const { return down_; }

 private:
  float on_, off_;
  uint32_t debounce_;
  float base_ = 0;
  bool down_ = false, candidate_ = false;
  uint32_t since_ = 0, pressed_ = 0;
};

}  // namespace meka
