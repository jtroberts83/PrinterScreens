# AGENTS.md: a guide to this repo for AI coding agents

This file is for AI coding agents (Claude Code, Codex, Gemini CLI, Copilot, Cursor, …) and for people new to the code.
It explains what the project does, how the parts fit together and where to look when something breaks.
`CLAUDE.md` and `GEMINI.md` just point here.

## 1. What this is

**Printer Screens** is a Windows tray app built with Electron and plain JavaScript. It does two jobs:

1. **ESP32 touchscreens.** It installs firmware onto cheap ESP32 touchscreens over USB, sends them Wi-Fi and server
   settings, then serves each screen its printer's status, thumbnail and camera pictures over HTTP on the home network.
   No Home Assistant and no ESPHome install are needed by the user.
2. **Print Monitor.** A desktop and web dashboard for every printer: live state, cameras, layer preview, alerts, and
   (0.6.0) print controls such as speed, flow, fans, temperatures and pause-at-layer.

It talks to printers that run Klipper + **Moonraker** (HTTP/WebSocket API, port 7125). The author's printers are
Snapmaker U1s on paxx12 firmware, but any Moonraker printer works.

It can also run without Electron as a **Docker/headless server** (`server/headless.js`) that serves the same web UI.

License GPL-3.0-or-later. Repo: https://github.com/jtroberts83/PrinterScreens

## 2. Layout

```
main.js              Electron main process: tray, windows, registers IPC handlers from lib/core.js + Electron-only ones
preload.js           window.app (raw {ok,value}) and window.advisor (unwrapped) bridges for the UI
screen-preload.js    preload for the "virtual screen" window
lib/
  core.js            createCore(): Store + Log + ScreenServer + MonitorHost; ALL shared handlers (Electron and Docker)
  server.js          ScreenServer: the HTTP server the ESP32 screens talk to (port 47865 by default)
  screen-link.js     ScreenLink: outgoing connections to screens that can't reach this computer (see §4)
  moonraker.js       per-printer Moonraker client used for the screens (state, thumbnails, webcams, actions)
  boards.js          the list of supported touchscreens (ids MUST match firmware-source/make-boards.py)
  store.js           config.json in the user-data folder (printers, keys, port, pages…)
  log.js             printer-screens.log, verbose mode, clean(): strips secrets/IPs/user names from logs
  resolve.js         printer host names -> IPv4 (DNS, own mDNS query, .local/.lan suffixes)
  discover.js        "Find printers on my network": probes the LAN for Moonraker on :7125 (read-only)
  updater.js         self-update from GitHub releases (skips drafts and prereleases)
  firewall.js wifi.js window-state.js layers*.js splash/
monitor/             Print Monitor back end: watch.js (one per printer, WebSocket), hub.js (frames), camera.js
                     (snapshot polling, retry/fallback), tune.js (validated G-code for controls), health.js, notify.js,
                     smtp.js, preview.js, compare.js
server/              headless.js (Docker: POST /api/ipc/<name>, GET /api/live SSE, Basic auth), shrink.js (jpeg-js)
ui/
  index.html         main window; ui.src.js -> bundled into ui.js (esbuild, includes esptool-js)  ← screen setup
  serial.mjs         sendSettings(): the USB settings handshake with a screen (see §4)
  web-bridge.js      browser stand-in for preload.js when served by Docker
  monitor/           Print Monitor UI (monitor.js, ps-tune.js, ps-add.js, ps-settings.js, ps-help.js, derive.js…)
firmware/            prebuilt firmware: printer-screen-<board>.bin (full flash, address 0) and .ota.bin (app only)
firmware-source/     ESPHome YAML: printer-screen.yaml (CrowPanel 5", the master) + make-boards.py (generates the rest)
test/                node:test suites (server, monitor, updater, headless, v060)
tools/               build_release.py (Windows zip) + launcher/Launcher.cs (tiny exe that starts app/)
docs/docker.md       Docker / Unraid / Proxmox guide
docs/network.md      who connects to whom, ports and firewall rules (diagram: docs/images/network-paths.svg)
.github/workflows/   ci.yml (tests + `esphome config` on every YAML), codeql, dependency audit, gitleaks,
                     docker.yml (image to ghcr.io on v* tags), release-scan.yml (ClamAV + SHA256SUMS on releases)
```

Runtime dependencies: `ws`, `jpeg-js`. Dev: `electron` 45, `esbuild`, `esptool-js` 0.7.1 (bundled into `ui/ui.js`),
`@electron/packager`, `@fontsource/montserrat`.

## 3. Running and testing

```
npm ci
npm run build          # only after editing ui/ui.src.js or ui/serial.mjs (rebuilds ui/ui.js)
npm start              # electron .
npm test               # node --test (or: node --test test/*.test.js)
```

