// MEKA Mecha, placa principal (ESP32-S3-DevKitC-1 N16R8). La de la base: src/mecha_base/main.cpp
#pragma once

namespace pin {
// Pantalla ST7789V2 de 1,9" (SPI). RST va al pin EN de la placa.
constexpr int kTftSck = 12, kTftMosi = 11, kTftCs = 10, kTftDc = 9, kTftLight = 13;
// Micrófono INMP441 (I2S), con L/R a GND
constexpr int kMicSck = 4, kMicWs = 5, kMicSd = 6;
// Amplificador MAX98357A (I2S)
constexpr int kAmpBclk = 15, kAmpLrc = 16, kAmpDin = 7;
// Servos, en el orden de meka::Joint: giro, inclinación, brazo derecho, brazo izquierdo, cabina
constexpr int kServo[meka::JointCount] = {21, 39, 40, 41, 14};
constexpr int kServoPower = 38;  // Corriente de todos menos el de inclinación: solo mientras cambia
constexpr int kSda = 1, kScl = 42;  // VL53L0X (0x29) y MPU-6050 (0x68, con AD0 a GND)
constexpr int kBaseTx = 17, kBaseRx = 18;
constexpr int kTouch = 2;
constexpr int kLight = 47;
constexpr int kBattery = 8;
}  // namespace pin

namespace cfg {
// Ruedas apagadas de fábrica: actívalas cuando la pantalla de pruebas responda bien en el suelo.
// 50 mm/s para empezar; no pases de 100.
constexpr meka::WheelLimits kWheels = {/*enabled*/ false, /*max_mm_s*/ 50, /*stop_mm*/ 150};

// Centro (µs) y µs por grado de cada servo. El signo depende de cómo quedó montado: compruébalo
// SIN poner los brazos ni la cabina. Al revés, el brazo iría contra la pierna.
constexpr meka::ServoTrim kTrim[meka::JointCount] = {
    {1500, 10.5f}, {1500, 10.5f}, {1500, -10.5f}, {1500, 10.5f}, {1500, -10.5f}};

constexpr float kBatteryRatio = 2.0f;  // Dos resistencias iguales. Ajústalo con un multímetro
constexpr int kLights = 2;             // LED de los faros, en cadena
}  // namespace cfg
