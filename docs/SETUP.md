# Setting up Couch OS

The setup opens by itself on the first start. It's in English, with a German switch at the top right, and takes about
five minutes. Everything except the tiles is optional, and you can open it again from **Settings › System › Setup**.

Keep a keyboard nearby: a controller can do everything in the setup except type names and addresses.

## 1. Prepare the PC

| | |
|---|---|
| **Windows** | Windows 10 or 11, signed in with your own account |
| **Sign in automatically** | Otherwise the PC waits at the lock screen after every start. [Microsoft's Autologon](https://learn.microsoft.com/sysinternals/downloads/autologon) sets this up. |
| **Sleep** | Windows Settings › System › Power: set sleep to *Never* if the PC should always be ready |
| **Controller** | Pair it in Couch OS under **Controllers**, or in the Windows Bluetooth settings |

Then download the installer from the [latest release](https://github.com/Daniellider1999/CouchOS/releases/latest).

## 2. Install the apps you want

Couch OS opens other apps, it doesn't include them. Install only what you'll use.

| Tile | App |
|---|---|
| Music | [Spotify for Windows](https://www.spotify.com/download/windows/), signed in |
| YouTube | [VacuumTube](https://github.com/shy1132/VacuumTube/releases), YouTube's TV interface. Without it, YouTube opens in the browser. |
| Gaming, Moonlight | [Moonlight](https://moonlight-stream.org) on this PC, [Sunshine](https://github.com/LizardByte/Sunshine) or [Apollo](https://github.com/ClassicOldSong/Apollo) on the gaming PC |
| Anime | [Seanime](https://seanime.app) and [MPV](https://mpv.io) |
| Own videos as wallpaper | ffmpeg: `winget install Gyan.FFmpeg` |

Netflix, Prime Video and Live TV need nothing extra.

## 3. Control the TV (optional)

Couch OS talks to your TV through [Home Assistant](https://www.home-assistant.io/installation/). With it you get:

- TV on and over to the right input when you press the Xbox button, and off again from the couch
- the TV's or soundbar's volume in the quick menu
- the weather outside in the animated scenes
- scenes that Alexa, Google or Siri can start through Home Assistant

You need:

1. Home Assistant running in your home network, with your TV added as a media player.
2. A Home Assistant account with administrator rights, because the setup creates scripts.
3. Optional: the Spotify integration, so "Music" also works when the TV is off.

In the setup, enter the address you use in the browser and choose **Sign in**. The sign-in happens on Home Assistant's own
page, so Couch OS never sees your password. Then choose your TV and the input this PC is plugged into.

> [!NOTE]
> **Best tested with LG webOS TVs.** Switching on, off, input and volume use Home Assistant's general media player
> commands and should work with other brands. Using the controller as a remote *inside* the TV's own Prime Video app
> needs LG webOS.

If your TV can't be switched on by Home Assistant, look for "Wake on LAN", "Quick Start+" or "Mobile TV On" in the TV's menu.

### The scripts it creates

They all start with `couchos_`. Existing scripts and automations are never touched.

| Script | What it does |
|---|---|
| `couchos_couch` | TV on, input switched to this PC |
| `couchos_off` | Spotify paused, running game stream ended, TV off |
| `couchos_music` | TV on, Spotify plays on this PC |
| `couchos_gaming` | TV on, game stream starts |
| `couchos_anime`, `couchos_youtube` | TV on, tile opens |

Expose them to your voice assistant like any other script, for example "Alexa, turn on Couch OS Gaming".

## 4. Stream from a gaming PC (optional)

1. Install [Apollo](https://github.com/ClassicOldSong/Apollo) or [Sunshine](https://github.com/LizardByte/Sunshine) on the gaming PC and open its web page once to set a password.
2. Open Moonlight on the TV PC, choose the gaming PC and enter the PIN it shows in Apollo or Sunshine.
3. Enter the gaming PC's name or IP address in the Couch OS setup while that PC is **on**, and choose **Find it**. Couch OS
   reads its hardware address from the network, which it needs to wake the PC later.
4. **App to start** must match an app name in Apollo or Sunshine. `Steam Big Picture` exists there by default.

To wake the PC from sleep or shutdown, turn on Wake-on-LAN in its BIOS and in the Windows properties of its network adapter.

## 5. Anime library (optional)

1. Install Seanime, start it once, connect AniList and choose your library folder there.
2. Set MPV as the player in Seanime.
3. Choose the same folder in the Couch OS setup.

The tile plays the files that are in your library. It remembers where you stopped and updates your AniList.

## Troubleshooting

| Problem | What to do |
|---|---|
| Windows warns about an unknown publisher | The installer isn't code-signed. Choose **More info**, then **Run anyway**. |
| "Saved, but Home Assistant did not accept every script" | Sign in with an administrator account and run the setup again. |
| The home screen says Home Assistant is offline | Check the address in the setup. After a password change, sign in again there. |
| The gaming PC isn't found | Try its IP address instead of its name, and check that it's in the same network. |
| A tile does nothing | The app behind it may be missing: **Settings › System › Setup** shows what's installed. |
| Something else | Look in `%LOCALAPPDATA%\CouchOS\launcher.log` and [open an issue](https://github.com/Daniellider1999/CouchOS/issues). Check the log for names you don't want to share first. |
