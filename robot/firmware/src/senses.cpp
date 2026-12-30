#include <VL53L0X.h>
#include <Wire.h>

#include "hw.h"

namespace senses {
namespace {

VL53L0X tof;
std::atomic<int> distance_mm{-1};

// MPU-6050: acelerómetro a ±2 g y giroscopio a ±250 grados/s. Comparte el I2C con el sensor de distancia.
constexpr uint8_t kImu = 0x68, kImuPower = 0x6B, kImuFilter = 0x1A, kImuGyroRange = 0x1B, kImuAccelRange = 0x1C,
                  kImuData = 0x3B;
std::atomic<uint32_t> upright_at{0};
std::atomic<bool> standing{false}, quiet{false};
std::atomic<float> degrees{NAN};

bool imu_write(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(kImu);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

// Despierta, filtro de 21 Hz (quita la vibración de los motores), ±250 grados/s y ±2 g
bool imu_begin() {
  return imu_write(kImuPower, 1) && imu_write(kImuFilter, 4) && imu_write(kImuGyroRange, 0) && imu_write(kImuAccelRange, 0);
}

// Aceleración, temperatura (se tira) y giro, de una vez: son del mismo instante
bool imu_read(float (&g)[3], float (&w)[3]) {
  Wire.beginTransmission(kImu);
  Wire.write(kImuData);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(kImu, static_cast<uint8_t>(14)) != 14) return false;
  auto next = [] {
    const uint8_t high = Wire.read(), low = Wire.read();
    return static_cast<int16_t>(high << 8 | low);
  };
  for (float& axis : g) axis = next() / 16384.0f;
  next();
  for (float& axis : w) axis = next() / 131.0f;
  return true;
}

// Una sola tarea para todo el I2C: Wire tiene un único búfer, y con dos las lecturas se mezclarían.
void i2c_task(void* has_tof) {
  meka::Upright judge;
  meka::Heading compass(cfg::kGyroScale);
  bool imu_ready = false;
  uint32_t retry_at = 0, seen_at = millis(), read_at = micros();
  for (;; vTaskDelay(pdMS_TO_TICKS(10))) {
    // Solo se lee si ya hay medida: esperarla (33 ms) dejaría huecos en el giroscopio
    if (has_tof && (tof.readReg(VL53L0X::RESULT_INTERRUPT_STATUS) & 7)) {
      const uint16_t mm = tof.readRangeContinuousMillimeters();
      distance_mm = !tof.timeoutOccurred() && mm > 0 ? mm : -1;  // 8190 = nada a la vista: vale como lejos
      seen_at = millis();
    }
    if (millis() - seen_at > 200) distance_mm = -1;
    // Si el de inclinación se suelta y vuelve, hay que despertarlo otra vez
    if (!imu_ready && millis() - retry_at >= 500) {
      retry_at = millis();
      imu_ready = imu_begin();
    }
    float g[3], w[3];
    if (imu_ready) imu_ready = imu_read(g, w);
    const uint32_t at = micros();
    if (imu_ready) {
      compass.update(w, g, (at - read_at) / 1e6f, quiet);
    } else {
      judge.lost();
      compass.lost();
    }
    read_at = at;
    degrees = compass.deg();
    standing = imu_ready && judge.update(g[0], g[1], g[2], millis());
    upright_at = millis();
  }
}

}  // namespace

void begin() {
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
}

int distance() { return distance_mm; }

bool upright() {
  const uint32_t seen = upright_at;  // Un I2C atascado deja la lectura vieja: no vale
  return standing && millis() - seen < 300;
}

float heading() { return upright() ? degrees.load() : NAN; }

void still(bool now) { quiet = now; }

}  // namespace senses
