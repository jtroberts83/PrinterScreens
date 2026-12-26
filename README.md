# Printer Screens 0.2
Shows a 3D printer's status on a 5" 800x480 ESP32-S3 touchscreen (Elecrow CrowPanel 5.0 wiring), without Home Assistant.
Works with printers that run Klipper with Moonraker, including the Snapmaker U1.

The app installs the firmware over USB, sends the screen its Wi-Fi settings, then stays in the system tray and feeds it.
- `lib/moonraker.js` reads the printer. `lib/server.js` answers the screens. `ui/ui.src.js` is the window and USB installer.
- `firmware-source/printer-screen.yaml` is the firmware, built with ESPHome.
- Develop: `npm install`, `npm run build`, `npm test`, `npm start`.
License: GPL-3.0-or-later. The firmware contains ESPHome runtime code (GPLv3).
