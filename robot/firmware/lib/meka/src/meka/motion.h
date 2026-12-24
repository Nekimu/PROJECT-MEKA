// Movimiento: articulaciones, gestos y el ejecutor que mueve UNA cosa cada vez.
//
// La batería da 2,4 A: con todo en marcha a la vez no llega y el ESP32 se reinicia. Por eso un
// gesto es una lista de pasos en serie; ni dos servos ni servo y ruedas arrancan juntos.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <deque>
#include <initializer_list>

#include "emotion.h"

namespace meka {

enum Joint : uint8_t { Pan, Tilt, ArmRight, ArmLeft, JointCount };

struct JointSpec {
  float min, max, rest;  // Grados. Son los topes del modelo 3D: más allá, las piezas se tocan
};

// Giro: + a la izquierda del robot. Cabeceo: + mira abajo. Brazo derecho: - sube; izquierdo: + sube.
constexpr JointSpec kJoints[JointCount] = {{-50, 50, 0}, {-15, 15, 0}, {-45, 34, 28}, {-34, 45, -28}};

struct ServoTrim {
  int center_us = 1500;      // Pulso con la articulación a 0°
  float us_per_deg = 10.5f;  // Negativo si el servo quedó montado al revés
};

inline float clamp_joint(Joint j, float deg) { return std::clamp(deg, kJoints[j].min, kJoints[j].max); }

inline int pulse_us(Joint j, float deg, const ServoTrim& trim) {
  const int us = static_cast<int>(std::lround(trim.center_us + clamp_joint(j, deg) * trim.us_per_deg));
  return std::clamp(us, 500, 2500);
}

struct Wheels {
  float left = 0, right = 0;  // -1..1
  bool stopped() const { return left == 0 && right == 0; }
};

struct Step {
  enum Kind : uint8_t { Servo, Drive, Wait } kind;
  Joint joint;
  float deg;    // Destino
  float speed;  // Grados por segundo
  Wheels wheels;
  uint32_t ms;  // Duración de Drive y Wait
};

inline Step move(Joint j, float deg, float speed = 120) { return {Step::Servo, j, deg, speed, {}, 0}; }
inline Step drive(float left, float right, uint32_t ms) { return {Step::Drive, Pan, 0, 0, {left, right}, ms}; }
inline Step wait(uint32_t ms) { return {Step::Wait, Pan, 0, 0, {}, ms}; }

class Motion {
 public:
  Motion() {
    for (int i = 0; i < JointCount; ++i) deg_[i] = kJoints[i].rest;
  }

  void play(std::initializer_list<Step> steps) { queue(steps, true); }

  // Vuelve al reposo, una articulación cada vez.
  void rest() {
    steps_.clear();
    elapsed_ = 0;
    for (int i = 0; i < JointCount; ++i) steps_.push_back(move(static_cast<Joint>(i), kJoints[i].rest, 90));
  }

  void add(std::initializer_list<Step> steps) { queue(steps, false); }

  void halt() {
    steps_.clear();
    elapsed_ = 0;
  }

  // Avanza `ms`. Las ruedas que pide salen por wheels(): safety.h tiene la última palabra.
  void update(uint32_t ms) {
    wheels_ = {};
    if (steps_.empty()) return;
    Step& step = steps_.front();
    bool done = false;
    if (step.kind == Step::Servo) {
      const float target = clamp_joint(step.joint, step.deg);
      const float limit = step.speed * ms / 1000.0f;
      const float gap = target - deg_[step.joint];
      deg_[step.joint] += std::clamp(gap, -limit, limit);
      done = std::fabs(gap) <= limit;
    } else {
      elapsed_ += ms;
      if (step.kind == Step::Drive) wheels_ = step.wheels;
      done = elapsed_ >= step.ms;
    }
    if (done) {
      steps_.pop_front();
      elapsed_ = 0;
    }
  }

  float angle(Joint j) const { return deg_[j]; }
  Wheels wheels() const { return wheels_; }
  bool busy() const { return !steps_.empty(); }

 private:
  void queue(std::initializer_list<Step> steps, bool replace) {
    if (replace) halt();
    if (steps_.size() + steps.size() <= 64) steps_.insert(steps_.end(), steps);
  }

  std::deque<Step> steps_;
  float deg_[JointCount];
  Wheels wheels_;
  uint32_t elapsed_ = 0;
};

// El gesto de cada emoción. Solo «celebrate» mueve las ruedas, y girando sobre sí mismo.
inline void gesture(Motion& m, Look look) {
  switch (look) {
    case Look::Happy:
      m.play({move(ArmRight, -20, 260), move(ArmRight, 5, 260), move(ArmRight, -20, 260), move(ArmRight, 28, 200)});
      break;
    case Look::Celebrate:
      m.play({move(ArmRight, -40, 280), move(ArmLeft, 40, 280), move(Tilt, -10, 120), drive(0.45f, -0.45f, 350),
              wait(200), drive(-0.45f, 0.45f, 350), move(Tilt, 0, 120), move(ArmRight, 28, 200),
              move(ArmLeft, -28, 200)});
      break;
    case Look::Working:
      m.play({move(Tilt, 8, 60), wait(300), move(Pan, -8, 40), move(Pan, 8, 40), move(Pan, 0, 40), move(Tilt, 0, 60)});
      break;
    case Look::Thinking: m.play({move(Pan, 14, 60), move(Tilt, -8, 50)}); break;
    case Look::Error:
      m.play({move(Pan, -14, 160), move(Pan, 14, 160), move(Pan, -14, 160), move(Pan, 0, 160)});
      break;
    case Look::Sad: m.play({move(Tilt, 12, 30)}); break;
    case Look::Sleeping: m.play({move(Pan, 0, 40), move(Tilt, 15, 20)}); break;
    case Look::Eating: m.play({move(Tilt, 6, 80), move(Tilt, 0, 80), move(Tilt, 6, 80), move(Tilt, 0, 80)}); break;
    default: m.rest();
  }
}

}  // namespace meka
