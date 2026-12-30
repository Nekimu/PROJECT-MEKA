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

#include "heading.h"
#include "shape.h"

namespace meka {

struct ServoTrim {
  int center_us = 1500;      // Pulso con la articulación a 0°
  float us_per_deg = 10.5f;  // Negativo si el servo quedó montado al revés
};

inline float clamp_joint(Joint j, float deg) { return std::clamp(deg, kJoints[j].min, kJoints[j].max); }

inline int pulse_us(Joint j, float deg, const ServoTrim& trim) {
  const int us = static_cast<int>(std::lround(trim.center_us + clamp_joint(j, deg) * trim.us_per_deg));
  return std::clamp(us, 500, 2500);
}

struct Step {
  enum Kind : uint8_t { Servo, Drive, Wait, Spin } kind;
  Joint joint;
  float deg;    // Destino; en Spin, cuánto girar
  float speed;  // Grados por segundo
  Wheels wheels;
  uint32_t ms;  // Duración de Drive y Wait
};

inline Step move(Joint j, float deg, float speed = 120) { return {Step::Servo, j, deg, speed, {}, 0}; }
inline Step drive(Wheels wheels, uint32_t ms) { return {Step::Drive, JointCount, 0, 0, wheels, ms}; }
inline Step wait(uint32_t ms) { return {Step::Wait, JointCount, 0, 0, {}, ms}; }

inline Step turn(float deg, float speed = 45) { return {Step::Spin, JointCount, deg, speed, {}, 0}; }  // + contra el reloj

enum class Go : uint8_t { Now, Wait, No };  // ¿Se puede mover ahora esta articulación?

class Motion {
 public:
  Motion() {
    for (int i = 0; i < JointCount; ++i) deg_[i] = kJoints[i].rest;
  }

  void play(std::initializer_list<Step> steps) { queue(steps, true); }

  // Vuelve al reposo, una articulación cada vez.
  void rest() {
    halt();
    for (int i = 0; i < JointCount; ++i)
      if (deg_[i] != kJoints[i].rest) steps_.push_back(move(static_cast<Joint>(i), kJoints[i].rest, 90));
  }

  void add(std::initializer_list<Step> steps) { queue(steps, false); }

  void halt() {
    steps_.clear();
    elapsed_ = 0;
    turner_.stop();
  }

  // Este ciclo no se avanza (servos sin corriente todavía): las ruedas, quietas.
  void hold() { wheels_ = {}; }

  // El rumbo medido, antes de cada update(). NAN = no se sabe: los giros medidos se saltan.
  void heading(float deg) { heading_ = deg; }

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
    } else if (step.kind == Step::Spin) {
      wheels_ = spinning(turner_.update(step.deg, step.speed, heading_, ms));
      done = !turner_.turning();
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
  // La articulación que toca mover ahora; JointCount si ninguna.
  Joint moving() const { return steps_.empty() ? JointCount : steps_.front().joint; }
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
  Turner turner_;
  float heading_ = NAN;
};

}  // namespace meka
