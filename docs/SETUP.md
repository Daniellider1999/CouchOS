# Setting up Couch OS

The setup opens by itself on the first start. It's in English, with a German switch at the top right, and takes about
five minutes, plus the time for the programs below. Everything except the tiles is optional, and you can open it again from **Settings › System › Setup**.

**How it works** on the TV, gaming PC and anime pages shows a short version of this guide.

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
| Animated paintings as wallpaper | [`dev/painting.py`](../dev/painting.py) makes one from a short film of your own; it then shows up under tile → X → Wallpaper |

Netflix, Prime Video and Live TV need nothing extra.

## 3. Control the TV (optional)

[Home Assistant](https://www.home-assistant.io) is a free program that connects the devices in your home. Couch OS uses it as
a remote for your TV. Without it, everything else works, you switch the TV yourself, and the volume is the one in Windows.

**What you get**

- The Xbox button turns the TV on and switches it to Couch OS.
- **Turn off** in the quick menu switches the TV off too, and an idle TV goes off by itself.
- The quick menu changes the volume of the TV or the soundbar connected to it.
- The animated scenes show the weather outside.
- Voice assistants connected to Home Assistant can start Couch OS, music, a game, YouTube or your anime.

### 3.1 Install Home Assistant

It has to run all the time, on one of these:

| | Good to know |
|---|---|
| [Home Assistant Green](https://www.home-assistant.io/green) | A small finished box. Plug in power and network, done. The easiest way. |
| Raspberry Pi or an old PC | [Installation guide](https://www.home-assistant.io/installation/) |
| A virtual machine on a Windows PC | [Guide for Windows](https://www.home-assistant.io/installation/windows), with VirtualBox, VMware or Hyper-V. Give it a *bridged* (Hyper-V: *external*) network, or it won't find your TV. If the PC on your TV is always on, it can run there. |

Open the address from the guide in a browser (usually `http://homeassistant.local`) and create your account. The first account
is an administrator, which the Couch OS setup needs.

### 3.2 Add your TV

1. Turn the TV on. It must be in the same network as Home Assistant.
2. In Home Assistant, open **Settings › Devices & services › Add integration** and search for your brand, such as
   *LG webOS TV* or *Samsung Smart TV*.
3. Allow the connection when the TV asks.
4. Test it: open the TV in Home Assistant, change the volume and choose another input.

For Couch OS, the TV needs a list of inputs in Home Assistant. LG and Samsung have one. *Android TV Remote* doesn't describe
one, so switching to the PC may not work there.

### 3.3 Let Home Assistant turn the TV on

Switching off always works, but a TV that's off has to be woken over the network.

First allow it on the TV. On LG it's called **Wake on LAN** (2025 and newer: *Settings › Support › IP control settings*) or
**Mobile TV On** (older: *Settings › General*). A network cable is more reliable than Wi-Fi.

**LG TVs** also need an automation:

1. Find the TV's MAC address in its network settings.
2. In Home Assistant, add the integration **Wake on LAN** and enter that address. You get a button entity.
3. Open **Settings › Automations & scenes › Create automation**, choose **Edit in YAML** in the menu, and paste this with your
   own two entity names:

```yaml
alias: Turn on the TV
triggers:
  - trigger: webostv.turn_on
    entity_id: media_player.your_tv
actions:
  - action: button.press
    target:
      entity_id: button.your_wake_on_lan_button
```

**Samsung TVs** usually wake by themselves once Wake on LAN is allowed on the TV. If not, the same automation works with
`samsungtv.turn_on` as the trigger.

Test it before you go on: turn the TV off, wait a minute, and turn it on from Home Assistant.

### 3.4 Add Spotify (optional)

With Spotify in Home Assistant, "Music" also works by voice and while the TV is off. It needs Spotify Premium and a free
developer app; the [Spotify integration page](https://www.home-assistant.io/integrations/spotify/) explains it.

### 3.5 Connect Couch OS

1. In the setup, turn on **Use Home Assistant** and enter the address you use in the browser.
2. Choose **Sign in**. Home Assistant's own page opens, so Couch OS never sees your password. Use an administrator account.
3. Choose your TV and the input this PC is plugged into. If no inputs are listed, turn the TV on, or type the name exactly as
   Home Assistant shows it.

> [!NOTE]
> **Best tested with LG webOS TVs.** Switching on, off, input and volume use Home Assistant's general media player
> commands and should work with other brands. Using the controller as a remote *inside* the TV's own Prime Video app
> needs LG webOS.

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

The games run on your gaming PC in another room. The PC on the TV only shows the picture and sends your controller over, so a
small one is enough.

**What you get**

- Every game of the gaming PC on your TV, usually started through Steam Big Picture.
- One press on **Gaming** wakes the PC, waits for it and opens the stream.
- The Xbox button opens the quick menu in the middle of a game: volume, music, switch to another app, or end the stream.
- The **Moonlight** tile shows every other app on that PC, such as its desktop.

### 4.1 On the gaming PC

1. Install [Apollo](https://github.com/ClassicOldSong/Apollo/releases) or
   [Sunshine](https://github.com/LizardByte/Sunshine/releases). Both work the same way. Apollo is based on Sunshine and can add
   a virtual screen that matches your TV's resolution, which helps if your monitor has a different shape.
2. Open `https://localhost:47990` in a browser on that PC. The warning about the certificate is normal here.
3. Create a user name and password. You need them only for this page.

### 4.2 Pair it with the PC on the TV

1. Install [Moonlight](https://moonlight-stream.org) on the PC on the TV and open it. The gaming PC appears by itself. If not,
   add it with its IP address.
2. Choose it. Moonlight shows a PIN.
3. On the gaming PC, open the **PIN** page of Apollo or Sunshine, enter the number and give the TV PC a name.
4. Start *Desktop* once in Moonlight to check picture, sound and controller.
5. In Moonlight's settings, choose your TV's resolution and frame rate.

With Apollo, the first paired device may do everything. Later ones need **Launch Apps** and the input permissions, which you
turn on in Apollo's device list.

### 4.3 Connect Couch OS

1. Leave the gaming PC **on**, enter its name or IP address in the Couch OS setup and choose **Find it**. Couch OS also reads its
   hardware address, which it needs to wake the PC later.
2. **App to start** must match an app name in Apollo or Sunshine exactly. `Steam Big Picture` is the usual one.

### 4.4 Let Couch OS wake the gaming PC

1. Connect the gaming PC with a network cable.
2. Turn on **Wake-on-LAN** in its BIOS. The name differs, for example *Power On By PCI-E*. Turn off *ErP* or *Deep Sleep* there.
3. In the Windows Device Manager, open the network adapter's properties. Allow *Wake on Magic Packet* under **Advanced**, and
   waking the computer under **Power Management**.
4. If it wakes from sleep but not after a shutdown, turn off *fast startup* in the Windows power options.
5. Give the PC a fixed IP address in your router, so Couch OS always finds it.

The PC must also sign in to Windows by itself, or the stream shows its lock screen.

## 5. Anime library (optional)

The Anime tile plays the video files you already have. Two free programs do the work behind it:
[Seanime](https://seanime.app) recognises the files and knows your lists, [MPV](https://mpv.io) plays them.

**What you get**

| | Without AniList | With AniList |
|---|---|---|
| New and started episodes on the home screen | ✓ | ✓ |
| Resume where you stopped, skip openings and endings with **A** | ✓ | ✓ |
| Choose subtitles and audio with the controller | ✓ | ✓ |
| Discover, search, trends and a page for every show | ✓ | ✓ |
| Lists and progress | Only on this PC | In your AniList account, on every device |
| An episode counts as watched at 80 % | On this PC | Updates AniList by itself |

[AniList](https://anilist.co) is a free website for keeping track of anime. Couch OS is made for use with an account and tested
that way, so create one if you can.

### 5.1 Install Seanime

1. Open the [latest Seanime release](https://github.com/5rahim/seanime/releases/latest) and download
   `seanime-…_Windows_x86_64.zip`. **Not** *Seanime Denshi*: that's a separate app with its own player.
2. Unpack it to a folder that stays, such as `C:\Seanime`.
3. Start `seanime.exe`. Its page opens in the browser; if not, go to `http://127.0.0.1:43211`.
4. On the first start, Seanime asks a few questions. Choose your **Anime Library Path**, and **MPV** as the media player. The
   other pages are optional, Couch OS doesn't need them.

### 5.2 Sign in with AniList

1. Click the profile picture in Seanime's side bar and choose **Log in with AniList**.
2. Choose **Get AniList token**. AniList opens: sign in there and allow Seanime.
3. Copy the long text AniList shows you. That's the token. Treat it like a password.
4. Paste it into Seanime under **Enter the token** and choose **Continue**.

Your lists appear after a moment. In **Settings**, check that **Automatically update progress** is on.

### 5.3 Install MPV

1. Open a terminal and run `winget install shinchiro.mpv`.
2. In Seanime, open **Settings › Desktop Media Player**. The default player must be **MPV**, and **Application path** the full
   path, usually `C:\Program Files\MPV Player\mpv.exe`.
3. To control MPV with the controller, copy the two files from [`tools/mpv`](../tools/mpv) to `%APPDATA%\mpv`.
4. Play one episode from Seanime to test it.

### 5.4 Connect Couch OS

1. In the setup, turn on **Show the Anime tile** and choose the same library folder as in Seanime.
2. Choose `seanime.exe` if it wasn't found by itself.
3. Close the Seanime window you started by hand. Couch OS starts it in the background from now on.

Added new files? Press **View** (⧉) in the library to read the folder again. Seanime recognises most names; a folder per show
helps.

## Troubleshooting

| Problem | What to do |
|---|---|
| Windows warns about an unknown publisher | The installer isn't code-signed. Choose **More info**, then **Run anyway**. |
| "Saved, but Home Assistant did not accept every script" | Sign in with an administrator account and run the setup again. |
| The home screen says Home Assistant is offline | Check the address in the setup. After a password change, sign in again there. |
| The gaming PC isn't found | Try its IP address instead of its name, and check that it's in the same network. |
| The TV goes off but not on | Home Assistant can't wake it yet: see [3.3](#33-let-home-assistant-turn-the-tv-on). |
| Your TV isn't in the list | Home Assistant must show it as a media player with a list of inputs. Turn it on and open the step again. |
| The gaming PC doesn't wake up | See [4.4](#44-let-couch-os-wake-the-gaming-pc). Then run the setup again while it's on, so Couch OS reads its hardware address. |
| "Seanime not reachable" | Check the path of `seanime.exe` in the setup, then open `http://127.0.0.1:43211` in a browser. |
| A show or episode is missing | Press **View** (⧉) in the library. If it's still missing, match the file by hand in Seanime. |
| An episode doesn't start | Check the MPV path in Seanime, and that the file is inside the library folder you chose in the setup. |
| A tile does nothing | The app behind it may be missing: **Settings › System › Setup** shows what's installed. |
| Something else | Look in `%LOCALAPPDATA%\CouchOS\launcher.log` and [open an issue](https://github.com/Daniellider1999/CouchOS/issues). Check the log for names you don't want to share first. |
