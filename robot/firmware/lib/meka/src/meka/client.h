// Cliente HTTP/1.1 mínimo de MEKA Core sobre cualquier conexión (WiFi o socket del PC).
//
// No se usa HTTPClient de Arduino porque su espera máxima es de 65 s y un modelo local puede
// tardar minutos; y así estas mismas líneas se prueban contra el núcleo real en los tests.
#pragma once
#include <cstdlib>
#include <functional>
#include <memory>
#include <string>
#include <vector>

#include "audio.h"
#include "events.h"

namespace meka {

struct Stream {
  virtual ~Stream() = default;
  virtual bool write(const uint8_t* data, size_t n) = 0;
  // >0 bytes leídos; 0 = cerrado; -1 = tiempo agotado o cancelado.
  virtual int read(uint8_t* data, size_t n) = 0;
};

struct Endpoint {
  std::string host = "127.0.0.1";
  uint16_t port = 8765;
  std::string token;  // El REMOTO (data/api_token_remote): nunca ve lo privado
};

class Client {
 public:
  using Connect = std::function<std::unique_ptr<Stream>(const Endpoint&)>;
  using Sink = std::function<bool(const int16_t*, size_t)>;  // false = deja de sonar

  Client(Endpoint endpoint, Connect connect) : endpoint_(std::move(endpoint)), connect_(std::move(connect)) {}

  int status() const { return status_; }  // Del último intento; 0 = sin respuesta

  // Nota de voz → frases con su audio. false = no hubo respuesta válida.
  bool ask(const int16_t* pcm, size_t samples, std::vector<Reply>& out) {
    const std::string mark = "----meka-robot-7f3a";
    auto field = [&](const char* name, const char* value) {
      return "--" + mark + "\r\nContent-Disposition: form-data; name=\"" + name + "\"\r\n\r\n" + value + "\r\n";
    };
    const std::string head = field("session", "remote:robot") + field("user", "me") + field("speak_all", "true") +
                             field("remote", "true") + "--" + mark +
                             "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"voz.wav\"\r\n"
                             "Content-Type: audio/wav\r\n\r\n";
    const std::string tail = "\r\n--" + mark + "--\r\n";
    const auto wav = wav_header(samples);
    const size_t length = head.size() + wav.size() + samples * 2 + tail.size();
    auto s = open("POST", "/v1/voice", "multipart/form-data; boundary=" + mark, length);
    if (!s || !send(*s, head) || !s->write(wav.data(), wav.size())) return false;
    const auto* bytes = reinterpret_cast<const uint8_t*>(pcm);  // ESP32 y PC son little-endian
    for (size_t at = 0, total = samples * 2; at < total;) {
      const size_t n = std::min<size_t>(4096, total - at);
      if (!s->write(bytes + at, n)) return false;
      at += n;
    }
    std::string body;
    return send(*s, tail) && text_reply(*s, body) && parse_replies(body, out);
  }

  // Texto → id del audio con la voz del personaje (vacío si falla).
  std::string speech(const std::string& text) {
    const std::string body = speech_body(text);
    auto s = open("POST", "/v1/speech", "application/json", body.size());
    std::string answer;
    return s && send(*s, body) && text_reply(*s, answer) ? parse_audio_id(answer) : "";
  }

  // Descarga el audio (solo se puede una vez) y lo entrega según llega.
  bool play(const std::string& id, const Sink& sink) {
    if (id.empty() || id.find_first_not_of("0123456789abcdef") != std::string::npos) return false;
    auto s = open("GET", "/v1/audio/" + id + "?format=wav", "", 0);
    if (!s || !read_head(*s) || status_ != 200) return false;
    WavStream wav;
    bool more = true;
    const bool complete = read_body(*s, [&](const uint8_t* p, size_t n) {
      return wav.feed(p, n, [&](const int16_t* pcm, size_t count) { more = more && sink(pcm, count); }) && more;
    });
    return !wav.failed() && (complete || !more);
  }

 private:
  static bool send(Stream& s, const std::string& text) {
    return s.write(reinterpret_cast<const uint8_t*>(text.data()), text.size());
  }

  std::unique_ptr<Stream> open(const char* method, const std::string& path, const std::string& type, size_t length) {
    status_ = 0;
    auto s = connect_(endpoint_);
    if (!s) return nullptr;
    std::string head = std::string(method) + " " + path + " HTTP/1.1\r\nHost: " + endpoint_.host + ":" +
                       std::to_string(endpoint_.port) + "\r\nAuthorization: Bearer " + endpoint_.token +
                       "\r\nConnection: close\r\n";
    if (!type.empty()) head += "Content-Type: " + type + "\r\nContent-Length: " + std::to_string(length) + "\r\n";
    return send(*s, head + "\r\n") ? std::move(s) : nullptr;
  }

  bool read_head(Stream& s) {
    std::string head;
    uint8_t c;
    while (head.size() < 4096) {
      if (s.read(&c, 1) != 1) return false;
      head += static_cast<char>(c);
      if (head.size() >= 4 && !head.compare(head.size() - 4, 4, "\r\n\r\n")) break;
    }
    if (head.compare(0, 7, "HTTP/1.") || head.size() < 12 || head.size() >= 4096) return false;
    status_ = std::atoi(head.c_str() + 9);
    left_ = -1;
    for (size_t at = head.find("\r\n") + 2; at < head.size();) {
      const size_t end = head.find("\r\n", at), colon = head.find(':', at);
      if (end == at) break;
      std::string name = head.substr(at, std::min(colon, end) - at);
      for (char& ch : name) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
      if (name == "content-length") left_ = std::atol(head.c_str() + colon + 1);
      if (name == "transfer-encoding") return false;  // El núcleo no lo usa en estas rutas
      at = end + 2;
    }
    return true;
  }

  // true si llegó entero. `sink` devuelve false para cortar.
  template <class F>
  bool read_body(Stream& s, F&& sink) {
    uint8_t buf[1024];
    while (left_ != 0) {
      const size_t want = left_ < 0 ? sizeof buf : std::min<size_t>(sizeof buf, left_);
      const int n = s.read(buf, want);
      if (n < 0) return false;
      if (n == 0) return left_ < 0;  // Sin Content-Length, el cierre es el final
      if (left_ > 0) left_ -= n;
      if (!sink(buf, static_cast<size_t>(n))) return false;
    }
    return true;
  }

  bool text_reply(Stream& s, std::string& body) {
    return read_head(s) && status_ == 200 && read_body(s, [&](const uint8_t* p, size_t n) {
             body.append(reinterpret_cast<const char*>(p), n);
             return body.size() <= 64 * 1024;
           });
  }

  Endpoint endpoint_;
  Connect connect_;
  int status_ = 0;
  long left_ = -1;
};

}  // namespace meka
