'use strict';
// The touchscreens Printer Screens can install onto. Each has its own firmware in firmware/:
//   printer-screen-<id>.bin      (whole flash, installed over USB from address 0)
//   printer-screen-<id>.ota.bin  (app only, downloaded by the screen for "Update screen")
// The screen names itself in the X-Screen-Model header; screens from before there was a choice don't,
// and are CrowPanels. All firmware is built from firmware-source/printer-screen.yaml (make-boards.py makes the others).
// link: this computer can connect to the screen (lib/screen-link.js).
// tested: run on a real screen by the author. Untested boards use ESPHome's own presets for the display.
const BOARDS = [
  { id: 'crowpanel5', name: 'Elecrow CrowPanel 5.0" (800 x 480)', chip: 'ESP32-S3', w: 800, h: 480, tested: true },
  { id: 'sunton-8048s050', name: 'Sunton / Guition ESP32-8048S050 5" (800 x 480)', chip: 'ESP32-S3', w: 800, h: 480 },
  { id: 'sunton-8048s070', name: 'Sunton / Guition ESP32-8048S070 7" (800 x 480)', chip: 'ESP32-S3', w: 800, h: 480 },
  { id: 'ws-s3-4.3', name: 'Waveshare ESP32-S3-Touch-LCD-4.3 (800 x 480)', chip: 'ESP32-S3', w: 800, h: 480, port: 'the UART port (not the USB port)' },
  { id: 'ws-s3-7', name: 'Waveshare ESP32-S3-Touch-LCD-7 (800 x 480)', chip: 'ESP32-S3', w: 800, h: 480, port: 'the UART port (not the USB port)' },
  { id: 'ws-s3-5b', name: 'Waveshare ESP32-S3-Touch-LCD-5B (1024 x 600)', chip: 'ESP32-S3', w: 1024, h: 600, port: 'the UART port (not the USB port)' },
  { id: 'jc1060p470', name: 'Guition JC1060P470 7" (1024 x 600)', chip: 'ESP32-P4', w: 1024, h: 600, link: true },
  { id: 'jc1060p470-v2', name: 'Guition JC1060P470 V2 7" (1024 x 600, "V2" on the back label)', chip: 'ESP32-P4', w: 1024, h: 600, link: true, tested: true },
  { id: 'jc8012p4a1-v3', name: 'Guition JC8012P4A1 V3 10.1" (1280 x 800, "V3" on the label)', chip: 'ESP32-P4', w: 1280, h: 800, link: true, tested: true },
  { id: 'p4-7b', name: 'Waveshare ESP32-P4-WIFI6-Touch-LCD-7B 7" (1024 x 600)', chip: 'ESP32-P4', w: 1024, h: 600, port: 'the USB TO UART port' },
];
const DEFAULT = 'crowpanel5';
const byId = (id) => BOARDS.find((b) => b.id === id) || BOARDS.find((b) => b.id === DEFAULT);

module.exports = { BOARDS, DEFAULT, byId };
