// The ESP32-P4's built-in USB port (USB-Serial/JTAG), for boards whose USB-C socket goes there instead of to a
// USB-to-serial chip. The settings line (PSHELLO / PSCFG) is taken on it as well as on the UART.
#pragma once
#include <cstdint>
#include <cstring>
#include "driver/usb_serial_jtag.h"
#include "freertos/FreeRTOS.h"

#define PS_NATIVE_USB

namespace native_usb {

inline bool ready() {
  static const bool ok = [] {
    usb_serial_jtag_driver_config_t cfg = {};
    cfg.tx_buffer_size = 256;
    cfg.rx_buffer_size = 1024;
    return usb_serial_jtag_driver_install(&cfg) == ESP_OK;
  }();
  return ok;
}

inline bool read(uint8_t *c) { return ready() && usb_serial_jtag_read_bytes(c, 1, 0) == 1; }

// Gives up after a moment when no computer is reading
inline void write(const char *s) {
  if (ready()) usb_serial_jtag_write_bytes(s, strlen(s), pdMS_TO_TICKS(20));
}

}  // namespace native_usb
