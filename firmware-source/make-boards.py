"""Makes the firmware for every other screen from printer-screen.yaml (CrowPanel 5.0, 800x480), so all
screens always run the same pages.

    python make-boards.py          (run from this folder; writes printer-screen-<id>.yaml for each board)

For each board: the hardware sections are swapped for its own (below); on a bigger screen every LVGL
position and size is scaled (x and widths by W/800, y and heights by H/480), fonts grow with it and
downloaded pictures are resized to match; and the screen tells the app what it is (X-Screen-Model),
so the app sends it the right pictures and updates. The ids must match lib/boards.js.
"""
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE / "printer-screen.yaml"
# Characters of the fonts bigger than LVGL's own: the biggest is only used for clocks and percentages, the rest for any text
DIGITS = '" 0123456789:%.-/dhmsDHMS"'
TEXT = "|-\n      " + "".join(chr(c) for c in range(0x21, 0x7f)) + " \u00b0"
BUILTIN = set(range(8, 50, 2))   # LVGL's own Montserrat sizes; bigger ones come from Google Fonts at build time

# ---------------------------------------------------------------------------------------------- hardware
S3_TOUCH_19_20 = """\
i2c:
  sda: GPIO19
  scl: GPIO20
  scan: true

touchscreen:
  - platform: gt911
    id: touch
    update_interval: 16ms
"""

LEDC_GPIO2 = """\
output:
  - platform: ledc
    pin: GPIO2
    id: backlight_pwm
    frequency: 1220Hz

light:
  - platform: monochromatic
    output: backlight_pwm
    id: backlight
    name: Backlight
    restore_mode: ALWAYS_ON
"""

# Waveshare ESP32-S3-Touch-LCD-4.3 / -5B / -7: the backlight, LCD reset and touch reset are on a CH422G
# expander; the display preset switches the backlight on (it can't be dimmed).
WAVESHARE_S3 = """\
# -------------------------------------------------------------------- display
# Waveshare ESP32-S3-Touch-LCD (@MODEL@, preset built into ESPHome). The backlight, LCD reset and
# touch reset are on the CH422G expander; the preset switches the backlight on.
i2c:
  sda: GPIO8
  scl: GPIO9
  scan: true

ch422g:
  - id: io_ex

display:
  - platform: mipi_rgb
    id: main_display
    model: @MODEL@
    update_interval: never
    auto_clear_enabled: false

touchscreen:
  - platform: gt911
    id: touch
    update_interval: 16ms
    interrupt_pin: GPIO4
    reset_pin:
      ch422g: io_ex
      number: 1
"""

P4_7B = """\
esp32:
  variant: esp32p4
  flash_size: 32MB
  cpu_frequency: 360MHz
  framework:
    type: esp-idf
    advanced:
      enable_idf_experimental_features: true

psram:
  speed: 200MHz

logger:
  baud_rate: 0               # the USB port is used for the settings line instead of logs

# The P4 has no radio: Wi-Fi comes from the ESP32-C6 next to it, over SDIO (esp-hosted)
esp32_hosted:
  variant: esp32c6
  active_high: true
  clk_pin: GPIO18
  cmd_pin: GPIO19
  d0_pin: GPIO14
  d1_pin: GPIO15
  d2_pin: GPIO16
  d3_pin: GPIO17
  reset_pin: GPIO54
  slot: 1

# MIPI-DSI PHY power
esp_ldo:
  - channel: 3
    voltage: 2.5V

# "USB TO UART" Type-C port (the one used to install)
uart:
  id: usb
  tx_pin: GPIO37
  rx_pin: GPIO38
  baud_rate: 115200
  rx_buffer_size: 1024

# Backlight: PWM on GPIO32, active low
output:
  - platform: ledc
    pin: GPIO32
    inverted: true
    id: backlight_pwm
    frequency: 5000Hz

light:
  - platform: monochromatic
    output: backlight_pwm
    id: backlight
    name: Backlight
    restore_mode: ALWAYS_ON

# -------------------------------------------------------------------- display
# Waveshare ESP32-P4-WIFI6-Touch-LCD-7B: 7" 1024x600 MIPI-DSI (EK79007), preset built into ESPHome
display:
  - platform: mipi_dsi
    id: main_display
    model: WAVESHARE-ESP32-P4-WIFI6-TOUCH-LCD-7B
    update_interval: never
    auto_clear_enabled: false

# ---------------------------------------------------------------------- touch
i2c:
  sda: GPIO7
  scl: GPIO8
  scan: true

touchscreen:
  - platform: gt911
    id: touch
    update_interval: 16ms
    reset_pin: GPIO23          # INT is not wired; the driver tries both addresses
"""


