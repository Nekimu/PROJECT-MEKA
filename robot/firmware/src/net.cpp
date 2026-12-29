#include <WebSocketsClient.h>
#include <WiFi.h>

#include "hw.h"
#if __has_include("secrets.h")
#include "secrets.h"
#else
#error "Copia include/secrets.example.h como include/secrets.h y rellénalo"
#endif

namespace net {
namespace {

WebSocketsClient ws;
QueueHandle_t events;
std::atomic<bool> connected{false};

void on_ws(WStype_t type, uint8_t* payload, size_t length) {
  if (type == WStype_CONNECTED) {
    connected = true;
    ws.sendTXT("{\"type\":\"client.hello\",\"data\":{\"client\":\"robot\"}}");
    log_i("Conectado a MEKA Core");
  } else if (type == WStype_DISCONNECTED) {
    connected = false;
  } else if (type == WStype_TEXT) {
    auto* e = new meka::Event(meka::parse_event(reinterpret_cast<const char*>(payload), length));
    if (e->type == meka::Event::None || xQueueSend(events, &e, 0) != pdTRUE) delete e;
  }
}

void task(void*) {
  for (;; vTaskDelay(pdMS_TO_TICKS(10))) {
    if (WiFi.status() == WL_CONNECTED) ws.loop();
    else connected = false;
  }
}

struct NetStream : meka::Stream {
  NetworkClient client;
  const std::atomic<bool>& cancel;
  explicit NetStream(const std::atomic<bool>& c) : cancel(c) {}
  ~NetStream() override { client.stop(); }

  bool write(const uint8_t* data, size_t n) override {
    while (n) {
      if (cancel) return false;
      const size_t sent = client.write(data, n);
      if (!sent) return false;
      data += sent;
      n -= sent;
    }
    return true;
  }
  int read(uint8_t* data, size_t n) override {
    for (const uint32_t start = millis(); millis() - start < cfg::kReplyTimeoutMs; vTaskDelay(1)) {
      if (cancel) return -1;
      if (client.available() > 0) return client.read(data, n);
      if (!client.connected()) return 0;
    }
    return -1;
  }
};

}  // namespace

meka::Endpoint endpoint() {
  meka::Endpoint e;
  e.host = MEKA_HOST;
  e.port = MEKA_PORT;
  e.token = MEKA_TOKEN;
  return e;
}

void begin() {
  events = xQueueCreate(16, sizeof(meka::Event*));
  if (!MEKA_TOKEN[0]) log_e("Falta MEKA_TOKEN en include/secrets.h");
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  // El token va en la cabecera: en la URL acabaría en los registros. Y sin «Origin», que es de webs
  static const std::string bearer = std::string("Bearer ") + MEKA_TOKEN;
  ws.begin(MEKA_HOST, MEKA_PORT, "/v1/events", "");
  ws.setAuthorization(bearer.c_str());
  ws.setExtraHeaders("");
  ws.setReconnectInterval(5000);
  ws.enableHeartbeat(20000, 5000, 2);
  ws.onEvent(on_ws);
  xTaskCreatePinnedToCore(task, "eventos", 8192, nullptr, 2, nullptr, 0);
}

bool online() { return connected; }

std::string wifi() {
  if (WiFi.status() != WL_CONNECTED) return "sin conexión";
  return std::string(WiFi.localIP().toString().c_str()) + " (" + std::to_string(WiFi.RSSI()) + " dBm)";
}

bool poll(meka::Event& event) {
  meka::Event* e = nullptr;
  if (xQueueReceive(events, &e, 0) != pdTRUE) return false;
  event = std::move(*e);
  delete e;
  return true;
}

std::unique_ptr<meka::Stream> connect(const meka::Endpoint& endpoint, const std::atomic<bool>& cancel) {
  std::unique_ptr<NetStream> s(new NetStream(cancel));
  if (!s->client.connect(endpoint.host.c_str(), endpoint.port, 5000)) return nullptr;
  s->client.setNoDelay(true);
  return s;
}

}  // namespace net
