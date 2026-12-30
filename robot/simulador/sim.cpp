// La primera prueba en la mesa, en el navegador: la misma cara, el mismo cerebro y los mismos
// filtros que lleva el ESP32 (lib/meka), con un micrófono, una red y unos sensores de mentira.
//
// Repite el bucle de src/main.cpp y las esperas de src/voice.cpp. Se compila con compilar.py.
#include <cstdio>
#include <vector>

#include "config.h"

using namespace meka;

#define API extern "C" __attribute__((visibility("default")))

namespace {

struct Canvas {
  uint8_t px[kScreenW * kScreenH * 4];
  void set(int x, int y, uint32_t c) {
    if (x < 0 || y < 0 || x >= kScreenW || y >= kScreenH) return;
    uint8_t* p = px + (y * kScreenW + x) * 4;
    p[0] = c >> 16, p[1] = c >> 8, p[2] = c, p[3] = 255;
  }
  void fillScreen(uint32_t c) { fillRoundRect(0, 0, kScreenW, kScreenH, 0, c); }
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
} canvas;

// Lo que decide la página. El orden es el de `IN` en pagina.html.
enum Input { Online, Touch, MicLevel, MicOn, TofOn, ImuOn, Distance, TiltDeg, ThinkMs, WifiOn, InputCount };
float in[InputCount] = {0, 0, 40, 1, 1, 1, 600, 0, 2500, 0};

char text[2048];     // Ida y vuelta con la página
std::string lines;   // Lo que saldría por el cable USB («usb|») y por el WiFi («red|»)
std::string answer = "¡Hola! Te escucho perfectamente.";

uint32_t now = 0;
Brain brain;
Face face;
TouchPad pad;
Upright judge;
TestMode tests;
bool standing = false, manual = false;
uint32_t parade_at = 0;

void log(const std::string& line) {
  if (lines.size() < 16000) lines += line + "\n";
}

// La tarea de voz: graba, espera a MEKA Core y habla.
struct VoiceTask {
  enum Phase { Quiet, Recording, Asking, Fetching, Playing, Tone, Fading } phase = Quiet;
  Endpointer end;
  uint32_t since = 0, length = 0;
  bool stop = false, hush = false, failed = false, echo = false;
  float loud = 0, heard = 0;
  std::string speech;

  void go(Phase p, uint32_t ms = 0) { phase = p, since = now, length = ms; }
  void tell(Voice v) { brain.on_voice(v, now); }

  bool listen(bool repeat = false) {
    if (phase != Quiet) return false;
    echo = repeat;
    heard = 0;
    end = {};
    stop = hush = failed = false;
    go(Recording);
    tell(Voice::Listening);
    return true;
  }
  bool say(const std::string& what) {
    if (phase != Quiet) return false;
    hush = failed = false;
    speech = what;
    log("red|POST /v1/speech: pide la voz de «" + what + "»");
    go(Fetching, 700);
    return true;
  }
  void tone() {
    if (phase == Quiet) hush = failed = false, go(Tone, 1000);
  }
  void play(const std::string& what) {
    speech = what;
    tell(Voice::Speaking);
    log("red|GET /v1/audio: suena «" + what + "»");
    go(Playing, 300 + 65 * what.size());
  }
  void fade() {
    loud = 0;
    go(Fading, 160);
  }
  void fail() {
    failed = true;
    log("red|MEKA Core no contesta");
    fade();
  }