# The ESP32-C6 that does the Wi-Fi leaves the factory with older firmware (ESP-Hosted 2.x) than ESPHome's driver needs
# (3.x); then every scan comes back empty. The firmware carries the matching image and updates the C6 over SDIO.
# Keep the version in step with the esp_hosted version in ESPHome's esp32_hosted component. Images and checksums:
# https://esphome.github.io/esp-hosted-firmware/manifest/esp32c6.json
C6_VERSION = "3.1.0"
C6_SHA256 = "4ac31b47eb3bf7e239e657173dcb317433a2cc7799a4ec518aeda9856d06d614"
C6_UPDATE = f"""\
# Wi-Fi chip (ESP32-C6) firmware, installed when the chip's own is a major version behind. Only after the screen is set
# up: until then the app may restart the screen at any moment. At most 3 tries, so a failure can't become a restart loop.
update:
  - platform: esp32_hosted
    id: radio_fw
    name: Wi-Fi chip firmware
    type: embedded
    url: https://esphome.github.io/esp-hosted-firmware/v{C6_VERSION}/network_adapter_esp32c6.bin
    sha256: {C6_SHA256}
    on_update_available:
      - if:
          condition:
            lambda: |-
              int have = atoi(x.current_version.c_str());      // 0 = the chip didn't say
              ESP_LOGI("radio", "Wi-Fi chip firmware %s, ours %s, tries %d", x.current_version.c_str(), x.latest_version.c_str(), id(radio_tries));
              return have > 0 && have < atoi(x.latest_version.c_str()) && !id(cfg_ssid).empty() && id(radio_tries) < 3;
          then:
            - lambda: 'id(radio_tries)++; id(updating) = true;'      # shows "Updating... Don't unplug the screen"
            - delay: 2500ms
            - lambda: 'global_preferences->sync();'
            - update.perform: radio_fw
            - lambda: 'if (id(radio_fw).state == update::UPDATE_STATE_AVAILABLE) id(updating) = false;'   # failed; success restarts
"""


def guition_p4(model):
    """Guition JC1060P470 (7" 1024x600 ESP32-P4 + C6). Same SDIO/LDO wiring as the Waveshare 7B.
    Its USB-C port goes to the chip's built-in USB, not to the UART, so settings are taken there too (native_usb.h)."""
    hw = P4_7B.split('# "USB TO UART"')[0].replace("flash_size: 32MB", "flash_size: 16MB")
    hw = hw.replace("      enable_idf_experimental_features: true\n",
                    "      enable_idf_experimental_features: true\n      include_builtin_idf_components:\n        - esp_driver_usb_serial_jtag\n"
                    "    sdkconfig_options:              # reverse_link.h holds several connections at once\n"
                    "      CONFIG_LWIP_MAX_SOCKETS: \"32\"\n      CONFIG_LWIP_MAX_ACTIVE_TCP: \"40\"\n", 1)
    return hw + C6_UPDATE + f"""
uart:
  id: usb
  tx_pin: GPIO37
  rx_pin: GPIO38
  baud_rate: 115200
  rx_buffer_size: 1024

# Backlight: PWM on GPIO23
output:
  - platform: ledc
    pin: GPIO23
    id: backlight_pwm
    frequency: 1000Hz

light:
  - platform: monochromatic
    output: backlight_pwm
    id: backlight
    name: Backlight
    restore_mode: ALWAYS_ON

# -------------------------------------------------------------------- display
# Guition {model} (preset built into ESPHome). The label on the back says if it is a V2.
display:
  - platform: mipi_dsi
    id: main_display
    model: {model}
    update_interval: never
    auto_clear_enabled: false

# ---------------------------------------------------------------------- touch
i2c:
  sda: GPIO7
  scl: GPIO8
  frequency: 400kHz
  scan: true

touchscreen:
  - platform: gt911
    id: touch
    update_interval: 16ms
    reset_pin: GPIO22
    interrupt_pin: GPIO21       # reports 1024 x 600 the same way round as the picture: no transform
"""


def guition_p4_10(model):
    """Guition JC8012P4A1 (10.1" ESP32-P4 + C6): the 7" board's wiring with an 800x1280 panel, used on its side (LVGL
    turns it, see "rotation" below), and a GSL3680 touch chip that needs its firmware loaded (ESPHome does that)."""
    hw = guition_p4(model)
    hw = hw.replace(f"    model: {model}\n", f"    model: {model}\n    reset_pin: GPIO27\n", 1)
    hw = hw.replace("The label on the back says if it is a V2.", "800x1280, turned by LVGL.", 1)
    start = hw.index("touchscreen:\n")
    return hw[:start] + """touchscreen:
  - platform: gsl3670
    id: touch
    model: GUITION-JC8012P4A1
"""


