// Cuerpo de MEKA Mecha: cinco servos, base de tres ruedas omnidireccionales y pantalla de 320 x 170.
//
// «Derecha» e «izquierda» son las de quien mira al robot de frente, como en la guía de montaje.
#pragma once
#include <cstdint>

namespace meka {

enum Joint : uint8_t { Turn, Tilt, ArmRight, ArmLeft, Canopy, JointCount };

struct JointSpec {
  float min, max, rest;  // Grados. Son los topes del modelo 3D: más allá, las piezas se tocan
};

// Giro: + hacia la derecha. Inclinación: + adelante. Brazos: + suben hacia delante. Cabina: + abre.
constexpr JointSpec kJoints[JointCount] = {{-35, 35, 0}, {-8, 8, 0}, {-5, 45, 0}, {-5, 45, 0}, {0, 40, 0}};

struct Wheels {
  float ahead = 0, side = 0;  // mm/s. side: + hacia la derecha
  float spin = 0;             // Grados/s, + en sentido contrario al reloj visto desde arriba
  uint8_t motor = 0;          // 1..3: probar ese motor, solo con la base en el aire
  bool stopped() const { return ahead == 0 && side == 0 && spin == 0 && motor == 0; }
};
inline Wheels spinning(float deg_s) { return {0, 0, deg_s, 0}; }

struct FaceLayout {
  int w, h;             // Pantalla
  int gap, eye_y;       // Del centro a cada ojo; altura de los ojos
  int mouth_y;
  float size;           // Escala de ojos, boca y adornos
};
constexpr FaceLayout kFace = {320, 170, 76, 76, 130, 1.0f};

}  // namespace meka
