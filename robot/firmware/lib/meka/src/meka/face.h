// La cara: una pose por emoción, transiciones suaves y parpadeo. `draw_face` vale para cualquier
// lienzo con fillScreen/fillRoundRect/fillEllipse/fillTriangle (LovyanGFX o el de los tests).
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

inline FacePose pose_of(Look look) {
  FacePose p;
  switch (look) {
    case Look::Happy: p.cheek = 0.75f; p.mouth_w = 72; p.mouth_curve = 26; break;
    case Look::Working: p.open = 0.7f; p.lid_in = 16; p.look_y = 10; p.mouth_w = 40; p.mouth_curve = 2; break;
    case Look::Thinking: p.open = 0.8f; p.look_x = 16; p.look_y = -14; p.mouth_w = 26; p.mouth_curve = 0; break;
    case Look::Sleeping: p.open = 0.05f; p.look_y = 16; p.mouth_w = 24; p.mouth_curve = 6; break;
    case Look::Eating: p.cheek = 0.4f; p.mouth_w = 40; p.mouth_open = 24; break;
    case Look::Error: p.open = 0.8f; p.lid_out = 22; p.eye_w = 52; p.mouth_w = 60; p.mouth_curve = -14; break;
    case Look::Celebrate: p.cheek = 0.85f; p.eye_w = 66; p.mouth_w = 84; p.mouth_curve = 30; p.mouth_open = 34; break;
    case Look::Sad: p.lid_out = 44; p.look_y = 8; p.mouth_w = 48; p.mouth_curve = -18; break;
    case Look::Listening: p.eye_w = 68; p.eye_h = 112; p.mouth_w = 22; p.mouth_curve = 5; break;
    case Look::Offline: p.open = 0.45f; p.mouth_w = 50; p.mouth_curve = 0; break;
    default: break;
  }
  const uint32_t c = color_of(look);
  p.r = c >> 16 & 255;
  p.g = c >> 8 & 255;
  p.b = c & 255;
  return p;
}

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

inline uint32_t mix(const FacePose& p, float k) {
  auto c = [k](float v) { return static_cast<uint32_t>(std::clamp(v * k, 0.0f, 255.0f)); };
  return c(p.r) << 16 | c(p.g) << 8 | c(p.b);
}

template <class Canvas>
void draw_face(Canvas& g, const FacePose& p, Look look, uint32_t clock) {
  const uint32_t black = 0x000000, ink = mix(p, 1), dim = mix(p, 0.35f);
  const auto S = [](float v) { return static_cast<int>(std::lround(v * kFace.size)); };
  const int mid = kScreenW / 2;
  g.fillScreen(black);
  const int cy = kFace.eye_y + static_cast<int>(p.look_y * kFace.size);
  const int w = S(p.eye_w), h = std::max(S(8), S(p.eye_h * p.open));
  for (int side : {-1, 1}) {
    const int cx = mid + side * kFace.gap + static_cast<int>(p.look_x * kFace.size);
    const int x0 = cx - w / 2, x1 = cx + w / 2, top = cy - h / 2;
    g.fillRoundRect(x0, top, w, h, std::min({w / 2, h / 2, S(30)}), ink);
    if (p.lid_in > 1 || p.lid_out > 1) {  // Párpado inclinado: enfado (dentro) o tristeza (fuera)
      const int left = top - 2 + S(side < 0 ? p.lid_out : p.lid_in);
      const int right = top - 2 + S(side < 0 ? p.lid_in : p.lid_out);
      g.fillTriangle(x0 - 2, top - 2, x1 + 2, top - 2, x0 - 2, left, black);
      g.fillTriangle(x1 + 2, top - 2, x1 + 2, right, x0 - 2, left, black);
    }
    if (p.cheek > 0.02f && h > S(16)) {  // Mejilla: tapa el ojo desde abajo y queda un arco «^»
      const int rise = std::lround(h * 0.78f * p.cheek);
      g.fillEllipse(cx, cy + h / 2 + S(34), w / 2 + S(14), rise + S(34), black);
    }
  }
  const int mx = mid + static_cast<int>(p.look_x / 2 * kFace.size), my = kFace.mouth_y;
  if (p.mouth_open > 3) {
    const int rx = S(p.mouth_w * 0.38f), ry = S(p.mouth_open / 2);
    g.fillEllipse(mx, my + S(4), std::max(S(10), rx), ry + S(4), ink);
    if (ry > S(5)) g.fillEllipse(mx, my + S(4), std::max(S(5), rx - S(5)), ry - 1, dim);
  } else {
    const int steps = 24, r = S(5);
    for (int i = 0; i <= steps; ++i) {
      const float t = 2.0f * i / steps - 1;
      g.fillEllipse(mx + S(t * p.mouth_w / 2), my + S(p.mouth_curve * (0.5f - t * t)), r, r, ink);
    }
  }
  if (look == Look::Thinking)
    for (int i = 0; i < 3; ++i)
      g.fillEllipse(mid + S(102 + i * 18), S(26), S(6), S(6), clock / 350 % 4 > static_cast<uint32_t>(i) ? ink : dim);
  if (look == Look::Sad)
    g.fillEllipse(mid + kFace.gap + S(14), kFace.eye_y + S(38 + clock / 30 % 50), S(6), S(9), 0xBFE0FF);
  if (look == Look::Sleeping)
    for (int i = 0; i < 3; ++i) {  // «Z z z» que suben
      const int s = S(8 + i * 5), x = mid + S(72 + i * 24), y = S(74 - i * 20 - static_cast<int>(clock / 120 % 8));
      g.fillRoundRect(x, y, s, 3, 1, ink);
      g.fillRoundRect(x, y + s, s, 3, 1, ink);
      g.fillTriangle(x + s - 4, y + 1, x + s, y + 1, x, y + s + 1, ink);
      g.fillTriangle(x + s, y + 1, x + 4, y + s + 1, x, y + s + 1, ink);
    }
}

}  // namespace meka
