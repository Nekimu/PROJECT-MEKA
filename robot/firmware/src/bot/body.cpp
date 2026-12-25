#include "../hw.h"

namespace body {
namespace {

constexpr int kServoHz = 50, kServoBits = 14;
constexpr int kMotorHz = 20000, kMotorBits = 10;

std::atomic<float> want_left{0}, want_right{0};
std::atomic<uint32_t> want_at{0};
std::atomic<bool> want_any{false};

meka::TouchPad star;

void motor(int in1, int in2, float speed, bool reversed) {
  if (reversed) speed = -speed;
  const uint32_t duty = std::lround(std::fabs(speed) * ((1 << kMotorBits) - 1));
  ledcWrite(in1, speed > 0 ? duty : 0);
  ledcWrite(in2, speed < 0 ? duty : 0);
}

meka::Surroundings surroundings() {
  meka::Surroundings s;
  s.edge_left = digitalRead(pin::kEdgeLeft) == cfg::kEdgeLevel;
  s.edge_right = digitalRead(pin::kEdgeRight) == cfg::kEdgeLevel;
  s.distance_mm = senses::distance();
  const uint32_t at = want_at;  // Antes que millis(): si no, una orden recién llegada parecería vieja
  s.command_age_ms = want_any ? millis() - at : UINT32_MAX;
  s.upright = senses::upright();
  return s;
}

void write_servo(meka::Joint joint, float deg) {
  const uint32_t us = meka::pulse_us(joint, deg, cfg::kTrim[joint]);
  ledcWrite(pin::kServo[joint], us * ((1u << kServoBits) - 1) / (1000000u / kServoHz));
}

// Cada 2 ms y con la prioridad más alta: a 20 cm/s, el robot avanza 0,4 mm entre comprobaciones.
void safety_task(void*) {
  meka::Wheels last{1, 1};  // Distinto de parado, para escribir el cero la primera vez
  for (TickType_t wake = xTaskGetTickCount();; xTaskDelayUntil(&wake, pdMS_TO_TICKS(2))) {
    const meka::Wheels now = meka::safe_wheels({want_left, want_right}, surroundings(), cfg::kWheels);
    if (now.left == last.left && now.right == last.right) continue;
    motor(pin::kLeftIn1, pin::kLeftIn2, now.left, cfg::kLeftReversed);
    motor(pin::kRightIn1, pin::kRightIn2, now.right, cfg::kRightReversed);
    last = now;
  }
}

}  // namespace

void begin() {
  // Lo primero, los motores quietos
  for (int p : {pin::kLeftIn1, pin::kLeftIn2, pin::kRightIn1, pin::kRightIn2}) {
    ledcAttach(p, kMotorHz, kMotorBits);
    ledcWrite(p, 0);
  }
  pinMode(pin::kEdgeLeft, INPUT_PULLUP);
  pinMode(pin::kEdgeRight, INPUT_PULLUP);
  xTaskCreatePinnedToCore(safety_task, "seguridad", 3072, nullptr, configMAX_PRIORITIES - 2, nullptr, 1);

  // De uno en uno: cuatro servos arrancando juntos tumban la batería
  for (int j = 0; j < meka::JointCount; ++j) {
    ledcAttach(pin::kServo[j], kServoHz, kServoBits);
    write_servo(static_cast<meka::Joint>(j), meka::kJoints[j].rest);
    delay(250);
  }

  senses::begin();
  light(0);
}

void apply(const meka::Motion& motion, bool may_drive) {
  for (int j = 0; j < meka::JointCount; ++j)
    write_servo(static_cast<meka::Joint>(j), motion.angle(static_cast<meka::Joint>(j)));
  const meka::Wheels want = may_drive ? motion.wheels() : meka::Wheels{};
  want_left = want.left;
  want_right = want.right;
  want_at = millis();
  want_any = true;
}

bool awake() { return true; }
bool battery_low() { return false; }  // Este cuerpo no la mide
meka::Go ready(meka::Joint) { return meka::Go::Now; }

int report(char* text, size_t size) {
  const auto s = surroundings();
  return snprintf(text, size, "borde izq=%d der=%d\ndistancia=%d mm\nde pie=%s\nestrella=%lu\nruedas=%s\n", s.edge_left,
                  s.edge_right, s.distance_mm, s.upright ? "si" : "no", static_cast<unsigned long>(touchRead(pin::kTouch)),
                  cfg::kWheels.enabled ? "si" : "no");
}

meka::Step test_drive() { return meka::drive({0.35f, 0.35f}, 600); }
bool console(const char*) { return false; }

bool touched() { return star.update(touchRead(pin::kTouch), millis()); }
bool touching() { return star.down(); }

void light(uint32_t rgb) {
  static uint32_t last = 1;  // Nunca coincide con el primer color
  if (rgb == last) return;
  last = rgb;
  rgbLedWrite(pin::kLight, rgb >> 16 & 255, rgb >> 8 & 255, rgb & 255);
}

}  // namespace body
