# Printer Screens 0.3
Shows a 3D printer's status on a 5" 800x480 ESP32-S3 touchscreen (Elecrow CrowPanel 5.0 wiring), without Home Assistant.
Works with printers that run Klipper with Moonraker, including the Snapmaker U1.

The app installs the firmware over USB, sends the screen its Wi-Fi settings, then stays in the system tray and feeds it.
The window is also a Print Monitor for all your printers:
- **All printers**: every printer side by side with its camera, progress, time left, when it finishes ("Today at 4:35 PM") and toolheads.
- **One tab per printer**: live camera (second camera, flip, rotate), slicer picture and layer-by-layer preview, times, every
  toolhead, bed, chamber, fans, speed, stat tiles, and pause / resume / cancel (each asks first).
- **Timelapses**, **Final photos** (taken at 99 % while the print is still on the bed, kept on this computer),
  **Toolhead health** (U1 toolchange retries and failures), **Stats** (lifetime totals, prints per day, print history).
- **Screens**: add printers and set up the touchscreens. **Settings**: cameras, final photo, temperatures, Windows alerts.

Code:
- `lib/moonraker.js` reads the printer for the screens. `lib/server.js` answers the screens. `ui/ui.src.js` is the Screens tab and USB installer.
- `monitor/` and `ui/monitor/` are the Print Monitor from AI 3D Print Advisor Studio (same author); `lib/monitor-host.js` feeds it
  Printer Screens' printer list. `ui/monitor/ps-settings.js` and `ui/monitor/stats.js` are this app's Settings and Stats tabs.
- `firmware-source/printer-screen.yaml` is the firmware, built with ESPHome (only needed to change the firmware; the app ships the built file).
- Develop: `npm install`, `npm run build` (only after changing `ui/ui.src.js`), `npm test`, `npm start`. `PS_USER_DATA=<folder>` runs a copy with its own settings.
License: GPL-3.0-or-later. The firmware contains ESPHome runtime code (GPLv3). `node_modules/ws` is MIT.
