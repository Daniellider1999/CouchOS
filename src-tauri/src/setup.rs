//! setup.json: everything that differs from one living room to the next (this PC's name, Home Assistant, the gaming PC,
//! the anime library). The setup wizard (ui/setup.html, wizard.rs) writes it, the launcher, the Now Playing service and
//! the scripts in tools\ read it. docs/CONFIGURATION.md explains every field.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::OnceLock;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default)]
pub struct Setup {
    /// false = the wizard opens instead of the home screen
    pub done: bool,
    /// a hand-made setup: the wizard never overwrites it and the settings do not offer it
    pub locked: bool,
    /// "en" | "de", only the first choice; later the settings decide
    pub lang: String,
    /// folder for wallpapers, logs and downloads' bookkeeping; empty = %LOCALAPPDATA%\CouchOS
    pub home: String,
    /// this PC's name in Spotify (Spotify Connect); empty = the Windows computer name
    pub device: String,
    /// true = the local API (:8765) also answers other devices in the network, always with the token
    pub api_lan: bool,
    /// look for new versions on GitHub and offer them in the menu (installed copies only)
    pub updates: bool,
    pub ha: Ha,
    pub gaming: Gaming,
    pub anime: Anime,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default)]
pub struct Ha {
    pub enabled: bool,
    /// e.g. "http://homeassistant.local:8123"
    pub url: String,
    pub tv: String,
    /// the TV input this PC is plugged into, exactly as Home Assistant names it
    pub input: String,
    /// Spotify entity, empty = none
    pub spotify: String,
    /// start of every script name the launcher may run
    pub prefix: String,
    pub scenes: Scenes,
    /// own script that restarts the soundbar by switching the TV off and on, and the automation that runs it after a
    /// cold TV start; the home screen says so before the TV goes dark. Empty = none
    pub soundbar_script: String,
    pub soundbar_automation: String,
    /// start the Now Playing service with the launcher (false = something else starts it)
    pub start_service: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default)]
pub struct Scenes {
    /// TV on and over to this PC
    pub couch: String,
    /// TV off
    pub off: String,
    pub music: String,
    pub gaming: String,
    pub anime: String,
    pub youtube: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default)]
pub struct Gaming {
    pub enabled: bool,
    /// shown in the interface
    pub name: String,
    /// the PC as Moonlight knows it (name or address)
    pub host: String,
    pub ip: String,
    /// for Wake-on-LAN, empty = never woken
    pub mac: String,
    /// app in Sunshine/Apollo that a press on the Gaming tile starts
    pub app: String,
    pub moonlight: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default)]
pub struct Anime {
    pub enabled: bool,
    pub dir: String,
    pub seanime: String,
    pub seanime_exe: String,
    /// Seanime's data folder, empty = its own default
    pub seanime_data: String,
    /// sort loose video files into "<show>\\Season NN" when the tile opens (moves files, so off unless switched on)
    pub sort: bool,
    /// episodes through Seanime's torrent client (off unless switched on here)
    pub downloads: bool,
}

impl Default for Setup {
    fn default() -> Self {
        Setup { done: false, locked: false, lang: "en".into(), home: String::new(), device: String::new(), api_lan: false, updates: true,
            ha: Ha::default(), gaming: Gaming::default(), anime: Anime::default() }
    }
}
impl Default for Ha {
    fn default() -> Self {
        Ha { enabled: false, url: String::new(), tv: String::new(), input: String::new(), spotify: String::new(),
            prefix: "couchos_".into(), scenes: Scenes::default(),
            soundbar_script: String::new(), soundbar_automation: String::new(), start_service: true }
    }
}
impl Default for Scenes {
    fn default() -> Self {
        let s = |n: &str| format!("couchos_{n}");
        Scenes { couch: s("couch"), off: s("off"), music: s("music"), gaming: s("gaming"), anime: s("anime"), youtube: s("youtube") }
    }
}
impl Default for Gaming {
    fn default() -> Self {
        Gaming { enabled: false, name: "Gaming PC".into(), host: String::new(), ip: String::new(), mac: String::new(),
            app: "Steam Big Picture".into(), moonlight: r"C:\Program Files\Moonlight Game Streaming\Moonlight.exe".into() }
    }
}
impl Default for Anime {
    fn default() -> Self {
        Anime { enabled: false, dir: String::new(), seanime: "http://127.0.0.1:43211".into(), seanime_exe: String::new(),
            seanime_data: String::new(), sort: false, downloads: false }
    }
}

