// Lo propio de MEKA Mecha: corte de los servos, batería, cable entre placas y base de tres ruedas.
#include <limits>
#include <vector>

#include "check.h"
#include "meka.h"
#include "meka/mecha/base.h"

using namespace meka;

static void servo_power() {
  ServoGate g;
  uint32_t t = 5000;
  CHECK(!g.power() && !g.pump() && g.signal(Tilt) && !g.signal(ArmRight));
  g.update(Tilt, true, t);
  CHECK(!g.power() && g.ready(Tilt, t));  // El de inclinación no pasa por el corte

  // Primero corriente, luego señal: el servo no se mueve hasta que el MOSFET está abierto
  int flips = 0;
  bool last = false;
  for (int i = 0; i < 29; ++i, t += 10) {
    g.update(ArmRight, true, t);
    CHECK(g.power() && !g.ready(ArmRight, t) && !g.signal(ArmRight));
    const bool level = g.pump();
    flips += level != last;
    last = level;
  }
  CHECK(flips == 29);  // Cambia en cada ciclo: es lo que mantiene la bomba
  t += 20;
  g.update(ArmRight, true, t);
  CHECK(g.ready(ArmRight, t) && g.signal(ArmRight) && !g.signal(ArmLeft) && !g.signal(Canopy));

  // Al acabar: primero se va la señal y luego la corriente
  for (int i = 0; i < 35; ++i) g.update(JointCount, true, t += 10);
  CHECK(!g.signal(ArmRight) && g.power());
  for (int i = 0; i < 80; ++i) g.update(JointCount, true, t += 10);
  CHECK(!g.power() && !g.pump() && !g.pump());

  // Sin permiso (batería floja), se corta en el acto
  for (int i = 0; i < 50; ++i) g.update(Canopy, true, t += 10);
  CHECK(g.signal(Canopy));
  g.update(Canopy, false, t += 10);
  CHECK(!g.power() && !g.signal(Canopy) && g.signal(Tilt) && !g.pump());
}

static void battery() {
  Battery b;
  uint32_t t = 100;
  auto hold = [&](float v, int ms) { for (int i = 0; i < ms; i += 10) b.update(v, t += 10); return b.ok(); };
  CHECK(!hold(4.95f, 500));  // Recién encendido todavía no se fía
  CHECK(hold(4.95f, 700));
  CHECK(hold(4.3f, 30));  // El tirón de un servo
  CHECK(hold(4.95f, 100));
  CHECK(!hold(4.55f, 200) && b.low());
  CHECK(!hold(4.65f, 3000));  // No va y viene en el límite
  CHECK(hold(4.8f, 1200));
  CHECK(!hold(0, 200) && !b.low());  // Solo USB: no hay batería que avisar
  CHECK(!hold(std::numeric_limits<float>::quiet_NaN(), 3000));
}

static std::vector<uint8_t> bytes(const Frame& f) { return {f.begin(), f.end()}; }

