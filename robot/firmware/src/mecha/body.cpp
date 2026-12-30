#include "../hw.h"

namespace body {
namespace {

using meka::Joint;

constexpr int kServoHz = 50, kServoBits = 14;

HardwareSerial& base = Serial1;
meka::LinkReader reader('S');
meka::Status status;
uint32_t status_at = 0;
bool status_any = false;

meka::Battery battery;
meka::ServoGate gate;
meka::TouchPad pad;
meka::Straight straight;
uint32_t busy_at = 0;     // Último movimiento propio
uint32_t keep_until = 0;  // Órdenes `corte` y `colgar`
bool keeping = false;

bool base_ok() { return status_any && millis() - status_at < 300; }

void write_servo(Joint joint, float deg) {
  uint32_t us = 0;
  if (gate.signal(joint)) us = meka::pulse_us(joint, deg, cfg::kTrim[joint]);
  ledcWrite(pin::kServo[joint], us * ((1u << kServoBits) - 1) / (1000000u / kServoHz));
}

// Nada de esto va en una tarea aparte: si el bucle principal se cuelga, dejan de salir órdenes
// hacia la base y el pin de los servos deja de cambiar.
void send(const meka::Wheels& want) {
  static uint32_t sent_at = 0;
  static meka::Order order;
  const bool stop_now = want.stopped() && !order.wheels.stopped();
  if (!stop_now && millis() - sent_at < 40) return;
  sent_at = millis();
  order.wheels = want;
  order.enabled = cfg::kWheels.enabled;
  ++order.seq;
  const meka::Frame f = meka::encode(order);
  base.write(f.data(), f.size());
}

void receive() {
  while (base.available())
    if (reader.feed(base.read())) {
      status = meka::decode_status(reader.frame());
      status_at = millis();
      status_any = true;
    }
}

float read_volts() { return analogReadMilliVolts(pin::kBattery) * cfg::kBatteryRatio / 1000.0f; }

}  // namespace

void begin() {
  Serial.setTxTimeoutMs(0);  // La consola nunca frena el bucle: de él depende el pin de los servos
  pinMode(pin::kServoPower, OUTPUT);
  digitalWrite(pin::kServoPower, LOW);
  for (int j = 0; j < meka::JointCount; ++j) {
    ledcAttach(pin::kServo[j], kServoHz, kServoBits);
    write_servo(static_cast<Joint>(j), meka::kJoints[j].rest);  // Solo el de inclinación recibe señal
  }
  base.begin(115200, SERIAL_8N1, pin::kBaseRx, pin::kBaseTx);
  senses::begin();
  light(0);
  enableLoopWDT();  // Si el bucle se cuelga: servos cortados en menos de 1 s y reinicio a los 5
}

bool awake() { return battery.ok(); }

meka::Go ready(Joint joint) {
  if (!battery.ok()) return meka::Go::No;
  if (joint == meka::Canopy && pad.down()) return meka::Go::No;  // Hay un dedo en el capó
  return gate.ready(joint, millis()) ? meka::Go::Now : meka::Go::Wait;
}

void apply(const meka::Motion& motion, bool may_drive) {
  receive();
  const uint32_t now = millis();
  if (motion.busy() || status.moving) busy_at = now;
  senses::still(now - busy_at > 500);
  battery.update(read_volts(), now);
  if (keeping && now - keep_until < 0x80000000u) keeping = false;
  gate.update(motion.moving(), battery.ok(), now);
  if (keeping) gate.keep(now);
  digitalWrite(pin::kServoPower, gate.pump());
  for (int j = 0; j < meka::JointCount; ++j)
    write_servo(static_cast<Joint>(j), motion.angle(static_cast<Joint>(j)));

  meka::Sight sight;
  sight.distance_mm = senses::distance();
  sight.upright = senses::upright();
  sight.battery = battery.ok();
  sight.base = base_ok();
  sight.edges = status.edges;
  send(may_drive ? meka::safe_travel(straight.keep(motion.wheels(), senses::heading()), sight, cfg::kWheels) : meka::Wheels{});
}

bool touched() { return pad.update(touchRead(pin::kTouch), millis()); }
bool touching() { return pad.down(); }
bool battery_low() { return battery.low(); }

void light(uint32_t rgb) {
  static uint32_t last = 1;  // Nunca coincide con el primer color
  static const bool ready = rmtInit(pin::kLight, RMT_TX_MODE, RMT_MEM_NUM_BLOCKS_1, 10000000);
  if (rgb == last || !ready) return;
  last = rgb;
  rmt_data_t bits[24 * cfg::kLights];
  const uint32_t grb = (rgb & 0x00FF00) << 8 | (rgb & 0xFF0000) >> 8 | (rgb & 0xFF);
  for (int i = 0; i < 24 * cfg::kLights; ++i) {
    const bool one = grb >> (23 - i % 24) & 1;
    bits[i].level0 = 1;
    bits[i].duration0 = one ? 8 : 4;  // Décimas de µs
    bits[i].level1 = 0;
    bits[i].duration1 = one ? 4 : 8;
  }
  rmtWrite(pin::kLight, bits, RMT_SYMBOLS_OF(bits), 10);
}

int report(char* text, size_t size) {
  char edges[7];
  for (int i = 0; i < 6; ++i) edges[i] = base_ok() ? (status.edges >> i & 1 ? '1' : '0') : '?';
  edges[6] = 0;
  return snprintf(text, size, "bateria=%.2f V %s\nbase=%s\nbordes=%s\ndistancia=%d mm\nabajo=%d mm\nde pie=%s\nrumbo=%.0f\ntactil=%lu\nruedas=%s\n",
                  battery.volts(), battery.ok() ? "bien" : "NO", base_ok() ? "contesta" : "NO CONTESTA", edges,
                  senses::distance(), base_ok() ? status.front_mm : -1, senses::upright() ? "si" : "no", senses::heading(),
                  static_cast<unsigned long>(touchRead(pin::kTouch)), cfg::kWheels.enabled ? "si" : "no");
}

meka::Step test_drive() { return meka::drive({50, 0, 0}, 800); }

bool console(const char* line) {
  const bool hang = !strcmp(line, "colgar");
  if (!hang && strcmp(line, "corte")) return false;
  Serial.println(hang ? "Corriente de servos 3 s; luego me cuelgo a propósito y reinicio" : "Corriente de servos 5 s");
  keeping = true;
  keep_until = millis() + 5000;
  if (!hang) return true;
  for (int i = 0; i < 300; ++i) {
    gate.keep(millis());
    digitalWrite(pin::kServoPower, gate.pump());
    feedLoopWDT();
    delay(10);
  }
  Serial.println("Colgado: mide ahora los servos");
  Serial.flush();
  for (;;) {}
}

}  // namespace body
