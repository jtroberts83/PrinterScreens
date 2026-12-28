# Changelog

The app's update window shows the sections newer than the version you have.

## 0.6.0
- **Adjust a print from the app**, on each printer's page (the new **Adjust** card): print **speed** and **flow**, every
  **fan** (each toolhead's part fan, cavity, exhaust, circulation…), each toolhead's and the bed's **target temperature**
  (also with the ✎ on a toolhead card, any time, not only while printing), and **pause at a layer** or **at the next
  layer** (to swap filament or drop in a magnet). Temperatures are limited to what the printer allows; lowering the
  heater in use mid-print asks first.
- **All of a printer's cameras.** A USB camera on paxx12's U1 firmware (or any Mainsail/Fluidd webcam) is found by itself.
  **Show all cameras side by side**, or click to switch / rotate as before. Pick the **default camera** per printer in
  Settings (also Camera 1 on its screen), and add another camera by its address.
- **Cameras recover by themselves**: a camera that answers with an error (often "error 500" while it wakes up) is retried
  quickly with the last picture still shown, and only reported after several failures in a row. The U1's camera falls
  back to paxx12's snapshot address when its own picture keeps failing. Screens keep the last picture for a moment too.
- **Compact layout** on All printers: a small tile per printer with its camera, state, progress and time left (sizes S, M, L).
- **Add a printer** from the tab bar, the All printers page or the first-run page. **Find printers on my network** lists the
  printers that answer, to add with one click. Printers can be added **by name** as well as by IP address (for example
  `voron.local`); the address is looked up again by itself if the router changes it.
- **Setting up a screen restarts it properly after installing.** ESP32-P4 screens (Guition JC1060P470, Waveshare 7B) are
  restarted from the inside, whatever the board's wiring; other boards get several restart methods, and if the screen
  still doesn't answer you're asked to press its RESET button or replug it, and setup carries on by itself.
- **New screen: Guition JC8012P4A1 V3** (10.1", 1280 x 800, used in landscape).
- **One screen, up to 4 printers.** Click **Printers on it** next to a printer on the Screens tab and choose what its screen
  shows: **all printers** (a card each with state, progress and time left), **all cameras** (only video, with the progress
  on top), or both in turn. Tap a printer to open its own pages and buttons; the screen goes back after 2 minutes. The
  "Are you sure?" question says which printer it is about. Needs the new firmware on the screen.
- **Screens on a separate network (IoT or guest Wi-Fi): the app can connect to the screen** instead of the screen connecting
  to the app. Tick "This computer connects to the screen" when you set it up. Untick **Let screens connect to this
  computer** and no port is open for screens on your PC at all. Guition ESP32-P4 screens for now.
- **A screen that isn't connected shows what you need to find out why**: its address, Wi-Fi name and signal, where it looks
  for the app, model, firmware version and build date, chip, MAC address and how long it has been running.
- **Guition JC1060P470 screens can be set up over their own USB-C port.** That port is the ESP32-P4's built-in USB, but the
  firmware only took its settings on the separate UART, so setup never got an answer. The app then kept reopening the
  port, and each time that restarted the screen: it looked like a reboot loop. The firmware now answers on both, and the
  app keeps the port open while it waits.
- **Guition JC1060P470: touch lands where you tap.** Taps were turned a quarter, so the buttons didn't answer in their place.
- **Guition JC1060P470: Wi-Fi works with the Wi-Fi chip's factory firmware.** Boards come with older firmware on their
  ESP32-C6 than the screen needs, and then find no networks at all. The screen now updates that chip by itself (about 15
  seconds, "Updating... Don't unplug the screen") right after it is set up.
- **Screen firmware 0.3.0 for every screen**, so they all get the new pages ("Update screen" offers it). On the screen link,
  a request the screen has given up on (a Pause, say) is never sent later when the connection comes back; the Wi-Fi chip's
  update gets 3 new tries after each setup; the relay can't spin and restart the screen.
- Screen setup: **cancelling no longer changes the link setting**, and "Only change Wi-Fi settings" won't give a screen
  without the link the link's address. Two apps linked to one screen back off instead of reconnecting in a loop.
- **Diagnostics** in Settings: **verbose logging**, and **Copy the log for a bug report**. Logs and anything put in a bug
  report are cleaned first: API keys, screen keys, passwords and tokens removed, Windows user name and e-mail replaced,
  home-network addresses shortened.
- The active toolhead's title fits on one line: highlighted with a glow and a red star instead of "- ACTIVE".
- **Docker / headless version** with the same web page, for Unraid, Proxmox or any Linux server: see `docs/docker.md`.

## 0.5.2
- Zoom now changes only the tab's content: the tab bar, the Feedback button and dialogs stay the same size.
- The tab bar always fits the window: with many printers or a narrow window the tabs get compact, then wrap onto
  another row, instead of running off the side.

## 0.5.1
- **Zoom** each tab in or out with **Ctrl +** / **Ctrl -** (or Ctrl + mouse wheel); **Ctrl 0** goes back to 100%. Every tab
  (All printers, each printer, Stats, Screens…) remembers its own zoom.
- The window **opens where you left it**: same monitor, position and size (and maximized if it was). If that monitor
  isn't there any more, it opens on the main one. The splash screen opens there too.

## 0.5.0
- **Automatic updates.** The app checks GitHub for a new version when it starts and once a day, shows what's new, and
  installs it in place with one click: it downloads the release, checks it against the release's virus-scanned
  checksum, swaps it in and restarts. Same folder, so Windows doesn't warn again and "Start with this computer" keeps
  working. Turn the automatic check off, or check by hand, in **Settings → Updates**.
- **Splash screen** while the app starts.
- **Feedback** button at the top right of every tab: **Report a problem**, **Request a screen**, **Suggest a feature** and
  **Ask a question** open a short GitHub form with your app version filled in. Also in Settings, on the Screens tab, in the
  tray menu, and as **Report this problem** next to any error message (with the error filled in).
- New folder layout: one `Printer Screens.exe` to open, with the rest in an `app` folder. Coming from 0.4.0 or older,
  download this version once by hand; after that, updates install themselves.

## 0.4.0
- **Choose your screen type** when you set up a screen. Eight more screens: Sunton / Guition ESP32-8048S050 and
  8048S070, Waveshare ESP32-S3-Touch-LCD-4.3, -7 and -5B, Guition JC1060P470 (and V2), and the Waveshare
  ESP32-P4-WIFI6-Touch-LCD-7B. Each gets its own firmware, updates and camera pictures sized for it.
- New README with download, install and setup steps.

## 0.3.0
- **Print Monitor** in the window: All printers, a tab per printer, Timelapses, Final photos, Toolhead health, Stats
  and Settings, with Windows notifications.
- The screens show **when the print finishes** ("Today at 4:35 PM").
