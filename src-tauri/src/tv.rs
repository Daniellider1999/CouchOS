//! The controller as the LG remote (2026-11-30): Netflix and Prime Video run as the TV's own apps (best picture: 4K,
//! Dolby Vision), and while one of them is on screen every controller press goes to the TV as a remote button through
//! Home Assistant (`webostv.button`). The Xbox button switches back to HDMI 4. This file: the Home Assistant calls
//! and the rules for when the controller belongs to the TV (`Remote::step`, no side effects, unit tests below).
//!
//! Sign-in: the Now Playing service's stored HA refresh token (DPAPI, same user, like tools\ha.ps1). Read at run time
//! and kept in memory only; never logged.

use serde_json::{json, Value};
use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

const CLIENT: &str = "http://localhost:8099/";

fn ha() -> &'static str {
    &crate::setup::get().ha.url
}
fn tv() -> &'static str {
    &crate::setup::get().ha.tv
}

// ---------- Home Assistant ----------

fn agent() -> &'static ureq::Agent {
    static A: OnceLock<ureq::Agent> = OnceLock::new();
    A.get_or_init(|| ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(3)).timeout(Duration::from_secs(8)).build())
}

/// ConvertFrom-SecureString text = hex of a DPAPI blob holding UTF-16
fn refresh_token() -> Result<String, String> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptUnprotectData, CRYPT_INTEGER_BLOB};
    let raw = std::fs::read(crate::data_dir().join("ha_refresh.bin")).map_err(|e| format!("HA-Anmeldung fehlt: {e}"))?;
    let hex: Vec<u8> = raw.into_iter().filter(u8::is_ascii_hexdigit).collect();
    let mut blob: Vec<u8> = hex
        .chunks_exact(2)
        .filter_map(|c| u8::from_str_radix(std::str::from_utf8(c).ok()?, 16).ok())
        .collect();
    unsafe {
        let inp = CRYPT_INTEGER_BLOB { cbData: blob.len() as u32, pbData: blob.as_mut_ptr() };
        let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        // 1 = CRYPTPROTECT_UI_FORBIDDEN
        if CryptUnprotectData(&inp, std::ptr::null_mut(), std::ptr::null(), std::ptr::null(), std::ptr::null(), 1, &mut out) == 0 {
            return Err("HA-Anmeldung nicht lesbar".into());
        }
        let b = std::slice::from_raw_parts(out.pbData, out.cbData as usize);
        let u: Vec<u16> = b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        LocalFree(out.pbData as _);
        Ok(String::from_utf16_lossy(&u).trim_end_matches('\0').to_string())
    }
}

static TOKEN: Mutex<Option<(String, Instant)>> = Mutex::new(None);

fn access() -> Result<String, String> {
    let mut t = TOKEN.lock().unwrap();
    if let Some((s, until)) = t.as_ref() {
        if Instant::now() < *until {
            return Ok(s.clone());
        }
    }
    let (s, secs) = exchange(ha())?;
    *t = Some((s.clone(), Instant::now() + Duration::from_secs(secs)));
    Ok(s)
}

/// for the wizard: a token for this Home Assistant, before the setup is complete
pub fn access_at(url: &str) -> Result<String, String> {
    exchange(url).map(|x| x.0)
}

fn exchange(url: &str) -> Result<(String, u64), String> {
    let r = refresh_token()?;
    let text = agent()
        .post(&format!("{url}/auth/token"))
        .send_form(&[("grant_type", "refresh_token"), ("client_id", CLIENT), ("refresh_token", &r)])
        .map_err(|e| brief(&e))?
        .into_string()
        .map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&text).map_err(|_| "HA: Antwort nicht lesbar".to_string())?;
    let s = v["access_token"].as_str().ok_or("HA: kein Zugang")?.to_string();
    let secs = v["expires_in"].as_u64().unwrap_or(1800).saturating_sub(60);
    Ok((s, secs))
}

fn brief(e: &ureq::Error) -> String {
    match e {
        ureq::Error::Status(c, _) => format!("HA antwortet {c}"),
        ureq::Error::Transport(t) => format!("HA nicht erreichbar ({})", t.kind()),
    }
}