Useful environment variables:
- `PS_USER_DATA=<dir>` uses a separate settings folder. This leaves the user's real copy alone and stops the copy
  touching Windows start-up.
- `PS_NO_UPDATE_CHECK=1` turns off the update check.

The normal settings folder is `%APPDATA%\Printer Screens` (`config.json`, `printer-screens.log`).

**Logs.** Turn on Settings → Diagnostics → *Verbose logging*. "Copy the log" gives a cleaned copy that is safe to paste
into an issue. Screen setup steps are logged with the prefix `screen setup:`, and every request a screen makes is
logged as `screen <name>: GET state (model …, version …) from <ip>`.

**Safety rule.** Never send G-code, pause, resume or cancel to a real printer while testing. Test write features
against a mock Moonraker.

## 4. How a screen gets set up (the part most likely to break on a new board)

Code: `ui/ui.src.js` `run()`, `ui/serial.mjs`, `lib/core.js` handler `screen-setup`, and the firmware YAML.

1. The user picks the **board type** from `lib/boards.js`. Only boards that have a `.bin` file in `firmware/` are listed.
2. `navigator.serial.requestPort()` (Web Serial in Electron; `main.js` shows its own port picker through `onPorts`).
3. **Install (flash):** `esptool-js` `ESPLoader.main()` at 460800 baud.
   - It checks that the chip name contains the board's `chip` (`ESP32-S3` or `ESP32-P4`). If not, it stops with
     "That device is a …".
   - Then `writeFlash` of `printer-screen-<id>.bin` at address **0**, keeping the flash mode, frequency and size.
   - Then a restart: P4 boards use `chip.watchdogReset`; other boards use `loader.after('hard_reset')` (an RTS pulse).
   - If connecting fails, the user is told to hold BOOT while clicking Install.
4. **Settings over USB** (`sendSettings`, 115200 baud, newline-ended text lines):
   - The app sends `PSHELLO` and the screen answers `PSREADY`.
   - The app sends `PSCFG {"ssid":"..","pass":"..","url":"http://<pc-ip>:47865","id":"<printer id>","key":"<screen key>"}`.
   - The screen answers `PSOK` and restarts, or `PSERR <reason>`.
   - The screen only answers once the new firmware is running. Because boards wire reset differently, the app tries
     3 ways in turn: an RTS pulse (6 tries), both lines released (3 tries), lines left alone (2 tries).
   - After that it asks the user to press RST or replug, and watches for the same USB VID/PID for 120 s.
   - The final error is **"The screen didn't answer…"**.
5. The screen joins Wi-Fi and polls the app. `lib/core.js` then sees `screenSeen` and setup reports "Done".

**Firmware side** (`firmware-source/printer-screen.yaml`):
- `logger: baud_rate: 0`, because the UART carries the settings line instead of logs. **The firmware prints no logs
  over USB.** To debug the firmware itself, build a test copy with the logger on a different UART or with a baud rate.
- `uart: id: usb` is **UART0 on GPIO43 (TX) / GPIO44 (RX)** on ESP32-S3 boards, and GPIO37/38 on P4 boards. The settings
  line only reaches the screen through the port wired to that UART, which is usually a CH340/CP2102 USB-to-serial chip.
  - On boards with two USB-C ports (Waveshare), use the **UART** port. `boards.js` has a `port` hint for these.
  - The ESP32-S3's native USB (USB-Serial-JTAG, GPIO19/20) can flash firmware, but it **will never** carry
    `PSHELLO`/`PSCFG`.
  - **Guition JC1060P470 (P4):** its USB-C port is the chip's built-in USB. `native_usb.h` (added by `make-boards.py` when a
    board has `native_usb=True`) makes the firmware take `PSHELLO`/`PSCFG` there as well as on the UART.
  - Opening or closing a chip's built-in USB port restarts the chip. Reopening it in a loop looks like a reboot loop.
  - So "flashing works but the screen never answers" usually means the wrong port, or a board whose USB goes to the
    native USB rather than UART0.
- The settings are stored in `globals` that keep their values across restarts (`cfg_ssid`, `cfg_pass`, `cfg_url`,
  `cfg_id`, `cfg_key`). `on_boot` hands the Wi-Fi details to ESPHome.
- The screen identifies itself with the headers `X-Screen-Model: <board id>` and `X-Screen-Version: <fw_version>`, and
  authenticates with `X-Screen-Key`.

**Screen ⇄ app HTTP API** (`lib/server.js`, all under `/screen/<printerId>/`; a wrong key gets a 404):