static void link() {
  Order o;
  o.wheels = {50, -30, 45, 0};
  o.enabled = true;
  o.seq = 200;
  LinkReader r('O');
  std::vector<uint8_t> wire = {'r', 's', 't', 0xA5, 0xA5, 'O'};  // El texto de arranque de la otra placa
  for (uint8_t b : bytes(encode(o))) wire.push_back(b);
  int got = 0;
  for (uint8_t b : wire) got += r.feed(b);
  CHECK(got == 1);
  const Order d = decode_order(r.frame());
  CHECK(d.wheels.ahead == 50 && d.wheels.side == -30 && d.wheels.spin == 45 && d.enabled && d.seq == 200);

  // Cualquier bit cambiado se descarta, y la siguiente trama buena entra
  for (int bit = 0; bit < 96; ++bit) {
    LinkReader one('O');
    auto bad = bytes(encode(o));
    bad[bit / 8] ^= 1 << (bit % 8);
    for (uint8_t b : bad) CHECK(!one.feed(b));
    int ok = 0;
    for (uint8_t b : bytes(encode(o))) ok += one.feed(b);
    CHECK(ok == 1);
  }
  LinkReader s('S');
  for (uint8_t b : bytes(encode(o))) CHECK(!s.feed(b));  // Un pedido no es un estado
  got = 0;
  for (uint8_t b : bytes(encode(Status{0x21, true, 7, 345}))) got += s.feed(b);
  const Status st = decode_status(s.frame());
  CHECK(got == 1 && st.edges == 0x21 && st.moving && st.seq == 7 && st.front_mm == 345);
  CHECK(decode_status(encode(Status{})).front_mm == -1 && decode_status(encode(Status{0, false, 0, 8190})).front_mm == 8190);
  o.wheels = {std::numeric_limits<float>::quiet_NaN(), 1e9f, 0, 3};
  const Order odd = decode_order(encode(o));
  CHECK(odd.wheels.ahead == 0 && odd.wheels.side == 30000 && odd.wheels.motor == 3);
}

static void travel() {
  const WheelLimits on{true, 50, 150};
  const Sight clear{800, true, true, true, 0};
  const Wheels ahead{50};
  CHECK(safe_travel(ahead, clear, on).ahead == 50);
  CHECK(safe_travel(ahead, clear, WheelLimits{}).stopped());  // Apagadas de fábrica
  CHECK(safe_travel(ahead, Sight{}, on).stopped());
  auto with = [&](auto change) { Sight s = clear; change(s); return s; };
  CHECK(safe_travel(ahead, with([](Sight& s) { s.distance_mm = 100; }), on).stopped());
  CHECK(safe_travel(ahead, with([](Sight& s) { s.distance_mm = -1; }), on).stopped());
  CHECK(!safe_travel({0, 0, 45}, with([](Sight& s) { s.distance_mm = 100; }), on).stopped());  // Girar para apartarse
  CHECK(safe_travel(ahead, with([](Sight& s) { s.upright = false; }), on).stopped());
  CHECK(safe_travel(ahead, with([](Sight& s) { s.battery = false; }), on).stopped());
  CHECK(safe_travel(ahead, with([](Sight& s) { s.base = false; }), on).stopped());
  CHECK(safe_travel(ahead, with([](Sight& s) { s.edges = 4; }), on).stopped());
  CHECK(safe_travel({std::numeric_limits<float>::quiet_NaN()}, clear, on).stopped());
  const Wheels fast = safe_travel({300, 400, 0}, clear, on);
  CHECK(std::fabs(std::hypot(fast.ahead, fast.side) - 50) < 0.1f && std::fabs(fast.side / fast.ahead - 4 / 3.0f) < 0.01f);
  // Probar motores: solo en el aire, aunque las ruedas estén sin autorizar
  const Sight air = with([](Sight& s) { s.edges = kAllEdges; s.upright = false; });
  CHECK(safe_travel({0, 0, 0, 2}, air, WheelLimits{}).motor == 2);
  CHECK(safe_travel({0, 0, 0, 2}, clear, on).stopped());
  CHECK(safe_travel({0, 0, 0, 9}, air, on).stopped());
}

// Lo que haría la base con esos PWM si las ruedas no patinan: resuelve al revés las tres velocidades.
static Wheels body_speed(const float (&s)[3]) {
  constexpr float c = 0.8660254f;
  return {-(s[0] - s[2]) / (2 * c), (s[0] - 2 * s[1] + s[2]) / 3, (s[0] + s[1] + s[2]) / 3 / (kDegToRad * kWheelRadiusMm), 0};
}