impl Setup {
    pub fn parse(text: &str) -> Result<Setup, String> {
        let mut s: Setup = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|e| format!("setup.json: {e}"))?;
        s.ha.url = s.ha.url.trim().trim_end_matches('/').into();
        s.anime.seanime = s.anime.seanime.trim().trim_end_matches('/').into();
        s.anime.dir = s.anime.dir.trim().trim_end_matches(['\\', '/']).into();
        if s.ha.enabled && (s.ha.url.is_empty() || s.ha.tv.is_empty()) {
            return Err("setup.json: ha.url / ha.tv missing".into());
        }
        Ok(s)
    }
    pub fn device(&self) -> String {
        if self.device.is_empty() { std::env::var("COMPUTERNAME").unwrap_or_else(|_| "PC".into()) } else { self.device.clone() }
    }
    pub fn home(&self) -> PathBuf {
        if self.home.is_empty() { crate::data_dir() } else { PathBuf::from(&self.home) }
    }
    /// what the pages may know (no addresses)
    pub fn page(&self) -> serde_json::Value {
        serde_json::json!({ "lang": self.lang, "device": self.device(), "home": self.home().to_string_lossy(),
            "input": self.ha.input, "ha": self.ha.enabled, "pc": self.gaming.enabled, "pcName": self.gaming.name,
            "anime": self.anime.enabled, "animeDir": self.anime.dir, "downloads": self.anime.enabled && self.anime.downloads,
            "locked": self.locked })
    }
}

/// next to the exe first (portable), then %LOCALAPPDATA%\CouchOS
pub fn path() -> PathBuf {
    if let Ok(p) = std::env::var("COUCHOS_SETUP") {
        return PathBuf::from(p);
    }
    let beside = std::env::current_exe().unwrap_or_default().with_file_name("setup.json");
    if beside.exists() { beside } else { crate::data_dir().join("setup.json") }
}

static SETUP: OnceLock<Setup> = OnceLock::new();

/// the setup this launcher runs with; a change counts from the next start
pub fn get() -> &'static Setup {
    SETUP.get_or_init(|| {
        let Ok(text) = std::fs::read_to_string(path()) else { return Setup::default() };
        Setup::parse(&text).unwrap_or_else(|e| {
            // a typo must not open the wizard over a working installation
            crate::log(&e);
            Setup { done: true, ..Setup::default() }
        })
    })
}

/// scripts that ship next to the exe
pub fn tool(name: &str) -> PathBuf {
    std::env::current_exe().unwrap_or_default().with_file_name("tools").join(name)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn an_empty_file_is_a_fresh_start() {
        let s = Setup::parse("{}").unwrap();
        assert!(!s.done && !s.ha.enabled && !s.gaming.enabled && !s.anime.enabled && !s.anime.downloads && !s.api_lan);
        assert_eq!(s.ha.scenes.couch, "couchos_couch");
    }
    #[test]
    fn values_are_tidied_and_checked() {
        let s = Setup::parse(r#"{"ha":{"enabled":true,"url":"http://ha:8123/","tv":"media_player.tv"},"anime":{"dir":"D:\\Anime\\"}}"#).unwrap();
        assert_eq!((s.ha.url.as_str(), s.anime.dir.as_str()), ("http://ha:8123", r"D:\Anime"));
        assert!(s.ha.start_service); // fields left out keep their default
        assert!(Setup::parse(r#"{"ha":{"enabled":true}}"#).is_err());
    }
}
