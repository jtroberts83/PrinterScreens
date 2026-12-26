# Changelog

The app's update window shows the sections newer than the version you have.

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
