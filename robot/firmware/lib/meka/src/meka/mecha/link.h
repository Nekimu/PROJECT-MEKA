// El cable entre las dos placas: tramas de 12 bytes con CRC a 115200 baudios.
//
// La principal pide; la base decide. La base arranca escribiendo texto por el mismo pin, y un
// motor puede meter ruido: lo que no cuadra se tira, y sin órdenes nuevas la base se para.
#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>

#include "shape.h"

namespace meka {

constexpr uint8_t kAllEdges = 0x3F;
constexpr uint8_t kLinkStart = 0xA5;
constexpr uint8_t kLinkVersion = 2;  // Súbela si cambia el formato: la otra placa dejará de hacer caso
using Frame = std::array<uint8_t, 12>;

struct Order {  // Principal → base
  Wheels wheels;
  bool enabled = false;
  uint8_t seq = 0;
};

struct Status {  // Base → principal
  uint8_t edges = kAllEdges;  // Bit 0 = delantero derecho, y en sentido contrario al reloj
  bool moving = false;
  uint8_t seq = 0;  // La última orden recibida
  int front_mm = -1;  // Sensor bajo de delante. -1 = sin lectura
};

inline uint16_t crc16(const uint8_t* data, size_t n) {  // CCITT
  uint16_t crc = 0xFFFF;
  while (n--) {
    crc ^= static_cast<uint16_t>(*data++) << 8;
    for (int i = 0; i < 8; ++i) crc = crc & 0x8000 ? crc << 1 ^ 0x1021 : crc << 1;
  }
  return crc;
}

inline Frame seal(char kind, const std::array<uint8_t, 8>& body) {
  Frame f{};
  f[0] = kLinkStart;
  f[1] = static_cast<uint8_t>(kind + kLinkVersion);
  std::copy(body.begin(), body.end(), f.begin() + 2);
  const uint16_t crc = crc16(f.data(), 10);
  f[10] = crc >> 8;
  f[11] = crc & 255;
  return f;
}

inline Frame encode(const Order& o) {
  std::array<uint8_t, 8> b{};
  auto put = [&b](int at, float v) {
    const int n = std::isfinite(v) ? std::clamp<int>(std::lround(std::clamp(v, -30000.0f, 30000.0f)), -30000, 30000) : 0;
    b[at] = static_cast<uint16_t>(n) >> 8;
    b[at + 1] = static_cast<uint16_t>(n) & 255;
  };
  put(0, o.wheels.ahead);
  put(2, o.wheels.side);
  put(4, o.wheels.spin);
  b[6] = static_cast<uint8_t>(o.wheels.motor << 1 | o.enabled);
  b[7] = o.seq;
  return seal('O', b);
}

inline Frame encode(const Status& s) {
  const uint16_t mm = static_cast<uint16_t>(std::clamp(s.front_mm, -1, 30000));
  return seal('S', {s.edges, s.moving, s.seq, static_cast<uint8_t>(mm >> 8), static_cast<uint8_t>(mm & 255), 0, 0, 0});
}

inline Order decode_order(const Frame& f) {
  auto get = [&f](int at) { return static_cast<float>(static_cast<int16_t>(f[at] << 8 | f[at + 1])); };
  Order o;
  o.wheels = {get(2), get(4), get(6), static_cast<uint8_t>(f[8] >> 1)};
  o.enabled = f[8] & 1;
  o.seq = f[9];
  return o;
}

inline Status decode_status(const Frame& f) {
  return {f[2], f[3] != 0, f[4], static_cast<int16_t>(f[5] << 8 | f[6])};
}

// Ventana deslizante: encuentra la trama aunque antes venga basura o falten bytes.
class LinkReader {
 public:
  explicit LinkReader(char kind) : kind_(static_cast<uint8_t>(kind + kLinkVersion)) {}

  bool feed(uint8_t byte) {
    std::copy(window_.begin() + 1, window_.end(), window_.begin());
    window_.back() = byte;
    if (window_[0] != kLinkStart || window_[1] != kind_) return false;
    if (crc16(window_.data(), 10) != (window_[10] << 8 | window_[11])) return false;
    frame_ = window_;
    window_ = {};
    return true;
  }
  const Frame& frame() const { return frame_; }

 private:
  uint8_t kind_;
  Frame window_{}, frame_{};
};

}  // namespace meka
