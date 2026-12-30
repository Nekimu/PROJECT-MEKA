// La cara: una pose por emoción, transiciones suaves y parpadeo. Cada cuerpo aporta las suyas
// (`pose_of`) y su forma de dibujarlas: `draw_face` vale para cualquier lienzo con fillScreen/
// fillRoundRect/fillEllipse/fillTriangle (LovyanGFX, el simulador o el de los tests).
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>

#include "emotion.h"
#include "shape.h"

namespace meka {

constexpr int kScreenW = kFace.w, kScreenH = kFace.h;

struct FacePose {
  float eye_w = 60, eye_h = 104;  // Píxeles antes de aplicar kFace.size
  float open = 1;                 // 1 abierto, 0 cerrado
  float lid_in = 0, lid_out = 0;  // Cuánto baja el párpado (px) hacia la nariz / hacia fuera
  float cheek = 0;                // 0..1: la mejilla sube y el ojo sonríe
  float look_x = 0, look_y = 0;
  float mouth_w = 56, mouth_curve = 16;  // Curva + sonrisa, - tristeza
  float mouth_open = 0;                  // Alto de la boca abierta (px)
  float r = 123, g = 232, b = 255;
};

constexpr int kPoseFields = sizeof(FacePose) / sizeof(float);
static_assert(sizeof(FacePose) == kPoseFields * sizeof(float), "FacePose solo lleva floats");

inline uint32_t mix(const FacePose& p, float k) {
  auto c = [k](float v) { return static_cast<uint32_t>(std::clamp(v * k, 0.0f, 255.0f)); };
  return c(p.r) << 16 | c(p.g) << 8 | c(p.b);
}

}  // namespace meka

#ifdef MEKA_MECHA
#include "mecha/face.h"
#else
#include "bot/face.h"
#endif

namespace meka {

inline void approach(FacePose& now, const FacePose& to, float k) {
  float* a = &now.eye_w;
  const float* b = &to.eye_w;
  for (int i = 0; i < kPoseFields; ++i) a[i] += (b[i] - a[i]) * k;
}

class Face {
 public:
  void show(Look look) {
    look_ = look;
    target_ = pose_of(look);
  }
  Look look() const { return look_; }

  // `voice` 0..1: volumen que suena (mueve la boca).
  void update(uint32_t ms, float voice) {
    clock_ += ms;
    FacePose to = target_;
    if (voice > 0.02f) to.mouth_open = std::max(to.mouth_open, 8 + 40 * std::min(voice, 1.0f));
    approach(pose_, to, std::min(1.0f, ms / 90.0f));
    if (next_blink_ <= ms) {
      blink_ = 160;
      next_blink_ = 2200 + (clock_ * 7919u) % 3300;  // Irregular, o parece una máquina
    } else {
      next_blink_ -= ms;
    }
    blink_ = blink_ > ms ? blink_ - ms : 0;
  }

  FacePose pose() const {
    FacePose p = pose_;
    if (look_ != Look::Sleeping) p.open *= std::fabs(blink_ - 80) < 80 ? std::fabs(blink_ - 80) / 80.0f : 1.0f;
    return p;
  }
  uint32_t clock() const { return clock_; }

 private:
  Look look_ = Look::Idle;
  FacePose pose_, target_;
  uint32_t clock_ = 0, next_blink_ = 1500;
  float blink_ = 0;
};

}  // namespace meka
