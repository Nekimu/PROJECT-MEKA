// Pruebas de la lógica común a los dos robots en el PC (ver CMakeLists.txt).
#include <limits>

#include "check.h"
#include "meka.h"

using namespace meka;

static Event ev(const char* json) { return parse_event(json, std::strlen(json)); }

// Lo propio de cada cuerpo: bot.cpp o mecha.cpp
void body_tests();

static void joints_and_motion() {
  const Joint first = static_cast<Joint>(0);
  ServoTrim trim;
  CHECK(pulse_us(first, 0, trim) == 1500);
  CHECK(pulse_us(first, 500, trim) == pulse_us(first, kJoints[0].max, trim));  // Nunca pasa del tope
  trim.us_per_deg = -10;
  CHECK(pulse_us(first, 10, trim) == 1400);

  // En cualquier gesto: dentro de los topes, y nunca dos cosas moviéndose a la vez
  for (int look = 0; look < static_cast<int>(Look::Count); ++look) {
    Motion m;
    gesture(m, static_cast<Look>(look));
    uint32_t elapsed = 0;
    while (m.busy() && elapsed < 20000) {
      float before[JointCount];
      for (int j = 0; j < JointCount; ++j) before[j] = m.angle(static_cast<Joint>(j));
      m.update(20);
      elapsed += 20;
      int moving = m.wheels().stopped() ? 0 : 1;
      for (int j = 0; j < JointCount; ++j) {
        const float a = m.angle(static_cast<Joint>(j));
        CHECK(a >= kJoints[j].min - 0.01f && a <= kJoints[j].max + 0.01f);
        moving += std::fabs(a - before[j]) > 1e-4f;
      }
      CHECK(moving <= 1);
    }
    CHECK(!m.busy());
    m.rest();
    while (m.busy()) m.update(20);
    for (int j = 0; j < JointCount; ++j) CHECK(std::fabs(m.angle(static_cast<Joint>(j)) - kJoints[j].rest) < 0.01f);
  }
  Motion m;
  gesture(m, Look::Celebrate);
  m.halt();
  m.update(20);
  CHECK(!m.busy() && m.wheels().stopped());
}

static void tilt() {
  Upright u;
  uint32_t t = 1000;
  auto hold = [&](float x, float y, float z, int ms) {
    bool ok = false;
    for (int i = 0; i < ms; i += 20) ok = u.update(x, y, z, t += 20);
    return ok;
  };
  CHECK(!hold(0, 0, 1, 500));  // Recién posado: todavía no se fía
  CHECK(hold(0, 0, 1, 600));
  CHECK(hold(0.17f, 0, 0.98f, 100));     // 10°: una mesa inclinada
  CHECK(!hold(0.64f, 0, 0.77f, 20));     // 40°
  CHECK(!hold(0, 0, 1, 500));
  CHECK(hold(0, 0, 1, 600));
  CHECK(!hold(0, 0, -1, 2000));          // Boca abajo
  CHECK(!hold(0, 0, 0, 2000));           // Caída libre, o un sensor que solo da ceros
  CHECK(!hold(0, 0, 2, 20));             // Un tirón
  CHECK(!hold(std::numeric_limits<float>::quiet_NaN(), 0, 1, 2000));
  CHECK(hold(0, 0, 1, 1000));
  u.lost();
  CHECK(!hold(0, 0, 1, 20));
}

static void touch() {
  TouchPad pad;
  uint32_t t = 0;
  int taps = 0;
  auto hold = [&](uint32_t raw, int ms) { for (int i = 0; i < ms; i += 10) taps += pad.update(raw, t += 10); };
  hold(30000, 500);
  CHECK(taps == 0);
  hold(45000, 20);  // Un chispazo
  hold(30000, 100);
  CHECK(taps == 0);
  hold(45000, 800);
  CHECK(taps == 1);  // Mantener el dedo cuenta una vez
  hold(30000, 200);
  hold(45000, 200);
  CHECK(taps == 2);
  hold(30000, 200);
  for (int i = 0; i < 3000; ++i) taps += pad.update(30000 + i * 5, t += 10);  // Humedad: sube 50 %
  CHECK(taps == 2);
  hold(90000, 16000);  // Una gota que no se va
  hold(90000, 1000);
  const int before = taps;
  hold(130000, 200);
  CHECK(taps == before + 1);
}

static void test_mode() {
  TestMode m;
  uint32_t t = 9000;
  auto hold = [&](bool boot, bool touch, int ms) {
    TestMode::Act last = TestMode::None;
    for (int i = 0; i < ms; i += 10) {
      const auto a = m.update(boot, touch, t += 10);
      if (a != TestMode::None) last = a;
    }
    return last;
  };
  CHECK(hold(false, true, 3000) == TestMode::None && hold(false, false, 200) == TestMode::None);  // Hablarle no entra
  CHECK(hold(false, true, 6100) == TestMode::Open && m.active());
  CHECK(hold(false, true, 5000) == TestMode::None);
  CHECK(hold(false, false, 200) == TestMode::None && m.active());  // Soltar no sale ni lanza nada
  CHECK(hold(false, true, 2500) == TestMode::None);                // Con la mano encima no se mueve
  CHECK(hold(false, false, 200) == TestMode::Run && m.active());
  hold(false, true, 300);
  CHECK(hold(false, false, 200) == TestMode::Close && !m.active());
  hold(true, false, 200);
  CHECK(hold(false, false, 200) == TestMode::Open);
  hold(true, false, 200);
  CHECK(hold(false, false, 200) == TestMode::Close);
}

