# Configuration files

You don't need any of this for normal use: the setup writes these files, and tiles, wallpapers and looks are changed on the
home screen. This page is for people who want to go further.

| File | What's in it |
|---|---|
| `setup.json` | Your home: TV, Home Assistant, gaming PC, anime library |
| `tiles.json` | The tiles on the home screen |
| `launcher.log` | What Couch OS did, for troubleshooting |

They're in `%LOCALAPPDATA%\CouchOS`. A `setup.json` or `tiles.json` next to `couchos-launcher.exe` wins over those, which
makes a portable copy possible. A change to `setup.json` counts after a restart; **Settings › System › Reload tiles** reads
`tiles.json` again. Neither file contains passwords or tokens.

## setup.json

Every field can be left out; then the default counts.

```json
{
  "done": true,
  "lang": "en",
  "ha": {
    "enabled": true,
    "url": "http://homeassistant.local:8123",
    "tv": "media_player.living_room_tv",
    "input": "HDMI 1",
    "spotify": "media_player.spotify"
  },
  "gaming": {
    "enabled": true,
    "host": "GAMING-PC",
    "ip": "192.168.1.20",
    "mac": "AA:BB:CC:DD:EE:FF",
    "app": "Steam Big Picture"
  },
  "anime": { "enabled": true, "dir": "D:\\Anime" }
}
```

| Field | Default | Meaning |
|---|---|---|
| `done` | `false` | `false` opens the setup instead of the home screen |
| `locked` | `false` | `true` protects a hand-written file: the setup never overwrites it and isn't offered in the settings |
| `lang` | `"en"` | `"en"` or `"de"` for the first start; later the language setting counts |
| `home` | `%LOCALAPPDATA%\CouchOS` | Folder for `wallpapers` and `logs` |
| `device` | Windows computer name | This PC's name in Spotify |
| `api_lan` | `false` | `true` lets other devices in your network use the [local API](#local-api) |
| `updates` | `true` | Look for a new version on GitHub every 6 hours and offer it in the menu |
| `ha.enabled` | `false` | Use Home Assistant |
| `ha.url` | | Its address |
| `ha.tv` | | Entity of the TV |
| `ha.input` | | Input this PC is plugged into, exactly as in the TV entity's `source_list` |
| `ha.spotify` | | Spotify entity, empty for none |
| `ha.prefix` | `"couchos_"` | Couch OS only runs scripts whose names start with this |
| `ha.scenes` | `couchos_…` | Script names for `couch`, `off`, `music`, `gaming`, `anime`, `youtube`. Point them at your own scripts if you like. |
| `ha.soundbar_script`, `ha.soundbar_automation` | empty | Only for a home whose soundbar stays silent after a cold TV start: your own script (entity id) that switches the TV off and on, and the automation that runs it. The home screen then shows “Soundbar is restarting” before the TV goes dark. |
| `ha.start_service` | `true` | Start the Home Assistant service together with the launcher |
| `gaming.enabled` | `false` | There is a gaming PC |
| `gaming.name` | `"Gaming PC"` | Name on screen |
| `gaming.host` | | Name or address, as Moonlight knows it |
| `gaming.ip` | | Address for the "is it on?" check |
| `gaming.mac` | | Hardware address for Wake-on-LAN, empty for none |
| `gaming.app` | `"Steam Big Picture"` | App in Sunshine or Apollo to start |
| `gaming.moonlight` | `C:\Program Files\…` | Path to `Moonlight.exe` |
| `anime.enabled` | `false` | Use the Anime section |
| `anime.dir` | | Library folder. Couch OS only plays files from here. |
| `anime.seanime` | `http://127.0.0.1:43211` | Address of Seanime |
| `anime.seanime_exe` | | Starts Seanime when it isn't running |
| `anime.seanime_data` | | Seanime data folder, empty for its default |
| `anime.sort` | `false` | `true` moves loose video files into `<show>\Season NN` when the tile opens |

## tiles.json

A list of tiles in their order on screen. `type` decides what a press does:

| `type` | Opens | Needs |
|---|---|---|
| `local_app` | A program | `path`, `args`, and `watch` so Couch OS notices when it closes |
| `web_app` | A website in its own Edge window, B closes it | `url`; `pad_keys: true` for controller navigation |
| `inapp` | A website with built-in controller support (made for Netflix) | `url`, `browser: "edge"` |
| `tv_app` | An app on the TV itself, with the controller as remote | Home Assistant and `source`, its name in the TV's source list |
| `ha_script` | A Home Assistant script | `script`, and `fallback` for use without Home Assistant |

```json
{
  "id": "kodi",
  "name": "Kodi",
  "line": "Films on the NAS",
  "icon": "🎬",
  "type": "local_app",
  "path": "C:\\Program Files\\Kodi\\kodi.exe",
  "watch": { "process": "kodi.exe" }
}
```

`icon` is an emoji or one of `gaming`, `musik`, `youtube`, `prime`, `netflix`, `moonlight`, `tv`, `media`, `anime`, `web`, `app`.
An `en` block with `name`, `line` and `live` holds the English text when the main text is German. All fields are described in
[`src-tauri/src/config.rs`](../src-tauri/src/config.rs).

## Wallpapers

Put pictures and videos into the `wallpapers` folder and choose them under **Settings › Background**. Videos are converted once
so they loop without a jump; that needs ffmpeg. Files like `forest-day.jpg`, `forest-night.jpg` and `forest-rain.jpg` belong
together: Couch OS shows the one that fits the time and the weather.

## MPV

To control MPV with the controller, copy the files from [`tools/mpv`](../tools/mpv) to `%APPDATA%\mpv`.

## Local API

For your own automations, on `http://127.0.0.1:8765`. The token is in `%LOCALAPPDATA%\CouchOS\launcher_api_token.txt`.

| Request | What it does |
|---|---|
| `GET /v1/status` | State as JSON |
| `POST /v1/launch` with `{"tile": "youtube"}` | Opens a tile |
| `POST /v1/home` | Back to the home screen |

```powershell
$token = Get-Content "$env:LOCALAPPDATA\CouchOS\launcher_api_token.txt"
Invoke-RestMethod http://127.0.0.1:8765/v1/launch -Method Post -Body '{"tile":"youtube"}' -Headers @{ Authorization = "Bearer $token" }
```
