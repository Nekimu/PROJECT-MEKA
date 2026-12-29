// MEKA Mecha, placa de la base (Waveshare ESP32-S3-Zero): tres ruedas y seis sensores de borde.
//
// Se graba antes de cerrar la base. La lógica está en lib/meka/src/meka/mecha/base.h (probada en el
// PC). Autorizar las ruedas y su velocidad se hace en la principal: aquí no hay que volver a entrar.
#include <Arduino.h>
#include <esp_task_wdt.h>
#include <soc/gpio_reg.h>

#include <atomic>

#include "meka/mecha/base.h"

namespace pin {
constexpr int kEdge[6] = {1, 2, 3, 4, 5, 6};  // Desde el delantero derecho, en sentido contrario al reloj
constexpr int kMotor[3][2] = {{7, 8}, {9, 10}, {11, 12}};  // Derecho, trasero, izquierdo
constexpr int kSleep = 13;  // SLP de los dos controladores, con 10 kohmios a GND: suelto = sin fuerza
constexpr int kTx = 43, kRx = 44;
}  // namespace pin

namespace cfg {
// Si un motor gira al revés en la prueba, cámbialo aquí (o cruza sus dos cables).
constexpr bool kReversed[3] = {false, false, false};
constexpr int kPwmHz = 20000, kPwmBits = 10;
}  // namespace cfg

static portMUX_TYPE lock = portMUX_INITIALIZER_UNLOCKED;
static meka::Order order;
static uint32_t order_at = 0;
static bool order_any = false;
static std::atomic<uint8_t> edges{meka::kAllEdges};
static std::atomic<bool> moving{false};
static std::atomic<uint32_t> beats{0};

static void IRAM_ATTR cut_motors() { REG_WRITE(GPIO_OUT_W1TC_REG, 1u << pin::kSleep); }

// Red de seguridad por hardware: si la tarea de control lleva 20 ms sin latir, fuera los motores.
static void IRAM_ATTR guard() {
  static uint32_t seen = 0;
  static int missed = 0;
  const uint32_t now = beats.load(std::memory_order_relaxed);
  missed = now == seen ? missed + 1 : 0;
  seen = now;
  if (missed >= 4) cut_motors();
}

static uint8_t read_edges() {
  uint8_t bits = 0;
  for (int i = 0; i < 6; ++i) bits |= (digitalRead(pin::kEdge[i]) == HIGH) << i;
  return bits;
}

static void write_motors(const meka::Drive& d) {
  constexpr int kMax = (1 << cfg::kPwmBits) - 1;
  for (int i = 0; i < 3; ++i) {
    const float duty = cfg::kReversed[i] ? -d.duty[i] : d.duty[i];
    const uint32_t on = std::lround(std::fabs(duty) * kMax);
    ledcWrite(pin::kMotor[i][0], d.brake ? kMax : duty > 0 ? on : 0);
    ledcWrite(pin::kMotor[i][1], d.brake ? kMax : duty < 0 ? on : 0);
  }
  digitalWrite(pin::kSleep, d.power);
}

static void control(void*) {
  meka::Base base;
  esp_task_wdt_add(nullptr);  // Además, si se cuelga del todo, la placa se reinicia (y arranca frenada)
  for (TickType_t wake = xTaskGetTickCount();; xTaskDelayUntil(&wake, pdMS_TO_TICKS(2))) {
    portENTER_CRITICAL(&lock);
    const meka::Order o = order;
    const uint32_t at = order_at;
    const bool any = order_any;
    portEXIT_CRITICAL(&lock);
    const uint32_t now = millis();  // Después de leer la orden, o una recién llegada parecería vieja
    const uint8_t seen = read_edges();
    const meka::Drive d = base.update(o, any ? now - at : UINT32_MAX, seen, now);
    write_motors(d);
    edges = seen;
    moving = d.power;
    beats.fetch_add(1, std::memory_order_relaxed);
    esp_task_wdt_reset();
  }
}

void setup() {
  digitalWrite(pin::kSleep, LOW);
  pinMode(pin::kSleep, OUTPUT);  // Lo primero, los motores sin fuerza
  for (const auto& m : pin::kMotor)
    for (int p : m) {
      ledcAttach(p, cfg::kPwmHz, cfg::kPwmBits);
      ledcWrite(p, 0);
    }
  for (int p : pin::kEdge) pinMode(p, INPUT_PULLUP);
  set_arduino_panic_handler([](arduino_panic_info_t*, void*) { cut_motors(); }, nullptr);

  Serial.begin(115200);  // USB: solo para mirar. Sin esperas: retrasaría las órdenes
  Serial.setTxTimeoutMs(0);
  Serial0.begin(115200, SERIAL_8N1, pin::kRx, pin::kTx);
  // El control en un núcleo y el vigilante en el otro
  xTaskCreatePinnedToCore(control, "control", 4096, nullptr, configMAX_PRIORITIES - 2, nullptr, 0);
  hw_timer_t* timer = timerBegin(1000000);
  if (!timer) ESP.restart();
  timerAttachInterrupt(timer, guard);
  timerAlarm(timer, 5000, true, 0);  // Cada 5 ms
}

void loop() {
  static meka::LinkReader reader('O');
  static uint32_t sent_at = 0, told_at = 0;
  static uint8_t last_seq = 0;
  while (Serial0.available())
    if (reader.feed(Serial0.read())) {
      const meka::Order o = meka::decode_order(reader.frame());
      if (order_any && o.seq == last_seq) continue;  // Repetida: no cuenta como nueva
      last_seq = o.seq;
      portENTER_CRITICAL(&lock);
      order = o;
      order_at = millis();
      order_any = true;
      portEXIT_CRITICAL(&lock);
    }

  const uint32_t now = millis();
  if (now - sent_at >= 50) {
    sent_at = now;
    const meka::Frame f = meka::encode(meka::Status{edges, moving, last_seq});
    Serial0.write(f.data(), f.size());
  }
  if (now - told_at >= 500) {
    told_at = now;
    const bool fresh = order_any && now - order_at < 200;
    const uint8_t e = edges;
    // Luz de la placa: rojo, algún borde; azul, sin órdenes de la principal; verde, todo bien
    rgbLedWrite(RGB_BUILTIN, e ? 20 : 0, !e && fresh ? 20 : 0, !e && !fresh ? 20 : 0);
    Serial.printf("bordes=%d%d%d%d%d%d  principal=%s  motores=%s\n", e & 1, e >> 1 & 1, e >> 2 & 1, e >> 3 & 1,
                  e >> 4 & 1, e >> 5 & 1, fresh ? "si" : "no", moving ? "con fuerza" : "sueltos");
  }
  delay(2);
}
