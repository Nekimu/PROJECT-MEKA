// Dibuja todas las caras con el mismo código que usa la pantalla: `faces salida.ppm`.
#include <cstdio>
#include <vector>

#include "check.h"
#include "meka.h"

using namespace meka;

struct Canvas {
  std::vector<uint32_t> px = std::vector<uint32_t>(kScreenW * kScreenH);
  void set(int x, int y, uint32_t c) {
    if (x >= 0 && y >= 0 && x < kScreenW && y < kScreenH) px[y * kScreenW + x] = c;
  }
  void fillScreen(uint32_t c) { std::fill(px.begin(), px.end(), c); }
  void fillEllipse(int x, int y, int rx, int ry, uint32_t c) {
    for (int j = -ry; j <= ry; ++j)
      for (int i = -rx; i <= rx; ++i)
        if (i * i * ry * ry + j * j * rx * rx <= rx * rx * ry * ry) set(x + i, y + j, c);
  }
  void fillRoundRect(int x, int y, int w, int h, int r, uint32_t c) {
    for (int j = 0; j < h; ++j)
      for (int i = 0; i < w; ++i) {
        const int dx = std::max({r - i, i - (w - 1 - r), 0}), dy = std::max({r - j, j - (h - 1 - r), 0});
        if (dx * dx + dy * dy <= r * r) set(x + i, y + j, c);
      }
  }
  void fillTriangle(int x0, int y0, int x1, int y1, int x2, int y2, uint32_t c) {
    auto side = [](int ax, int ay, int bx, int by, int x, int y) { return (bx - ax) * (y - ay) - (by - ay) * (x - ax); };
    for (int y = std::min({y0, y1, y2}); y <= std::max({y0, y1, y2}); ++y)
      for (int x = std::min({x0, x1, x2}); x <= std::max({x0, x1, x2}); ++x) {
        const int a = side(x0, y0, x1, y1, x, y), b = side(x1, y1, x2, y2, x, y), d = side(x2, y2, x0, y0, x, y);
        if ((a >= 0 && b >= 0 && d >= 0) || (a <= 0 && b <= 0 && d <= 0)) set(x, y, c);
      }
  }
};

int main(int argc, char** argv) {
  const int count = static_cast<int>(Look::Count) + 1, cols = 4, rows = (count + cols - 1) / cols, gap = 8;
  const int w = cols * (kScreenW + gap) + gap, h = rows * (kScreenH + gap) + gap;
  std::vector<uint32_t> sheet(w * h, 0x30303A);
  for (int i = 0; i < count; ++i) {
    const bool talking = i == count - 1;  // La última: hablando
    Face face;
    face.show(talking ? Look::Idle : static_cast<Look>(i));
    for (int k = 0; k < 30; ++k) face.update(33, talking ? 0.8f : 0);
    Canvas c;
    draw_face(c, face.pose(), face.look(), 1400);
    int lit = 0;
    for (uint32_t p : c.px) lit += p != 0;
    CHECK(lit > 500 && lit < kScreenW * kScreenH / 2);
    for (int y = 0; y < kScreenH; ++y)
      for (int x = 0; x < kScreenW; ++x)
        sheet[(gap + i / cols * (kScreenH + gap) + y) * w + gap + i % cols * (kScreenW + gap) + x] = c.px[y * kScreenW + x];
  }
  if (argc > 1) {
    std::FILE* f = std::fopen(argv[1], "wb");
    CHECK(f != nullptr);
    if (f) {
      std::fprintf(f, "P6\n%d %d\n255\n", w, h);
      for (uint32_t p : sheet) for (int s : {16, 8, 0}) std::fputc(p >> s & 255, f);
      std::fclose(f);
    }
  }
  return report();
}
