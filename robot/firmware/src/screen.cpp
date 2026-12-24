#define LGFX_USE_V1
#include <LovyanGFX.hpp>

#include "hw.h"

namespace screen {
namespace {

class Panel : public lgfx::LGFX_Device {
  lgfx::Panel_ILI9341 panel_;
  lgfx::Bus_SPI bus_;

 public:
  Panel() {
    auto bus = bus_.config();
    bus.spi_host = SPI2_HOST;
    bus.spi_mode = 0;
    bus.freq_write = 40000000;
    bus.spi_3wire = false;
    bus.use_lock = true;
    bus.dma_channel = SPI_DMA_CH_AUTO;
    bus.pin_sclk = pin::kTftSck;
    bus.pin_mosi = pin::kTftMosi;
    bus.pin_miso = -1;
    bus.pin_dc = pin::kTftDc;
    bus_.config(bus);
    panel_.setBus(&bus_);
    auto cfg = panel_.config();
    cfg.pin_cs = pin::kTftCs;
    cfg.pin_rst = -1;  // Al pin EN de la placa
    cfg.pin_busy = -1;
    cfg.panel_width = 240;
    cfg.panel_height = 320;
    cfg.readable = false;
    cfg.bus_shared = false;
    panel_.config(cfg);
    setPanel(&panel_);
  }
};

Panel tft;
LGFX_Sprite canvas(&tft);
std::atomic<meka::Look> wanted{meka::Look::Offline};

void task(void*) {
  meka::Face face;
  uint32_t before = millis();
  for (TickType_t wake = xTaskGetTickCount();; xTaskDelayUntil(&wake, pdMS_TO_TICKS(50))) {
    if (face.look() != wanted) face.show(wanted);
    const uint32_t now = millis();
    face.update(now - before, voice::level());
    before = now;
    meka::draw_face(canvas, face.pose(), face.look(), face.clock());
    canvas.pushSprite(0, 0);
  }
}

}  // namespace

bool begin() {
  // La luz, encendida o apagada: los 8 canales PWM ya los usan los servos y los motores
  pinMode(pin::kTftLight, OUTPUT);
  if (!tft.init()) return false;
  tft.setRotation(cfg::kScreenRotation);
  tft.fillScreen(0x000000u);
  digitalWrite(pin::kTftLight, HIGH);
  canvas.setPsram(true);
  canvas.setColorDepth(16);
  if (!canvas.createSprite(meka::kScreenW, meka::kScreenH)) return false;
  return xTaskCreatePinnedToCore(task, "cara", 8192, nullptr, 1, nullptr, 1) == pdPASS;
}

void show(meka::Look look) { wanted = look; }

}  // namespace screen