struct Rig {
  Base base;
  Order order;
  uint32_t t = 10000, sent = 10000;
  uint8_t edges = 0;
  int front = 8190;
  bool alive = true;
  Drive d;
  Drive run(int ms) {
    for (int i = 0; i < ms; i += 2) {
      t += 2;
      if (alive) sent = t;
      d = base.update(order, t - sent, edges, front, t);
    }
    return d;
  }
  void go(Wheels w) { order.wheels = w; }
  bool turning() const { return d.duty[0] || d.duty[1] || d.duty[2]; }
};

static void base() {
  for (const Wheels w : {Wheels{50}, Wheels{-50}, Wheels{0, 50}, Wheels{30, -40}, Wheels{0, 0, 45}, Wheels{20, 10, -30}}) {
    float s[3];
    wheel_speeds(w, s);
    const Wheels back = body_speed(s);
    CHECK(std::fabs(back.ahead - w.ahead) < 0.01f && std::fabs(back.side - w.side) < 0.01f && std::fabs(back.spin - w.spin) < 0.01f);
  }
  // Hacia delante: la trasera no empuja; girando, las tres igual
  float s[3];
  wheel_speeds({50}, s);
  CHECK(s[1] == 0 && s[0] == -s[2] && s[0] < 0);

  Rig r;
  r.order.enabled = true;
  r.run(300);
  r.go({50});
  CHECK(!r.run(100).power);  // Medio segundo viendo la mesa antes de fiarse
  r.run(500);
  CHECK(r.turning() && r.d.power && !r.d.brake);
  CHECK(std::fabs(r.d.duty[2] - 50 * 0.866f / 99.5f) < 0.01f);

  // Un borde, en cualquiera de los seis: frena en ese mismo ciclo y luego suelta
  for (int i = 0; i < 6; ++i) {
    Rig e;
    e.order.enabled = true;
    e.run(600);
    e.go({0, 100});
    e.run(600);
    CHECK(e.turning());
    e.edges = 1 << i;
    e.run(2);
    CHECK(!e.turning() && e.d.brake && e.d.power);
    e.run(400);
    CHECK(!e.d.power && !e.d.brake);
    e.edges = 0;
    e.run(3000);
    CHECK(!e.turning());  // La orden vieja no revive sola
    e.go({});
    e.run(20);
    e.go({50});
    e.run(200);
    CHECK(e.turning());
  }

  // Una taza delante, o el sensor bajo suelto: no avanza, pero sí se aparta
  for (int seen : {60, 99, -1}) {
    Rig c;
    c.order.enabled = true;
    c.run(600);
    c.go({50, 20});
    CHECK(c.run(300).power);
    c.front = seen;
    c.run(2);
    CHECK(!c.turning() && c.d.brake);
    c.front = 8190;
    c.run(1000);
    CHECK(!c.turning());  // Quitar la taza no lo pone en marcha solo
    c.front = seen;
    for (const Wheels w : {Wheels{-50}, Wheels{0, 50}, Wheels{0, 0, 45}}) {
      c.go({});
      c.run(20);
      c.go(w);
      c.run(200);
      CHECK(c.turning());
    }
  }

  // La principal se cuelga o se suelta el cable
  r.alive = false;
  r.run(200);
  CHECK(r.turning());
  r.run(6);
  CHECK(!r.turning() && r.d.brake);
  r.run(1000);
  r.alive = true;
  CHECK(!r.run(1000).power);

  // Aceleración y velocidad con tope, y arranca y para sin saltos
  Rig a;
  a.order.enabled = true;
  a.run(600);
  a.go({900, 0, 400});
  float last[3] = {};
  for (int i = 0; i < 600; ++i) {
    if (i == 400) a.go({});
    a.run(2);
    for (int j = 0; j < 3; ++j) {
      CHECK(std::fabs(a.d.duty[j]) <= 1.0f && std::fabs(a.d.duty[j] - last[j]) * 99.5f <= 400 * 0.002f + 0.51f);
      last[j] = a.d.duty[j];
    }
  }
  CHECK(!a.turning());

  Rig off;  // Sin autorizar
  off.run(600);
  off.go({50});
  CHECK(!off.run(1000).power);

  // Un motor suelto: solo en el aire, un rato y una vez por orden
  Rig m;
  m.run(600);
  m.go({0, 0, 0, 1});
  CHECK(!m.run(300).power);
  m.go({});
  m.edges = kAllEdges;
  m.run(600);
  m.go({0, 0, 0, 3});
  m.run(100);
  CHECK(m.d.duty[2] > 0.3f && m.d.duty[0] == 0 && m.d.duty[1] == 0);
  m.run(600);
  CHECK(!m.turning());
  m.run(3000);
  CHECK(!m.turning());
  m.go({});
  m.run(100);
  m.go({0, 0, 0, 1});
  m.run(50);
  CHECK(m.d.duty[0] > 0.3f);
  m.edges = 0x1F;  // La posas en la mesa
  m.run(2);
  CHECK(!m.turning());
}

