# Network: who connects to whom

![Network paths, ports and which side starts each connection](images/network-paths.svg)

An arrow points from the side that **opens** the connection to the side that **listens**. A firewall only needs a rule in
that direction: the answers come back on the same connection.

## Two ways to connect a screen

| | Default | The app connects to the screen |
|---|---|---|
| Who opens the connection | The screen | Printer Screens |
| Port | TCP **47865** on the computer | TCP **47866** on the screen |
| Open port on the computer | Yes | None, with **Let screens connect to this computer** turned off |
| Screens | All | Guition JC1060P470 (all versions) and JC8012P4A1 V3 for now |

### Screens on an IoT or guest network, with no open port on the computer
1. In your router, give the screen a fixed address, and allow Printer Screens' computer to reach it on TCP **47866**.
2. On the **Screens** tab, turn off **Let screens connect to this computer**. Any screen still in default mode stops working.
3. Click **Set up a screen**, tick **This computer connects to the screen**, and install over USB as usual.
4. Once it is on Wi-Fi, the screen shows its address. Type it in and click **Save address**.

If Windows has an old firewall rule for Printer Screens (port 47865), you can remove it. It isn't used any more.

## How safe is the connection to a screen?
- Both sides first prove that they know the screen's key, without sending it. A connection that can't is closed.
- After that it is plain HTTP in both modes, and the screen's requests carry its key. Someone who can record the traffic
  between the computer and the screen could read it, so use a network you trust with that.
- A screen's key gives access to every printer you put on that screen.
- For those printers, it only gives access to the status and pictures, the Pause, Resume and Cancel buttons, and the
  screen's own updates.

## The screen says "Waiting for computer"
The bottom of that page shows the screen's address, Wi-Fi signal, where it looks for the app, model, firmware version and
build date. Check that the address is the one you gave the app, and that the rule above is in place.
