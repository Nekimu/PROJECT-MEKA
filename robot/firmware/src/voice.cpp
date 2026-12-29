#include <ESP_I2S.h>

#include "hw.h"

namespace voice {
namespace {

using meka::Voice;

constexpr size_t kBlock = 320;  // 20 ms
constexpr size_t kMaxSamples = meka::kSampleRate / 1000 * cfg::kMaxRecordMs;

struct Job {
  enum Type : uint8_t { Listen, Say, Tone, Echo } type;
  std::string* text;  // La cola de FreeRTOS copia bytes: el texto viaja por puntero
};

I2SClass mic, amp;
int16_t* recording = nullptr;  // En la PSRAM: 12 s son 384 KB
QueueHandle_t jobs, states;
std::atomic<bool> stop_recording{false}, silence{false};
std::atomic<float> loudness{0};
float heard = 0;  // Lo más fuerte de la última grabación

void tell(Voice v) { xQueueSend(states, &v, portMAX_DELAY); }

size_t record() {
  int32_t raw[kBlock];
  // Lo que quedó en el búfer es de antes del toque
  for (int i = 0; i < 6; ++i) mic.readBytes(reinterpret_cast<char*>(raw), sizeof raw);
  meka::Endpointer end;
  end.max_ms = cfg::kMaxRecordMs;
  size_t n = 0;
  heard = 0;
  while (n + kBlock <= kMaxSamples) {
    const size_t got = mic.readBytes(reinterpret_cast<char*>(raw), sizeof raw) / sizeof raw[0];
    if (!got) return 0;  // Micrófono desconectado
    for (size_t i = 0; i < got; ++i) recording[n + i] = meka::mic_sample(raw[i], cfg::kMicShift);
    const float level = meka::rms(recording + n, got);
    heard = std::max(heard, level);
    n += got;
    const auto r = end.update(level, got * 1000 / meka::kSampleRate);
    if (r == meka::Endpointer::Nothing) return 0;
    if (r == meka::Endpointer::Finished || stop_recording) break;
  }
  return n;
}

bool output(const int16_t* pcm, size_t n) {
  int16_t out[128];
  loudness = std::min(1.0f, meka::rms(pcm, n) / 6000.0f);
  while (n && !silence) {
    const size_t take = std::min<size_t>(n, 128);
    std::copy(pcm, pcm + take, out);
    meka::apply_volume(out, take, cfg::kVolume);
    amp.write(reinterpret_cast<const uint8_t*>(out), take * 2);
    pcm += take;
    n -= take;
  }
  return !silence;
}

void quiet() {
  const int16_t zeros[kBlock] = {};
  for (int i = 0; i < 8; ++i) amp.write(reinterpret_cast<const uint8_t*>(zeros), sizeof zeros);
  loudness = 0;
}

bool converse(meka::Client& client) {
  tell(Voice::Listening);
  const size_t n = record();
  if (!n) return true;  // Nadie habló: no es un fallo
  tell(Voice::Thinking);
  std::vector<meka::Reply> replies;
  if (!client.ask(recording, n, replies)) {
    log_e("Sin respuesta de MEKA Core (HTTP %d)", client.status());
    return false;
  }
  tell(Voice::Speaking);
  for (const auto& reply : replies)
    if (!silence && !reply.audio.empty() && !client.play(reply.audio, output)) log_w("Audio incompleto");
  return true;
}

bool announce(meka::Client& client, const std::string& text) {
  const std::string id = client.speech(text);
  if (id.empty()) return false;
  tell(Voice::Speaking);
  return client.play(id, output);
}

void tone() {
  int16_t pcm[kBlock];
  for (int block = 0; block < 50; ++block) {
    for (size_t i = 0; i < kBlock; ++i) pcm[i] = 8000 * std::sin((block * kBlock + i) * 2 * PI * 440 / meka::kSampleRate);
    output(pcm, kBlock);
  }
}

// Graba y repite lo que oyó: prueba el micrófono y el altavoz sin WiFi ni MEKA Core.
void echo() {
  tell(Voice::Listening);
  const size_t n = record();
  Serial.printf("micro: nivel máximo %.0f (una voz pasa de 120)\n", heard);
  if (!n) {
    Serial.println("No te oí: revisa SCK, WS y SD, y que L/R vaya a GND");
    return;
  }
  tell(Voice::Speaking);
  for (size_t at = 0; at < n && output(recording + at, std::min(kBlock, n - at)); at += kBlock) {
  }
}

void task(void*) {
  meka::Client client(net::endpoint(), [](const meka::Endpoint& e) { return net::connect(e, silence); });
  for (Job job;;) {
    xQueueReceive(jobs, &job, portMAX_DELAY);
    std::unique_ptr<std::string> text(job.text);
    stop_recording = silence = false;
    bool ok = true;
    if (job.type == Job::Listen) ok = converse(client);
    else if (job.type == Job::Say) ok = announce(client, *text);
    else if (job.type == Job::Echo) echo();
    else tone();
    quiet();
    tell(ok || silence ? Voice::Idle : Voice::Failed);
  }
}

bool enqueue(Job::Type type, const std::string& text = "") {
  Job job{type, new std::string(text)};
  if (xQueueSend(jobs, &job, 0) == pdTRUE) return true;
  delete job.text;
  return false;
}

}  // namespace

bool begin() {
  jobs = xQueueCreate(2, sizeof(Job));
  states = xQueueCreate(16, sizeof(Voice));
  recording = static_cast<int16_t*>(ps_malloc(kMaxSamples * sizeof(int16_t)));
  if (!recording) {
    log_e("Sin PSRAM: ¿la placa es una N16R8?");
    return false;
  }
  mic.setPins(pin::kMicSck, pin::kMicWs, -1, pin::kMicSd);
  amp.setPins(pin::kAmpBclk, pin::kAmpLrc, pin::kAmpDin);
  // El INMP441 necesita ranuras de 32 bits; el amplificador, la misma muestra en los dos canales
  if (!mic.begin(I2S_MODE_STD, meka::kSampleRate, I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO, I2S_STD_SLOT_LEFT) ||
      !amp.begin(I2S_MODE_STD, meka::kSampleRate, I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_MONO, I2S_STD_SLOT_BOTH))
    return false;
  return xTaskCreatePinnedToCore(task, "voz", 12288, nullptr, 3, nullptr, 0) == pdPASS;
}

bool listen() { return enqueue(Job::Listen); }
void end_listen() { stop_recording = true; }
void hush() { silence = true; }
bool say(const std::string& text) { return enqueue(Job::Say, text); }
bool poll(Voice& state) { return xQueueReceive(states, &state, 0) == pdTRUE; }
float level() { return loudness; }
void test_tone() { enqueue(Job::Tone); }
void test_echo() { enqueue(Job::Echo); }

}  // namespace voice
