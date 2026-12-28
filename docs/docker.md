# Printer Screens in Docker (Unraid, Proxmox, any Linux server)

The Docker version does everything the Windows app does, but runs on a server that is always on:

- it feeds your touchscreens (they connect to it on port **47865**), and
- it runs the Print Monitor and the Screens tab as a **web page** (port **8080**) that you open in any browser.

Your screens keep working when your PC is off. You don't need the Windows app as well.

The image is `ghcr.io/jtroberts83/printerscreens:latest`. It runs on 64-bit Intel/AMD (amd64) and ARM (arm64, for example a Raspberry Pi 4 or 5).

## Before you start

- **Use host networking if you can.** Screens must be able to reach the server on your home network, and "Find printers" looks for printers on that network. With host networking both just work. With Docker's default bridge networking you must set `PS_ADVERTISE_HOST` (see [Networking](#networking)).
- **Keep the data folder.** Your printers, settings, the log and final photos are kept in `/data` inside the container. Put it on a folder of the server so it survives updates.

## Unraid

1. In the Unraid web page, open **Docker**, then **Add Container**.
2. In **Template**, paste this address in the template URL box (or save the file to `/boot/config/plugins/dockerMan/templates-user/` and pick it from the list):
   `https://raw.githubusercontent.com/jtroberts83/PrinterScreens/main/docker/unraid/printer-screens.xml`