static void gestures() {
  // Cada gesto deja en su sitio lo que se queda sin corriente, salvo el giro (no pesa)
  for (int look = 0; look < static_cast<int>(Look::Count); ++look) {
    Motion m;
    gesture(m, static_cast<Look>(look));
    while (m.busy()) m.update(10);
    for (Joint j : {ArmRight, ArmLeft, Canopy}) CHECK(m.angle(j) == kJoints[j].rest);
  }
  // La prueba completa cabe en la cola: la última orden también sale
  Motion m;
  self_test(m);
  int motors = 0;
  bool spun = false;
  float heading = 0;
  while (m.busy()) {
    m.heading(heading);
    m.update(10);
    heading += m.wheels().spin * 0.01f;
    motors |= 1 << m.wheels().motor;
    spun |= m.wheels().spin < 0;
  }
  CHECK((motors & 0b1110) == 0b1110 && spun && std::fabs(heading) < 4);
}

// El giroscopio de verdad: con error de cero, el torso inclinado y un pulso cada 10 ms.
static void compass() {
  Heading h;
  const float tilt = 8 * kDegToRad;
  const float g[3] = {0, std::sin(tilt), std::cos(tilt)};
  auto feed = [&](float spin, float bias, int ms, bool still) {
    for (int i = 0; i < ms; i += 10) h.update({bias, spin * g[1] + bias, spin * g[2] - bias}, g, 0.01f, still);
  };
  CHECK(!std::isfinite(h.deg()));
  feed(0, 4, 900, true);
  CHECK(!std::isfinite(h.deg()));  // Todavía no se fía
  feed(0, 4, 300, true);
  CHECK(std::fabs(h.deg()) < 0.01f);
  feed(45, 4, 8000, false);
  CHECK(std::fabs(h.deg() - 360) < 1);
  feed(-45, 4, 8000, false);
  CHECK(std::fabs(h.deg()) < 1);
  // Lo giran con la mano a tirones: no confunde eso con el error de cero
  for (int i = 0; i < 300; ++i) feed(i % 40, 4, 10, true);
  const float before = h.deg();
  feed(0, 4, 500, false);
  CHECK(std::fabs(h.deg() - before) < 0.5f);
  h.lost();
  CHECK(!std::isfinite(h.deg()));
  Heading trimmed(0.5f);
  for (int i = 0; i < 1200; i += 10) trimmed.update({0, 0, 0}, {0, 0, 1}, 0.01f, true);
  for (int i = 0; i < 1000; i += 10) trimmed.update({0, 0, 90}, {0, 0, 1}, 0.01f, false);
  CHECK(std::fabs(trimmed.deg() - 45) < 1);

  // Rueda trabada: empuja un poco más y lo deja. Sin rumbo, ni empieza
  Turner t;
  int ms = 0;
  float most = 0;
  for (float spin = 1; spin != 0 && ms < 9000; ms += 10) most = std::max(most, spin = t.update(10, 45, 0, 10));
  CHECK(ms > 1000 && ms < 1500 && most > 30 && most <= 45 && !t.turning());
  CHECK(t.update(90, 45, NAN, 10) == 0 && !t.turning());
}