def sunton(model, touch_extra=""):
    return LEDC_GPIO2 + f"""
# -------------------------------------------------------------------- display
# Sunton / Guition {model} (preset built into ESPHome)
display:
  - platform: mipi_rgb
    id: main_display
    model: {model}
    update_interval: never
    auto_clear_enabled: false

""" + S3_TOUCH_19_20 + touch_extra


# replace: the sections taken out of printer-screen.yaml; hw: what goes in their place (where "output" was,
# or "esp32" when that is replaced too). The CrowPanel itself is printer-screen.yaml.
S3_DISPLAY = {"output", "light", "display", "i2c", "touchscreen"}
BOARDS = {
    "sunton-8048s050": dict(w=800, h=480, title='Sunton / Guition ESP32-8048S050 5" (800x480)', replace=S3_DISPLAY,
                            hw=sunton("ESP32-8048S050")),
    "sunton-8048s070": dict(w=800, h=480, title='Sunton / Guition ESP32-8048S070 7" (800x480)', replace=S3_DISPLAY,
                            hw=sunton("ESP32-8048S070", "    reset_pin: GPIO38          # INT is not wired; the driver tries both addresses\n")),
    "ws-s3-4.3": dict(w=800, h=480, title='Waveshare ESP32-S3-Touch-LCD-4.3 (800x480)', replace=S3_DISPLAY,
                      hw=WAVESHARE_S3.replace("@MODEL@", "ESP32-S3-TOUCH-LCD-4.3")),
    "ws-s3-7": dict(w=800, h=480, title='Waveshare ESP32-S3-Touch-LCD-7 (800x480)', replace=S3_DISPLAY,
                    hw=WAVESHARE_S3.replace("@MODEL@", "ESP32-S3-TOUCH-LCD-7-800X480")),
    "ws-s3-5b": dict(w=1024, h=600, title='Waveshare ESP32-S3-Touch-LCD-5B (1024x600)', replace=S3_DISPLAY,
                     hw=WAVESHARE_S3.replace("@MODEL@", "WAVESHARE-5-1024X600")),
    "p4-7b": dict(w=1024, h=600, title='Waveshare ESP32-P4-WIFI6-Touch-LCD-7B (1024x600)',
                  replace={"esp32", "psram", "logger", "uart"} | S3_DISPLAY, hw=P4_7B),
    "jc1060p470": dict(w=1024, h=600, title='Guition JC1060P470 7" (1024x600)',
                       native_usb=True,
                       replace={"esp32", "psram", "logger", "uart"} | S3_DISPLAY, hw=guition_p4("JC1060P470")),
    "jc1060p470-v2": dict(w=1024, h=600, title='Guition JC1060P470 V2 7" (1024x600)',
                          native_usb=True,
                          replace={"esp32", "psram", "logger", "uart"} | S3_DISPLAY, hw=guition_p4("JC1060P470-V2")),
    # V3 = rev3 chip and the newer LCD, which is the V2's display preset. The first build and the V2 have an older chip
    # (v1.x), which needs a firmware of its own (engineering_sample: true).
    "jc8012p4a1-v3": dict(w=1280, h=800, title='Guition JC8012P4A1 V3 10.1" (1280x800)', native_usb=True, rotation=270,
                          replace={"esp32", "psram", "logger", "uart"} | S3_DISPLAY, hw=guition_p4_10("JC8012P4A1-V2")),
}


# ---------------------------------------------------------------------------------------------- making
def sections(text):
    """Top-level YAML sections, each with the comment lines just above it."""
    out, cur, lead = [], None, []
    for line in text.splitlines(keepends=True):
        m = re.match(r"^([a-z_0-9]+):", line)
        if m:
            cur = [m.group(1), lead + [line]]; out.append(cur); lead = []
        elif cur is None or (line.startswith("#") or not line.strip()) and not line.startswith(" "):
            lead.append(line)
        else:
            cur[1].extend(lead); lead = []; cur[1].append(line)
    return out, lead