fn service(domain: &str, name: &str, data: Value) -> Result<(), String> {
    for again in [true, false] {
        let a = access()?;
        match agent()
            .post(&format!("{}/api/services/{domain}/{name}", ha()))
            .set("Authorization", &format!("Bearer {a}"))
            .set("Content-Type", "application/json")
            .send_string(&data.to_string())
        {
            Ok(r) => {
                let _ = r.into_string(); // read to the end: the connection is reused for the next press
                return Ok(());
            }
            Err(ureq::Error::Status(401, _)) if again => *TOKEN.lock().unwrap() = None,
            Err(e) => return Err(brief(&e)),
        }
    }
    Err("HA antwortet 401".into())
}

/// (state, source) of the TV straight from HA
pub fn state() -> Result<(String, String), String> {
    let a = access()?;
    let s = agent()
        .get(&format!("{}/api/states/{}", ha(), tv()))
        .set("Authorization", &format!("Bearer {a}"))
        .call()
        .map_err(|e| brief(&e))?
        .into_string()
        .map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&s).map_err(|e| e.to_string())?;
    Ok((v["state"].as_str().unwrap_or("").into(), v["attributes"]["source"].as_str().unwrap_or("").into()))
}

/// HA's media_player state while the TV is on: "on", but "playing" / "paused" / "idle" / "buffering" as soon as an app
/// plays a video (2026-11-30: only "on" counted, so the controller went back to the hidden home screen in every episode)
/// TV/soundbar volume for the overlay (2026-12-04): (level 0-100, muted); level -1 = unknown (TV off or HA silent)
pub fn volume() -> Result<(i32, bool), String> {
    if !crate::setup::get().ha.enabled {
        return crate::sysvol::get();
    }
    let a = access()?;
    let s = agent()
        .get(&format!("{}/api/states/{}", ha(), tv()))
        .set("Authorization", &format!("Bearer {a}"))
        .call()
        .map_err(|e| brief(&e))?
        .into_string()
        .map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&s).map_err(|e| e.to_string())?;
    let at = &v["attributes"];
    let level = at["volume_level"].as_f64().map_or(-1, |l| (l * 100.0).round() as i32);
    Ok((level, at["is_volume_muted"].as_bool().unwrap_or(false)))
}

/// one volume step up or down (same HA calls as the Now Playing view and MPV's up/down)
pub fn volume_step(up: bool) -> Result<(), String> {
    if !crate::setup::get().ha.enabled {
        return crate::sysvol::step(up);
    }
    service("media_player", if up { "volume_up" } else { "volume_down" }, json!({ "entity_id": tv() }))
}

pub fn mute(on: bool) -> Result<(), String> {
    if !crate::setup::get().ha.enabled {
        return crate::sysvol::mute(on);
    }
    service("media_player", "volume_mute", json!({ "entity_id": tv(), "is_volume_muted": on }))
}

pub fn is_on(state: &str) -> bool {
    !matches!(state, "" | "off" | "standby" | "unavailable" | "unknown" | "None")
}

pub fn select(source: &str) -> Result<(), String> {
    service("media_player", "select_source", json!({ "entity_id": tv(), "source": source }))
}

/// Open a TV app; a TV that is off is turned on first. Blocks (own thread).
pub fn open(source: &str) -> Result<(), String> {
    if !is_on(&state()?.0) {
        service("media_player", "turn_on", json!({ "entity_id": tv() }))?;
        let t = Instant::now();
        while state().map_or(true, |s| !is_on(&s.0)) {
            if t.elapsed() > Duration::from_secs(40) {
                return Err("Fernseher geht nicht an".into());
            }
            std::thread::sleep(Duration::from_secs(1));
        }
        std::thread::sleep(Duration::from_secs(4));
    }
    select(source)
}

// ---------- remote buttons: one worker, in order, never a long backlog ----------

static TX: OnceLock<Mutex<Sender<&'static str>>> = OnceLock::new();
static QUEUED: AtomicUsize = AtomicUsize::new(0);

