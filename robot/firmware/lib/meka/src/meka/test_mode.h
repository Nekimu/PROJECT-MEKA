// La pantalla de pruebas: ver los sensores y probar los motores con la batería puesta y sin USB.
//
// Con la placa a la vista, el botón BOOT; montado, el táctil: 6 segundos para entrar. Dentro, un
// toque sale y 2 segundos lanzan la prueba al soltar (así no se mueve nada con la mano encima).
#pragma once
#include <cstdint>

namespace meka {

class TestMode {
 public:
  enum Act : uint8_t { None, Open, Close, Run };
  uint32_t enter_ms = 6000, run_ms = 2000;

  Act update(bool boot, bool touch, uint32_t now) {
    const bool down = boot || touch;
    if (down != down_) {
      if (now - changed_ < 40) return None;  // Rebotes
      const uint32_t held = now - changed_;
      changed_ = now;
      down_ = down;
      if (down) {
        by_boot_ = boot;
        return None;
      }
      if (ignore_) {  // Soltar el dedo con el que se entró
        ignore_ = false;
        return None;
      }
      if (!open_) return by_boot_ ? open() : None;
      if (held >= run_ms) return Run;
      open_ = false;
      return Close;
    }
    if (down_ && !by_boot_ && !open_ && now - changed_ >= enter_ms) {
      ignore_ = true;
      return open();
    }
    return None;
  }
  bool active() const { return open_; }

 private:
  Act open() {
    open_ = true;
    return Open;
  }
  bool down_ = false, by_boot_ = false, open_ = false, ignore_ = false;
  uint32_t changed_ = 0;
};

}  // namespace meka