| Request | What it does |
| --- | --- |
| `GET state` | Every 2 s: status JSON (state, pct, temps, `ends_day`/`ends_time`, page rotation `seq`, `fw` md5 when an update is offered) |
| `GET detail` | Every 10 s: toolheads, filament, stats |
| `GET thumb.png`, `layers.png`, `cam1.jpg`, `cam2.jpg` | Pictures, resized to the board's size |
| `GET fw/<key>.bin` | OTA update (the key is in the path because the updater can't send headers) |
| `POST action/pause` · `resume` · `cancel` | Print actions from the screen's buttons, confirmed on the screen |

**Several printers on one screen** (`printer.group = { ids, view }`, `groupOf()` in `lib/server.js` ⇄ `firmware-source/overview.h`):
- `state` then also has `multi` (view and a short list of printers) and `me` (whose state this is). `?p=<printer id>` on
  `state`, `detail`, the pictures and `action/…` picks one of the group; any other id gets a 404.
- `GET wall.jpg`: the first camera of each printer in one JPEG (`lib/wall.js`, joined in a worker). `cells()` there and
  `place_()` in `overview.h` must give the same places.
- **Actions must name the printer.** With a group, `action/…` without `?p=` is refused (409). The firmware sends the printer
  whose state is on the home page (`shown`, kept in `ask_for` while the question is open), and turns the buttons off when
  another printer is opened until its state has arrived. Keep it that way: the wrong printer must never be paused.

**Screens the app connects to** (`lib/screen-link.js` ⇄ `firmware-source/reverse_link.h`; Guition ESP32-P4 boards only so far, `link: true` in `boards.js`):
- For printers with `screenLink` and `screenHost`, the app keeps 4 connections waiting on the screen's TCP port 47866.
  Setup gives the screen the server address `http://127.0.0.1:47867`: its own relay, which puts each of its normal HTTP
  requests on a waiting connection and keeps it for the next one. The app hands that socket to `ScreenServer.serve()`, so the API above is the same.
- Login: HMAC-SHA256 both ways over two nonces with the screen's key. After that it is plain HTTP with `X-Screen-Key`, as
  without the link: someone able to capture traffic between the two can read the key.
- **Don't go back to one connection per request.** A router between the two can drop a new connection from a port number it
  still remembers; the packet never reaches the screen, the waiting connections run out and the screen stalls for up to 10 s
  (measured: 2 stalls in 12 minutes; none in 15 with reuse). The relay finds the end of an answer by its `Content-Length`,
  so every answer of `lib/server.js` needs one.
- `acceptScreens: false` in `config.json` ("Let screens connect to this computer" off) means no listening port at all.
- The "not connected" page shows details (`info_lbl`). `${board_id}` and `// @board-details` are filled in by
  `make-boards.py`. Never put the Wi-Fi password or the key there.

## 5. Supported boards and adding a new one

`lib/boards.js` ⇄ `firmware-source/make-boards.py` `BOARDS` (the ids must match).

| id | Board | Chip | Size |
| --- | --- | --- | --- |
| crowpanel5 | Elecrow CrowPanel 5.0" (tested by the author) | S3 | 800×480 |
| sunton-8048s050 | Sunton/Guition ESP32-8048S050 5" | S3 | 800×480 |
| sunton-8048s070 | Sunton/Guition ESP32-8048S070 7" | S3 | 800×480 |
| ws-s3-4.3 / ws-s3-7 | Waveshare ESP32-S3-Touch-LCD-4.3 / -7 (use the UART port) | S3 | 800×480 |
| ws-s3-5b | Waveshare ESP32-S3-Touch-LCD-5B | S3 | 1024×600 |
| jc1060p470 / -v2 | Guition JC1060P470 7" (P4 + C6 for Wi-Fi); -v2 tested on a board labelled V3 | P4 | 1024×600 |
| jc8012p4a1-v3 | Guition JC8012P4A1 V3 10.1" (P4 rev3 + C6); 800×1280 panel turned by LVGL (`rotation` in `BOARDS`), GSL3680 touch; tested | P4 | 1280×800 |
| p4-7b | Waveshare ESP32-P4-WIFI6-Touch-LCD-7B | P4 | 1024×600 |

**`make-boards.py`** reads `printer-screen.yaml` and, for each board, replaces the hardware sections
(`output`, `light`, `display`, `i2c`, `touchscreen`, and for P4 boards also `esp32`, `psram`, `logger`, `uart`).
It also scales every LVGL position, size and font from 800×480 to the board's size, and writes
`printer-screen-<id>.yaml`.
- **Never edit the generated YAMLs.** Edit `printer-screen.yaml` or `make-boards.py`, then run
  `python make-boards.py` from `firmware-source/`.
- Most displays use ESPHome's built-in presets (`mipi_rgb` / `mipi_dsi` `model:`), so a board that isn't in ESPHome's
  preset list needs explicit pins.

**Adding a board:**
1. Find its pin map: devices.esphome.io, the maker's ESPHome or Arduino demo, or the schematic. You need the display
   (RGB/DSI pins or a preset name), touch (GT911 I2C pins, reset and interrupt), the backlight pin, the PSRAM mode
   (octal/quad) and flash size, and **which UART the USB port is wired to**.
2. Add an entry to `BOARDS` in `make-boards.py`, plus a `uart:` override if the USB bridge is not on GPIO43/44.
3. Add the matching entry to `lib/boards.js`.
4. Build the firmware (§6) and put `printer-screen-<id>.bin` and `.ota.bin` in `firmware/`.

## 6. Building firmware

- ESPHome **2026.12.2** (the same version CI checks with: `pip install esphome==2026.12.2`).
- On Windows, build from **PowerShell or cmd**, not Git Bash/MSYS (ESP-IDF refuses MSYS).

```
python -m venv esphome-venv && esphome-venv\Scripts\pip install esphome==2026.12.2
cd firmware-source
python make-boards.py
..\esphome-venv\Scripts\esphome compile printer-screen-sunton-8048s070.yaml
```

From the build output (`.esphome/build/<id>/build/`, where `<id>` is the board id, or `printer-screen` for p4-7b and crowpanel5):
- copy `firmware.factory.bin` to `firmware/printer-screen-<id>.bin` (full image, flashed at 0x0);
- copy `firmware.ota.bin` to `firmware/printer-screen-<id>.ota.bin`.

Bump `fw_version` in `printer-screen.yaml` and in `firmware/version.txt` together. The app offers "Update screen" when
the version a screen reports differs from `firmware/version.txt`.

For quick hardware checks without the app, flash with `esptool.py --chip esp32s3 write_flash 0 <bin>`. Then open the
port at 115200 in any serial terminal and type `PSHELLO` + Enter. A working firmware on the right port prints
`PSREADY`.

## 7. Troubleshooting map

| Symptom | Where to look |
| --- | --- |
| Board not in the list | `lib/boards.js` and whether `firmware/printer-screen-<id>.bin` exists |
| "Could not start the installer" | Wrong port, a charge-only cable, a missing CH340 driver, or the screen needs BOOT held. `ESPLoader.main()` in `ui/ui.src.js` |
| "That device is a … but … has an …" | Wrong board type picked (chip check) |
| Flash OK, then "The screen didn't answer" | §4: the restart didn't happen (press RST), the wrong USB port (UART vs native USB), or the board's UART isn't GPIO43/44. Test by hand with `PSHELLO` |
| `PSERR …` | Firmware rejected the settings: the SSID must be ≤32 bytes, the password ≤64 bytes, the URL must start with `http://` and be ≤90 chars (`printer-screen.yaml` around the `PSCFG` parser) |
| Screen says "Connecting to Wi-Fi" | Wrong SSID or password, or a 5 GHz-only network (the ESP32 is 2.4 GHz only) |
| Guition P4: "No networks found", log says `major version mismatch` | The ESP32-C6's own firmware is older than the `esp_hosted` version in ESPHome. `C6_UPDATE` in `make-boards.py` updates it after setup (at most 3 tries, `radio_tries`). When ESPHome is upgraded, move `C6_VERSION` and `C6_SHA256` along |
| Screen says "Waiting for computer" | The PC firewall is blocking port 47865 (the app offers "Allow screens to connect"), or the PC's IP changed (re-send the settings) |
| Black screen / garbled picture / touch dead | The display or touch section for that board in `make-boards.py` (pins, `invert_colors`, `color_order`, `pclk_frequency`, GT911 address 0x5D/0x14, reset pin) |
| Camera "HTTP 500" / unavailable | `monitor/camera.js` (3 failures before an error, fallback snapshot) and `lib/moonraker.js` `camera()` |
| Printer added by name fails | `lib/resolve.js`. Snapmaker U1s all call themselves `lava` and don't announce mDNS, so use the IP or "Find printers" |

## 8. Conventions

- Plain CommonJS in the back end; small dependency-free modules. User-facing text is short, plain English.
- Every shared feature is a handler in `lib/core.js`, so it works in both Electron (IPC via `preload.js`) and Docker
  (`/api/ipc/<name>`). Add Electron-only things in `main.js` `registerIpc`.
- Never log secrets: route log text through `lib/log.js` `clean()`.
- `ui/ui.js` is generated. Edit `ui/ui.src.js` or `ui/serial.mjs` and run `npm run build`.
- Each PR updates `CHANGELOG.md`. Branch protection on `main` needs a PR with green CI.
