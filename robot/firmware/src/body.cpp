#include <VL53L0X.h>
#include <Wire.h>

#include "hw.h"

namespace body {
namespace {

constexpr int kServoHz = 50, kServoBits = 14;
constexpr int kMotorHz = 20000, kMotorBits = 10;

VL53L0X tof;
std::atomic<int> distance_mm{-1};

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

void distance_task(void*) {
  for (;; vTaskDelay(pdMS_TO_TICKS(40))) {
    const uint16_t mm = tof.readRangeContinuousMillimeters();
    const bool ok = !tof.timeoutOccurred() && mm > 0;
    distance_mm = ok ? mm : -1;  // 8190 = nada a la vista: vale como lejos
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
    servo(static_cast<meka::Joint>(j), meka::kJoints[j].rest);
    delay(250);
  }

  Wire.begin(pin::kSda, pin::kScl, 400000);
  tof.setTimeout(100);
  const bool tof_ok = tof.init();
  if (tof_ok) {
    tof.setMeasurementTimingBudget(33000);
    tof.startContinuous();
    xTaskCreatePinnedToCore(distance_task, "distancia", 3072, nullptr, 2, nullptr, 1);
  } else {
    log_e("Sin sensor de distancia: el robot no avanzará");
  }
  chest(0);
}

void servo(meka::Joint joint, float deg) {
  const uint32_t us = meka::pulse_us(joint, deg, cfg::kTrim[joint]);
  ledcWrite(pin::kServo[joint], us * ((1u << kServoBits) - 1) / (1000000u / kServoHz));
}

void wheels(meka::Wheels want, bool allowed) {
  if (!allowed) want = {};
  want_left = want.left;
  want_right = want.right;
  want_at = millis();
  want_any = true;
}

meka::Surroundings surroundings() {
  meka::Surroundings s;
  s.edge_left = digitalRead(pin::kEdgeLeft) == cfg::kEdgeLevel;
  s.edge_right = digitalRead(pin::kEdgeRight) == cfg::kEdgeLevel;
  s.distance_mm = distance_mm;
  const uint32_t at = want_at;  // Antes que millis(): si no, una orden recién llegada parecería vieja
  s.command_age_ms = want_any ? millis() - at : UINT32_MAX;
  return s;
}

uint32_t star_raw() { return touchRead(pin::kStar); }
bool star_touched() { return star.update(star_raw(), millis()); }

void chest(uint32_t rgb) {
  static uint32_t last = 1;  // Nunca coincide con el primer color
  if (rgb == last) return;
  last = rgb;
  rgbLedWrite(pin::kChestLed, rgb >> 16 & 255, rgb >> 8 & 255, rgb & 255);
}

}  // namespace body
