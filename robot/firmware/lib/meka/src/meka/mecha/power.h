// Corriente de los servos y tensión de la batería.
//
// Giro, brazos y cabina solo tienen corriente mientras el pin de permiso cambia sin parar (es una
// bomba de carga: un nivel fijo no vale). Lo cambia el bucle principal, a mano y no por PWM: si el
// programa se cuelga, el pin se queda quieto y la corriente se corta sola.
#pragma once
#include <cstdint>

#include "../motion.h"

namespace meka {

class ServoGate {
 public:
  uint32_t warm_ms = 300;    // La bomba de carga tarda unos ciclos en abrir el MOSFET
  uint32_t settle_ms = 300;  // Tras la última orden, lo que tarda el servo en llegar
  uint32_t linger_ms = 700;  // Para no encender y apagar entre dos pasos del mismo gesto

  // `moving`: la articulación que toca mover (JointCount = ninguna). Una vez por ciclo.
  void update(Joint moving, bool allowed, uint32_t now) {
    if (!allowed) {
      power_ = false;
      for (bool& s : signal_) s = false;
      return;
    }
    const bool cut = moving != JointCount && moving != Tilt;
    if (cut) {
      if (!power_) on_at_ = now;
      power_ = true;
      used_at_ = now;
      if (warm(now)) {
        signal_[moving] = true;
        moved_at_[moving] = now;
      }
    }
    for (int j = 0; j < JointCount; ++j)
      if (signal_[j] && now - moved_at_[j] > settle_ms) signal_[j] = false;
    if (power_ && now - used_at_ > settle_ms + linger_ms) power_ = false;
  }

  // Mantiene la corriente sin mover nada: para comprobar el corte con el multímetro.
  void keep(uint32_t now) {
    if (!power_) on_at_ = now;
    power_ = true;
    used_at_ = now;
  }

  bool ready(Joint j, uint32_t now) const { return j == JointCount || j == Tilt || (power_ && warm(now)); }
  bool power() const { return power_; }
  // El de inclinación sostiene el torso: siempre con señal.
  bool signal(Joint j) const { return j == Tilt || signal_[j]; }
  // Nivel del pin de permiso en este ciclo.
  bool pump() { return level_ = power_ && !level_; }

 private:
  bool warm(uint32_t now) const { return now - on_at_ >= warm_ms; }

  bool power_ = false, level_ = false;
  bool signal_[JointCount] = {};
  uint32_t moved_at_[JointCount] = {};
  uint32_t on_at_ = 0, used_at_ = 0;
};

// Con poca tensión el robot deja de moverse. Sin batería (solo USB) o con el cable suelto, también.
class Battery {
 public:
  float stop_v = 4.6f, back_v = 4.7f;
  uint32_t drop_ms = 60, back_ms = 1000;  // Un servo al arrancar hunde la tensión un instante

  bool update(float volts, uint32_t now) {
    const bool wrong = ok_ ? !(volts >= stop_v) : !(volts >= back_v);
    if (wrong == ok_) {
      if (!pending_) since_ = now;
      pending_ = true;
      if (now - since_ >= (ok_ ? drop_ms : back_ms)) flip();
    } else {
      pending_ = false;
    }
    volts_ = volts;
    return ok_;
  }
  bool ok() const { return ok_; }
  float volts() const { return volts_; }
  // Hay batería, pero floja. Por debajo de 3 V no hay: es el USB o el cable.
  bool low() const { return !ok_ && volts_ > 3 && volts_ < back_v; }

 private:
  void flip() {
    ok_ = !ok_;
    pending_ = false;
  }
  bool ok_ = false, pending_ = false;
  uint32_t since_ = 0;
  float volts_ = 0;
};

}  // namespace meka
