# Printer Screens

**A live status screen for your 3D printer, on a cheap ESP32 touchscreen. No Home Assistant, no cloud, no account.**

Printer Screens is a free Windows app. It puts the firmware on your touchscreen with one click over USB, then keeps
the screen fed with your printer's progress, time left, camera and toolheads. It also gives you a **Print Monitor**
on your PC that shows all your printers at once.

Works with printers that run **Klipper + Moonraker**, including the **Snapmaker U1**.

<p align="center">
  <img src="docs/images/screen-home.png" width="49%" alt="The touchscreen's home page: print picture, progress, time remaining, when it finishes, and pause / resume / cancel">
  <img src="docs/images/screen-camera.png" width="49%" alt="The touchscreen's camera page: live camera with percent done, time left and finish time">
</p>

---

## ⬇️ Download

### **[⬇️ Download Printer Screens for Windows](https://github.com/jtroberts83/PrinterScreens/releases/latest/download/PrinterScreens-win-x64.zip)**

That link always gets the newest version: the file is **`PrinterScreens-win-x64.zip`**.
(What's new in each version is on the [releases page](https://github.com/jtroberts83/PrinterScreens/releases).)

- Windows 10 or 11 (64-bit).
- Free. Nothing else to install: no Python, no Home Assistant, no ESPHome, no drivers for most screens.
- **Prefer a server?** There's a **Docker** version with the same web page, for Unraid, Proxmox or any Linux box:
  see **[docs/docker.md](docs/docker.md)**.

---

## ✅ What you need

1. **A supported touchscreen** (see the [list below](#-supported-screens)).
2. **A printer running Klipper with Moonraker** (Snapmaker U1, Voron, Sovol, Creality K-series with Klipper, and so on).
3. **A USB data cable** for the screen. Some cables only charge; if the screen isn't found, try another cable.
4. **A 2.4 GHz Wi-Fi network.** The screen and your PC must be on the same network.
5. **A Windows PC that stays on** while you want the screen to update. The app feeds the screen from the PC.

---

## 🖥️ Supported screens

Choose your screen in the app when you set it up. Each screen gets firmware made for it.

| Screen | Chip | Size | Status |
|---|---|---|---|
| **Elecrow CrowPanel 5.0"** | ESP32-S3 | 800 x 480 | ✅ Tested |
| Sunton / Guition **ESP32-8048S050** (5") | ESP32-S3 | 800 x 480 | 🧪 Untested |
| Sunton / Guition **ESP32-8048S070** (7") | ESP32-S3 | 800 x 480 | 🧪 Untested |
| Waveshare **ESP32-S3-Touch-LCD-4.3** | ESP32-S3 | 800 x 480 | 🧪 Untested |
| Waveshare **ESP32-S3-Touch-LCD-7** | ESP32-S3 | 800 x 480 | 🧪 Untested |
| Waveshare **ESP32-S3-Touch-LCD-5B** | ESP32-S3 | 1024 x 600 | 🧪 Untested |
| Guition **JC1060P470 V2 / V3** (7") | ESP32-P4 + C6 | 1024 x 600 | ✅ Tested (a V3) |
| Guition **JC8012P4A1 V3** (10.1") | ESP32-P4 + C6 | 1280 x 800 | ✅ Tested |
| Guition **JC1060P470** (7", first version) | ESP32-P4 + C6 | 1024 x 600 | 🧪 Untested |
| Waveshare **ESP32-P4-WIFI6-Touch-LCD-7B** (7") | ESP32-P4 + C6 | 1024 x 600 | 🧪 Untested |

- **Tested** means it has run on a real screen.
- **Untested** screens use ESPHome's own display settings for that board, with touch and backlight pins from the maker's pin map.
  They should work, but nobody has confirmed it yet. If yours works (or doesn't), please
  [report it](https://github.com/jtroberts83/PrinterScreens/issues/new?template=bug_report.yml) and say which screen you have.
- **Waveshare boards with two USB ports:** plug into the port labelled **UART** or **USB TO UART**.
- **Guition JC1060P470:** look at the label on the back. If it says **V2** or **V3**, choose the V2 entry. Use the USB-C port that
  Windows shows as a USB serial device. The first time it is set up, the screen updates its Wi-Fi chip: leave it plugged in while it
  says "Updating...".
- **Guition JC8012P4A1 (10.1"):** only the one with **V3** on the label. The first version and the V2 have an older chip that this
  firmware doesn't start on. If the picture is fine but touch doesn't react after installing, unplug the screen for a few seconds.
- **Not supported:** tiny ESP32-C3 / C6 screens (about 1.5"-2"). They don't have the memory (PSRAM) for the pages and camera pictures.

Have a different ESP32 touchscreen? **[Request it here](https://github.com/jtroberts83/PrinterScreens/issues/new?template=screen_request.yml)**: the form asks for everything needed to add it.

---

## 🚀 Install and set up (about 5 minutes)

### Step 1: Unzip and start the app

1. Open your **Downloads** folder.
2. **Right-click** `PrinterScreens-win-x64.zip` and choose **Extract All...**, then **Extract**.
   Don't run the app from inside the zip. Tip: extract it somewhere you'll keep it, such as **Documents**.
3. Open the new **`PrinterScreens-win-x64`** folder.
4. Double-click **`Printer Screens.exe`** (the only program in that folder; the `app` folder beside it holds the rest).

> **"Windows protected your PC"?** The app isn't signed with a paid certificate, so Windows warns about it.
> Click **More info**, then **Run anyway**.
>
> **Windows Firewall asks about Printer Screens?** Tick **Private networks** and click **Allow**. The screens need it to
> reach your PC. If you missed it, the app shows an **Allow screens to connect** button at the top.

### Step 2: Add your printer

1. Click **+ Add printer** in the tab bar.
2. The app lists the printers it finds on your network: click **Add this one**. Or type it in:
   - **Name shown on the screen**, for example `Snapmaker U1`.
   - **IP address or name**: the address you type in your browser for Mainsail / Fluidd / the printer's web page, or its
     name if it has its own (for example `voron.local`). Every Snapmaker U1 is called `lava` unless renamed, so use the IP
     address for those.
   - **Port**: leave it at `7125` unless you changed it.
   - **API key**: leave it empty unless your printer asks for one.
3. Click **Test and add**. Then **Set up a screen for it** takes you to step 3.

### Step 3: Put Printer Screens on the touchscreen

1. Plug the touchscreen into your PC with the USB data cable.
2. Next to your printer, click **Set up a screen**.
3. Choose your **Wi-Fi network** and type its **password**.
4. Choose your **Screen type**.
5. Click **Install**, then click the screen's USB port in the list that appears.
   Not sure which one? Unplug the screen and see which one disappears.
6. Wait about a minute. Don't unplug the screen while it installs.
7. When the app says **Done. The screen is connected**, unplug the screen and power it from any USB phone charger.

<p align="center"><img src="docs/images/app-setup-screen.png" width="80%" alt="Setting up a screen: Wi-Fi network, password, screen type and the Install button"></p>

### Step 4: Leave the app running

- Closing the window keeps the app running in the **system tray** (near the clock). The screens keep working.
- Tick **Start with this computer** on the Screens tab, so the screens come back after your PC restarts.
- To quit for real: right-click the tray icon and choose **Quit**.

That's it. 🎉

---

## 📺 What the touchscreen shows

The screen rotates through these pages (you choose which ones and for how long on the Screens tab). Tap the picture to skip to the next page.

| | |
|---|---|
| ![Home page](docs/images/screen-home.png) | **Home**: the print's picture, progress, time remaining, time elapsed, **when it finishes** ("Today 4:48 AM"), temperatures, speed, fan, layer, and **Pause / Resume / Cancel** (each asks "are you sure?" first). |
| ![Camera page](docs/images/screen-camera.png) | **Camera 1 / Camera 2**: the printer's camera, with percent done, time left and the finish time. |
| ![Toolheads page](docs/images/screen-toolheads.png) | **Toolheads**: each toolhead's filament, colour and temperature, with the active one highlighted. |
| ![Stats page](docs/images/screen-stats.png) | **Stats**: lifetime jobs, filament and print time, plus toolchange health for multi-tool printers like the U1. |

There's also a **Layers** page that draws the print layer by layer as it goes.
Click **View screen** next to a printer to see exactly what its screen shows, right on your PC.

---

## 📊 The Print Monitor (on your PC)

The app window is a full dashboard for every printer you add.

**All printers**: every printer side by side, with live camera, progress, time left, finish time and toolheads. Switch to
**Compact** for a small camera tile per printer.

![All printers](docs/images/app-all-printers.png)

**One tab per printer**: big camera view (every camera the printer has, side by side if you like), slicer picture,
countdown, start / end times, every toolhead's temperature and filament, and pause / resume / cancel. The **Adjust** card
changes the print while it runs: speed, flow, each fan, each toolhead's and the bed's temperature, and **pause at a layer**.

![One printer](docs/images/app-printer-tab.png)

**Stats**: lifetime totals, each printer's numbers, print hours per day for the last 30 days, and the full print history.

![Stats](docs/images/app-stats.png)

**Timelapses**: watch or download each printer's timelapse videos.

![Timelapses](docs/images/app-timelapses.png)

**Toolhead health** (Snapmaker U1): toolchange retries and failures per toolhead, so you can spot a dirty dock or worn part before a print fails.

![Toolhead health](docs/images/app-toolhead-health.png)

Also:
- **Final photos**: a photo of every print at 99 %, while the part is still on the bed, kept on your PC.
- **Windows notifications** when a print starts, finishes, pauses, fails or is cancelled (turn them on in **Settings**, pick which ones).
- **Settings**: cameras (default camera, an extra camera address; a USB camera on paxx12's U1 firmware is found by itself),
  final photo, temperature units (°F / °C), safe bed temperature, notifications, and **Diagnostics** (verbose logging, and a
  cleaned-up copy of the log for bug reports).
- **Zoom** any tab with **Ctrl +** / **Ctrl -** (or Ctrl + mouse wheel, **Ctrl 0** to reset); each tab remembers its own zoom (only the content zooms; the tab bar stays put).
- The window reopens on the same monitor, in the same place and size, as when you last closed it.

---

## 🔄 Updating

**The app updates itself.** When a new version is out, Printer Screens shows what's new and offers
**Install and restart**. It downloads the update from GitHub, checks it against the release's virus-scanned checksum,
installs it into the same folder and restarts, keeping your printers and settings. Because it's the same folder, Windows
doesn't warn you again, and "Start with this computer" keeps working.
- It checks when it starts and once a day. Turn that off, or check now, in **Settings → Updates**.
- **Coming from 0.4.0 or older?** Those versions can't update themselves. Download the zip above once, extract it, and run it
  (it takes over from the old copy and keeps your settings), then delete the old folder. From then on, updates are automatic.

**The screens:** when a new app version has new screen firmware, an **Update screen** button appears next to the printer
on the Screens tab. Click it; the screen updates itself over Wi-Fi in a minute or two. No USB needed.

---

## 🛠️ Troubleshooting

| Problem | What to do |
|---|---|
| The screen isn't in the USB port list | Try another cable (some only charge). On Waveshare boards use the **UART** port. If it still doesn't show, install the CH340 USB driver (most 5" and 7" boards use that chip). |
| The port is listed but won't open | Close other programs that use it (Arduino IDE, Cura, slicers with USB printing), then try again. |
| "Could not start the installer on that port" | Hold the **BOOT** button on the screen, click **Install** again, and let go once installing starts. |
| The screen says **Connecting to Wi-Fi** | The Wi-Fi name or password is wrong, or the network is 5 GHz only. Click **Set up a screen** and use **Only change Wi-Fi settings**. |
| The screen says **Waiting for computer** | The PC is off, the app isn't running, or Windows Firewall is blocking it. Click **Allow screens to connect** in the app. If the screen is on a separate network (guest or IoT Wi-Fi), the router must let it reach the PC on port 47865. On the Guition ESP32-P4 screens you can turn it around: tick **This computer connects to the screen** in its setup, and let the PC reach the screen on TCP port 47866. |
| "That device is a ..., but the ... has an ..." | The wrong **Screen type** is chosen. Pick the one that matches your screen. Nothing was changed. |
| The picture or touch is wrong on an untested screen | Please [report a problem](https://github.com/jtroberts83/PrinterScreens/issues/new?template=bug_report.yml) with your exact screen model and a photo. |
| Test and add fails | Check the IP address in your browser first (`http://<ip>`), and that the port is 7125. Use **Find printers on my network** on the Add printer page. |
| A name doesn't work, the IP address does | The printer doesn't announce its name on your network (every Snapmaker U1 is called `lava`). Use the IP address, ideally reserved in your router so it doesn't change. |
| The screen didn't answer after installing | Press the screen's **RESET** (RST) button, or unplug it and plug it back in: setup carries on by itself. |
| The camera says "Reconnecting…" | The app keeps retrying and shows the last picture. If it lasts, turn on **Settings → Diagnostics → Verbose logging** and send the log with a bug report. |

---

## 💬 Help, bugs and ideas

In the app, click **💬 Feedback** at the top right (it's on every tab). It's also in **Settings → Help & feedback**, on the
Screens tab, in the tray icon's menu, and next to any error message (with the error already filled in). Each opens a short form on GitHub
with your app version already filled in:

<p align="center"><img src="docs/images/app-feedback-menu.png" width="340" alt="The Feedback menu: Report a problem, Request a screen, Suggest a feature, Ask a question"></p>


- 🐞 **[Report a problem](https://github.com/jtroberts83/PrinterScreens/issues/new?template=bug_report.yml)**
- 🖥️ **[Request a screen](https://github.com/jtroberts83/PrinterScreens/issues/new?template=screen_request.yml)** that isn't supported yet
- 💡 **[Suggest a feature](https://github.com/jtroberts83/PrinterScreens/issues/new?template=feature_request.yml)**
- ❓ **[Ask a question](https://github.com/jtroberts83/PrinterScreens/issues/new?template=question.yml)**

---

## 🌐 Network and firewall

[![Who connects to whom, and on which ports](docs/images/network-paths.svg)](docs/network.md)

Screens or printers on a separate network (IoT, guest, VLAN)? See [Network: who connects to whom](docs/network.md).

---

## 🔒 Privacy

Everything stays on your network. The app talks only to your printers and your screens. There is no cloud service,
no account, and no tracking. Your Wi-Fi password goes to the screen over USB and isn't saved on the PC.
See [SECURITY.md](SECURITY.md) to report a security problem.

---

## 👩‍💻 For developers

- **Using an AI coding agent** (Claude Code, Codex, Gemini CLI…)? Point it at [AGENTS.md](AGENTS.md): it maps the code, the screen setup handshake, the firmware build and a troubleshooting table.
- `lib/moonraker.js` reads the printer for the screens. `lib/server.js` answers the screens. `ui/ui.src.js` is the Screens tab and the USB installer (`ui/ui.js` is its bundle).
- `monitor/` and `ui/monitor/` are the Print Monitor (from AI 3D Print Advisor Studio, same author); `lib/monitor-host.js` feeds it the printer list.
  `ui/monitor/ps-settings.js` and `ui/monitor/stats.js` are this app's Settings and Stats tabs.
- **Firmware:** `firmware-source/printer-screen.yaml` is the firmware (ESPHome + LVGL), written for the CrowPanel.
  `firmware-source/make-boards.py` makes every other screen's YAML from it (scaled to its size, with its own hardware), and `lib/boards.js` lists the screens.
  After changing the firmware: bump `fw_version`, run `make-boards.py`, build each YAML with ESPHome, copy `firmware.factory.bin` / `firmware.ota.bin`
  to `firmware/printer-screen-<id>.bin` / `.ota.bin`, and update `firmware/version.txt`.
- **Develop:** `npm install`, `npm run build` (only after changing `ui/ui.src.js`), `npm test`, `npm start`. `PS_USER_DATA=<folder>` runs a copy with its own settings.
- **Release:** `python tools/build_release.py --electron <Electron win32-x64, unzipped> --rcedit <rcedit.exe> --out <folder>` makes
  `PrinterScreens-win-x64.zip` (a launcher plus `app\`, the layout the updater needs). Add a `## x.y.z` section to `CHANGELOG.md`
  (the update window shows it), publish a GitHub release with the zip; the release workflow virus-scans it and attaches
  `SHA256SUMS.txt`, and only then do installed copies offer the update (`lib/updater.js`).
- **Splash screen:** `lib/splash/` (its own process, so it animates while the app starts; shown for at least 2.5 s).
- Pull requests run tests, an ESPHome config check, CodeQL, dependency audits and a secret scan.

## License

GPL-3.0-or-later. The firmware contains ESPHome runtime code (GPLv3). `node_modules/ws` is MIT.
