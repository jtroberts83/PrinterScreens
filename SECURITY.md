# Security

## Reporting a problem

Please **don't** post security problems in public issues. Use GitHub's private reporting instead: **[Report a vulnerability](https://github.com/jtroberts83/PrinterScreens/security/advisories/new)**. You'll get an answer as soon as possible, and credit if you'd like it.

## What the app and the screens do

- **Runs locally.** No account, no cloud service, no Home Assistant. It shows its own built-in pages only.
- **Printers:** the app reads each printer you add from its **Moonraker** (Klipper) address on your home network, with its API key if you set one. It sends a printer **pause / resume / cancel** only when you (on the app or a screen) click one and confirm it.
- **Screens:** the app runs a small web server on your home network that answers only the screens you set up. Each screen gets its own random key over USB and must send it with every request (checked in constant time); anything else gets "not found". On Windows the app adds one firewall rule for its port only, for **Private** networks and the local subnet, after Windows asks you.
- **USB setup:** the firmware is installed with esptool-js over USB, and the Wi-Fi name and password, the app's address and the screen's key are sent over the same USB cable. They are stored on the screen and never sent over the network.
- **Stores** its settings in the app's data folder on this computer.
- **No telemetry**, analytics, ads or auto-updates.

## Automated checks on this repository

| Check | What it does | When |
|---|---|---|
| **CI** | Runs the app's tests (Node 22, Windows) and validates the firmware's ESPHome config | every push and pull request |
| **CodeQL** | GitHub's static analysis for security bugs in the JavaScript | every push, pull request, and weekly |
| **Dependency audit** | `npm audit` and **OSV-Scanner** check the app's libraries against known vulnerabilities (CVEs) | every push, pull request, and weekly |
| **Dependabot** | Opens updates for vulnerable or outdated libraries and workflow actions | weekly |
| **Secret scan** | **Gitleaks** looks for passwords, keys and tokens anywhere in the history | every push and pull request |
| **Release scan** | Every release zip and firmware file is scanned with **ClamAV** (antivirus), and its **SHA-256 checksums** and the scan report are attached to the release | when a release is published |

Results are public under the **[Actions](https://github.com/jtroberts83/PrinterScreens/actions)** and **[Security](https://github.com/jtroberts83/PrinterScreens/security)** tabs.

## Checking a download yourself

1. On the release page, open `SHA256SUMS.txt`.
2. In the folder with your download, open PowerShell and run `Get-FileHash .\<file name>`.
3. The long code it prints must match the line for that file in `SHA256SUMS.txt`. If it doesn't, don't run it: the file was changed or damaged.

## Known limitations

- The Windows program isn't **code-signed**, so Windows SmartScreen warns on first start.
- The screens talk to the app over plain HTTP on your home network (the ESP32 has no practical way to check a certificate for a home PC). The per-screen key keeps other devices out, but anyone on the same network who can watch its traffic could read it. Keep the screens on a network you trust.
- `firmware/*.bin` are ESPHome build outputs of `firmware-source/`; CI checks the config but does not rebuild them.
