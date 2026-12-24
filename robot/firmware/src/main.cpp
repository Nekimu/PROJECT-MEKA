// MEKA Bot: el cuerpo de MEKA. Escucha, habla y se mueve; pensar, recordar y la voz son de MEKA
// Core, en el PC. Montaje, conexión y pruebas: robot/README.md
#include "hw.h"

using namespace meka;

static Brain brain;
static Motion motion;
static bool manual = false;  // La consola tiene el control (hasta reiniciar)

static void run(const Command& c) {
  switch (c.type) {
    case Command::Listen:
      if (!voice::listen()) brain.on_voice(Voice::Failed, millis());
      break;
    case Command::Say:
      if (!voice::say(c.text)) brain.on_voice(Voice::Failed, millis());
      break;
    case Command::EndListen: voice::end_listen(); break;
    case Command::Hush: voice::hush(); break;
    case Command::Gesture:
      if (brain.may_gesture()) gesture(motion, c.look);
      break;
    case Command::None: break;
  }
}

// Consola (115200): para montar y calibrar sin depender del WiFi.
static void console() {
  static String line;
  while (Serial.available()) {
    const char ch = Serial.read();
    if (ch != '\n' && ch != '\r') {
      if (line.length() < 64) line += ch;
      continue;
    }
    int joint, deg;
    if (sscanf(line.c_str(), "servo %d %d", &joint, &deg) == 2 && joint >= 0 && joint < JointCount) {
      manual = true;
      motion.play({move(static_cast<Joint>(joint), deg, 60)});
    } else if (line == "ruedas") {
      manual = true;
      motion.play({drive(0.35f, 0.35f, 600)});
    } else if (line == "sensores") {
      const auto s = body::surroundings();
      Serial.printf("borde izq=%d der=%d  distancia=%d mm  de pie=%s  estrella=%lu  ruedas=%s\n", s.edge_left,
                    s.edge_right, s.distance_mm, s.upright ? "sí" : "no", static_cast<unsigned long>(body::star_raw()), cfg::kWheels.enabled ? "sí" : "no");
    } else if (line == "tono") {
      voice::test_tone();
    } else if (line.startsWith("cara ")) {
      manual = true;
      screen::show(look_from(line.c_str() + 5));
    } else if (line == "estado") {
      Serial.printf("núcleo=%s  cara=%s  memoria=%lu KB  psram=%lu KB\n", net::online() ? "conectado" : "sin conexión",
                    name_of(brain.look()), static_cast<unsigned long>(ESP.getFreeHeap() / 1024),
                    static_cast<unsigned long>(ESP.getFreePsram() / 1024));
    } else if (line.length()) {
      Serial.println("servo N GRADOS | ruedas | sensores | tono | cara NOMBRE | estado");
    }
    line = "";
  }
}

static uint32_t chest_color(uint32_t now) {
  if (brain.asking_permission()) return now / 500 % 2 ? 0x402800 : 0;  // Ámbar: mira la isla
  const uint32_t c = color_of(brain.look());
  // A un cuarto de brillo y respirando: un WS2812 a tope deslumbra
  const float k = 0.12f + 0.10f * std::sin(now / 900.0f);
  auto part = [&](int shift) { return static_cast<uint32_t>((c >> shift & 255) * k) << shift; };
  return part(16) | part(8) | part(0);
}

void setup() {
  Serial.begin(115200);
  body::begin();
  if (!screen::begin()) log_e("La pantalla no arranca");
  if (!voice::begin()) log_e("El audio no arranca");
  net::begin();
}

void loop() {
  static uint32_t before = millis();
  const uint32_t now = millis();

  brain.on_link(net::online(), now);
  if (body::star_touched()) brain.on_touch(now);
  Voice v;
  while (voice::poll(v)) brain.on_voice(v, now);
  Event e;
  while (net::poll(e)) brain.on_event(e, now);
  brain.tick(now);
  for (Command c = brain.next(); c.type != Command::None; c = brain.next()) run(c);
  console();

  if (!brain.may_gesture()) motion.halt();
  motion.update(now - before);
  before = now;
  for (int j = 0; j < JointCount; ++j) body::servo(static_cast<Joint>(j), motion.angle(static_cast<Joint>(j)));
  body::wheels(motion.wheels(), manual || brain.may_drive());

  if (!manual) screen::show(brain.look());
  body::chest(chest_color(now));
  delay(10);
}
