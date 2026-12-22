<p align="center">
  <img src="docs/readme/banner.webp" alt="Couch OS: a home screen for the PC on your TV" width="100%">
</p>

<p align="center">
  <a href="https://github.com/Daniellider1999/CouchOS/releases/latest"><img src="https://img.shields.io/github/v/release/Daniellider1999/CouchOS?style=for-the-badge&label=version&color=F0A35E&labelColor=16110c" alt="Latest version"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-7C93C9?style=for-the-badge&labelColor=16110c" alt="Windows 10 and 11">
  <img src="https://img.shields.io/badge/Tauri%202-Rust%20%2B%20JS-C9839A?style=for-the-badge&labelColor=16110c" alt="Built with Tauri 2, Rust and JavaScript">
  <img src="https://img.shields.io/badge/license-MIT-8FB59A?style=for-the-badge&labelColor=16110c" alt="MIT license">
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#what-you-need">What you need</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#for-developers">For developers</a>
</p>

---

Couch OS turns a Windows PC into something you can use from the sofa. It opens when the PC starts, fills the TV, and
everything in it works with a game controller: games, music, YouTube, Netflix and your own library. Press the Xbox button
in any app and you're back.

It's free, open source, and runs on a small PC. A gaming PC in another room is optional.

## Features

### One row for everything

Your apps sit in one row, with what you watched last at the front. Behind them is an animated landscape that follows the
time of day and the weather outside.

<img src="docs/readme/home.webp" alt="Home screen at dusk with the Gaming tile selected" width="100%">

### Made for a controller

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/readme/menu.webp" alt="Quick menu over a running game"><br><b>Quick menu</b><br>The Xbox button opens it over any app: volume, switch apps, go home or turn everything off.</td>
    <td width="50%" valign="top"><img src="docs/readme/controllers.webp" alt="Controllers screen with three controllers"><br><b>Controllers</b><br>Connect Xbox, PlayStation and Switch controllers, see their batteries and hand them to friends.</td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/readme/nowplaying.webp" alt="Now playing screen"><br><b>Now playing</b><br>Spotify in big type, with lyrics, a visualizer and a QR code to join your Jam.</td>
    <td valign="top"><img src="docs/readme/anime.webp" alt="Anime section"><br><b>Anime library</b><br>Your AniList and your own files in one place, with Seanime and MPV behind it.</td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/readme/settings.webp" alt="Settings"><br><b>Your look</b><br>Colours, transitions, three styles, and your own pictures and videos as wallpaper for each tile.</td>
    <td valign="top"><img src="docs/readme/minimal.webp" alt="Home screen with fewer tiles by day"><br><b>Only what you use</b><br>No gaming PC, no smart home? Then nothing on screen reminds you of it.</td>
  </tr>
</table>

### Set up in five minutes

On the first start, Couch OS looks for your apps, your TV and your gaming PC and asks the rest. In English or German.

<img src="docs/readme/setup.webp" alt="Setup step for controlling the TV" width="100%">

<sub>Screenshots show demo data. The shows and songs are invented.</sub>

### And also

- 📺 **Controls the TV** through Home Assistant: on, off, input and volume, by controller or voice
- 🎮 **Wakes your gaming PC** and streams its games with Moonlight
- 🍿 **Netflix with a controller**, from the profile choice to skipping the intro
- 🌙 **Kind to OLED screens:** dark colours, moving clock, and the picture goes off when nobody is there
- ⌨️ **Keyboard and mouse** work too
- 🌍 **English and German**

## Getting started

