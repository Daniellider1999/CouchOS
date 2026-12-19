//! tiles.json: everything the home screen shows. A new tile needs only an edit here;
//! the launcher reloads the file when it changes.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

fn yes() -> bool {
    true
}
fn default_np() -> String {
    "http://localhost:8099".into()
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Watch {
    /// Process image name, e.g. "Moonlight.exe"
    pub process: String,
    /// Substring that must appear in the command line (case-insensitive); empty = any
    #[serde(default)]
    pub cmdline: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Fallback {
    /// Wake-on-LAN MAC sent before starting, e.g. "AA:BB:CC:DD:EE:FF"
    #[serde(default)]
    pub wol: String,
    /// "ip:port" to wait for (max 120 s) before starting
    #[serde(default)]
    pub wait_port: String,
    pub path: String,
    #[serde(default)]
    pub args: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Tile {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub line: String,
    /// glyph name (gaming, musik, youtube, prime, netflix, moonlight, tv, media, anime, web, app) or any emoji
    #[serde(default)]
    pub icon: String,
    /// Alexa phrase shown as "wie „Alexa, …“"
    #[serde(default)]
    pub voice: String,
    /// small status line under the hero (gaming/musik/moonlight get a live one automatically)
    #[serde(default)]
    pub live: String,
    #[serde(default)]
    pub color: String,
    /// "ha_script" | "web_app" | "local_app" | "tv_app" | "inapp" (web app in the launcher's own window, inapp.rs)
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default = "yes")]
    pub visible: bool,
    /// ha_script: script name without "script.", must start with setup.json ha.prefix
    #[serde(default)]
    pub script: String,
    /// web_app: address opened in Edge app mode
    #[serde(default)]
    pub url: String,
    /// tv_app: the LG TV app by its name in HA's source list ("Netflix"); the controller then acts as the remote (tv.rs)
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub source: String,
    /// inapp: "edge" = the page in a real Edge window driven over DevTools (inapp.rs, 2026-12-04: Netflix video
    /// froze every few seconds inside the WebView2 window but plays smoothly in Edge); empty = WebView2 window
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub browser: String,
    /// local_app: program path and arguments
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub args: Vec<String>,
    /// optional GET after an ha_script ran (e.g. open the Now Playing screen)
    #[serde(default)]
    pub then_url: String,
    /// what to watch so focus returns to the launcher when it ends
    pub watch: Option<Watch>,
    /// ha_script only: started directly if Home Assistant is unreachable, or when HA asks via the local API
    pub fallback: Option<Fallback>,
    /// seconds to wait for the watched app to appear (default 60)
    #[serde(default)]
    pub timeout: u64,
    /// web_app: controller B closes the app and returns home (default true)
    #[serde(default = "yes")]
    pub close_on_b: bool,
    /// web_app: drive the page with the controller (Couch OS navigation extension webnav; D-pad = arrow keys,
    /// A = Enter, B = back, X = Esc, LB/RB = Shift+Tab/Tab, right stick = scroll, View = close)
    #[serde(default)]
    pub pad_keys: bool,
    /// launcher view opened after the tile started, e.g. "nowplaying" (Musik tile)
    #[serde(default)]
    pub view: String,
    /// ha_script: shortcut when the tile is pressed on the couch (the TV already shows the launcher), so the scene's
    /// waits are skipped (2026-11-17):
    ///   "spotify" = press play in the local Spotify app through Windows' media session (scene only as a fallback);
    ///   "stream"  = start the fallback (Moonlight) at once when its wait_port answers, pause local Spotify.
    #[serde(default)]
    pub fast: String,
    /// web_app: skip the preparation step (path/args) when this "ip:port" already answers and `prep_dir` has no loose
    /// video files to sort; `background` then runs hidden without waiting (Anime: AniList re-read)
    #[serde(default)]
    pub ready_port: String,
    #[serde(default)]
    pub prep_dir: String,
    #[serde(default)]
    pub background: Option<Fallback>,
    /// wallpaper of this tile (ui/app.js wpFor): one mode for both styles ("scene:ruins", "live:rose", "img:name",
    /// "global" = like Menu -> Hintergrund) or {"saga": ..., "horizont": ...}; the couch choice in the menu wins
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wallpaper: Option<serde_json::Value>,
    /// optional English texts for the UI language switch (Menu -> Sprache): {"name", "line", "live"};
    /// the German fields above stay the default and are what the couch editor changes
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub en: Option<TileText>,
    /// added from the couch (Menu → Neue Kachel); only these can be deleted from the couch
    #[serde(default)]
    pub custom: bool,
}

/// English UI texts of a tile (all optional; empty = use the German field)
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct TileText {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub line: String,
    #[serde(default)]
    pub live: String,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct Config {
    #[serde(default)]
    pub greeting: String,
    #[serde(default = "default_np")]
    pub nowplaying: String,
    #[serde(default)]
    pub tiles: Vec<Tile>,
    /// presets: {"name", "accent", "wallpaper", "hide": [ids], "focus": id}; empty = built-in defaults in the UI
    #[serde(default)]
    pub presets: Vec<serde_json::Value>,
}

impl Config {
    pub fn tile(&self, id: &str) -> Option<&Tile> {
        self.tiles.iter().find(|t| t.id == id)
    }
}

pub fn path() -> PathBuf {
    if let Ok(p) = std::env::var("COUCHOS_TILES") {
        return PathBuf::from(p);
    }
    let exe = std::env::current_exe().unwrap_or_default();
    let beside = exe.with_file_name("tiles.json");
    if beside.exists() {
        return beside;
    }
    crate::data_dir().join("tiles.json")
}

pub fn load() -> Result<Config, String> {
    let p = path();
    let text = std::fs::read_to_string(&p).map_err(|e| format!("{}: {e}", p.display()))?;
    let text = text.trim_start_matches('\u{feff}');
    let c: Config = serde_json::from_str(text).map_err(|e| format!("tiles.json: {e}"))?;
    for t in &c.tiles {
        match t.kind.as_str() {
            "ha_script" if !t.script.starts_with(&crate::setup::get().ha.prefix) => {
                return Err(format!("tiles.json: Kachel '{}': script muss mit {} beginnen", t.id, crate::setup::get().ha.prefix))
            }
            "tv_app" if t.source.is_empty() => return Err(format!("tiles.json: Kachel '{}': source fehlt", t.id)),
            "inapp" if !t.url.starts_with("https://") => return Err(format!("tiles.json: Kachel '{}': url fehlt", t.id)),
            "ha_script" | "web_app" | "local_app" | "tv_app" | "inapp" => {}
            k => return Err(format!("tiles.json: Kachel '{}': unbekannter Typ '{k}'", t.id)),
        }
    }
    Ok(c)
}

pub fn mtime() -> Option<std::time::SystemTime> {
    std::fs::metadata(path()).and_then(|m| m.modified()).ok()
}
