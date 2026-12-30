# Running TV Tracker on a Raspberry Pi

Moves the tracker off your PC onto a Pi that stays on, so it's available whether or not
the PC is running. Written for a Pi 3 B+ with Raspberry Pi OS Lite (64-bit).

Commands marked **[PC]** run on your Windows machine; **[Pi]** run over SSH on the Pi.

---

## 1. Flash the card (in Raspberry Pi Imager)

For the OS, pick from Imager's own list — **Raspberry Pi OS (other)** → **Raspberry Pi OS
Lite (64-bit)**. Do *not* use "Use custom" with a downloaded `.img`: Imager disables the
whole customisation step for images it can't recognise, which makes headless setup
impossible. Choose Lite, not the "Recommended" entry, which bundles a desktop this
server will never display.

Before writing the image, open the settings gear and set:

| Setting | Value |
| --- | --- |
| Hostname | `tvtracker` — the Pi is then reachable at `tvtracker.local` |
| Enable SSH | Yes, with password authentication |
| Username / password | Your choice — note them down |
| Wi-Fi | Your network, unless you're plugging in Ethernet |
| Locale / timezone | Yours — the app decides what has "aired" from the local date |

Setting these up front means you never need a monitor or keyboard on the Pi.

## 2. First boot

Insert the card, power on, wait about a minute, then from your PC:

```bash
ssh yourusername@tvtracker.local
```

Then bring it up to date. This takes a while on a Pi 3:

```bash
sudo apt update && sudo apt full-upgrade -y
```

## 3. Install Node

Your image is Trixie (Debian 13), whose own repos carry a Node new enough for this app,
so start with plain apt — no third-party repo needed:

```bash
sudo apt install -y nodejs npm && node --version && which node
```

Anything **v18 or higher** at `/usr/bin/node` is fine; the app needs no more than that.
If `node` is somewhere else, edit `ExecStart=` in the service file in step 7 to match.

Only if apt gives you something older than v18, add NodeSource instead:

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
```

If that script rejects Trixie as an unsupported distribution — possible, since Trixie is
recent — tell me and we'll use the official ARM64 tarball instead.

> Avoid installing Node via `nvm` here. It puts Node in a per-user shell path that
> systemd can't see at boot, which breaks the service in a confusing way.

## 4. Copy the app over

**Stop marking episodes on the PC copy from this point on.** Anything you check off
after the copy in step 5 stays behind on the PC.

**[Pi]** Make the target folders:

```bash
mkdir -p ~/tv-tracker/data
```

**[PC]** From your `tv-tracker` folder, send the source. This
deliberately skips `node_modules` — the Pi builds its own in step 6:

```bash
scp -r server.js package.json package-lock.json src public tv-tracker.service yourusername@tvtracker.local:~/tv-tracker/
```

## 5. Copy your watch history

This is the file holding your watch history. Do it last, so it's current:

```bash
scp data/db.json yourusername@tvtracker.local:~/tv-tracker/data/
```

## 6. Install and test

**[Pi]**

```bash
cd ~/tv-tracker && npm install --omit=dev && node server.js
```

It should print the Pi's own LAN address:

```
TV Tracker running at http://localhost:3000
  on your network:      http://192.168.0.xxx:3000
```

Open that address in a browser on any device on your network and confirm your shows and
progress are there. Then press `Ctrl+C` to stop it — systemd takes over next.

## 7. Start it at boot

The `sed` fills in your actual username and home directory, so this works whatever you
named the account:

```bash
sed "s|/home/pi/tv-tracker|$HOME/tv-tracker|; s|^User=pi|User=$USER|" ~/tv-tracker/tv-tracker.service | sudo tee /etc/systemd/system/tv-tracker.service
```

Enable and start it:

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now tv-tracker && systemctl status tv-tracker
```

`Active: active (running)` means you're done. It now starts on boot with nobody logged
in, and restarts within 5 seconds if it ever crashes.

Reboot once to prove it: `sudo reboot`, wait a minute, then reload the page.

## 8. Pin the address

In your router's admin page, give the Pi a DHCP reservation so its IP never changes.
Otherwise `tvtracker.local` still works from most devices, but the raw IP may drift.

## 9. Retire the Windows copy

Important — otherwise both machines run a tracker with **separate** watch histories that
silently drift apart.

**[PC]** Delete the startup shortcut:

```bash
rm "$APPDATA/Microsoft/Windows/Start Menu/Programs/Startup/start-tv-tracker.vbs - Shortcut.lnk"
```

Then reboot the PC, or end the running `node.exe` in Task Manager.

---

## Afterwards

**Updating shows.** The Pi needs internet to reach the TVmaze API. The "Refresh data"
button works exactly as it does now.

**Backups.** Everything is `~/tv-tracker/data/db.json`. To pull a copy back to your PC:

```bash
scp yourusername@tvtracker.local:~/tv-tracker/data/db.json ./db-backup.json
```

**Logs.** `journalctl -u tv-tracker -f` follows them live.

**Restart after code changes.** `sudo systemctl restart tv-tracker`

**Security.** There is still no login. Keep it on your LAN — don't port-forward it. For
access away from home, install Tailscale on the Pi rather than opening a router port.