  void tick() {  // Cada 20 ms
    const uint32_t t = now - since;
    const bool over = t >= length;
    switch (phase) {
      case Quiet: break;
      case Recording: {
        const float level = in[MicOn] ? in[MicLevel] : 0;
        heard = std::max(heard, level);
        const auto r = end.update(level, 20);
        if (r == Endpointer::Recording && !stop) return;
        char line[96];
        if (echo) {
          std::snprintf(line, sizeof line, "usb|micro: nivel máximo %.0f (una voz pasa de 120)", heard);
          log(line);
          if (r == Endpointer::Nothing) log("usb|No te oí: revisa SCK, WS y SD, y que L/R vaya a GND");
        }
        if (r == Endpointer::Nothing) return fade();
        if (echo) {
          tell(Voice::Speaking);
          return go(Playing, t);
        }
        std::snprintf(line, sizeof line, "red|POST /v1/voice: envía %.1f s de voz (%u KB)", t / 1000.0, static_cast<unsigned>(t * 32 / 1024));
        log(line);
        tell(Voice::Thinking);
        go(Asking, in[Online] ? static_cast<uint32_t>(in[ThinkMs]) : 800);
        break;
      }
      case Asking:
        if (!over) return;
        if (in[Online]) play(answer);
        else fail();
        break;
      case Fetching:
        if (!over) return;
        if (in[Online]) play(speech);
        else fail();
        break;
      case Playing:  // Sílabas: el volumen sube y baja unas cinco veces por segundo
        loud = std::fabs(std::sin(t * 0.0157f)) * (0.55f + 0.35f * std::sin(t * 0.0041f));
        if (over || hush) fade();
        break;
      case Tone:
        loud = 0.94f;
        if (over || hush) fade();
        break;
      case Fading:
        if (!over) return;
        go(Quiet);
        tell(failed ? Voice::Failed : Voice::Idle);
    }
  }
} voice;

void run(const Command& c) {
  switch (c.type) {
    case Command::Listen:
      if (!voice.listen()) brain.on_voice(Voice::Failed, now);
      break;
    case Command::Say:
      if (!voice.say(c.text)) brain.on_voice(Voice::Failed, now);
      break;
    case Command::EndListen: voice.stop = true; break;
    case Command::Hush: voice.hush = true; break;
    default: break;  // Los gestos: sin batería, el cuerpo no se mueve
  }
}

int distance() { return in[TofOn] ? static_cast<int>(in[Distance]) : -1; }

void loop10() {
  now += 10;
  static bool was_online = false;
  const bool online = in[Online] != 0;
  if (online && !was_online) log("usb|Conectado a MEKA Core");
  was_online = online;
  if (now % 20 == 0) {
    const float a = in[TiltDeg] * kDegToRad;
    if (!in[ImuOn]) judge.lost();
    standing = in[ImuOn] && judge.update(std::sin(a), 0, std::cos(a), now);
    voice.tick();
  }
  brain.on_link(online, now);
  if (pad.update(in[Touch] ? 46000 : 30000, now) && !tests.active()) brain.on_touch(now);
  brain.tick(now);
  for (Command c = brain.next(); c.type != Command::None; c = brain.next()) run(c);
  tests.update(false, pad.down(), now);

  const int i = parade_at ? (now - parade_at) / 2000 : -1;
  if (i >= static_cast<int>(Look::Count)) parade_at = 0, manual = false;
  const Look look = parade_at ? static_cast<Look>(i) : manual ? face.look() : brain.look();
  if (face.look() != look) {
    face.show(look);
    if (parade_at) log(std::string("usb|cara ") + name_of(look));
  }
  if (now % 50 == 0) face.update(50, voice.loud);
}

int put(const std::string& s) {
  return std::snprintf(text, sizeof text, "%s", s.c_str());
}

}  // namespace

API uint8_t* pixels() { return canvas.px; }
API char* buffer() { return text; }
API void set(int key, float value) {
  if (key >= 0 && key < InputCount) in[key] = value;
}

// Avanza `ms` y dibuja. Diez minutos de golpe tardan unas centésimas.
API void advance(uint32_t ms) {
  for (uint32_t t = 0; t < ms; t += 10) loop10();
  draw_face(canvas, face.pose(), face.look(), face.clock());
}

API int look() { return static_cast<int>(face.look()); }
API int brain_voice() { return static_cast<int>(brain.voice()); }
API float loudness() { return voice.loud; }
API int page_open() { return tests.active(); }
API int is_manual() { return manual || parade_at; }
API int look_name(int i) { return put(name_of(static_cast<Look>(i))); }
API uint32_t look_color(int i) { return color_of(static_cast<Look>(i)); }

// Un evento de MEKA Core tal como llega por el WebSocket, en `buffer`.
API int event(int length) {
  if (!in[Online]) return 0;
  const Event e = parse_event(text, length);
  brain.on_event(e, now);
  return e.type != Event::None;
}
API void reply(int length) { answer.assign(text, length); }

API void face_named() {
  manual = true;
  parade_at = 0;
  face.show(look_from(text, Look::Idle, Look::Offline));
}
API void face_auto() { manual = false, parade_at = 0; }
API void face_parade() { parade_at = now; }
API void tone() { voice.tone(); }
API void echo() { voice.listen(true); }

// Las mismas líneas que body::report() con la placa sola: sin batería y sin la base.
API int report() {
  return std::snprintf(text, sizeof text,
                       "bateria=0.00 V NO\nbase=NO CONTESTA\nbordes=??????\ndistancia=%d mm\nabajo=-1 mm\nde pie=%s\nrumbo=%s\ntactil=%d\nruedas=%s\n",
                       distance(), standing ? "si" : "no", standing ? "0" : "nan", in[Touch] ? 46000 : 30000, cfg::kWheels.enabled ? "si" : "no");
}
API int status() {
  return std::snprintf(text, sizeof text, "wifi=%s  núcleo=%s  cara=%s  memoria=212 KB  psram=7790 KB\n",
                       in[WifiOn] ? "192.168.1.73 (-58 dBm)" : "sin conexión", in[Online] ? "conectado" : "sin conexión", name_of(brain.look()));
}
API int drain() {
  const size_t cut = lines.size() < sizeof text ? lines.size() : lines.rfind('\n', sizeof text - 2) + 1;
  const int n = put(lines.substr(0, cut));
  lines.erase(0, cut);
  return n;
}