pub fn button(b: &'static str) {
    let tx = TX.get_or_init(|| {
        let (tx, rx) = channel::<&'static str>();
        std::thread::spawn(move || {
            let mut last_err: Option<Instant> = None;
            for b in rx {
                if let Err(e) = service("webostv", "button", json!({ "entity_id": tv(), "button": b })) {
                    if last_err.map_or(true, |t| t.elapsed() > Duration::from_secs(5)) {
                        crate::log(&format!("tv remote: {b}: {e}"));
                        last_err = Some(Instant::now());
                    }
                }
                QUEUED.fetch_sub(1, SeqCst);
            }
        });
        Mutex::new(tx)
    });
    // a slow TV must not keep moving after the D-pad is released: drop presses beyond a short queue
    if QUEUED.load(SeqCst) >= 4 {
        return;
    }
    QUEUED.fetch_add(1, SeqCst);
    let _ = tx.lock().unwrap().send(b);
}

/// controller button -> LG remote button (X = play/pause and the Xbox button are handled in main.rs)
pub fn map(b: &str) -> Option<&'static str> {
    Some(match b {
        "up" => "UP",
        "down" => "DOWN",
        "left" => "LEFT",
        "right" => "RIGHT",
        "a" => "ENTER",
        "b" => "BACK",
        "y" => "MUTE",
        "lb" => "REWIND",
        "rb" => "FASTFORWARD",
        "lt" => "VOLUMEDOWN",
        "rt" => "VOLUMEUP",
        "menu" => "MENU",
        _ => return None,
    })
}

// ---------- when does the controller belong to the TV? ----------

pub struct Session {
    pub source: String,
    opened: Instant,
    /// the TV reported the app (before that the status may still say HDMI 4)
    confirmed: bool,
    last_press: Instant,
    /// TV shows its own home screen since (app left with B), and whether a controller press led there
    home_since: Option<(Instant, bool)>,
    pub paused: bool,
}

#[derive(Default)]
pub struct Remote {
    pub session: Option<Session>,
    /// after the Xbox button: ignore a status that still says "Netflix"
    hold_off: Option<Instant>,
}

#[derive(Debug, PartialEq)]
pub enum Ev {
    Nothing,
    Started,
    Ended,
    /// the app never showed up
    Failed,
    /// app left with the controller: back to Couch OS
    GoHome,
}

const CONFIRM: Duration = Duration::from_secs(60);
const HOLD_OFF: Duration = Duration::from_secs(15);