static std::string wav_with_list(const std::vector<int16_t>& pcm) {
  const auto h = wav_header(pcm.size());
  std::string s(h.begin(), h.begin() + 36);
  s += std::string("LIST\x05\0\0\0hola!\0", 14);  // Bloque impar con relleno, como los de FFmpeg
  s.append(h.begin() + 36, h.end());
  s.append(reinterpret_cast<const char*>(pcm.data()), pcm.size() * 2);
  return s;
}

static void audio() {
  std::vector<int16_t> pcm;
  for (int i = 0; i < 1000; ++i) pcm.push_back(static_cast<int16_t>(i * 37 - 18000));
  const std::string file = wav_with_list(pcm);
  for (size_t piece : {1u, 3u, 7u, 512u, 100000u}) {  // La red parte los datos por cualquier sitio
    WavStream wav;
    std::vector<int16_t> got;
    for (size_t at = 0; at < file.size(); at += piece)
      wav.feed(reinterpret_cast<const uint8_t*>(file.data()) + at, std::min(piece, file.size() - at),
               [&](const int16_t* p, size_t n) { got.insert(got.end(), p, p + n); });
    CHECK(!wav.failed() && got == pcm);
  }
  auto none = [](const int16_t*, size_t) {};
  WavStream html;
  CHECK(!html.feed(reinterpret_cast<const uint8_t*>("<html>no soy audio</html>"), 25, none));
  std::string stereo = file;
  stereo[22] = 2;
  WavStream two;
  CHECK(!two.feed(reinterpret_cast<const uint8_t*>(stereo.data()), stereo.size(), none));

  CHECK(mic_sample(INT32_MAX) == 32767 && mic_sample(INT32_MIN) == -32768 && mic_sample(1 << 14) == 1);
  std::vector<int16_t> offset(160, 5000);
  CHECK(rms(offset.data(), offset.size()) < 1);  // Continua sin voz = silencio

  auto run = [](std::initializer_list<std::pair<float, int>> parts, int& ms) {
    Endpointer e;
    ms = 0;
    for (auto [level, len] : parts)
      for (int i = 0; i < len; i += 20) {
        ms += 20;
        const auto r = e.update(level, 20);
        if (r != Endpointer::Recording) return r;
      }
    return Endpointer::Recording;
  };
  int ms;
  CHECK(run({{40, 600}, {900, 1500}, {40, 3000}}, ms) == Endpointer::Finished && ms < 3200);
  CHECK(run({{40, 600}, {900, 500}, {40, 500}, {900, 500}, {40, 400}}, ms) == Endpointer::Recording);  // Pausa
  CHECK(run({{40, 9000}}, ms) == Endpointer::Nothing && ms <= 5000);
  CHECK(run({{40, 600}, {3000, 60}, {40, 9000}}, ms) == Endpointer::Nothing);  // Un golpe en la mesa
  CHECK(run({{300, 600}, {2500, 1000}, {300, 3000}}, ms) == Endpointer::Finished);  // Con ventilador
  CHECK(run({{900, 1500}, {40, 3000}}, ms) == Endpointer::Finished);  // Habla desde el primer instante
  CHECK(run({{40, 600}, {900, 60000}}, ms) == Endpointer::Finished && ms <= 12000);
}

static void events() {
  CHECK(ev("{\"type\":\"emotion\",\"data\":{\"emotion\":\"sad\"}}").look == Look::Sad);
  CHECK(ev("{\"type\":\"emotion\",\"data\":{\"emotion\":\"nueva\"}}").look == Look::Idle);
  // La red no puede fingir las caras del propio robot; la consola sí las enseña
  CHECK(ev("{\"type\":\"emotion\",\"data\":{\"emotion\":\"offline\"}}").look == Look::Idle);
  for (int i = 0; i < static_cast<int>(Look::Count); ++i)
    CHECK(look_from(name_of(static_cast<Look>(i)), Look::Idle, Look::Offline) == static_cast<Look>(i));
  CHECK(ev("{\"type\":\"reminder.due\",\"data\":{\"id\":1,\"text\":\"La luz\"}}").text == "La luz");
  CHECK(ev("{\"type\":\"reminder.due\",\"data\":{\"text\":\"x\",\"private\":true}}").type == Event::None);
  CHECK(ev("{\"type\":\"agent.working\"}").type == Event::Working);
  for (const char* bad : {"", "{", "[]", "null", "{\"type\":5}", "{\"type\":\"futuro\",\"data\":7}"})
    CHECK(ev(bad).type == Event::None);
  std::vector<Reply> r;
  CHECK(parse_replies("{\"replies\":[{\"text\":\"Hola\",\"audio\":\"ab\"},{\"text\":\"x\",\"audio\":null}]}", r));
  CHECK(r.size() == 2 && r[0].audio == "ab" && r[1].audio.empty());
  CHECK(!parse_replies("{\"detail\":\"no\"}", r));
  CHECK(speech_body("Di \"hola\"\n") == "{\"text\":\"Di \\\"hola\\\"\\n\"}");
}