3. Check the settings:
   - **Network Type**: Host (already chosen).
   - **Data folder**: `/mnt/user/appdata/printer-screens` is fine.
   - **Web page port**: 8080, unless another container already uses it.
   - **Web page password**: optional, see [Password](#password).
   - **Time zone**: yours.
4. Click **Apply**. When it's running, click the container's icon and choose **WebUI**.

The template runs the container as Unraid's usual `nobody:users` (99:100), so it can write to `appdata`.

## Proxmox

Docker doesn't run on Proxmox itself. Run it in a small Linux container (LXC) or a virtual machine:

1. Create a Debian or Ubuntu **LXC** (1 CPU, 512 MB of memory and 4 GB of disk are plenty) or a VM. For an LXC, tick **Nesting** under Options → Features, which Docker needs.
2. Give it a network card on your home network (the usual `vmbr0` bridge), so it gets an address on the same network as your printers and screens.
3. Inside it, install Docker: `curl -fsSL https://get.docker.com | sh`
4. Then follow [Docker Compose](#docker-compose) below.

## Docker Compose

On any Linux machine with Docker:

```sh
mkdir printer-screens && cd printer-screens
curl -fsSLO https://raw.githubusercontent.com/jtroberts83/PrinterScreens/main/docker-compose.yml
mkdir -p data && sudo chown 1000:1000 data     # the container runs as user 1000, not root
docker compose up -d
```

Open `http://<server address>:8080` in a browser. Add your printers on the **Screens** tab, as in the Windows app.

Or without Compose:

```sh
docker run -d --name printer-screens --restart unless-stopped --network host \
  -v "$PWD/data:/data" -e TZ=America/Chicago ghcr.io/jtroberts83/printerscreens:latest
```

## Settings (environment variables)

| Variable | Default | What it does |
| --- | --- | --- |
| `PS_WEB_PORT` | `8080` | The web page's port. |
| `PS_WEB_PASSWORD` | (none) | If set, the web page asks for this password. See [Password](#password). |
| `PS_WEB_USER` | (none) | With a password: the user name to go with it. If not set, any user name works. |
| `PS_SCREEN_PORT` | `47865` | Where the screens connect. If you change it, set up each screen again with "Only change Wi-Fi settings". |
| `PS_ADVERTISE_HOST` | (found by itself) | The server's address on your home network, which screens are told to use. Needed with bridge networking. |
| `PS_DATA` | `/data` | The data folder inside the container. You rarely need to change this. |
| `TZ` | UTC | Your time zone (for example `Europe/London`), for times shown on the screens. |

## Ports

| Port | Used by |
| --- | --- |
| 8080 (TCP) | The web page: Print Monitor, Settings and the Screens tab. |
| 47865 (TCP) | The screens. They ask it for printer status about once a second, and for camera pictures. Not needed for screens the app connects to: see [Network](network.md). |

## Networking

**Host networking** (recommended): the container uses the server's own network. Screens connect to the server's address, and "Find printers" scans your home network.

**Bridge networking** (Docker's default): the container sits on a private Docker network, so it doesn't know the server's real address.

- Map both ports: `-p 8080:8080 -p 47865:47865`.
- Set `PS_ADVERTISE_HOST` to the server's address on your home network, for example `192.168.1.50`. Otherwise a screen you set up would be told a Docker address like `172.17.0.2`, which it can't reach.
- "Find printers" then scans the 256 addresses around `PS_ADVERTISE_HOST`. If it doesn't find a printer, type the printer's address instead.

Either way, the server must be on the same network as the screens (they use 2.4 GHz Wi-Fi), and it must be able to reach the printers on port 7125 (Moonraker).

## Password

Anyone who can open the web page can add or remove printers, and pause or cancel prints. On a home network that's usually fine. If not, set `PS_WEB_PASSWORD`. The browser then asks for it once.

- The password is only for the web page. Screens never need it.
- It is sent as HTTP Basic auth. On plain `http://` it isn't encrypted, so use HTTPS (a reverse proxy) if the page is reachable from outside your home network. Better still, don't make it reachable from outside at all.

## Installing a screen over USB

Installing the screen's software, or changing its Wi-Fi settings, happens over a USB cable from the browser (Web Serial). Browsers only allow that on a secure page, so:

- Use **Chrome or Edge** (Firefox and Safari can't do it), on the computer the screen is plugged into.
- Open the page at **`http://localhost:8080`** or over **HTTPS**. `http://192.168.1.50:8080` is not a secure page, and the Screens tab shows a note when it can't use USB.
  - The server isn't usually the computer the screen is plugged into. To get a `localhost` address on your own PC, forward the port: `ssh -L 8080:localhost:8080 you@your-server`, then open `http://localhost:8080`.
  - Or put the page behind a reverse proxy with HTTPS (Nginx Proxy Manager, Caddy, Traefik, the Unraid / Proxmox one you already use).
- Or use the Windows app to install the screen. Note that a screen set up by the Windows app connects to that app, not to the Docker server. To move it over, set it up again from the Docker page.

Everything else (the Print Monitor, settings, adding printers) works from any browser on any device.

## Other differences from the Windows app

- **Updates:** the app doesn't update itself. See [Updating](#updating).
- **Wi-Fi list:** the server can't list Wi-Fi networks, so type your network's name exactly as your phone shows it.
- **Windows notifications** aren't available, so leave "Show Windows notifications" off. An open Print Monitor page still shows its own pop-up messages.
- **Start with this computer:** not needed. `restart: unless-stopped` (or Unraid's auto-start) starts it with the server.
- **Zoom** (Ctrl + / Ctrl − / Ctrl 0, or Ctrl + mouse wheel) is remembered per tab, in each browser.
- **View screen** opens the virtual screen in a new browser tab or window. Allow pop-ups for the page if it doesn't open.

## Updating

Pull the new image and recreate the container. Your printers and settings stay in the data folder.

- **Unraid:** Docker tab → **Check for Updates**, then **apply update**.
- **Compose:** `docker compose pull && docker compose up -d`
- **docker run:** `docker pull ghcr.io/jtroberts83/printerscreens:latest`, then remove the container and run it again with the same command.

After a new version, if a screen shows "Update screen" on the Screens tab, click it. The screen updates itself over Wi-Fi.

To stay on one version, use a version tag instead of `latest`, for example `ghcr.io/jtroberts83/printerscreens:0.6.0`.

## Problems

- **The log:** `docker logs printer-screens`, or `printer-screens.log` in the data folder.
- **"The data folder /data can't be written to":** the folder on the server belongs to another user. Run `sudo chown -R 1000:1000 data`, or on Unraid keep `--user 99:100` in Extra Parameters.
- **Screens say they can't connect:** check that the address on the Screens tab ("Running at …") is the server's real address on your home network. With bridge networking, set `PS_ADVERTISE_HOST`. Also check that no firewall on the server blocks port 47865.
- **"Another program is using port 47865":** stop that program, or set `PS_SCREEN_PORT` to a free port and set the screens up again.
