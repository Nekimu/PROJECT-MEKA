// El cuerpo de MEKA (Bot o Mecha). Escucha, habla y se mueve; pensar, recordar y la voz son de
// MEKA Core, en el PC. Montaje, conexión y pruebas: robot/README.md
#include "hw.h"

using namespace meka;

static Brain brain;
static Motion motion;
static bool manual = false;  // La consola tiene el control (hasta reiniciar o `cara auto`)
static uint32_t parade_at = 0;  // Orden `caras`: cuándo empezó el desfile (0 = no hay)
static TestMode tests;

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
      if (brain.may_gesture() && !manual && !tests.active()) gesture(motion, c.look);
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
    float spin;
    if (sscanf(line.c_str(), "servo %d %d", &joint, &deg) == 2 && joint >= 0 && joint < JointCount) {
      manual = true;
      if (body::ready(static_cast<Joint>(joint)) == Go::No) Serial.println("Ahora no me puedo mover: mira `sensores`");
      motion.play({move(static_cast<Joint>(joint), deg, 60)});
    } else if (sscanf(line.c_str(), "girar %f", &spin) == 1 && std::fabs(spin) <= 720) {
      manual = true;
      if (!std::isfinite(senses::heading())) Serial.println("Sin rumbo: déjalo quieto un segundo y mira `sensores`");
      motion.play({turn(spin)});
    } else if (line == "ruedas") {
      manual = true;
      motion.play({body::test_drive()});
    } else if (line == "sensores") {
      char text[256];
      body::report(text, sizeof text);
      Serial.print(text);
    } else if (line == "prueba") {
      manual = true;
      self_test(motion);
    } else if (line == "tono") {
      voice::test_tone();
    } else if (line == "eco") {
      voice::test_echo();
    } else if (line == "cara auto") {
      manual = false;
      parade_at = 0;
    } else if (line == "caras") {
      parade_at = millis() | 1;
    } else if (line.startsWith("cara ")) {
      manual = true;
      parade_at = 0;
      screen::show(look_from(line.c_str() + 5, Look::Idle, Look::Offline));
    } else if (line == "estado") {
      Serial.printf("wifi=%s  núcleo=%s  cara=%s  memoria=%lu KB  psram=%lu KB\n", net::wifi().c_str(), net::online() ? "conectado" : "sin conexión",
                    name_of(brain.look()), static_cast<unsigned long>(ESP.getFreeHeap() / 1024),
                    static_cast<unsigned long>(ESP.getFreePsram() / 1024));
    } else if (line.length() && !body::console(line.c_str())) {
      Serial.println("servo N GRADOS | girar GRADOS | ruedas | sensores | prueba | tono | eco | caras | cara NOMBRE | cara auto | estado");
    }
    line = "";
  }
}

static void test_mode(uint32_t now) {
  static uint32_t drawn = 0;
  switch (tests.update(digitalRead(pin::kButton) == LOW, body::touching(), now)) {
    case TestMode::Close: screen::page(""); [[fallthrough]];
    case TestMode::Open: motion.rest(); break;
    case TestMode::Run: self_test(motion); break;
    case TestMode::None: break;
  }
  if (!tests.active() || now - drawn < 200) return;
  drawn = now;
  char text[256];
  const int n = body::report(text, sizeof text);
  if (n >= 0 && n < static_cast<int>(sizeof text))
    snprintf(text + n, sizeof text - n, "%s", motion.busy() ? "moviendo..." : "2 s y suelta: probar");
  screen::page(text);
}

// Las 11 caras, dos segundos cada una. Al acabar, la cara vuelve a seguir la conversación.
static void parade(uint32_t now) {
  static int shown = -1;
  // La orden llega después de leer `now`: puede ir un instante por delante
  const int i = parade_at ? std::max<int32_t>(0, now - parade_at) / 2000 : -1;
  if (i == shown) return;
  shown = i;
  if (i < 0) return;
  const bool over = i >= static_cast<int>(Look::Count);
  const Look look = over ? Look::Idle : static_cast<Look>(i);
  if (over) {
    parade_at = 0;
    manual = false;
  } else {
    Serial.printf("cara %s\n", name_of(look));
  }
  screen::show(look);
}

static uint32_t light_color(uint32_t now) {
  if (body::battery_low()) return now / 300 % 2 ? 0x400000 : 0;  // Rojo: carga la batería
  if (brain.asking_permission()) return now / 500 % 2 ? 0x402800 : 0;  // Ámbar: mira la isla
  const uint32_t c = color_of(brain.look());
  // A un cuarto de brillo y respirando: un WS2812 a tope deslumbra
  const float k = 0.12f + 0.10f * std::sin(now / 900.0f);
  auto part = [&](int shift) { return static_cast<uint32_t>((c >> shift & 255) * k) << shift; };
  return part(16) | part(8) | part(0);
}

void setup() {
  Serial.begin(115200);
  pinMode(pin::kButton, INPUT_PULLUP);
  body::begin();
  if (!screen::begin()) log_e("La pantalla no arranca");
  if (!voice::begin()) log_e("El audio no arranca");
  net::begin();
}

void loop() {
  static uint32_t before = millis();
  static bool started = false;
  const uint32_t now = millis();

  brain.on_link(net::online(), now);
  if (body::touched() && !tests.active()) brain.on_touch(now);
  Voice v;
  while (voice::poll(v)) brain.on_voice(v, now);
  Event e;
  while (net::poll(e)) brain.on_event(e, now);
  brain.tick(now);
  if (!started && body::awake()) {
    started = true;
    start(motion);
  }
  for (Command c = brain.next(); c.type != Command::None; c = brain.next()) run(c);
  console();
  test_mode(now);

  if (!brain.may_gesture() && !tests.active()) motion.halt();
  motion.heading(senses::heading());
  switch (body::ready(motion.moving())) {
    case Go::Now: motion.update(now - before); break;
    case Go::Wait: motion.hold(); break;
    case Go::No:
      motion.halt();
      motion.hold();
  }
  before = now;
  body::apply(motion, manual || tests.active() || brain.may_drive());

  parade(now);
  if (!manual && !parade_at) screen::show(brain.look());
  body::light(light_color(now));
  delay(10);
}