static std::vector<Command> drain(Brain& b) {
  std::vector<Command> all;
  for (Command c = b.next(); c.type != Command::None; c = b.next()) all.push_back(c);
  return all;
}
static bool has(const std::vector<Command>& all, Command::Type t) {
  for (auto& c : all) if (c.type == t) return true;
  return false;
}

static void brain() {
  Brain b;
  uint32_t t = 1000;
  CHECK(b.look() == Look::Offline);
  b.on_touch(t);
  CHECK(!has(drain(b), Command::Listen));  // Sin núcleo no graba para nada
  b.on_link(true, t);
  drain(b);
  b.on_touch(t);
  b.on_touch(t);  // Doble toque
  auto first = drain(b);
  int listens = 0;
  for (auto& c : first) listens += c.type == Command::Listen;
  CHECK(listens == 1);
  b.on_voice(Voice::Listening, t);
  CHECK(b.look() == Look::Listening && !b.may_gesture() && !b.may_drive());

  // Un aviso que llega mientras hablas espera su turno
  b.on_event(ev("{\"type\":\"reminder.due\",\"data\":{\"text\":\"Paga la luz\"}}"), t);
  b.tick(t);
  CHECK(!has(drain(b), Command::Say));
  b.on_voice(Voice::Thinking, t);
  b.on_voice(Voice::Speaking, t);
  b.on_touch(t);
  CHECK(has(drain(b), Command::Hush));
  b.on_voice(Voice::Idle, t);
  b.tick(t);
  auto said = drain(b);
  CHECK(has(said, Command::Say));
  b.tick(t);
  CHECK(!has(drain(b), Command::Say));  // Una sola vez
  b.on_voice(Voice::Speaking, t);
  b.on_voice(Voice::Idle, t);

  // Un aviso viejo (sin WiFi durante un rato) ya no se dice
  b.on_link(false, t);
  b.on_event(ev("{\"type\":\"nudge\",\"data\":{\"text\":\"Tienes 2 tareas\"}}"), t);
  t += 5 * 60 * 1000;
  b.on_link(true, t);
  b.tick(t);
  CHECK(!has(drain(b), Command::Say));

  // La emoción caduca, el sueño llega y un toque despierta
  b.on_event(ev("{\"type\":\"agent.done\"}"), t);
  CHECK(b.look() == Look::Celebrate);
  t += 8000;
  b.tick(t);
  CHECK(b.look() == Look::Idle);
  t += 11 * 60 * 1000;
  b.tick(t);
  CHECK(b.look() == Look::Sleeping);
  b.on_touch(t);
  CHECK(b.look() == Look::Idle);
  b.on_voice(Voice::Failed, t);
  CHECK(b.look() == Look::Error && b.voice() == Voice::Idle);

  b.on_event(ev("{\"type\":\"agent.confirm\",\"data\":{\"id\":\"a\",\"action\":\"x\",\"timeout\":60}}"), t);
  CHECK(b.asking_permission() && !b.may_drive());
  b.on_event(ev("{\"type\":\"agent.confirmed\",\"data\":{\"id\":\"a\",\"approved\":true,\"by\":\"pet\"}}"), t);
  CHECK(!b.asking_permission());
  b.on_event(ev("{\"type\":\"focus.started\",\"data\":{}}"), t);
  CHECK(!b.may_gesture() && !b.may_drive());

  // millis() da la vuelta a los 49 días
  Brain w;
  uint32_t near = 0xFFFFFF00u;
  w.on_link(true, near);
  w.tick(near + 4000);
  CHECK(w.look() == Look::Idle);
}

static void face() {
  Face f;
  bool closed = false, opened = false;
  for (int i = 0; i < 1000; ++i) {
    f.update(33, 0);
    closed |= f.pose().open < 0.4f;
    opened |= f.pose().open > 0.95f;
  }
  CHECK(closed && opened);  // Parpadea
  f.update(200, 0.8f);
  CHECK(f.pose().mouth_open > 30);  // Habla
  f.show(Look::Sleeping);
  for (int i = 0; i < 60; ++i) f.update(33, 0);
  CHECK(f.pose().open < 0.1f);
}

int main() {
  joints_and_motion();
  body_tests();
  tilt();
  touch();
  test_mode();
  audio();
  events();
  brain();
  face();
  return report();
}