// Avanza dos segundos con un motor flojo: midiendo el rumbo se tuerce mucho menos.
static void straight() {
  float drift[2] = {};
  for (int gyro = 0; gyro < 2; ++gyro) {
    Straight keep;
    float deg = 0;
    for (int i = 0; i < 200; ++i) {
      float s[3];
      wheel_speeds(keep.keep({50}, gyro ? deg : NAN), s);
      s[0] *= 0.8f;
      deg += body_speed(s).spin * 0.01f;
    }
    drift[gyro] = std::fabs(deg);
  }
  CHECK(drift[0] > 5 && drift[1] < 2);
  Straight k;
  CHECK(k.keep({0, 0, 45}, 10).spin == 45 && k.keep({}, 10).stopped() && k.keep({0, 0, 0, 2}, 10).motor == 2);
  k.keep({50}, 10);
  CHECK(std::fabs(k.keep({50}, -80).spin) <= 15);
}

// Las dos placas a la vez, como en el robot: bucle principal de 10 ms, cable y base de 2 ms.
static void both_boards() {
  Motion motion;
  ServoGate gate;
  Base base;
  LinkReader to_base('O'), to_main('S');
  Order order, seen;
  Status status;
  uint32_t t = 10000, seen_at = 0;
  bool any = false;
  float heading = 0, widest = 0, measured = 0, grip = 1;
  uint8_t edges = 0;
  auto run = [&](int ms, bool cable) {
    for (const uint32_t end = t + ms; t < end;) {
      const Joint j = motion.moving();
      motion.heading(measured);
      if (gate.ready(j, t)) motion.update(10);
      else motion.hold();
      gate.update(motion.moving(), true, t);
      const Sight sight{800, true, true, true, status.edges};
      order.wheels = safe_travel(motion.wheels(), sight, {true, 50, 150});
      order.enabled = true;
      ++order.seq;
      if (cable)
        for (uint8_t b : bytes(encode(order)))
          if (to_base.feed(b)) seen = decode_order(to_base.frame()), seen_at = t, any = true;
      for (int i = 0; i < 5; ++i, t += 2) {
        const Drive d = base.update(seen, any ? t - seen_at : UINT32_MAX, edges, 8190, t);
        float speed[3];
        for (int k = 0; k < 3; ++k) speed[k] = d.duty[k] * base.full_mm_s;
        heading += body_speed(speed).spin * 0.002f * grip;
        widest = std::max(widest, std::fabs(heading));
        status = {edges, d.power, seen.seq, 8190};
      }
      measured += (heading - measured) * 0.4f;  // El filtro del sensor llega un poco tarde
      for (uint8_t b : bytes(encode(status)))
        if (to_main.feed(b)) status = decode_status(to_main.frame());
    }
  };
  run(1000, true);
  gesture(motion, Look::Celebrate);
  run(20000, true);
  CHECK(!motion.busy() && !gate.power());
  CHECK(widest > 20 && widest < 45 && std::fabs(heading) < 2);  // Baila y queda mirando al frente
  // Una vuelta entera, aunque las ruedas patinen un cuarto
  for (const float slip : {1.0f, 0.75f}) {
    grip = slip;
    const float from = heading;
    motion.play({turn(360)});
    run(16000, true);
    CHECK(!motion.busy() && std::fabs(heading - from - 360) < 3);
  }
  motion.play({drive({0, 0, 45}, 5000)});
  run(1000, true);
  const float before = heading;
  run(3000, false);  // Cable arrancado a mitad de giro
  CHECK(heading - before < 45 * 0.25f);
}

void body_tests() {
  both_boards();
  servo_power();
  battery();
  link();
  travel();
  compass();
  straight();
  base();
  gestures();
}
