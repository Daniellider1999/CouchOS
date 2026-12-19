//! Spotify on this PC through Windows' media session (SMTC, the same thing the Windows volume flyout shows).
//! (2026-11-17) Before, every Spotify detail came from Home Assistant's Spotify integration, which reads the Spotify
//! cloud every 10-30 s, and every button went launcher -> Now Playing service -> HA -> Spotify cloud -> this PC.
//! The local session answers in milliseconds: title/artist/cover/position the moment a track changes, and
//! play/pause/next/previous act at once. HA stays in charge of volume (TV/soundbar), of moving playback to this PC
//! (Spotify Connect) and of playback on other devices.

use serde::Serialize;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Storage::Streams::DataReader;

#[derive(Clone, Default, Serialize, PartialEq)]
pub struct Now {
    /// Spotify has a media session on this PC (the app runs and has a track loaded)
    pub present: bool,
    pub playing: bool,
    pub title: String,
    pub artist: String,
    pub album: String,
    /// position in ms at `at_ms` (unix ms); the page moves it on while playing
    pub pos_ms: i64,
    pub at_ms: i64,
    pub dur_ms: i64,
    /// cover key ("local:<n>"); np_cover hands out the picture for it
    pub key: String,
}

static NOW: Mutex<Option<Now>> = Mutex::new(None);
static COVER: Mutex<(String, String)> = Mutex::new((String::new(), String::new()));

/// Is Spotify on this PC actually making sound right now? (2026-11-17) The desktop app's media session also says
/// "Playing" when it only remote-controls playback on another device (Spotify Connect, e.g. somebody at the desk);
/// the per-app audio meter of the default output tells the two apart.
pub fn audible() -> bool {
    use windows::core::Interface;
    use windows::Win32::Media::Audio::*;
    use windows::Win32::System::Com::*;
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let Ok(en) = CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL) else { return false };
        let Ok(dev) = en.GetDefaultAudioEndpoint(eRender, eConsole) else { return false };
        let Ok(mgr) = dev.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { return false };
        let Ok(list) = mgr.GetSessionEnumerator() else { return false };
        let n = list.GetCount().unwrap_or(0);
        for i in 0..n {
            let Ok(s) = list.GetSession(i) else { continue };
            let Ok(s2) = s.cast::<IAudioSessionControl2>() else { continue };
            let id = s2.GetSessionIdentifier().ok().and_then(|p| p.to_string().ok()).unwrap_or_default();
            if !id.to_lowercase().contains("spotify.exe") {
                continue;
            }
            if let Ok(m) = s.cast::<windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation>() {
                if m.GetPeakValue().unwrap_or(0.0) > 0.0005 {
                    return true;
                }
            }
        }
        false
    }
}

pub fn now() -> Now {
    NOW.lock().unwrap().clone().unwrap_or_default()
}

pub fn cover(key: &str) -> Option<String> {
    let c = COVER.lock().unwrap();
    (c.0 == key && !c.1.is_empty()).then(|| c.1.clone())
}

fn unix_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn spotify(mgr: &Manager) -> Option<Session> {
    let list = mgr.GetSessions().ok()?;
    (0..list.Size().ok()?).filter_map(|i| list.GetAt(i).ok()).find(|s| {
        s.SourceAppUserModelId().map(|id| id.to_string().to_lowercase().contains("spotify")).unwrap_or(false)
    })
}

fn manager() -> Option<Manager> {
    Manager::RequestAsync().ok()?.join().ok()
}

/// Reads the session once. Keeps the manager between calls (the poll thread holds it).
pub struct Poller {
    mgr: Option<Manager>,
    cover_for: String,
    n: u64,
}

impl Poller {
    pub fn new() -> Poller {
        Poller { mgr: None, cover_for: String::new(), n: 0 }
    }

    pub fn poll(&mut self) -> Now {
        if self.mgr.is_none() {
            self.mgr = manager();
        }
        let out = match self.mgr.as_ref().and_then(spotify) {
            Some(s) => self.read(&s).unwrap_or_default(),
            None => Now::default(),
        };
        *NOW.lock().unwrap() = Some(out.clone());
        out
    }

    fn read(&mut self, s: &Session) -> Option<Now> {
        let info = s.GetPlaybackInfo().ok()?;
        let playing = info.PlaybackStatus().ok()? == Status::Playing;
        let p = s.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
        let (title, artist, album) = (
            p.Title().map(|x| x.to_string()).unwrap_or_default(),
            p.Artist().map(|x| x.to_string()).unwrap_or_default(),
            p.AlbumTitle().map(|x| x.to_string()).unwrap_or_default(),
        );
        let tl = s.GetTimelineProperties().ok()?;
        let pos_ms = tl.Position().map(|t| t.Duration / 10_000).unwrap_or(0);
        let dur_ms = tl.EndTime().map(|t| t.Duration / 10_000).unwrap_or(0);
        // LastUpdatedTime: 100 ns ticks since 1601 -> unix ms (0 = unknown -> now)
        let at_ms = tl.LastUpdatedTime().map(|t| t.UniversalTime / 10_000 - 11_644_473_600_000).ok().filter(|v| *v > 0).unwrap_or_else(unix_ms);
        // the cover is read only when the track changes
        let ident = format!("{title}\u{1}{artist}\u{1}{album}");
        if ident != self.cover_for && !title.is_empty() {
            self.cover_for = ident;
            self.n += 1;
            let key = format!("local:{}", self.n);
            let pic = p.Thumbnail().ok().and_then(|t| read_thumb(&t)).unwrap_or_default();
            *COVER.lock().unwrap() = (key, pic);
        }
        let key = { let c = COVER.lock().unwrap(); if c.1.is_empty() { String::new() } else { c.0.clone() } };
        Some(Now { present: true, playing, title, artist, album, pos_ms, at_ms, dur_ms, key })
    }
}

fn read_thumb(t: &windows::Storage::Streams::IRandomAccessStreamReference) -> Option<String> {
    use base64::Engine;
    let st = t.OpenReadAsync().ok()?.join().ok()?;
    let size = st.Size().ok()? as u32;
    if size == 0 || size > 8 << 20 {
        return None;
    }
    let r = DataReader::CreateDataReader(&st).ok()?;
    r.LoadAsync(size).ok()?.join().ok()?;
    let mut buf = vec![0u8; size as usize];
    r.ReadBytes(&mut buf).ok()?;
    let mime = st.ContentType().map(|m| m.to_string()).ok().filter(|m| m.starts_with("image/")).unwrap_or_else(|| "image/jpeg".into());
    Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(buf)))
}

/// play | pause | playpause | next | prev on the local Spotify session. Err = no session (caller falls back to HA).
pub fn cmd(a: &str) -> Result<(), String> {
    let mgr = manager().ok_or("Mediensitzung nicht verfügbar")?;
    let s = spotify(&mgr).ok_or("Spotify läuft hier nicht")?;
    let op = match a {
        "play" => s.TryPlayAsync(),
        "pause" => s.TryPauseAsync(),
        "playpause" => s.TryTogglePlayPauseAsync(),
        "next" => s.TrySkipNextAsync(),
        "prev" => s.TrySkipPreviousAsync(),
        _ => return Err("unbekannt".into()),
    };
    match op.map_err(|e| e.to_string())?.join() {
        Ok(true) => Ok(()),
        Ok(false) => Err("Spotify hat abgelehnt".into()),
        Err(e) => Err(e.to_string()),
    }
}
