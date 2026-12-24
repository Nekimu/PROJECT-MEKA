// Pines y ajustes de MEKA Bot. Es lo único que hay que tocar al montar el robot.
#pragma once
#include "meka.h"

namespace pin {
// Pantalla ILI9341 (SPI). RST va al pin EN de la placa.
constexpr int kTftSck = 12, kTftMosi = 11, kTftCs = 10, kTftDc = 9, kTftLight = 13;
// Micrófono INMP441 (I2S), con L/R a GND
constexpr int kMicSck = 4, kMicWs = 5, kMicSd = 6;
// Amplificador MAX98357A (I2S)
constexpr int kAmpBclk = 15, kAmpLrc = 16, kAmpDin = 7;
// Servos, en el orden de meka::Joint: giro, cabeceo, brazo derecho, brazo izquierdo
constexpr int kServo[meka::JointCount] = {38, 39, 40, 41};
// Ruedas (DRV8833)
constexpr int kLeftIn1 = 17, kLeftIn2 = 18, kRightIn1 = 8, kRightIn2 = 21;
// Sensores
constexpr int kSda = 1, kScl = 42;  // VL53L0X (0x29) y MPU-6050 (0x68, con AD0 a GND)
constexpr int kEdgeLeft = 3, kEdgeRight = 14;  // Salida digital (DO) de los TCRT5000
constexpr int kStar = 2;
constexpr int kChestLed = 47;
}  // namespace pin

namespace cfg {
// Ruedas apagadas de fábrica: actívalas cuando `sensores` responda bien (robot/README.md)
constexpr meka::WheelLimits kWheels = {/*enabled*/ false, /*max_speed*/ 0.5f, /*stop_mm*/ 150, /*max_age_ms*/ 150};
constexpr bool kLeftReversed = false, kRightReversed = true;  // Los motores van en espejo
// Nivel del DO cuando el sensor NO ve la mesa. Con HIGH, un cable suelto también cuenta como borde
constexpr int kEdgeLevel = 1;

// Centro (µs) y µs por grado de cada servo. Se ajustan con la consola: `servo 0 0`
constexpr meka::ServoTrim kTrim[meka::JointCount] = {{1500, 10.5f}, {1500, 10.5f}, {1500, 10.5f}, {1500, 10.5f}};

constexpr float kVolume = 0.55f;  // 0..1. Más alto gasta más batería
constexpr int kMicShift = 14;     // Baja a 13 si te oye flojo; sube a 15 si satura
constexpr int kScreenRotation = 1;  // 3 si la cara sale del revés
constexpr uint32_t kMaxRecordMs = 12000;
constexpr uint32_t kReplyTimeoutMs = 5 * 60 * 1000;  // Un modelo local en CPU puede tardar minutos
}  // namespace cfg
