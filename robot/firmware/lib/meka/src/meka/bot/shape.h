// Cuerpo de MEKA Bot: articulaciones, dos ruedas y pantalla de 320 x 240.
#pragma once
#include <cstdint>

namespace meka {

enum Joint : uint8_t { Pan, Tilt, ArmRight, ArmLeft, JointCount };

struct JointSpec {
  float min, max, rest;  // Grados. Son los topes del modelo 3D: más allá, las piezas se tocan
};

// Giro: + a la izquierda del robot. Cabeceo: + mira abajo. Brazo derecho: - sube; izquierdo: + sube.
constexpr JointSpec kJoints[JointCount] = {{-50, 50, 0}, {-15, 15, 0}, {-45, 34, 28}, {-34, 45, -28}};

struct Wheels {
  float left = 0, right = 0;  // -1..1
  bool stopped() const { return left == 0 && right == 0; }
};
inline Wheels spinning(float) { return {}; }  // MEKA Bot todavía no gira midiendo el ángulo

struct FaceLayout {
  int w, h;             // Pantalla
  int gap, eye_y;       // Del centro a cada ojo; altura de los ojos
  int mouth_y;
  float size;           // Escala de ojos, boca y adornos
};
constexpr FaceLayout kFace = {320, 240, 78, 112, 184, 1.0f};

}  // namespace meka
