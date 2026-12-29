// Audio: WAV de 16 kHz mono, conversión del micrófono y detección de cuándo dejaste de hablar.
#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstring>

namespace meka {

constexpr uint32_t kSampleRate = 16000;

inline void put_le(uint8_t* p, uint32_t v, int bytes) {
  for (int i = 0; i < bytes; ++i) p[i] = static_cast<uint8_t>(v >> (8 * i));
}
inline uint32_t get_le(const uint8_t* p, int bytes) {
  uint32_t v = 0;
  for (int i = 0; i < bytes; ++i) v |= static_cast<uint32_t>(p[i]) << (8 * i);
  return v;
}

inline std::array<uint8_t, 44> wav_header(uint32_t samples) {
  std::array<uint8_t, 44> h{};
  const uint32_t bytes = samples * 2;
  std::memcpy(&h[0], "RIFF", 4);
  put_le(&h[4], 36 + bytes, 4);
  std::memcpy(&h[8], "WAVEfmt ", 8);
  put_le(&h[16], 16, 4);
  put_le(&h[20], 1, 2);  // PCM
  put_le(&h[22], 1, 2);  // Mono
  put_le(&h[24], kSampleRate, 4);
  put_le(&h[28], kSampleRate * 2, 4);
  put_le(&h[32], 2, 2);
  put_le(&h[34], 16, 2);
  std::memcpy(&h[36], "data", 4);
  put_le(&h[40], bytes, 4);
  return h;
}

// INMP441: 24 bits útiles en la parte alta de 32. `shift` 14 deja una voz cercana a buen nivel.
inline int16_t mic_sample(int32_t raw, int shift = 14) {
  return static_cast<int16_t>(std::clamp<int32_t>(raw >> shift, -32768, 32767));
}

inline float rms(const int16_t* pcm, size_t n) {
  if (!n) return 0;
  float mean = 0, sum = 0;
  for (size_t i = 0; i < n; ++i) mean += pcm[i];
  mean /= n;  // El INMP441 tiene un desvío de continua que no es voz
  for (size_t i = 0; i < n; ++i) sum += (pcm[i] - mean) * (pcm[i] - mean);
  return std::sqrt(sum / n);
}

inline void apply_volume(int16_t* pcm, size_t n, float volume) {
  volume = std::clamp(volume, 0.0f, 1.0f);
  for (size_t i = 0; i < n; ++i) pcm[i] = static_cast<int16_t>(pcm[i] * volume);
}

// Decide cuándo terminar de grabar. Se le da el nivel de cada bloque.
class Endpointer {
 public:
  enum Result { Recording, Finished, Nothing };
  uint32_t silence_ms = 900, give_up_ms = 5000, max_ms = 12000;
  float floor = 120, ratio = 3.0f;

  Result update(float level, uint32_t block_ms) {
    total_ += block_ms;
    if (total_ <= 200) {  // El primer instante mide el ruido de la habitación
      noise_ = std::min({level, noise_ == 0 ? level : noise_, kMaxNoise});
      return Recording;
    }
    const bool voice = level > std::max(floor, noise_ * ratio);
    if (voice) {
      voiced_ += block_ms;
      quiet_ = 0;
    } else {
      quiet_ += block_ms;
      noise_ = std::min(noise_ + (level - noise_) * 0.05f, kMaxNoise);
    }
    if (voiced_ < 150) return total_ >= give_up_ms ? Nothing : Recording;  // Un golpe no es voz
    return quiet_ >= silence_ms || total_ >= max_ms ? Finished : Recording;
  }

 private:
  // Si hablas nada más tocar la estrella, tu voz no debe pasar por ruido de fondo
  static constexpr float kMaxNoise = 250;
  uint32_t total_ = 0, voiced_ = 0, quiet_ = 0;
  float noise_ = 0;
};

// Lee un WAV a trozos según llega por la red y entrega solo las muestras. FFmpeg intercala un
// bloque LIST: por eso no vale con saltarse 44 bytes.
class WavStream {
 public:
  bool failed() const { return state_ == Failed; }
  bool in_data() const { return state_ == Data; }

  // Llama a `sink(const int16_t*, n)` con las muestras. false = no es un WAV que sepamos tocar.
  template <class Sink>
  bool feed(const uint8_t* p, size_t n, Sink&& sink) {
    while (n && state_ != Failed && state_ != Done) {
      if (state_ == Data) {
        size_t take = std::min<size_t>(n, left_);
        n -= take;
        left_ -= take;
        while (take) {
          int16_t out[128];
          size_t count = 0;
          while (take && count < 128) {
            if (half_) {
              out[count++] = static_cast<int16_t>(low_ | (*p << 8));
              half_ = false;
            } else {
              low_ = *p;
              half_ = true;
            }
            ++p;
            --take;
          }
          if (count) sink(static_cast<const int16_t*>(out), count);
        }
        if (!left_) state_ = Done;
      } else if (state_ == Skip) {
        const size_t take = std::min<size_t>(n, left_);
        p += take;
        n -= take;
        left_ -= take;
        if (!left_) expect(Chunk, 8);
      } else {
        const size_t take = std::min<size_t>(n, need_ - have_);
        std::memcpy(buf_ + have_, p, take);
        have_ += take;
        p += take;
        n -= take;
        if (have_ == need_) header();
      }
    }
    return state_ != Failed;
  }

 private:
  enum State { Riff, Chunk, Format, Skip, Data, Done, Failed };

  void expect(State s, size_t need) {
    state_ = s;
    need_ = need;
    have_ = 0;
  }
  void skip(uint32_t bytes) {
    left_ = bytes;
    if (left_) state_ = Skip;
    else expect(Chunk, 8);
  }
  void header() {
    if (state_ == Riff) {
      if (std::memcmp(buf_, "RIFF", 4) || std::memcmp(buf_ + 8, "WAVE", 4)) state_ = Failed;
      else expect(Chunk, 8);
    } else if (state_ == Chunk) {
      const uint32_t size = get_le(buf_ + 4, 4);
      if (!std::memcmp(buf_, "fmt ", 4)) {
        extra_ = size >= 16 ? size - 16 + (size & 1) : 0;
        if (size < 16) state_ = Failed;
        else expect(Format, 16);
      } else if (!std::memcmp(buf_, "data", 4)) {
        left_ = size;
        state_ = !format_ok_ ? Failed : size ? Data : Done;
      } else if (size > 1u << 20) {
        state_ = Failed;
      } else {
        skip(size + (size & 1));
      }
    } else if (state_ == Format) {
      format_ok_ = get_le(buf_, 2) == 1 && get_le(buf_ + 2, 2) == 1 && get_le(buf_ + 4, 4) == kSampleRate &&
                   get_le(buf_ + 14, 2) == 16;
      if (format_ok_) skip(extra_);
      else state_ = Failed;
    }
  }

  State state_ = Riff;
  uint8_t buf_[16];
  size_t need_ = 12, have_ = 0;
  uint32_t left_ = 0, extra_ = 0;
  bool format_ok_ = false, half_ = false;
  uint8_t low_ = 0;
};

}  // namespace meka
