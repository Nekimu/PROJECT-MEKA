// Cara de MEKA Mecha: dos trazos de luz, como las luces de día de un coche. Sin boca: al hablar o
// escuchar sale una fila de barras de bronce. La incluye face.h, que define FacePose.
//
// Aquí los campos de FacePose se leen así, en píxeles de la pantalla:
//   eye_w largo del trazo · eye_h grueso · lid_in cuánto baja la punta de la nariz (- la de fuera)
//   cheek cuánto sube el centro (- baja) · mouth_open alto de las barras · mouth_w ancho de la línea
#pragma once

namespace meka {

constexpr uint32_t kBronze = 0xC8965A;

inline FacePose pose_of(Look look) {
  FacePose p;
  p.eye_w = 86;
  p.eye_h = 15;
  p.mouth_w = p.mouth_curve = 0;
  switch (look) {
    case Look::Happy: p.cheek = 18; break;
    case Look::Working: p.eye_w = 72; p.eye_h = 10; p.lid_in = 9; p.mouth_w = 72; break;
    case Look::Thinking: p.eye_w = 64; p.eye_h = 11; p.look_x = 20; p.look_y = -14; p.mouth_w = 72; break;
    case Look::Sleeping: p.open = 0.05f; p.eye_w = 74; p.cheek = -9; p.look_y = 10; break;
    case Look::Eating: p.eye_w = 78; p.cheek = 6; p.mouth_w = 110; break;
    case Look::Error: p.eye_w = 78; p.lid_in = 13; break;
    case Look::Celebrate: p.eye_w = 90; p.eye_h = 18; p.cheek = 26; p.mouth_open = 14; break;
    case Look::Sad: p.eye_w = 74; p.eye_h = 11; p.lid_in = -20; p.look_y = 6; break;
    case Look::Listening: p.eye_w = 80; p.eye_h = 26; p.mouth_open = 10; break;
    case Look::Offline: p.eye_w = 44; p.eye_h = 7; break;
    default: break;
  }
  const uint32_t c = color_of(look);
  p.r = c >> 16 & 255;
  p.g = c >> 8 & 255;
  p.b = c & 255;
  return p;
}

inline uint32_t shade(uint32_t c, float k) {
  FacePose p;
  p.r = c >> 16 & 255;
  p.g = c >> 8 & 255;
  p.b = c & 255;
  return mix(p, k);
}

// Un trazo con las puntas redondas. `bend` sube el centro; `slant` baja la punta que mira a la nariz.
template <class Canvas>
void draw_stroke(Canvas& g, int cx, int cy, int side, const FacePose& p, uint32_t ink) {
  const int r = std::max(2, static_cast<int>(std::lround(p.eye_h * p.open / 2)));  // Cerrado: una línea
  const int half = std::max(1, static_cast<int>(p.eye_w / 2) - r);
  if (std::fabs(p.cheek) < 1 && std::fabs(p.lid_in) < 1) {
    g.fillRoundRect(cx - half - r, cy - r, 2 * (half + r) + 1, 2 * r + 1, r, ink);
    return;
  }
  for (int x = -half; x <= half; ++x) {  // De uno en uno: el borde queda liso
    const float t = static_cast<float>(x) / half;
    const float y = p.cheek * (t * t - 0.5f) - side * t * p.lid_in / 2;
    g.fillEllipse(cx + x, cy + static_cast<int>(std::lround(y)), r, r, ink);
  }
}

template <class Canvas>
void draw_face(Canvas& g, const FacePose& p, Look look, uint32_t clock) {
  const int mid = kScreenW / 2;
  const float s = clock / 1000.0f;
  float k = 1, sweep = 0;
  if (look == Look::Sleeping) k = 0.7f + 0.3f * std::sin(s * 1.6f);  // Respira
  if (look == Look::Working) sweep = 12 * std::sin(s * 1.9f);        // Recorre lo que lee
  g.fillScreen(0x000000);
  for (int side : {-1, 1})
    draw_stroke(g, mid + side * kFace.gap + static_cast<int>(p.look_x + sweep), kFace.eye_y + static_cast<int>(p.look_y),
                side, p, mix(p, k));

  const int y = kFace.mouth_y;
  if (p.mouth_open > 2) {  // Barras de sonido, más altas en el centro
    static const float shape[] = {0.35f, 0.6f, 0.85f, 1, 0.85f, 0.6f, 0.35f};
    for (int i = 0; i < 7; ++i) {
      const float beat = 0.62f + 0.38f * std::sin(s * 13 + i * 1.7f);
      const int h = std::max(5, static_cast<int>(p.mouth_open * shape[i] * beat));
      g.fillRoundRect(mid - 2 + (i - 3) * 11, y - h / 2, 5, h, 2, kBronze);
    }
  } else if (p.mouth_w > 8) {  // Línea de avance: un tramo encendido que va y viene
    const int w = static_cast<int>(p.mouth_w), lit = w / 3;
    const int x = static_cast<int>((w - lit) * (0.5f + 0.5f * std::sin(s * 2.4f)));
    g.fillRoundRect(mid - w / 2, y - 1, w, 3, 1, shade(kBronze, 0.3f));
    g.fillRoundRect(mid - w / 2 + x, y - 1, lit, 3, 1, kBronze);
  }
}

}  // namespace meka
