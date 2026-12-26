# Printer Screens 0.4
Shows a 3D printer's status on an ESP32 touchscreen, without Home Assistant.
Works with printers that run Klipper with Moonraker, including the Snapmaker U1.

The app installs the firmware over USB, sends the screen its Wi-Fi settings, then stays in the system tray and feeds it.
The window is also a Print Monitor for all your printers:
- **All printers**: every printer side by side with its camera, progress, time left, when it finishes ("Today at 4:35 PM") and toolheads.
- **One tab per printer**: live camera (second camera, flip, rotate), slicer picture and layer-by-layer preview, times, every
  toolhead, bed, chamber, fans, speed, stat tiles, and pause / resume / cancel (each asks first).
- **Timelapses**, **Final photos** (taken at 99 % while the print is still on the bed, kept on this computer),
  **Toolhead health** (U1 toolchange retries and failures), **Stats** (lifetime totals, prints per day, print history).
- **Screens**: add printers and set up the touchscreens. **Settings**: cameras, final photo, temperatures, Windows alerts.

Screens (choose the type when you set one up; each gets its own firmware, pictures sized for it and its own updates):
| Screen | Chip | Size | Tried on a real screen |
|---|---|---|---|
| Elecrow CrowPanel 5.0" | ESP32-S3 | 800 x 480 | yes |
| Sunton / Guition ESP32-8048S050 (5") | ESP32-S3 | 800 x 480 | not yet |
| Sunton / Guition ESP32-8048S070 (7") | ESP32-S3 | 800 x 480 | not yet |
| Waveshare ESP32-S3-Touch-LCD-4.3 | ESP32-S3 | 800 x 480 | not yet |
| Waveshare ESP32-S3-Touch-LCD-7 | ESP32-S3 | 800 x 480 | not yet |
| Waveshare ESP32-S3-Touch-LCD-5B | ESP32-S3 | 1024 x 600 | not yet |
| Guition JC1060P470 / JC1060P470 V2 (7") | ESP32-P4 + C6 | 1024 x 600 | not yet |
| Waveshare ESP32-P4-WIFI6-Touch-LCD-7B (7") | ESP32-P4 + C6 | 1024 x 600 | not yet |

The untested screens use ESPHome's own display presets; the touch and backlight pins come from the makers' published pin maps.
Tiny ESP32-C6 / C3 screens can't run it: they have no PSRAM for the pages and camera pictures.

Code:
- `lib/moonraker.js` reads the printer for the screens. `lib/server.js` answers the screens. `ui/ui.src.js` is the Screens tab and USB installer.
- `monitor/` and `ui/monitor/` are the Print Monitor from AI 3D Print Advisor Studio (same author); `lib/monitor-host.js` feeds it
  Printer Screens' printer list. `ui/monitor/ps-settings.js` and `ui/monitor/stats.js` are this app's Settings and Stats tabs.
- `firmware-source/printer-screen.yaml` is the firmware (CrowPanel), built with ESPHome (only needed to change the firmware; the app ships the built files).
  `firmware-source/make-boards.py` makes every other screen's YAML from it (scaled to its size, its own hardware); `lib/boards.js` lists the screens.
  After changing the firmware: bump `fw_version`, run `make-boards.py`, build each YAML, copy `firmware.factory.bin` / `firmware.ota.bin`
  to `firmware/printer-screen-<id>.bin` / `.ota.bin`, and update `firmware/version.txt`.
- Develop: `npm install`, `npm run build` (only after changing `ui/ui.src.js`), `npm test`, `npm start`. `PS_USER_DATA=<folder>` runs a copy with its own settings.
License: GPL-3.0-or-later. The firmware contains ESPHome runtime code (GPLv3). `node_modules/ws` is MIT.