impl Remote {
    pub const fn new() -> Remote {
        Remote { session: None, hold_off: None }
    }
    pub fn start(&mut self, source: &str, now: Instant, confirmed: bool) {
        self.hold_off = None;
        self.session = Some(Session { source: source.into(), opened: now, confirmed, last_press: now, home_since: None, paused: false });
    }
    pub fn stop(&mut self, now: Instant) {
        self.session = None;
        self.hold_off = Some(now);
    }
    pub fn pressed(&mut self, now: Instant) {
        if let Some(s) = self.session.as_mut() {
            s.last_press = now;
        }
    }
    /// `tv` = (state, source), None = unknown (HA or service not answering: nothing changes);
    /// `apps` = sources of the tv_app tiles; a session starts only on those, but then stays with the TV (other TV
    /// apps, its home screen) until it shows an HDMI input or goes off, so no press acts on the hidden launcher.
    pub fn step(&mut self, now: Instant, tv: Option<(&str, &str)>, apps: &[String], stream: bool) -> Ev {
        if stream {
            return if self.session.take().is_some() { Ev::Ended } else { Ev::Nothing };
        }
        let Some((state, source)) = tv else {
            return Ev::Nothing;
        };
        let on_app = is_on(state) && apps.iter().any(|a| a == source);
        let Some(s) = self.session.as_mut() else {
            if self.hold_off.map_or(false, |t| now - t < HOLD_OFF) || !on_app {
                return Ev::Nothing;
            }
            self.start(source, now, true);
            return Ev::Started;
        };
        if !s.confirmed {
            // HA can report the app late (3 min seen 2026-11-30): after a tile press the controller stays with the TV
            // until the app is seen; the Xbox button always ends it. A failed service call ends it in launch().
            if is_on(state) && source == s.source {
                s.confirmed = true;
            } else if !is_on(state) && now - s.opened > CONFIRM {
                self.stop(now);
                return Ev::Failed;
            }
            return Ev::Nothing;
        }
        if !is_on(state) || source.starts_with("HDMI") {
            self.session = None;
            return Ev::Ended;
        }
        if matches!(source, "" | "None" | "Home" | "Home Hub" | "Apps") {
            let recent = now - s.last_press < Duration::from_secs(10);
            let (since, by_pad) = *s.home_since.get_or_insert((now, recent));
            if by_pad && now - since > Duration::from_secs(5) {
                self.stop(now);
                return Ev::GoHome;
            }
        } else {
            s.home_since = None;
            s.source = source.into();
        }
        Ev::Nothing
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn s(n: u64) -> Duration {
        Duration::from_secs(n)
    }
    fn apps() -> Vec<String> {
        vec!["Netflix".into(), "Prime Video".into()]
    }
    #[test]
    fn tile_opens_and_xbox_returns() {
        let (t, a, mut r) = (Instant::now(), apps(), Remote::new());
        r.start("Netflix", t, false);
        // stale status still says HDMI 4: keep the session
        assert_eq!(r.step(t + s(3), Some(("on", "HDMI 4")), &a, false), Ev::Nothing);
        assert!(r.session.is_some());
        r.step(t + s(6), Some(("on", "Netflix")), &a, false);
        r.stop(t + s(60));
        // stale "Netflix" right after the Xbox button must not take the controller back
        assert_eq!(r.step(t + s(64), Some(("on", "Netflix")), &a, false), Ev::Nothing);
        assert!(r.session.is_none());
        // reopened at once: no throttle
        r.start("Netflix", t + s(65), false);
        assert_eq!(r.step(t + s(68), Some(("on", "Netflix")), &a, false), Ev::Nothing);
        assert!(r.session.is_some());
    }
    #[test]
    fn voice_start_unknown_status_and_end() {
        let (t, a, mut r) = (Instant::now(), apps(), Remote::new());
        assert_eq!(r.step(t, Some(("off", "None")), &a, false), Ev::Nothing);
        assert_eq!(r.step(t, Some(("on", "Sony Sound Bar")), &a, false), Ev::Nothing);
        assert_eq!(r.step(t, Some(("on", "Prime Video")), &a, false), Ev::Started);
        assert_eq!(r.step(t + s(5), None, &a, false), Ev::Nothing);
        assert!(r.session.is_some());
        assert_eq!(r.step(t + s(9), Some(("on", "HDMI 4")), &a, false), Ev::Ended);
        assert!(r.session.is_none());
    }
    #[test]
    fn app_left_with_b_goes_home_but_not_with_the_lg_remote() {
        let (t, a) = (Instant::now(), apps());
        let mut r = Remote::new();
        r.start("Netflix", t, true);
        r.pressed(t + s(100));
        assert_eq!(r.step(t + s(102), Some(("on", "Home")), &a, false), Ev::Nothing);
        assert_eq!(r.step(t + s(108), Some(("on", "Home")), &a, false), Ev::GoHome);
        let mut r = Remote::new();
        r.start("Netflix", t, true);
        assert_eq!(r.step(t + s(102), Some(("on", "Home")), &a, false), Ev::Nothing);
        assert_eq!(r.step(t + s(120), Some(("on", "Home")), &a, false), Ev::Nothing);
        assert!(r.session.is_some()); // controller still drives the TV
    }
    #[test]
    fn episode_playing_keeps_the_controller() {
        let (t, a, mut r) = (Instant::now(), apps(), Remote::new());
        r.start("Netflix", t, false);
        for (i, st) in ["on", "idle", "playing", "paused", "playing", "buffering"].iter().enumerate() {
            assert_eq!(r.step(t + s(5 + i as u64), Some((st, "Netflix")), &a, false), Ev::Nothing);
            assert!(r.session.is_some(), "{st}");
        }
        assert_eq!(r.step(t + s(90), Some(("unavailable", "")), &a, false), Ev::Ended);
    }
    #[test]
    fn failure_and_stream() {
        let (t, a, mut r) = (Instant::now(), apps(), Remote::new());
        r.start("Netflix", t, false);
        assert_eq!(r.step(t + s(61), Some(("on", "HDMI 4")), &a, false), Ev::Nothing); // late report: stays
        assert_eq!(r.step(t + s(62), Some(("off", "None")), &a, false), Ev::Failed);
        r.start("Netflix", t, true);
        assert_eq!(r.step(t + s(1), Some(("on", "Netflix")), &a, true), Ev::Ended);
        assert!(r.session.is_none());
    }
}
