// Pines y ajustes. Cada robot tiene los suyos: es lo único que hay que tocar al montarlo.
#pragma once
#include "meka.h"
#ifdef MEKA_MECHA
#include "config_mecha.h"
#else
#include "config_bot.h"
#endif

namespace pin {
constexpr int kButton = 0;  // El botón BOOT de la placa: pantalla de pruebas (test_mode.h)
}  // namespace pin

namespace cfg {
constexpr float kVolume = 0.55f;  // 0..1. Más alto gasta más batería
constexpr int kMicShift = 14;     // Baja a 13 si te oye flojo; sube a 15 si satura
constexpr int kScreenRotation = 1;  // 3 si la cara sale del revés
constexpr float kGyroScale = 1.0f;  // Pide `girar 360`: si de verdad gira 370, pon 370/360
constexpr uint32_t kMaxRecordMs = 12000;
constexpr uint32_t kReplyTimeoutMs = 5 * 60 * 1000;  // Un modelo local en CPU puede tardar minutos
}  // namespace cfg