1. **Download** the `.exe` from the [latest release](https://github.com/Daniellider1999/CouchOS/releases/latest) and run it
   on the PC that's plugged into your TV. It doesn't need admin rights. Windows may warn about an unknown publisher, because
   the installer isn't code-signed: click **More info**, then **Run anyway**.
2. **Follow the setup.** Skip whatever you don't have. A keyboard helps for names and addresses.
3. **Lean back.** Press **≡** on the home screen for settings.

The [setup guide](docs/SETUP.md) explains every step, with what each optional part gives you:
[controlling the TV](docs/SETUP.md#3-control-the-tv-optional) · [gaming PC](docs/SETUP.md#4-stream-from-a-gaming-pc-optional) ·
[anime with Seanime and AniList](docs/SETUP.md#5-anime-library-optional)

## What you need

| | Needed for | |
|---|---|---|
| **Windows 10 or 11 PC on your TV** | Everything | A mini PC is enough |
| **Game controller** | Everything | Xbox works best. PlayStation and Switch are supported but less tested. |
| **[Home Assistant](https://www.home-assistant.io)** | Controlling the TV | Optional. Best tested with LG webOS. |
| **Gaming PC with [Sunshine](https://github.com/LizardByte/Sunshine) or [Apollo](https://github.com/ClassicOldSong/Apollo)** | Game streaming | Optional |
| **[Spotify](https://www.spotify.com), [VacuumTube](https://github.com/shy1132/VacuumTube), [Moonlight](https://moonlight-stream.org), [Seanime](https://seanime.app)** | Their tiles | Optional |

Couch OS started in one living room and was made for it. On other TVs and controllers you may find rough edges, and
[reports about them](https://github.com/Daniellider1999/CouchOS/issues) are welcome.

## Updates

When a new version is out, the home screen says so and an **Update** button appears in the menu. Press it, and Couch OS
downloads the new version, installs it and starts again. Your settings, tiles and wallpapers stay. Version 1.0.0 doesn't have
the button yet: run the newest installer over it once. [CHANGELOG.md](CHANGELOG.md) lists what changed.

## Privacy

- No account, no tracking, no advertising, and no Couch OS server.
- Everything you set up stays in `%LOCALAPPDATA%\CouchOS` on your PC.
- You sign in to Home Assistant on its own page. Couch OS keeps only the sign-in key, encrypted for your Windows account.
- Couch OS asks GitHub for the newest version every 6 hours. `"updates": false` in [setup.json](docs/CONFIGURATION.md) turns
  that off.
- Lyrics are looked up at [lrclib.net](https://lrclib.net) by song title and artist while **Now playing** is open. Skip times for
  anime openings come from [aniskip.com](https://aniskip.com).

## Help

Look in the [troubleshooting table](docs/SETUP.md#troubleshooting) first. Found a bug or have an idea?
[Open an issue](https://github.com/Daniellider1999/CouchOS/issues) with your version and the last lines of
`%LOCALAPPDATA%\CouchOS\launcher.log`.

---

## For developers

Built with [Tauri 2](https://tauri.app): a Rust backend and an interface in plain JavaScript, without a framework or a build step.

```mermaid
flowchart LR
  P[Controllers] --> L[Couch OS launcher<br>Rust + WebView2]
  L --> A[Apps on this PC<br>Spotify, Netflix, MPV …]
  L --> M[Moonlight] --> G[Gaming PC]
  L <--> S[Now Playing service]
  S <--> H[Home Assistant] --> T[TV]
```

### See the interface in a browser

With Node 20 or newer, and nothing else installed:

```powershell
node dev/serve.mjs      # then open http://localhost:8790
```

It runs on demo data. `/?ha=0&pc=0&anime=0` shows a minimal home, `/setup.html` the setup.

### Build it yourself

You need Node 20+, Rust (the `stable-x86_64-pc-windows-msvc` toolchain, pinned in `src-tauri/rust-toolchain.toml`) and
Visual Studio Build Tools with the C++ workload.

```powershell
npm install
npm test                # unit tests
npm run build           # installer: src-tauri\target\release\bundle\nsis\
```

<details>
<summary><b>Where things are</b></summary>

| Folder | What's inside |
|---|---|
| `ui/` | The interface. `app.js` is the core, `licht.js` the default style, `scenes.js` the drawn landscapes, `wanderer.js` and `walls.js` the live wallpapers, `setup.*` the setup. |
| `src-tauri/src/` | `main.rs` starts and watches apps, `pad.rs` and `hid.rs` read controllers, `tv.rs` talks to Home Assistant, `inapp.rs` drives Netflix, `wizard.rs` is the setup |
| `src-tauri/defaults/` | Templates for the tiles and the Home Assistant scripts |
| `nowplaying/` | PowerShell service that holds the Home Assistant sign-in |
| `webnav/` | Edge extension for moving around web pages with a controller |
| `tools/` | Helper scripts: wallpapers, Seanime, Spotify Jam |
| `dev/` | Demo server and demo data |

Files and settings are described in [docs/CONFIGURATION.md](docs/CONFIGURATION.md). The code was written for a German
living room first, so some internal names are German.

</details>

<details>
<summary><b>Release a new version</b></summary>

Raise the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, move the "Not released yet" notes
in `CHANGELOG.md` under the new number, then push a tag:

```powershell
git tag -a v1.0.1 -m "Couch OS 1.0.1" -m "What's new, as Markdown"
git push origin v1.0.1
```

GitHub Actions tests it, builds the installer and publishes the release.

</details>

## License

[MIT](LICENSE). Fonts and other third-party parts are listed in [THIRD_PARTY.md](THIRD_PARTY.md).

<sub>Couch OS is an independent project. It isn't connected to or endorsed by Microsoft, Valve, Spotify, Netflix, Amazon, Google,
LG, Home Assistant, Moonlight, Seanime or AniList. Their names belong to their owners. Use streaming services and media files
in line with their terms and your local law.</sub>