def make(bid, b, text):
    sx, sy = b["w"] / 800, b["h"] / 480
    sf = min(sx, sy)
    big = set()

    def font(size):
        n = round(size * sf)
        if n in BUILTIN:
            return f"montserrat_{n}"
        if n <= 48:
            return f"montserrat_{n + 1}"
        big.add(n)
        return f"big_{n}"

    def scale_lvgl(body):
        res = []
        for line in body.splitlines(keepends=True):
            m = re.match(r"^(\s+)(x|y|width|height|radius|border_width|shadow_width|pad_all|pad_top|pad_bottom|pad_left|pad_right): (-?\d+)(\s*(#.*)?)$", line.rstrip("\n"))
            if m:
                k, v = m.group(2), int(m.group(3))
                f = sx if k in ("x", "width", "pad_left", "pad_right") else sy if k in ("y", "height") else sf
                line = f"{m.group(1)}{k}: {round(v * f)}{m.group(4) or ''}\n"
            fm = re.search(r"montserrat_(\d+)", line)
            if fm:
                line = line.replace(fm.group(0), font(int(fm.group(1))))
            res.append(line)
        return "".join(res)

    secs, tail = sections(text)
    first = "esp32" if "esp32" in b["replace"] else "output"
    out = []
    for name, lines in secs:
        if name in b["replace"]:
            if name == first:
                out.append(b["hw"].rstrip("\n") + "\n\n")
            continue
        body = "".join(lines)
        if name == "esphome":
            if "esp32" in b["replace"]:
                body = re.sub(r"  platformio_options:\n(    .*\n)+", "", body)
            # each board builds in its own folder (they all share the device name); the 7B kept the default one
            body = body.replace("  name_add_mac_suffix: true\n", f"  name_add_mac_suffix: true\n  build_path: build/{'printer-screen' if bid == 'p4-7b' else bid}\n", 1)
            if b.get("native_usb"):
                body = body.replace("  project:\n", "    - native_usb.h\n    - reverse_link.h\n  project:\n", 1)
        elif name == "globals" and "radio_fw" in b["hw"]:
            body = body.rstrip("\n") + "\n  - id: radio_tries          # times the Wi-Fi chip's update was started\n    type: int\n    restore_value: true\n    initial_value: \"0\"\n\n"
        elif name == "script" and "radio_fw" in b["hw"]:
            # new settings (also after installing again) give the Wi-Fi chip's update 3 more tries
            body = body.replace("      - lambda: 'global_preferences->sync();'", "      - lambda: 'id(radio_tries) = 0; global_preferences->sync();'", 1)
        elif name == "online_image" and (sx, sy) != (1, 1):
            body = re.sub(r"resize: (\d+)x(\d+)", lambda m: f"resize: {round(int(m.group(1)) * (sx if m.group(1) == '800' else sf))}x{round(int(m.group(2)) * (sy if m.group(1) == '800' else sf))}", body)
        elif name == "lvgl" and (sx, sy) != (1, 1):
            body = scale_lvgl(body)
            if b.get("rotation"):
                body = body.replace("  buffer_size: 50%\n", f"  buffer_size: 50%\n  rotation: {b['rotation']}\n", 1)
        out.append(body)
    doc = "".join(out) + "".join(tail)
    if doc.count("  board_id: crowpanel5 ") != 1 or doc.count("// @board-details\n") != 1:
        sys.exit("printer-screen.yaml needs one board_id line and one @board-details line")
    doc = re.sub(r"  board_id: crowpanel5 .*", f"  board_id: {bid}", doc)
    if b.get("native_usb"):
        doc = doc.replace("// @board-details\n", 'if (linked) app = "connects to this screen on port 47866";\n'
                          '            radio = ", Wi-Fi chip firmware " + id(radio_fw).update_info.current_version;\n')
    if doc.count("X-Screen-Version: ${fw_version}") != 1:
        sys.exit("expected exactly one X-Screen-Version header in printer-screen.yaml")
    doc = re.sub(r"^(\s+)X-Screen-Version: \$\{fw_version\}\n", lambda m: m.group(0) + f"{m.group(1)}X-Screen-Model: {bid}\n", doc, flags=re.M)
    if big:
        fonts = "font:\n" + "".join(
            f"  - file: \"gfonts://Montserrat@500\"\n    id: big_{s}\n    size: {s}\n    bpp: 4\n    glyphs: {DIGITS if s >= round(48 * sf) else TEXT}\n" for s in sorted(big))
        doc = doc.replace("\nlvgl:\n", "\n" + fonts + "\nlvgl:\n", 1)
    head = "# Printer Screens - universal firmware for a 5\" 800x480 ESP32-S3 touchscreen\n# (Elecrow CrowPanel 5.0 pin map)."
    if head not in doc:
        sys.exit("the first lines of printer-screen.yaml changed; update make-boards.py")
    doc = doc.replace(head, f"# Printer Screens - firmware for the {b['title']}.\n# MADE BY make-boards.py FROM printer-screen.yaml: edit that file, then run the script.\n#", 1)
    (HERE / f"printer-screen-{bid}.yaml").write_text(doc, encoding="utf-8", newline="\n")
    return big


def main():
    text = SRC.read_text(encoding="utf-8")
    only = sys.argv[1:]
    for bid, b in BOARDS.items():
        if only and bid not in only:
            continue
        big = make(bid, b, text)
        print(f"printer-screen-{bid}.yaml{'  big fonts ' + str(sorted(big)) if big else ''}")


if __name__ == "__main__":
    main()
