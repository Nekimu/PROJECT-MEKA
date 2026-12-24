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

// MPU-6050: solo el acelerómetro, a ±2 g. Comparte el I2C con el sensor de distancia.
constexpr uint8_t kImu = 0x68, kImuPower = 0x6B, kImuFilter = 0x1A, kImuAccelRange = 0x1C, kImuAccel = 0x3B;
std::atomic<uint32_t> upright_at{0};
std::atomic<bool> upright{false};

meka::TouchPad star;

bool imu_write(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(kImu);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

// Despierta, filtro de 21 Hz (quita la vibración de los motores) y ±2 g
bool imu_begin() { return imu_write(kImuPower, 1) && imu_write(kImuFilter, 4) && imu_write(kImuAccelRange, 0); }

bool imu_read(float (&g)[3]) {
  Wire.beginTransmission(kImu);
  Wire.write(kImuAccel);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(kImu, static_cast<uint8_t>(6)) != 6) return false;
  for (float& axis : g) {
    const uint8_t high = Wire.read(), low = Wire.read();
    axis = static_cast<int16_t>(high << 8 | low) / 16384.0f;
  }
  return true;
}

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

// Una sola tarea para todo el I2C: Wire tiene un único búfer, y con dos las lecturas se mezclarían.
void i2c_task(void* has_tof) {
  meka::Upright judge;
  bool imu_ready = false;
  uint32_t retry_at = 0;
  for (;; vTaskDelay(pdMS_TO_TICKS(20))) {
    if (has_tof) {
      const uint16_t mm = tof.readRangeContinuousMillimeters();
      const bool ok = !tof.timeoutOccurred() && mm > 0;
      distance_mm = ok ? mm : -1;  // 8190 = nada a la vista: vale como lejos
    }
    // Si el de inclinación se suelta y vuelve, hay que despertarlo otra vez
    if (!imu_ready && millis() - retry_at >= 500) {
      retry_at = millis();
      imu_ready = imu_begin();
    }
    float g[3];
    if (imu_ready) imu_ready = imu_read(g);
    if (!imu_ready) judge.lost();
    upright = imu_ready && judge.update(g[0], g[1], g[2], millis());
    upright_at = millis();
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
  } else {
    log_e("Sin sensor de distancia: el robot no avanzará");
  }
  static char yes;
  xTaskCreatePinnedToCore(i2c_task, "i2c", 3072, tof_ok ? &yes : nullptr, 2, nullptr, 1);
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
  const uint32_t seen = upright_at;  // Un I2C atascado deja la lectura vieja: no vale
  s.upright = upright && millis() - seen < 300;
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
