// Couch OS launcher (Phase 2 MVP)
// - full-screen tile grid from tiles.json (ha_script / web_app / local_app)
// - Xbox controller read natively (XInput), keyboard in the page
// - focus returns to the launcher when a launched app or a Moonlight stream ends
// - status dots via the Now Playing service (which already holds the Home Assistant sign-in)
// - token-protected local API on :8765 (POST /v1/launch, POST /v1/home, GET /v1/status)
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;
mod bt;
mod config;
mod display;
mod dl;
mod fx;
mod hid;
mod hub;
mod signin;
mod inapp;
mod keys;
mod media;
mod pad;
mod setup;
mod sysvol;
mod tv;
mod update;
mod walls;
mod win;
mod wizard;

use config::{Config, Fallback, Tile, Watch};
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs, UdpSocket};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU64, Ordering::SeqCst};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use tauri::{AppHandle, Emitter, Manager};

const API_PORT: u16 = 8765;

pub struct Active {
    id: String,
    kind: String,
    watch: Watch,
    close_on_b: bool,
    pad_keys: bool,
    seen: bool,
    focused: bool,
    since: Instant,
    timeout: Duration,
}

pub struct Shared {
    cfg: Mutex<Config>,
    cfg_err: Mutex<Option<String>>,
    cfg_mtime: Mutex<Option<SystemTime>>,
    active: Mutex<Option<Active>>,
    status: Mutex<Value>,
    last_input: Mutex<Instant>,
    /// connected controllers (pad::list)
    pads: Mutex<Value>,
    last_home: Mutex<Instant>,
    stream: AtomicBool,
    hwnd: AtomicIsize,
    /// process ids of the active app, refreshed by the watcher every 250 ms. The controller-to-keys check reads this
    /// instead of taking its own process snapshot (2026-11-17: that snapshot read the command line of every process
    /// and delayed the first button press in Seanime after each pause by tens of milliseconds)
    active_pids: Mutex<Vec<u32>>,
    /// MPV (the anime player) process ids and its control pipe, refreshed by the watcher: D-pad up/down while MPV is
    /// in front changes the TV/soundbar volume and the new level is shown in MPV (2026-11-17)
    player_pids: Mutex<Vec<u32>>,
    player_pipe: Mutex<String>,
}

/// this PC as a Spotify Connect device (HA's "source")
fn device() -> &'static str {
    static D: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    D.get_or_init(|| setup::get().device())
}
fn scenes() -> &'static setup::Scenes {
    &setup::get().ha.scenes
}

// ---------- helpers ----------

pub fn data_dir() -> PathBuf {
    let base = std::env::var("LOCALAPPDATA").unwrap_or_else(|_| ".".into());
    let d = PathBuf::from(base).join("CouchOS");
    let _ = std::fs::create_dir_all(&d);
    d
}

pub fn log(msg: &str) {
    let line = format!("{} {msg}\n", now_str());
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(data_dir().join("launcher.log")) {
        let _ = f.write_all(line.as_bytes());
    }
}

fn now_str() -> String {
    // local time via PowerShell would be slow; use seconds since epoch plus a readable UTC stamp
    let s = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default().as_secs();
    let (d, rem) = (s / 86400, s % 86400);
    // civil-from-days (Howard Hinnant)
    let z = d as i64 + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + if month <= 2 { 1 } else { 0 };
    format!("{year:04}-{month:02}-{day:02} {:02}:{:02}:{:02}Z", rem / 3600, rem / 60 % 60, rem % 60)
}

struct Proc {
    pid: u32,
    name: String,
    cmd: String,
}

fn snapshot(sys: &mut System) -> Vec<Proc> {
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_cmd(UpdateKind::OnlyIfNotSet),
    );
    sys.processes()
        .iter()
        .map(|(pid, p)| Proc {
            pid: pid.as_u32(),
            name: p.name().to_string_lossy().to_lowercase(),
            cmd: p.cmd().iter().map(|a| a.to_string_lossy().to_lowercase()).collect::<Vec<_>>().join(" "),
        })
        .collect()
}

fn matching(procs: &[Proc], w: &Watch) -> Vec<u32> {
    let name = w.process.to_lowercase();
    let cmd = w.cmdline.to_lowercase();
    procs
        .iter()
        .filter(|p| p.name == name && (cmd.is_empty() || p.cmd.contains(&cmd)))
        .map(|p| p.pid)
        .collect()
}

fn stream_running(procs: &[Proc]) -> bool {
    procs.iter().any(|p| p.name == "moonlight.exe" && p.cmd.contains(" stream "))
}

fn edge_path() -> String {
    for p in [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ] {
        if std::path::Path::new(p).exists() {
            return p.into();
        }
    }
    "msedge.exe".into()
}

/// `near`: an address in the same network ("192.168.1.20" or "192.168.1.20:47989"), for its /24 broadcast
fn send_wol(mac: &str, near: &str) {
    let bytes: Vec<u8> = mac.split([':', '-']).filter_map(|h| u8::from_str_radix(h, 16).ok()).collect();
    if bytes.len() != 6 {
        log(&format!("wol: bad MAC {mac}"));
        return;
    }
    let mut pkt = vec![0xFFu8; 6];
    for _ in 0..16 {
        pkt.extend_from_slice(&bytes);
    }
    if let Ok(s) = UdpSocket::bind("0.0.0.0:0") {
        let _ = s.set_broadcast(true);
        for _ in 0..3 {
            let _ = s.send_to(&pkt, "255.255.255.255:9");
            if let Some((net, _)) = near.split(':').next().unwrap_or("").rsplit_once('.').filter(|(n, _)| n.split('.').count() == 3) {
                let _ = s.send_to(&pkt, format!("{net}.255:9"));
            }
        }
        log(&format!("wol: sent to {mac}"));
    }
}

pub fn port_up(addr: &str) -> bool {
    match addr.to_socket_addrs().ok().and_then(|mut a| a.next()) {
        Some(a) => TcpStream::connect_timeout(&a, Duration::from_millis(500)).is_ok(),
        None => false,
    }
}

fn run_fallback(f: Fallback) {
    thread::spawn(move || {
        if !f.wol.is_empty() {
            send_wol(&f.wol, &f.wait_port);
        }
        if !f.wait_port.is_empty() {
            let until = Instant::now() + Duration::from_secs(120);
            while !port_up(&f.wait_port) {
                if Instant::now() > until {
                    log(&format!("fallback: {} did not answer in 120 s", f.wait_port));
                    return;
                }
                thread::sleep(Duration::from_secs(1));
            }
        }
        let mut sys = System::new();
        if f.args.iter().any(|a| a == "stream") && stream_running(&snapshot(&mut sys)) {
            log("fallback: stream already running, not starting a second one");
            return;
        }
        match Command::new(&f.path).args(&f.args).spawn() {
            Ok(_) => log(&format!("fallback: started {}", f.path)),
            Err(e) => log(&format!("fallback: start failed: {e}")),
        }
    });
}

/// may this scene run? `last` = the last "TV off" not followed by another scene
fn off_once(last: &mut Option<Instant>, off: bool, now: Instant) -> bool {
    if off && last.map_or(false, |t| now.saturating_duration_since(t) < Duration::from_secs(15)) {
        return false;
    }
    *last = off.then_some(now);
    true
}

#[cfg(test)]
#[test]
fn tv_off_is_sent_once() {
    let (mut l, t) = (None, Instant::now());
    let s = |n| t + Duration::from_secs(n);
    assert!(off_once(&mut l, true, s(0)));
    assert!(!off_once(&mut l, true, s(4))); // screen off, then controller off
    assert!(off_once(&mut l, true, s(16)));
    assert!(off_once(&mut l, false, s(18))); // Xbox button: on again
    assert!(off_once(&mut l, true, s(20))); // and off on purpose
}

/// when Couch OS last sent "TV off"; None once another scene ran after it
static LAST_OFF: Mutex<Option<Instant>> = Mutex::new(None);
fn ha_run(np: &str, script: &str) -> Result<(), String> {
    // "TV off" sent twice within seconds switches an LG back on, into its own black screen saver (2026-12-19 14:46:
    // screen off and controller off, 4 s apart): the second one is dropped, unless a scene switched it on in between
    if !setup::get().ha.enabled {
        return Err("Home Assistant ist nicht eingerichtet".into());
    }
    let off = script == scenes().off;
    {
        if !off_once(&mut LAST_OFF.lock().unwrap(), off, Instant::now()) {
            log("TV off: already sent a moment ago, not again");
            return Ok(());
        }
    }
    let url = format!("{np}/ha/run?script={script}");
    let r = match ureq::get(&url).timeout(Duration::from_secs(8)).call() {
        Ok(_) => Ok(()),
        Err(ureq::Error::Status(c, _)) => Err(format!("HA antwortet {c}")),
        Err(e) => Err(format!("Dienst nicht erreichbar: {e}")),
    };
    if off && r.is_err() {
        *LAST_OFF.lock().unwrap() = None;   // not delivered: the next one may try
    }
    r
}

fn kill_pids(pids: Vec<u32>) {
    let mut sys = System::new();
    sys.refresh_processes(ProcessesToUpdate::All, true);
    for pid in pids {
        if let Some(p) = sys.process(Pid::from_u32(pid)) {
            p.kill();
        }
    }
}

/// Close the windows of the active app (polite WM_CLOSE first, then kill what is left).
fn close_app(watch: &Watch) {
    let mut sys = System::new();
    let pids = matching(&snapshot(&mut sys), watch);
    for w in win::windows_of(&pids) {
        win::close_window(w);
    }
    let watch = watch.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(2500));
        let mut sys = System::new();
        let left = matching(&snapshot(&mut sys), &watch);
        if !left.is_empty() {
            kill_pids(left);
        }
    });
}

// ---------- launcher page asleep while an app is in front (2026-12-04) ----------
// The home screen's web view kept drawing behind full-screen apps: its GPU process used ~47 % of the Radeon 760M's 3D
// engine while Netflix played (Netflix itself ~3 % + 6 % decode), and the film hitched here and there. WebView2's own
// switch (controller IsVisible = false) stops all drawing, animation frames and CSS animations of the page; it is set
// once an app or stream has been in front for 2 s and cleared before every way back (home, raise, overlay, Spotify
// hand-back, and the watcher whenever the launcher window is in front).
static MAIN_RENDER: AtomicBool = AtomicBool::new(true);

fn main_render(app: &AppHandle, on: bool) {
    if MAIN_RENDER.swap(on, SeqCst) == on {
        return;
    }
    let Some(w) = app.get_webview_window("main") else { return };
    let r = w.with_webview(move |pw| unsafe {
        if let Err(e) = pw.controller().SetIsVisible(on) {
            log(&format!("launcher page {}: {e}", if on { "wake" } else { "sleep" }));
        }
    });
    if r.is_err() {
        MAIN_RENDER.store(!on, SeqCst);
    }
    log(if on { "launcher page awake" } else { "launcher page asleep (app in front)" });
}

// ---------- core actions ----------

fn home(app: &AppHandle, sh: &Shared, why: &str) {
    main_render(app, true);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
    }
    win::force_foreground(sh.hwnd.load(SeqCst));
    // give the web view keyboard focus too (otherwise the first key after startup is lost)
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_focus();
    }
    win::park_cursor();
    *sh.last_home.lock().unwrap() = Instant::now();
    let _ = app.emit("home", why);
    log(&format!("home ({why})"));
}

/// `url`: web apps only, open this address instead of the tile's (Anime shelf: the show's page in Seanime)
fn launch(_app: &AppHandle, sh: &Shared, id: &str, from_api: bool, url: Option<&str>) -> Result<String, String> {
    MUSIC_GEN.fetch_add(1, SeqCst); // another launch (e.g. Gaming pauses Spotify): no Musik-tile safety net after it
    let (tile, np): (Tile, String) = {
        let c = sh.cfg.lock().unwrap();
        (c.tile(id).cloned().ok_or_else(|| format!("Unbekannte Kachel '{id}'"))?, c.nowplaying.clone())
    };
    log(&format!("launch {id} ({}){}", tile.kind, if from_api { " via API" } else { "" }));
    // Anime tile (2026-11-26): the launcher's own anime hub instead of the Seanime window. Seanime keeps running as
    // the server (prep script when it is down or loose files wait, else just the AniList sync); its web app opens
    // only from the hub's "Seanime" tab (url set). Via the API / Alexa (Szene Anime) the launcher comes to the front
    // and the UI opens the hub; a press on the tile opens it in the UI directly.
    if tile.view == "anime" && url.is_none() {
        use std::os::windows::process::CommandExt;
        let ready = !tile.ready_port.is_empty() && port_up(&tile.ready_port) && (tile.prep_dir.is_empty() || !has_loose_videos(&tile.prep_dir));
        let job = if ready {
            tile.background.as_ref().map(|b| (b.path.clone(), b.args.clone()))
        } else if !tile.path.is_empty() {
            Some((tile.path.clone(), tile.args.clone()))
        } else {
            None
        };
        if let Some((p, a)) = job {
            let _ = Command::new(&p).args(&a).creation_flags(0x0800_0000).spawn();
        }
        if from_api {
            home(_app, sh, "anime hub");
            let _ = _app.emit("anime-hub", "");
        }
        return Ok("hub".into());
    }
    let mut watch = tile.watch.clone();
    let mut msg = String::new();
    // web apps are recognised by their own Edge profile folder; known before the check below, so a second
    // launch (tile pressed again, API, Alexa) focuses the open window instead of opening another one
    // (2026-11-16: two Seanime windows after a tile press plus an API launch 6 s apart)
    if tile.kind == "web_app" && watch.is_none() {
        let dir = data_dir().join("web").join(&tile.id);
        watch = Some(Watch { process: "msedge.exe".into(), cmdline: dir.to_string_lossy().to_string() });
    }

    // already open? bring it to the front instead of starting a second copy
    if tile.kind != "ha_script" {
        if let Some(w) = &watch {
            let mut sys = System::new();
            let pids = matching(&snapshot(&mut sys), w);
            if let Some(h) = win::windows_of(&pids).first() {
                win::force_foreground(*h);
                set_active(sh, &tile, w.clone(), true);
                return Ok("läuft schon".into());
            }
        }
    }

    match tile.kind.as_str() {
        // web app inside Couch OS: the launcher's own window, controller sent into the page (inapp.rs)
        "inapp" => {
            if sh.stream.load(SeqCst) {
                return Err("Erst den Stream beenden".into());
            }
            if media::now().playing {
                let _ = media::cmd("pause");
            }
            inapp::open(_app, &tile.id, &tile.url, tile.browser == "edge", |app, e| {
                log(&format!("inapp: {e}"));
                let _ = app.emit("tvfail", e);
            })?;
            // no process of its own: the watcher asks inapp::alive instead (this name matches no process)
            watch = Some(Watch { process: "__inapp__".into(), cmdline: String::new() });
            win::park_cursor();
        }
        // the TV's own app (Prime Video): best picture; the controller becomes the TV remote (tv.rs)
        "tv_app" => {
            if sh.stream.load(SeqCst) {
                return Err("Erst den Stream beenden".into());
            }
            if media::now().playing {
                let _ = media::cmd("pause");
            }
            remote().start(&tile.source, Instant::now(), false);
            keys::REMOTE.store(true, SeqCst);
            let (app, src, id) = (_app.clone(), tile.source.clone(), tile.id.clone());
            thread::spawn(move || {
                let t = Instant::now();
                let r = tv::open(&src);
                log(&format!("launch {id}: TV app '{src}': {r:?} in {} ms", t.elapsed().as_millis()));
                if let Err(e) = r {
                    remote().stop(Instant::now());
                    keys::REMOTE.store(false, SeqCst);
                    let _ = app.emit("tvfail", e);
                }
            });
        }
        "ha_script" => {
            if from_api {
                let f = tile.fallback.clone().ok_or("Kachel hat keine lokale Aktion")?;
                run_fallback(f);
                msg = "lokal gestartet".into();
            } else if fast_launch(sh, &tile, &np) {
                // done locally (Tile.fast), no scene
            } else if !setup::get().ha.enabled {
                let f = tile.fallback.clone().ok_or("Kachel hat keine lokale Aktion")?;
                if media::now().playing && tile.view != "nowplaying" {
                    let _ = media::cmd("pause");
                }
                run_fallback(f);
            } else {
                match ha_run(&np, &tile.script) {
                    Ok(()) => {
                        if !tile.then_url.is_empty() {
                            let _ = ureq::get(&tile.then_url).timeout(Duration::from_secs(3)).call();
                        }
                    }
                    Err(e) => {
                        log(&format!("launch {id}: {e}"));
                        match tile.fallback.clone() {
                            Some(f) => {
                                run_fallback(f);
                                msg = "Home Assistant nicht erreichbar – starte direkt".into();
                            }
                            None => return Err(format!("Home Assistant nicht erreichbar ({e})")),
                        }
                    }
                }
            }
        }
        "web_app" => {
            // optional preparation step (e.g. Anime: sort new episodes, make sure the Seanime server runs);
            // runs hidden, the app window opens when it is done (at most 20 s)
            // skipped when the server already answers and nothing is waiting to be sorted (saves ~1.8 s per open)
            use std::os::windows::process::CommandExt;
            let ready = !tile.ready_port.is_empty() && port_up(&tile.ready_port) && (tile.prep_dir.is_empty() || !has_loose_videos(&tile.prep_dir));
            if ready {
                if let Some(b) = &tile.background {
                    let _ = Command::new(&b.path).args(&b.args).creation_flags(0x0800_0000).spawn();
                }
            } else if !tile.path.is_empty() {
                if let Ok(mut c) = Command::new(&tile.path).args(&tile.args).creation_flags(0x0800_0000).spawn() {
                    let t0 = Instant::now();
                    while t0.elapsed() < Duration::from_secs(20) {
                        if let Ok(Some(_)) = c.try_wait() {
                            break;
                        }
                        thread::sleep(Duration::from_millis(150));
                    }
                }
            }
            let dir = data_dir().join("web").join(&tile.id);
            let dir_s = dir.to_string_lossy().to_string();
            let mut eargs = vec![
                format!("--app={}", url.unwrap_or(&tile.url)),
                "--start-fullscreen".into(),
                format!("--user-data-dir={dir_s}"),
                "--no-first-run".into(),
                "--no-default-browser-check".into(),
                "--hide-crash-restore-bubble".into(),
                "--disable-features=Translate,msTranslate".into(),
                // Edge signs every new profile in to the Windows Microsoft account by itself and then syncs the
                // user's extensions and settings into it (found 2026-11-16: Honey, uBlock, 7TV ... in the Anime
                // profile, welcome tabs on the TV, Couch OS navigation extension disabled). Sync off for these
                // app windows only; the sign-in alone changes nothing.
                "--disable-sync".into(),
            ];
            if tile.pad_keys {
                // Couch OS TV navigation (webnav\ next to the exe): arrow keys move a large focus frame to the
                // nearest link/button/card in that direction, Enter clicks it
                if let Some(d) = std::env::current_exe().ok().and_then(|e| e.parent().map(|p| p.join("webnav"))) {
                    if d.join("manifest.json").exists() {
                        eargs.push(format!("--load-extension={}", d.to_string_lossy()));
                    }
                }
            }
            Command::new(edge_path())
                .args(eargs)
                .spawn()
                .map_err(|e| format!("Edge startet nicht: {e}"))?;
            watch.get_or_insert(Watch { process: "msedge.exe".into(), cmdline: dir_s });
            win::park_cursor();
        }
        "local_app" => {
            Command::new(&tile.path).args(&tile.args).spawn().map_err(|e| format!("Start fehlgeschlagen: {e}"))?;
            let exe = PathBuf::from(&tile.path).file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
            watch.get_or_insert(Watch { process: exe, cmdline: String::new() });
            win::park_cursor();
        }
        k => return Err(format!("Unbekannter Typ {k}")),
    }
    if let Some(w) = watch {
        set_active(sh, &tile, w, false);
    }
    Ok(msg)
}

fn set_active(sh: &Shared, tile: &Tile, watch: Watch, seen: bool) {
    let timeout = Duration::from_secs(if tile.timeout > 0 { tile.timeout } else { 60 });
    *sh.active.lock().unwrap() = Some(Active {
        id: tile.id.clone(),
        kind: tile.kind.clone(),
        watch,
        close_on_b: tile.close_on_b,
        pad_keys: tile.pad_keys,
        seen,
        focused: seen,
        since: Instant::now(),
        timeout,
    });
}

fn reload(app: &AppHandle, sh: &Shared) {
    *sh.cfg_mtime.lock().unwrap() = config::mtime();
    match config::load() {
        Ok(c) => {
            *sh.cfg.lock().unwrap() = c;
            *sh.cfg_err.lock().unwrap() = None;
            log("tiles.json loaded");
        }
        Err(e) => {
            log(&format!("tiles.json error: {e}"));
            *sh.cfg_err.lock().unwrap() = Some(e);
        }
    }
    let _ = app.emit("config", ());
}

fn config_json(sh: &Shared) -> Value {
    let c = sh.cfg.lock().unwrap();
    let tiles: Vec<&Tile> = c.tiles.iter().filter(|t| t.visible).collect();
    json!({ "greeting": c.greeting, "tiles": tiles, "all": c.tiles, "presets": c.presets, "error": *sh.cfg_err.lock().unwrap() })
}

// ---------- tiles.json edits from the couch ----------
// Every couch edit reads the file as raw JSON, changes only what it must (all other fields stay as
// they are), keeps tiles.json.bak (first save) plus tiles.json.prev (state before the last save),
// writes a temp file and renames it into place, then reloads.

fn read_tiles_file() -> Result<(String, Value), String> {
    let text = std::fs::read_to_string(config::path()).map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|e| e.to_string())?;
    Ok((text, v))
}

fn write_tiles_file(app: &AppHandle, old: &str, v: &Value, what: &str) -> Result<(), String> {
    let p = config::path();
    let out = serde_json::to_string_pretty(v).map_err(|e| e.to_string())?;
    // never write something the launcher itself could not load again
    let test: Config = serde_json::from_str(&out).map_err(|e| format!("ungültig: {e}"))?;
    if test.tiles.is_empty() {
        return Err("Keine Kacheln mehr – nicht gespeichert".into());
    }
    let bak = p.with_extension("json.bak");
    if !bak.exists() {
        let _ = std::fs::write(&bak, old);
    }
    let _ = std::fs::write(p.with_extension("json.prev"), old);
    let tmp = p.with_extension("json.tmp");
    std::fs::write(&tmp, &out).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &p).map_err(|e| e.to_string())?;
    log(&format!("tiles.json saved from the couch: {what}"));
    reload(app, &shared(app));
    Ok(())
}

fn str_of(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").trim().to_string()
}

/// "C:\a b\x.exe" -fullscreen "two words" -> ["-fullscreen", "two words"] (quotes group, like Windows)
fn split_args(s: &str) -> Vec<String> {
    let (mut out, mut cur, mut q, mut any) = (vec![], String::new(), false, false);
    for ch in s.chars() {
        match ch {
            '"' => { q = !q; any = true; }
            c if c.is_whitespace() && !q => {
                if any || !cur.is_empty() { out.push(std::mem::take(&mut cur)); }
                any = false;
            }
            c => cur.push(c),
        }
    }
    if any || !cur.is_empty() { out.push(cur); }
    out
}

fn slug(name: &str) -> String {
    let mut s: String = name
        .to_lowercase()
        .replace('ä', "ae").replace('ö', "oe").replace('ü', "ue").replace('ß', "ss")
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    s = s.split('_').filter(|x| !x.is_empty()).collect::<Vec<_>>().join("_");
    s.truncate(24);
    if s.is_empty() { "kachel".into() } else { s }
}

/// Couch editor: rename a tile / change glyph, Alexa phrase and line; for tiles added from the couch
/// also the web address or program. New tiles ("id" empty) are web_app or local_app only, never a scene.
#[tauri::command]
fn save_tile(app: AppHandle, tile: Value) -> Result<String, String> {
    let name = str_of(&tile, "name");
    if name.is_empty() || name.chars().count() > 24 {
        return Err("Name: 1 bis 24 Zeichen".into());
    }
    let (old, mut v) = read_tiles_file()?;
    let tiles = v.get_mut("tiles").and_then(|t| t.as_array_mut()).ok_or("tiles.json hat keine tiles")?;
    let id = str_of(&tile, "id");
    let is_new = id.is_empty();
    let idx = if is_new {
        let base = format!("eigen_{}", slug(&name));
        let mut nid = base.clone();
        let mut n = 2;
        while tiles.iter().any(|t| str_of(t, "id") == nid) {
            nid = format!("{base}_{n}");
            n += 1;
        }
        tiles.push(json!({ "id": nid, "custom": true }));
        tiles.len() - 1
    } else {
        tiles.iter().position(|t| str_of(t, "id") == id).ok_or("Kachel nicht gefunden")?
    };
    let t = tiles[idx].as_object_mut().ok_or("Kachel ist kein Objekt")?;
    let custom = t.get("custom").and_then(|x| x.as_bool()).unwrap_or(false);
    t.insert("name".into(), json!(name));
    for k in ["icon", "voice", "line"] {
        let s = str_of(&tile, k);
        if s.is_empty() { t.remove(k); } else { t.insert(k.into(), json!(s)); }
    }
    if custom {
        let kind = str_of(&tile, "type");
        match kind.as_str() {
            "web_app" => {
                let mut url = str_of(&tile, "url");
                if !url.contains("://") { url = format!("https://{url}"); }
                let host = url.split("://").nth(1).unwrap_or("").split('/').next().unwrap_or("");
                if !(url.starts_with("https://") || url.starts_with("http://")) || !host.contains('.') && host != "localhost" {
                    return Err("Adresse prüfen, z. B. https://www.ard.de".into());
                }
                t.insert("type".into(), json!("web_app"));
                t.insert("url".into(), json!(url));
                for k in ["path", "args"] { t.remove(k); }
                if !t.contains_key("live") { t.insert("live".into(), json!("Browser · Vollbild")); }
            }
            "local_app" => {
                let path = str_of(&tile, "path");
                if path.is_empty() || !std::path::Path::new(&path).exists() {
                    return Err("Programm nicht gefunden".into());
                }
                t.insert("type".into(), json!("local_app"));
                t.insert("path".into(), json!(path));
                t.insert("args".into(), json!(split_args(&str_of(&tile, "args"))));
                t.remove("url");
                if t.get("live").and_then(|x| x.as_str()) == Some("Browser · Vollbild") { t.remove("live"); }
            }
            _ => return Err("Art: Webadresse oder Programm".into()),
        }
        t.remove("watch");   // derived from the program / Edge profile again on launch
    }
    let nid = str_of(&Value::Object(t.clone()), "id");
    write_tiles_file(&app, &old, &v, &format!("{} {nid}", if is_new { "added" } else { "edited" }))?;
    Ok(if is_new { format!("„{name}“ hinzugefügt") } else { format!("„{name}“ gespeichert") })
}

/// Delete a tile that was added from the couch (built-in tiles can only be hidden).
#[tauri::command]
fn delete_tile(app: AppHandle, id: String) -> Result<String, String> {
    let (old, mut v) = read_tiles_file()?;
    let tiles = v.get_mut("tiles").and_then(|t| t.as_array_mut()).ok_or("tiles.json hat keine tiles")?;
    let i = tiles.iter().position(|t| str_of(t, "id") == id).ok_or("Kachel nicht gefunden")?;
    if !tiles[i].get("custom").and_then(|x| x.as_bool()).unwrap_or(false) {
        return Err("Nur eigene Kacheln lassen sich löschen – andere ausblenden".into());
    }
    let name = str_of(&tiles[i], "name");
    tiles.remove(i);
    write_tiles_file(&app, &old, &v, &format!("deleted {id}"))?;
    Ok(format!("„{name}“ gelöscht"))
}

/// Presets (Menu → Preset): stored in tiles.json under "presets" so they can also be edited by hand.
#[tauri::command]
fn save_presets(app: AppHandle, presets: Vec<Value>) -> Result<String, String> {
    if presets.iter().any(|p| str_of(p, "name").is_empty()) {
        return Err("Preset ohne Namen".into());
    }
    let (old, mut v) = read_tiles_file()?;
    v.as_object_mut().ok_or("tiles.json ist kein Objekt")?.insert("presets".into(), json!(presets));
    write_tiles_file(&app, &old, &v, "presets")?;
    Ok("Preset gespeichert".into())
}

/// Programs for "Neue Kachel → Programm": Start-menu shortcuts (all users + this user) resolved to their .exe.
#[tauri::command(async)]
fn list_programs() -> Result<Value, String> {
    use std::os::windows::process::CommandExt;
    let ps = r#"$ErrorActionPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$sh=New-Object -ComObject WScript.Shell
$dirs="$env:ProgramData\Microsoft\Windows\Start Menu\Programs","$env:APPDATA\Microsoft\Windows\Start Menu\Programs"
$o=foreach($f in (Get-ChildItem $dirs -Recurse -Filter *.lnk)){ $l=$sh.CreateShortcut($f.FullName)
 if($l.TargetPath -like '*.exe' -and (Test-Path $l.TargetPath) -and $l.TargetPath -notlike "$env:windir\*" -and $f.BaseName -notmatch 'uninstall|deinstall|entfern|readme|help|hilfe|setup|update'){
  [pscustomobject]@{name=$f.BaseName;path=$l.TargetPath;args=$l.Arguments} } }
@($o | Sort-Object name -Unique) | ConvertTo-Json -Compress"#;
    let out = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", ps])
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW: no console flashing up on the TV
        .output()
        .map_err(|e| e.to_string())?;
    let s = String::from_utf8_lossy(&out.stdout);
    let s = s.trim().trim_start_matches('\u{feff}');
    if s.is_empty() {
        return Ok(json!([]));
    }
    let v: Value = serde_json::from_str(s).map_err(|e| format!("Programmliste: {e}"))?;
    Ok(if v.is_array() { v } else { json!([v]) })
}

// ---------- Now Playing view (data from the Now Playing service) ----------

#[tauri::command(async)]
fn np_state(app: AppHandle) -> Result<Value, String> {
    let sh = shared(&app);
    let np = sh.cfg.lock().unwrap().nowplaying.clone();
    let local = local_spotify(&sh, false);
    // HA's view (also wanted with the local session: its cover is 640 px, the session's only 300 px)
    let ha: Result<Value, String> = if !setup::get().ha.enabled { Err("kein HA".into()) } else { ureq::get(&format!("{np}/state"))
        .timeout(Duration::from_millis(if local.is_some() { 1500 } else { 4000 }))
        .call()
        .map_err(|e| e.to_string())
        .and_then(|r| r.into_string().map_err(|e| e.to_string()))
        .and_then(|s| serde_json::from_str(&s).map_err(|e| e.to_string())) };
    if !setup::get().ha.enabled && local.is_none() {
        return Ok(json!({ "authed": true, "device": device(), "state": null }));
    }
    let Some(l) = local else { return ha };
    // same track in HA -> its larger picture; otherwise the session's own (HA catches up within ~10 s)
    let ha_a = ha.as_ref().ok().and_then(|v| v.pointer("/state/attributes").cloned()).unwrap_or(Value::Null);
    let pic = ha_a["entity_picture"].as_str().filter(|p| !p.is_empty() && ha_a["media_title"].as_str() == Some(l.title.as_str()));
    let pic = pic.map(String::from).unwrap_or_else(|| l.key.clone());
    Ok(json!({ "authed": true, "device": device(), "skew": 0, "local": true, "state": {
        "state": if l.playing { "playing" } else { "paused" },
        "attributes": { "media_title": l.title, "media_artist": l.artist, "media_album_name": l.album, "source": device(),
            "media_position": l.pos_ms as f64 / 1000.0, "at_ms": l.at_ms, "media_duration": l.dur_ms as f64 / 1000.0,
            "entity_picture": pic } } }))
}

#[tauri::command(async)]
fn np_cover(app: AppHandle, key: String) -> Result<String, String> {
    use base64::Engine;
    if key.starts_with("local:") {
        return media::cover(&key).ok_or_else(|| "kein Cover".into());
    }
    let np = shared(&app).cfg.lock().unwrap().nowplaying.clone();
    let r = ureq::get(&format!("{np}/cover")).query("k", &key).timeout(Duration::from_secs(6)).call().map_err(|e| e.to_string())?;
    let mime = r.content_type().to_string();
    let mut bytes = vec![];
    r.into_reader().take(8 << 20).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

#[tauri::command(async)]
fn np_cmd(app: AppHandle, a: String) -> Result<(), String> {
    if !["playpause", "pause", "next", "prev", "volup", "voldown"].contains(&a.as_str()) {
        return Err("unbekannt".into());
    }
    // "Musik beenden" in the overlay (2026-12-04): a real pause, never a toggle; only for Spotify on this PC
    if a == "pause" {
        MUSIC_GEN.fetch_add(1, SeqCst);
        let sh = shared(&app);
        if local_spotify(&sh, false).map_or(false, |l| !l.playing) {
            return Ok(());
        }
        log("overlay: music stopped");
        return media::cmd("pause");
    }
    let sh = shared(&app);
    if a != "volup" && a != "voldown" {
        MUSIC_GEN.fetch_add(1, SeqCst); // the user handles playback: cancel a pending Musik-tile safety net
    }
    // play/pause and tracks straight to Spotify on this PC (instant); volume is the TV/soundbar, that stays HA
    if ["playpause", "next", "prev"].contains(&a.as_str()) && local_spotify(&sh, false).is_some() {
        match media::cmd(&a) {
            Ok(()) => return Ok(()),
            Err(e) => log(&format!("np_cmd {a}: local failed ({e}), via HA")),
        }
    }
    if !setup::get().ha.enabled {
        return match a.as_str() {
            "volup" | "voldown" => tv::volume_step(a == "volup"),
            _ => media::cmd(&a),
        };
    }
    let np = sh.cfg.lock().unwrap().nowplaying.clone();
    ureq::get(&format!("{np}/cmd")).query("a", &a).timeout(Duration::from_secs(8)).call().map(|_| ()).map_err(|e| e.to_string())
}

// ---------- Spotify Jam (2026-11-23; inside the launcher 2026-11-26) ----------
// Spotify has no API for Jam, so tools\jam.ps1 drives the desktop app's own Jam buttons and reads its Jam panel (UI
// Automation, runs in this session) and answers one JSON line: start -> {"ok":true,"link":..}, end -> {"ok":true},
// state -> {"active":..,"host":..,"members":[{name,role}],"now":{title,by}} ("by" = Spotify user id of who queued it).
// Spotify brings its own window to the front when a Jam starts or ends, which covered the launcher (2026-11-26):
// after every call its window is minimized again and the launcher takes the front back, staying in the same view.
static JAM_ON: AtomicBool = AtomicBool::new(false);
/// bumped by every play/pause/next/prev and every tile launch; the Musik tile's 4 s safety net only runs the scene if
/// it is unchanged (fast_launch, 2026-11-29)
static MUSIC_GEN: AtomicU64 = AtomicU64::new(0);
static JAM_USERS: Mutex<Option<std::collections::HashMap<String, Value>>> = Mutex::new(None);

#[tauri::command(async)]
fn jam(app: AppHandle, a: String, m: Option<bool>) -> Result<Value, String> {
    use std::os::windows::process::CommandExt;
    if !["start", "end", "state"].contains(&a.as_str()) {
        return Err("unbekannt".into());
    }
    let script = setup::tool("jam.ps1");
    let sh = shared(&app);
    let mut sys = System::new();
    let pids: Vec<u32> = snapshot(&mut sys).iter().filter(|p| p.name == "spotify.exe").map(|p| p.pid).collect();
    spotify_behind(&app, &sh, &pids); // a minimized Spotify is unreadable for jam.ps1: park it first
    let mut cmd = Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"]).arg(&script).args(["-Action", &a]);
    if m == Some(true) {
        cmd.arg("-Members");
    }
    let out = cmd.creation_flags(0x0800_0000).output().map_err(|e| format!("jam: {e}"))?; // CREATE_NO_WINDOW
    let s = String::from_utf8_lossy(&out.stdout);
    let line = s.lines().rev().map(|l| l.trim().trim_start_matches('\u{feff}')).find(|l| l.starts_with('{')).unwrap_or("");
    let mut v: Value = serde_json::from_str(line).unwrap_or_else(|_| json!({ "ok": false, "error": "other", "detail": s.trim() }));
    spotify_behind(&app, &sh, &pids);
    let ok = v["ok"] == true;
    match a.as_str() {
        "state" if ok => {
            let on = v["active"] == true;
            if on != JAM_ON.swap(on, SeqCst) {
                log(&format!("jam: {}", if on { "running" } else { "not running" }));
            }
            // who queued the song that plays: Spotify shows only a profile link, the name comes from the public profile
            if let Some(id) = v.pointer("/now/by").and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map(String::from) {
                v["now"]["user"] = spotify_user(&id);
            }
        }
        "start" if ok => JAM_ON.store(true, SeqCst),
        "end" if ok => JAM_ON.store(false, SeqCst),
        _ => {}
    }
    if a != "state" || !ok {
        let detail: String = v["detail"].as_str().unwrap_or("").chars().take(200).collect();
        log(&format!("jam {a}: ok={} error={} {detail}", v["ok"], v["error"]));
    }
    Ok(v)
}

/// Spotify's window never belongs on the TV: park it off-screen (see win::park_offscreen, not minimized: jam.ps1
/// needs it readable); if it had taken the front, give the front back to the launcher (without "home", so the Now
/// Playing view stays open).
fn spotify_behind(app: &AppHandle, sh: &Shared, pids: &[u32]) {
    if pids.is_empty() {
        return;
    }
    let in_front = pids.contains(&win::window_pid(win::foreground()));
    for w in win::windows_of(pids) {
        win::park_offscreen(w);
    }
    if in_front {
        main_render(app, true);
        win::force_foreground(sh.hwnd.load(SeqCst));
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.set_focus();
        }
        log("jam: Spotify came to the front, launcher back in front");
    }
}

/// Display name and picture of a Spotify user from the public profile page (og:title / og:image), cached for the
/// launcher's lifetime: {"name": "..", "img": "data:..."} (empty strings when the page could not be read).
fn spotify_user(id: &str) -> Value {
    use base64::Engine;
    if !id.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c)) {
        return json!({ "name": "", "img": "" });
    }
    if let Some(v) = JAM_USERS.lock().unwrap().as_ref().and_then(|m| m.get(id)) {
        return v.clone();
    }
    const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
    let page = ureq::get(&format!("https://open.spotify.com/user/{id}")).set("User-Agent", UA).timeout(Duration::from_secs(6))
        .call().ok().and_then(|r| r.into_string().ok()).unwrap_or_default();
    let meta = |p: &str| -> String {
        let k = format!("property=\"og:{p}\" content=\"");
        page.find(&k).and_then(|i| page[i + k.len()..].split('"').next()).unwrap_or("").to_string()
    };
    let name = meta("title").replace("&amp;", "&").replace("&#x27;", "'").replace("&#39;", "'").replace("&quot;", "\"")
        .replace("&lt;", "<").replace("&gt;", ">");
    let pic = meta("image");
    let mut img = String::new();
    if pic.starts_with("https://i.scdn.co/") {
        if let Ok(r) = ureq::get(&pic).timeout(Duration::from_secs(6)).call() {
            let mime = r.content_type().to_string();
            let mut bytes = vec![];
            if r.into_reader().take(2 << 20).read_to_end(&mut bytes).is_ok() && !bytes.is_empty() {
                img = format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes));
            }
        }
    }
    let v = json!({ "name": name, "img": img });
    if !page.is_empty() {
        JAM_USERS.lock().unwrap().get_or_insert_with(Default::default).insert(id.to_string(), v.clone());
    }
    v
}

// ---------- Anime tile: "ready to watch" shelf, library and notifications (data from the local Seanime server) ----------

const NOTE_NEW_DAYS: u64 = 14;   // a downloaded, unwatched episode stays a notification this long (unless marked seen)

fn seanime_get(path: &str, secs: u64) -> Result<Value, String> {
    let r = ureq::get(&format!("{}{path}", setup::get().anime.seanime)).timeout(Duration::from_secs(secs)).call().map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&r.into_string().map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    Ok(v["data"].clone())
}

fn anime_title(m: &Value) -> String {
    m["title"]["userPreferred"].as_str().or(m["title"]["english"].as_str()).or(m["title"]["romaji"].as_str()).unwrap_or("").to_string()
}

/// hours since the file landed in C:\Anime (creation time)
fn file_age_h(path: &str) -> Option<u64> {
    let t = std::fs::metadata(path).ok()?.created().ok()?;
    SystemTime::now().duration_since(t).ok().map(|x| x.as_secs() / 3600)
}

/// notifications marked as seen: { "new:<mediaId>:<ep>" | "air:<mediaId>:<ep>": unix seconds when marked }
fn seen_path() -> PathBuf {
    data_dir().join("anime-seen.json")
}
fn seen_load() -> serde_json::Map<String, Value> {
    std::fs::read_to_string(seen_path()).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.as_object().cloned()).unwrap_or_default()
}

/// Seanime's library: AniList entries by media id (title, art, progress, airing) and the matched local files
struct AnimeLib {
    coll: Value,
    media: std::collections::HashMap<i64, Value>,   // media id -> { media, progress, status, libraryData }
    files: Vec<Value>,
}
fn anime_lib(with_files: bool) -> Result<AnimeLib, String> {
    let coll = seanime_get("/api/v1/library/collection", 6)?;
    let mut media = std::collections::HashMap::new();
    for l in coll["lists"].as_array().into_iter().flatten() {
        for e in l["entries"].as_array().into_iter().flatten() {
            media.insert(e["mediaId"].as_i64().unwrap_or(0), json!({ "media": e["media"], "progress": e["listData"]["progress"].as_i64().unwrap_or(0),
                "status": l["status"], "lib": e["libraryData"] }));
        }
    }
    let files = if with_files {
        seanime_get("/api/v1/library/local-files", 6)?.as_array().cloned().unwrap_or_default()
            .into_iter().filter(|f| f["mediaId"].as_i64().unwrap_or(0) > 0 && f["ignored"] != true).collect()
    } else {
        vec![]
    };
    Ok(AnimeLib { coll, media, files })
}

/// days since 1970-01-01 for a civil date (Howard Hinnant's algorithm; no chrono in this crate)
fn civil_days(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = (if y >= 0 { y } else { y - 399 }) / 400;
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468
}

/// 2026-12-03: only "fresh" episodes may show on the home screen (tile badge, shelf cards, counts) and as "new download"
/// notifications: the show is on the Watching list (CURRENT, not a rewatch) and airs now, or its last episode aired within
/// 21 days. Old/finished shows downloaded in one go (rewatches, catching up) stay quiet; the hub's Weiterschauen row and
/// the library still list them.
const FRESH_END_DAYS: i64 = 21;
fn anime_fresh(m: Option<&Value>) -> bool {
    let Some(m) = m else { return false };
    if m["status"] != "CURRENT" {
        return false;
    }
    let a = &m["media"];
    match a["status"].as_str() {
        Some("RELEASING") => true,
        Some("FINISHED") => {
            let e = &a["endDate"];
            let (Some(y), Some(mo), Some(d)) = (e["year"].as_i64(), e["month"].as_i64(), e["day"].as_i64()) else { return false };
            let today = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|x| x.as_secs() as i64 / 86400).unwrap_or(0);
            today - civil_days(y, mo, d) <= FRESH_END_DAYS
        }
        _ => false,
    }
}

/// Next episode per show that is on disk (Seanime's continue-watching list), how many unwatched episodes each show has
/// locally and when the file arrived; the week's airing times; and the notifications (new downloads, release times)
/// that were not marked seen. Read-only; Seanime down -> Err (shelf stays hidden).
#[tauri::command(async)]
fn anime_feed() -> Result<Value, String> {
    let lib = anime_lib(true)?;
    let d = &lib.coll;
    let seen = seen_load();
    let mut items: Vec<Value> = vec![];
    for c in d["continueWatchingList"].as_array().into_iter().flatten() {
        let a = &c["baseAnime"];
        let id = a["id"].as_i64().unwrap_or(0);
        let path = c["localFile"]["path"].as_str().unwrap_or("");
        let key = format!("new:{id}:{}", c["episodeNumber"]);
        items.push(json!({
            "id": id,
            "path": path,
            "title": anime_title(a),
            "ep": c["episodeNumber"],
            "epTitle": c["episodeTitle"],
            "still": c["episodeMetadata"]["image"],
            "cover": a["coverImage"]["extraLarge"].as_str().or(a["coverImage"]["large"].as_str()),
            "banner": a["bannerImage"],
            "color": a["coverImage"]["color"],
            "unwatched": lib.media.get(&id).and_then(|m| m["lib"]["unwatchedCount"].as_i64()).unwrap_or(1),
            "ageH": file_age_h(path),
            "seen": seen.contains_key(&key),
            "fresh": anime_fresh(lib.media.get(&id)),
        }));
    }
    // newest arrivals first
    items.sort_by_key(|i| i["ageH"].as_u64().unwrap_or(u64::MAX));

    let mut notes: Vec<Value> = vec![];
    // new downloads: unwatched main episodes that arrived in the last NOTE_NEW_DAYS days
    for f in &lib.files {
        let id = f["mediaId"].as_i64().unwrap_or(0);
        let ep = f["metadata"]["episode"].as_i64().unwrap_or(0);
        let Some(m) = lib.media.get(&id) else { continue };
        if f["metadata"]["type"] != "main" || ep <= m["progress"].as_i64().unwrap_or(0) || !anime_fresh(Some(m)) {
            continue;
        }
        let path = f["path"].as_str().unwrap_or("");
        let Some(age) = file_age_h(path).filter(|h| *h < NOTE_NEW_DAYS * 24) else { continue };
        let key = format!("new:{id}:{ep}");
        if seen.contains_key(&key) {
            continue;
        }
        let a = &m["media"];
        notes.push(json!({ "key": key, "kind": "new", "id": id, "ep": ep, "path": path, "ageH": age, "title": anime_title(a),
            "cover": a["coverImage"]["large"], "color": a["coverImage"]["color"] }));
    }
    notes.sort_by_key(|n| n["ageH"].as_u64().unwrap_or(0));
    // next episodes airing within 7 days for the shows being watched (AniList via Seanime)
    // `later`: the releases after that, only for the row above the Anime tile (no notification)
    let (mut airing, mut later): (Vec<Value>, Vec<Value>) = (vec![], vec![]);
    for l in d["lists"].as_array().into_iter().flatten().filter(|l| l["status"] == "CURRENT") {
        for e in l["entries"].as_array().into_iter().flatten() {
            let m = &e["media"];
            let (at, until) = (m["nextAiringEpisode"]["airingAt"].as_i64(), m["nextAiringEpisode"]["timeUntilAiring"].as_i64());
            if let (Some(at), Some(u)) = (at, until) {
                let key = format!("air:{}:{}", m["id"], m["nextAiringEpisode"]["episode"]);
                let x = json!({ "key": key, "kind": "air", "id": m["id"], "ep": m["nextAiringEpisode"]["episode"], "at": at,
                    "title": anime_title(m), "cover": m["coverImage"]["large"], "color": m["coverImage"]["color"] });
                if u >= 7 * 86400 {
                    later.push(x);
                } else if u > 0 && !seen.contains_key(&key) {
                    airing.push(x);
                }
            }
        }
    }
    airing.sort_by_key(|a| a["at"].as_i64().unwrap_or(0));
    later.sort_by_key(|a| a["at"].as_i64().unwrap_or(0));
    later.truncate(4);
    notes.extend(airing.iter().cloned());
    let shows: std::collections::HashSet<i64> = lib.files.iter().filter_map(|f| f["mediaId"].as_i64()).collect();
    // next episodes that aired but are not on disk yet (loading / waiting / no release yet): the hub's Weiterschauen
    // row shows them after the ready ones, so a show never just vanishes from it while its episode is on the way
    let coming = dl::coming();
    Ok(json!({ "items": items, "airing": airing, "later": later, "notes": notes, "coming": coming, "library": { "shows": shows.len(), "files": lib.files.len() } }))
}

/// Anime library: every show that has episodes in C:\Anime, with each local episode (watched = AniList progress
/// reached it). Newest arrival first. Read-only.
#[tauri::command(async)]
fn anime_library() -> Result<Value, String> {
    let lib = anime_lib(true)?;
    let seen = seen_load();
    let mut shows: std::collections::BTreeMap<i64, Value> = Default::default();
    for f in &lib.files {
        let id = f["mediaId"].as_i64().unwrap_or(0);
        let m = lib.media.get(&id);
        let a = m.map(|m| m["media"].clone()).unwrap_or(Value::Null);
        let progress = m.and_then(|m| m["progress"].as_i64()).unwrap_or(0);
        let s = shows.entry(id).or_insert_with(|| {
            let folder = f["parsedFolderInfo"].as_array().and_then(|v| v.first()).and_then(|x| x["title"].as_str()).unwrap_or("");
            let t = anime_title(&a);
            json!({ "id": id, "title": if t.is_empty() { folder.to_string() } else { t },
                "cover": a["coverImage"]["extraLarge"].as_str().or(a["coverImage"]["large"].as_str()), "banner": a["bannerImage"],
                "color": a["coverImage"]["color"], "total": a["episodes"], "progress": progress, "status": m.map(|m| m["status"].clone()),
                "next": a["nextAiringEpisode"], "season": a["season"], "year": a["seasonYear"], "format": a["format"],
                "files": [], "newest": u64::MAX })
        });
        let path = f["path"].as_str().unwrap_or("");
        let ep = f["metadata"]["episode"].as_i64().unwrap_or(0);
        let main = f["metadata"]["type"] == "main";
        let age = file_age_h(path);
        if let Some(h) = age {
            if h < s["newest"].as_u64().unwrap_or(u64::MAX) {
                s["newest"] = json!(h);
            }
        }
        let key = format!("new:{id}:{ep}");
        let watched = main && ep <= progress;
        s["files"].as_array_mut().unwrap().push(json!({ "path": path, "ep": ep, "type": f["metadata"]["type"], "ageH": age, "watched": watched,
            "new": !watched && main && age.is_some_and(|h| h < NOTE_NEW_DAYS * 24) && !seen.contains_key(&key) }));
    }
    let mut list: Vec<Value> = shows.into_values().collect();
    for s in &mut list {
        s["files"].as_array_mut().unwrap().sort_by_key(|f| (f["type"] != "main", f["ep"].as_i64().unwrap_or(0)));
    }
    list.sort_by_key(|s| s["newest"].as_u64().unwrap_or(u64::MAX));
    Ok(json!({ "shows": list }))
}

/// One show of the library: its episodes on disk with titles, stills and length (Seanime's entry, which also
/// fetches episode metadata), plus a short description. Read-only.
#[tauri::command(async)]
fn anime_show(id: i64) -> Result<Value, String> {
    let e = seanime_get(&format!("/api/v1/library/anime-entry/{id}"), 12)?;
    let progress = e["listData"]["progress"].as_i64().unwrap_or(0);
    let mut eps: Vec<Value> = vec![];
    for x in e["episodes"].as_array().into_iter().flatten() {
        let Some(path) = x["localFile"]["path"].as_str() else { continue };
        let n = x["episodeNumber"].as_i64().unwrap_or(0);
        let main = x["type"] == "main";
        eps.push(json!({ "path": path, "ep": n, "type": x["type"], "title": x["episodeTitle"], "display": x["displayTitle"],
            "still": x["episodeMetadata"]["image"], "len": x["episodeMetadata"]["length"], "ageH": file_age_h(path),
            "watched": main && n <= progress }));
    }
    eps.sort_by_key(|f| (f["type"] != "main", f["ep"].as_i64().unwrap_or(0)));
    // AniList descriptions carry <br>/<i> tags
    let mut desc = String::new();
    let mut tag = false;
    for ch in e["media"]["description"].as_str().unwrap_or("").chars() {
        match ch {
            '<' => tag = true,
            '>' => { tag = false; desc.push(' '); }
            _ if !tag => desc.push(ch),
            _ => {}
        }
    }
    let desc = desc.split_whitespace().collect::<Vec<_>>().join(" ");
    Ok(json!({ "id": id, "episodes": eps, "progress": progress, "desc": desc, "genres": e["media"]["genres"] }))
}

/// Mark notifications as seen (keys "new:<id>:<ep>" / "air:<id>:<ep>"); they then leave the library's notification
/// list and the home screen ("Neu" badge, "Diese Woche" chip). Entries older than 120 days are dropped.
#[tauri::command(async)]
fn anime_seen(keys: Vec<String>) -> Result<(), String> {
    let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let mut m = seen_load();
    m.retain(|_, v| now.saturating_sub(v.as_u64().unwrap_or(0)) < 120 * 86400);
    for k in keys {
        let ok = (k.starts_with("new:") || k.starts_with("air:")) && k.len() < 40 && k[4..].chars().all(|c| c.is_ascii_digit() || c == ':');
        if ok {
            m.insert(k, json!(now));
        }
    }
    let tmp = seen_path().with_extension("tmp");
    std::fs::write(&tmp, Value::Object(m).to_string()).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, seen_path()).map_err(|e| e.to_string())
}

/// Anime shelf: play this episode now. Opens Seanime (on the show's page) if it is not open yet, waits for its window,
/// then asks Seanime to play the file in MPV (same call as Seanime's own play button, so progress is tracked and
/// AniList updated as usual). The watcher brings MPV to the front; when it closes, Seanime is there (next episode).
/// Only files below C:\Anime are accepted.
#[tauri::command(async)]
fn anime_play(app: AppHandle, path: String, media_id: i64, hub: Option<bool>) -> Result<String, String> {
    let norm = path.replace('/', "\\").to_lowercase();
    let root = setup::get().anime.dir.replace('/', "\\").to_lowercase();
    if root.is_empty() || !norm.starts_with(&format!("{root}\\")) || norm.contains("..") || !std::path::Path::new(&path).is_file() {
        return Err(format!("Datei nicht in {}", setup::get().anime.dir));
    }
    let sh = shared(&app);
    let tile = sh.cfg.lock().unwrap().tile("anime").cloned().ok_or("Keine Anime-Kachel")?;
    let base = tile.url.trim_end_matches('/').to_string();
    // hub (2026-11-26): no Seanime window; MPV comes up over the launcher and the launcher (hub) is back when it
    // closes. Seanime's server still plays it (progress -> AniList, autoUpdateProgress) and starts the next episode.
    let hub = hub.unwrap_or(false) && tile.view == "anime";
    log(&format!("anime_play: media {media_id}, {path}{}", if hub { " (hub)" } else { "" }));
    let r = if hub {
        if !port_up(&tile.ready_port) {
            return Err("Seanime nicht erreichbar: startet gerade".into());
        }
        let mut t = tile.clone();
        t.id = "anime-player".into();
        t.kind = "local_app".into();
        t.pad_keys = false;
        t.timeout = 40;
        set_active(&sh, &t, Watch { process: "mpv.exe".into(), cmdline: String::new() }, false);
        "läuft schon".to_string()
    } else {
        launch(&app, &sh, "anime", false, Some(&format!("{base}/entry?id={media_id}")))?
    };
    // the Seanime window must be up before MPV starts, or it would come up over the player
    if r != "läuft schon" {
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(10) {
            let pids = sh.active_pids.lock().unwrap().clone();
            if !win::windows_of(&pids).is_empty() {
                break;
            }
            thread::sleep(Duration::from_millis(150));
        }
        thread::sleep(Duration::from_millis(900));
    }
    let body = json!({ "path": path }).to_string();
    match ureq::post(&format!("{base}/api/v1/playback-manager/play"))
        .set("Origin", &base)
        .set("Content-Type", "application/json")
        .timeout(Duration::from_secs(15))
        .send_string(&body)
    {
        Ok(_) => Ok(String::new()),
        Err(ureq::Error::Status(c, r)) => {
            let t = r.into_string().unwrap_or_default();
            log(&format!("anime_play: Seanime {c}: {t}"));
            if hub {
                *sh.active.lock().unwrap() = None;
            }
            Err(format!("Seanime: Fehler {c}"))
        }
        Err(e) => {
            if hub {
                *sh.active.lock().unwrap() = None;
            }
            Err(format!("Seanime nicht erreichbar: {e}"))
        }
    }
}

/// the hub's "Seanime" tab / "In Seanime öffnen": the Seanime web app as the tile opened it before (on a show's page)
#[tauri::command(async)]
fn anime_seanime(app: AppHandle, id: Option<i64>) -> Result<String, String> {
    let sh = shared(&app);
    let base = sh.cfg.lock().unwrap().tile("anime").map(|t| t.url.clone()).ok_or("Keine Anime-Kachel")?;
    launch(&app, &sh, "anime", false, Some(&hub::seanime_url(&base, id)))
}

// ---------- 2026-11-17 extras: visualizer audio, lyrics, rumble, UI language ----------

/// Now Playing view open -> the audio thread sends frequency bands as event "audio"
#[tauri::command]
fn audio_watch(on: bool) {
    audio::WANT.store(on, SeqCst);
}

#[tauri::command(async)]
fn lyrics(artist: String, title: String, album: String, dur: f64) -> Result<Value, String> {
    fx::lyrics(&artist, &title, &album, dur)
}

/// tick (focus moved) | edge (end of a row) | launch (A on a tile) | select (shelf card)
#[tauri::command]
fn rumble(kind: String) {
    // "identify" = all, "identify2" = only controller 2
    if let Some(n) = kind.strip_prefix("identify") {
        return pad::identify(n.parse().unwrap_or(0));
    }
    pad::rumble(match kind.as_str() {
        "tick" => vec![(0, 0x2400, 24)],
        "edge" => vec![(0x5800, 0, 70)],
        "launch" => vec![(0x3000, 0x9000, 90), (0x1400, 0x4000, 120)],
        "select" => vec![(0, 0x4000, 40)],
        _ => return,
    });
}

/// The controller screen is open: paired Bluetooth controllers that are off. Asked again every 2 s, which also tells
/// pad_loop that someone is busy with the controllers (one going off must not turn the TV off now).
#[tauri::command(async)]
fn pads_view() -> Value {
    bt::viewing();
    json!(bt::known().into_iter().filter(|k| !k.on).map(|k| json!({ "addr": k.addr, "name": k.name, "kind": k.kind })).collect::<Vec<_>>())
}

/// look for controllers in pairing mode and pair them (events "padpair"); stops by itself when the screen is closed
#[tauri::command]
fn pads_search(app: AppHandle, on: bool) {
    bt::search(app, on);
}

/// "Pair again": forget this controller in Windows first, the search then finds it as a new one
#[tauri::command(async)]
fn pads_forget(addr: String) -> Result<(), String> {
    bt::viewing();
    bt::forget(&addr)
}

#[tauri::command]
fn ui_lang(lang: String) {
    fx::set_lang(&lang);
}

/// Couch "Kacheln anordnen": write the new order and visibility back into tiles.json,
/// keeping every other field as it is (first save keeps tiles.json.bak).
#[tauri::command]
fn save_tiles(app: AppHandle, order: Vec<String>, hidden: Vec<String>) -> Result<String, String> {
    let (text, mut v) = read_tiles_file()?;
    let tiles = v.get_mut("tiles").and_then(|t| t.as_array_mut()).ok_or("tiles.json hat keine tiles")?;
    let mut rest: Vec<Value> = std::mem::take(tiles);
    let mut out = vec![];
    for id in &order {
        if let Some(i) = rest.iter().position(|t| t.get("id").and_then(|x| x.as_str()) == Some(id)) {
            out.push(rest.remove(i));
        }
    }
    out.extend(rest);
    for t in out.iter_mut() {
        let id = t.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string();
        if let Some(o) = t.as_object_mut() {
            if hidden.contains(&id) {
                o.insert("visible".into(), json!(false));
            } else {
                o.remove("visible");
            }
        }
    }
    *tiles = out;
    write_tiles_file(&app, &text, &v, "order/visibility")?;
    Ok("Kacheln gespeichert".into())
}

fn status_json(sh: &Shared) -> Value {
    let mut s = sh.status.lock().unwrap().clone();
    let local = local_spotify(sh, false);
    if let Value::Object(m) = &mut s {
        m.insert("stream".into(), json!(sh.stream.load(SeqCst)));
        m.insert("update".into(), update::status());
        if let Some(n) = std::fs::read_to_string(night_file()).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) {
            m.insert("night".into(), n);
        }
        m.insert("pads".into(), sh.pads.lock().unwrap().clone());
        m.insert("active".into(), json!(sh.active.lock().unwrap().as_ref().map(|a| a.id.clone())));
        // Spotify on this PC: the local media session is current to the second, HA lags 10-30 s behind
        if let Some(l) = local {
            m.insert("spotify".into(), json!({ "state": if l.playing { "playing" } else { "paused" }, "title": l.title,
                "artist": l.artist, "source": device(), "local": true }));
        }
    }
    s
}

/// The local Spotify session, unless Home Assistant says Spotify plays on another device right now (then HA's data
/// is the truth: the desktop app may only be the remote control). `strict` (pressing the Musik tile): any other
/// device HA knows of, even paused, means "use the scene", which moves playback to this PC.
fn local_spotify(sh: &Shared, strict: bool) -> Option<media::Now> {
    let l = media::now();
    if !l.present || l.title.is_empty() {
        return None;
    }
    let s = sh.status.lock().unwrap();
    let st = s.pointer("/spotify/state").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let src = s.pointer("/spotify/source").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let elsewhere = !src.is_empty() && src != device() && (strict || st == "playing");
    drop(s);
    // "Playing" in the desktop app but silent here = it is only the remote for another device (2026-11-17)
    if elsewhere || (l.playing && src != device() && !audible_cached()) {
        return None;
    }
    Some(l)
}

/// media::audible() at most once a second (status, Now Playing and the poll thread all ask)
fn audible_cached() -> bool {
    static C: Mutex<Option<(Instant, bool)>> = Mutex::new(None);
    let mut c = C.lock().unwrap();
    if let Some((t, v)) = *c {
        if t.elapsed() < Duration::from_millis(900) {
            return v;
        }
    }
    let v = media::audible();
    *c = Some((Instant::now(), v));
    v
}

fn tv_on_hdmi4(sh: &Shared) -> bool {
    let s = sh.status.lock().unwrap();
    s.get("tv").and_then(|v| v.as_str()) == Some("on") && s.get("source").and_then(|v| v.as_str()) == Some(setup::get().ha.input.as_str())
}

/// Couch shortcuts for scene tiles (Tile.fast). true = handled here, the scene is not run.
fn fast_launch(sh: &Shared, tile: &Tile, np: &str) -> bool {
    match tile.fast.as_str() {
        // Musik: the TV already shows the launcher, Spotify runs here with a track loaded -> just press play.
        // Before (scene): select HDMI 4, wait 5 s, move Spotify to this PC (3 s steps), wait 2 s, play = 12 s+.
        "spotify" => {
            let Some(l) = local_spotify(sh, true) else { return false };
            if !l.playing {
                if let Err(e) = media::cmd("play") {
                    log(&format!("launch {}: local play failed ({e}), running the scene", tile.id));
                    return false;
                }
            }
            log(&format!("launch {}: local Spotify {}", tile.id, if l.playing { "already playing" } else { "play" }));
            // safety net: our play did not take after 4 s -> the scene after all (it also starts Liked Songs if needed).
            // Only when we pressed play, and only if nobody touched playback or launched something since: before
            // (until 2026-11-29) it also ran when music was already playing, so a pause within 4 s of opening the
            // tile, or the Gaming tile pausing Spotify, was undone by the scene ("pause resumes after a few seconds").
            if !l.playing {
                let gen = MUSIC_GEN.fetch_add(1, SeqCst) + 1;
                let (np, script, id) = (np.to_string(), tile.script.clone(), tile.id.clone());
                thread::spawn(move || {
                    thread::sleep(Duration::from_secs(4));
                    if MUSIC_GEN.load(SeqCst) != gen {
                        log(&format!("launch {id}: playback was changed since, no scene"));
                    } else if !media::now().playing {
                        log(&format!("launch {id}: still not playing after local play -> scene: {:?}", ha_run(&np, &script)));
                    }
                });
            }
            true
        }
        // Gaming: the gaming PC answers and the TV shows the launcher -> start the stream now instead of waiting for
        // HA's scene and the service's 2 s poll. Spotify on this PC is paused like the scene does.
        "stream" => {
            let Some(f) = tile.fallback.clone() else { return false };
            if f.wait_port.is_empty() || !port_up(&f.wait_port) {
                return false;
            }
            if stream_running(&snapshot(&mut System::new())) {
                return false;
            }
            if media::now().playing {
                let _ = media::cmd("pause");
            }
            match Command::new(&f.path).args(&f.args).spawn() {
                Ok(_) => {
                    log(&format!("launch {}: gaming PC up, stream started directly", tile.id));
                    true
                }
                Err(e) => {
                    log(&format!("launch {}: direct start failed ({e}), running the scene", tile.id));
                    false
                }
            }
        }
        _ => false,
    }
}

/// Video files lying loose in the library root (or its "_Nicht erkannt" folder) that the sorter would move.
fn has_loose_videos(dir: &str) -> bool {
    const EXT: [&str; 8] = ["mkv", "mp4", "avi", "m4v", "webm", "mov", "ts", "wmv"];
    let base = std::path::Path::new(dir);
    [base.to_path_buf(), base.join("_Nicht erkannt")].iter().any(|d| {
        std::fs::read_dir(d).map(|rd| rd.filter_map(|e| e.ok()).any(|e| {
            e.file_type().map(|t| t.is_file()).unwrap_or(false)
                && e.path().extension().map(|x| EXT.contains(&x.to_string_lossy().to_lowercase().as_str())).unwrap_or(false)
        })).unwrap_or(false)
    })
}

// ---------- commands for the page ----------

fn shared(app: &AppHandle) -> Arc<Shared> {
    app.state::<Arc<Shared>>().inner().clone()
}

#[tauri::command]
fn get_config(app: AppHandle) -> Value {
    let mut c = config_json(&shared(&app));
    c["quiet"] = json!(quiet_start());
    c
}

/// tools/night-restart.ps1 restarted this PC: it leaves the file "quiet-start", and the home screen comes up without
/// animation and sound. Only the first page load after it counts.
fn quiet_start() -> bool {
    let p = setup::get().home().join("logs").join("quiet-start");
    let Ok(m) = std::fs::metadata(&p) else { return false };
    let fresh = m.modified().ok().and_then(|t| t.elapsed().ok()).map_or(false, |d| d < Duration::from_secs(30 * 60));
    let _ = std::fs::remove_file(&p);
    if fresh {
        log("quiet start after the night restart");
    }
    fresh
}

/// what did not come back after the night restart ({"missing": [..]}), until the page has shown it
fn night_file() -> std::path::PathBuf {
    setup::get().home().join("logs").join("night-notice.json")
}

#[tauri::command]
fn get_status(app: AppHandle) -> Value {
    status_json(&shared(&app))
}

#[tauri::command(async)]
fn launch_tile(app: AppHandle, id: String) -> Result<String, String> {
    let sh = shared(&app);
    launch(&app, &sh, &id, false, None)
}

#[tauri::command(async)]
fn action(app: AppHandle, name: String) -> Result<String, String> {
    let sh = shared(&app);
    log(&format!("action {name}"));
    match name.as_str() {
        "feierabend" if !setup::get().ha.enabled => {
            if media::now().playing {
                let _ = media::cmd("pause");
            }
            thread::sleep(Duration::from_millis(600));
            win::display_off(sh.hwnd.load(SeqCst));
            Ok("Feierabend".into())
        }
        "feierabend" => {
            let np = sh.cfg.lock().unwrap().nowplaying.clone();
            ha_run(&np, &scenes().off).map(|_| "Feierabend".into())
        }
        "display_off" => {
            thread::sleep(Duration::from_millis(600));
            win::display_off(sh.hwnd.load(SeqCst));
            Ok(String::new())
        }
        "reload" => {
            reload(&app, &sh);
            Ok("Kacheln neu geladen".into())
        }
        "restart" => {
            app.restart();
        }
        "update" => update::install(&app),
        "night_seen" => std::fs::remove_file(night_file()).map(|_| "ok".into()).map_err(|e| e.to_string()),
        "setup" if !setup::get().locked => {
            std::process::Command::new(std::env::current_exe().map_err(|e| e.to_string())?)
                .args(["--after-setup", "--setup"]).spawn().map_err(|e| e.to_string())?;
            app.exit(0);
            Ok("setup".into())
        }
        _ => Err("unbekannt".into()),
    }
}

#[tauri::command]
fn ui_ready() {
    thread::spawn(|| {
        thread::sleep(Duration::from_millis(800));
        win::park_cursor();
    });
}

// ---------- background threads ----------

fn watcher(app: AppHandle, sh: Arc<Shared>) {
    let mut sys = System::new();
    let mut was_stream = false;
    let started = Instant::now();
    let mut last_tv_off: Option<Instant> = None;
    let mut player_seen: Vec<u32> = vec![];
    let mut away_since: Option<Instant> = None;
    loop {
        // while an app runs, look more often: when it closes the launcher is back before the desktop/taskbar shows
        let busy = sh.active.lock().unwrap().is_some();
        thread::sleep(Duration::from_millis(if busy { 250 } else { 700 }));
        let procs = snapshot(&mut sys);
        let stream = stream_running(&procs);
        sh.stream.store(stream, SeqCst);
        // launcher page asleep while an app / stream is in front (main_render)
        {
            let fg = win::foreground();
            let main_front = fg != 0 && fg == sh.hwnd.load(SeqCst);
            if main_front || OVERLAY_PENDING.load(SeqCst) || !(busy || stream) {
                away_since = None;
                if main_front || OVERLAY_PENDING.load(SeqCst) {
                    main_render(&app, true);
                }
            } else if away_since.get_or_insert_with(Instant::now).elapsed() >= Duration::from_secs(2) {
                main_render(&app, false);
            }
        }
        // a running Jam: Spotify may jump to the front by itself (it did on Jam start/end) -> back behind the launcher
        if JAM_ON.load(SeqCst) && !stream && sh.active.lock().unwrap().is_none() {
            let fg_pid = win::window_pid(win::foreground());
            if procs.iter().any(|p| p.pid == fg_pid && p.name == "spotify.exe") {
                let sp: Vec<u32> = procs.iter().filter(|p| p.name == "spotify.exe").map(|p| p.pid).collect();
                spotify_behind(&app, &sh, &sp);
            }
        }
        {
            let mpv: Vec<&Proc> = procs.iter().filter(|p| p.name == "mpv.exe").collect();
            *sh.player_pids.lock().unwrap() = mpv.iter().map(|p| p.pid).collect();
            *sh.player_pipe.lock().unwrap() = mpv.iter().find_map(|p| p.cmd.split("--input-ipc-server=").nth(1))
                .and_then(|r| r.split_whitespace().next()).unwrap_or("").to_string();
        }
        let mut go_home: Option<String> = None;
        {
            let mut act = sh.active.lock().unwrap();
            *sh.active_pids.lock().unwrap() = act.as_ref().map(|a| matching(&procs, &a.watch)).unwrap_or_default();
            if let Some(a) = act.as_mut() {
                let pids = matching(&procs, &a.watch);
                if a.kind == "inapp" && inapp::alive(&app) {
                    a.seen = true;
                } else if !pids.is_empty() {
                    if !a.seen {
                        a.seen = true;
                        log(&format!("{} is running", a.id));
                    }
                    if !a.focused {
                        if let Some(w) = win::windows_of(&pids).first() {
                            win::force_foreground(*w);
                            a.focused = true;
                        }
                    }
                    // a video player the app started (Seanime -> MPV) opens behind the app window,
                    // because a background server started it: bring each new player window to the front once
                    let player: Vec<u32> = procs.iter().filter(|p| p.name == "mpv.exe").map(|p| p.pid).collect();
                    let new_player = player.iter().find(|p| !player_seen.contains(p)).copied();
                    if let Some(pid) = new_player {
                        if let Some(w) = win::windows_of(&[pid]).first() {
                            win::force_foreground(*w);
                            win::park_cursor();
                            player_seen.push(pid);
                            log(&format!("{}: player window to the front", a.id));
                        }
                    }
                    let had_player = !player_seen.is_empty();
                    player_seen.retain(|p| player.contains(p));
                    // player closed (B / end of episode) while the app still runs: back to the app, not whatever Windows picks
                    if had_player && player.is_empty() {
                        if let Some(w) = win::windows_of(&pids).first() {
                            win::force_foreground(*w);
                            win::park_cursor();
                            log(&format!("{}: player closed, app back to the front", a.id));
                        }
                    }
                } else if a.seen {
                    go_home = Some(format!("{} ended", a.id));
                    *act = None;
                } else if a.since.elapsed() > a.timeout {
                    log(&format!("{}: nothing to watch appeared, giving up", a.id));
                    *act = None;
                }
            }
        }
        if go_home.is_none() && was_stream && !stream {
            go_home = Some("stream ended".into());
        }
        was_stream = stream;
        let idle_shell = go_home.is_none()
            && sh.active.lock().unwrap().is_none()
            && !stream
            && win::foreground_is_shell()
            && sh.last_home.lock().unwrap().elapsed() > Duration::from_secs(5);
        if idle_shell {
            go_home = Some("desktop was visible".into());
        }
        // Right after sign-in other autostart apps grab the front; claim it for the first 20 s.
        let startup_claim = go_home.is_none()
            && started.elapsed() < Duration::from_secs(20)
            && sh.active.lock().unwrap().is_none()
            && !stream
            && win::foreground() != sh.hwnd.load(SeqCst)
            && sh.last_home.lock().unwrap().elapsed() > Duration::from_secs(2);
        if startup_claim {
            go_home = Some("startup".into());
        }
        if let Some(why) = go_home {
            home(&app, &sh, &why);
        }
        idle_tv_off(&sh, stream, &mut last_tv_off);
        screen_off_tv_off(&sh, stream);
    }
}

/// "No signal" fix (2026-12-16): when Windows switches its screen off (10 min idle, or a paused player) while the TV
/// shows this PC, the TV would sit on "No signal" until its own standby ~15 min later. Turn it off right away instead.
/// Only for a screen-off that happens while the TV already shows HDMI 4 (not the dark screen the TV meets when it is
/// switched on - the service wakes that one), never during a stream, not for the menu's own "Bildschirm aus".
static HDMI4_SINCE: Mutex<Option<Instant>> = Mutex::new(None);
fn screen_off_tv_off(sh: &Shared, stream: bool) {
    static DONE_FOR: Mutex<Option<Instant>> = Mutex::new(None);
    let tv_hdmi4 = tv_on_hdmi4(sh);
    let since = {
        let mut h = HDMI4_SINCE.lock().unwrap();
        if !tv_hdmi4 {
            *h = None;
            return;
        }
        *h.get_or_insert_with(Instant::now)
    };
    let Some(off) = *win::DISPLAY_OFF_SINCE.lock().unwrap() else { return };
    if stream || off.elapsed() < Duration::from_secs(5) || off < since + Duration::from_secs(20) {
        return;
    }
    // the menu's "Bildschirm aus" (display_off) switched it off itself: a key wakes the screen, the TV stays on
    let by_us = win::DISPLAY_OFF_BY_US.lock().unwrap()
        .map_or(false, |t| t <= off + Duration::from_secs(2) && off.saturating_duration_since(t) < Duration::from_secs(10));
    if by_us {
        return;
    }
    if LAST_TV_WAKE.lock().unwrap().map_or(false, |t| t.elapsed() < Duration::from_secs(60)) {
        return;
    }
    {
        let mut d = DONE_FOR.lock().unwrap();
        if *d == Some(off) {
            return;   // once per screen-off
        }
        *d = Some(off);
    }
    let np = sh.cfg.lock().unwrap().nowplaying.clone();
    let app_open = sh.active.lock().unwrap().as_ref().map(|a| a.id.clone());
    log(&format!("screen off on this input ({} s) -> Feierabend (TV off): {:?} (app: {:?})",
        off.elapsed().as_secs(), ha_run(&np, &scenes().off), app_open));
}

/// Controller switched off (2026-12-16) while the TV shows the home screen / hub and nothing plays: that is the
/// couch's "I'm done" -> TV off, 8 s after it went away (a short radio drop reconnects before that).
fn controller_off_tv_off(sh: &Arc<Shared>) {
    let tv_hdmi4 = tv_on_hdmi4(sh);
    let stream = sh.stream.load(SeqCst);
    let app_open = sh.active.lock().unwrap().is_some();
    let fg = win::foreground();
    let home = fg == sh.hwnd.load(SeqCst) || win::foreground_is_shell();
    let music = audible_cached() || media::now().playing;
    if !tv_hdmi4 || stream || app_open || !home || music || remote().session.is_some() {
        log(&format!("controller off: TV stays (hdmi4={tv_hdmi4} stream={stream} app={app_open} home={home} music={music})"));
        return;
    }
    if LAST_TV_WAKE.lock().unwrap().map_or(false, |t| t.elapsed() < Duration::from_secs(60)) {
        log("controller off right after switching the TV on (dropout, weak battery): TV stays");
        return;
    }
    let since = sh.last_input.lock().unwrap().elapsed();
    if slept_by_itself(since) {
        log(&format!("controller off by itself ({} min without a press): TV stays", since.as_secs() / 60));
        return;
    }
    let np = sh.cfg.lock().unwrap().nowplaying.clone();
    thread::spawn(move || log(&format!("controller switched off on the home screen -> Feierabend (TV off): {:?}", ha_run(&np, &scenes().off))));
}

/// "No input for 15 min" counts from the last press, or from the moment the home screen came back after an episode,
/// app, stream or another TV input, whichever is later. Before 2026-12-19 the TV went off in the second an episode
/// ended, because nobody presses anything while watching.
const IDLE: Duration = Duration::from_secs(15 * 60);
fn idle_over(pad: Duration, keyboard: Duration, since_busy: Duration) -> bool {
    pad.min(keyboard).min(since_busy) >= IDLE
}

/// An Xbox controller goes to sleep by itself after about 15 min without a press. That is not "I'm done": it can come
/// right after an episode. Switching it off by hand starts with a press, so then the last press is recent.
fn slept_by_itself(since_press: Duration) -> bool {
    since_press >= Duration::from_secs(14 * 60)
}

#[cfg(test)]
#[test]
fn tv_stays_on_after_an_episode() {
    let m = |n: u64| Duration::from_secs(n * 60);
    assert!(!idle_over(m(22), m(22), m(0))); // the episode has just ended
    assert!(!idle_over(m(36), m(36), m(14)));
    assert!(idle_over(m(37), m(37), m(15))); // nobody came back
    assert!(!idle_over(m(1), m(60), m(60)) && !idle_over(m(60), m(1), m(60)));
    assert!(slept_by_itself(m(15)) && !slept_by_itself(Duration::from_secs(20)));
}

/// OLED care: TV on HDMI 4 showing only the home screen (or the bare desktop), nothing playing,
/// no stream, no app open and no input for 15 min -> run "Feierabend" (TV off).
fn idle_tv_off(sh: &Shared, stream: bool, last: &mut Option<Instant>) {
    static BUSY: Mutex<Option<Instant>> = Mutex::new(None);
    let since_busy = {
        let mut b = BUSY.lock().unwrap();
        if b.is_none() || stream || !tv_on_hdmi4(sh) || sh.active.lock().unwrap().is_some() {
            *b = Some(Instant::now());
        }
        b.map_or(Duration::ZERO, |t| t.elapsed())
    };
    if last.map_or(false, |t| t.elapsed() < Duration::from_secs(20 * 60)) {
        return;
    }
    // Music counts as playing when any source says so (2026-11-28): the status (local media session, or HA), the
    // local session itself, or Spotify actually making sound here within the last 2 min. Before, only the status
    // counted, and the TV went off mid-music (2026-11-28 12:20Z: HA said playing, the launcher did not see it).
    // The audio meter is the ground truth; the 2 min cover quiet passages and track gaps.
    static HEARD: Mutex<Option<Instant>> = Mutex::new(None);
    static WOKE: Mutex<Option<Instant>> = Mutex::new(None);
    let status_playing = status_json(sh).pointer("/spotify/state").and_then(|v| v.as_str()) == Some("playing");
    let ha_playing = sh.status.lock().unwrap().pointer("/spotify/state").and_then(|v| v.as_str()) == Some("playing");
    let local_playing = media::now().playing;
    if audible_cached() {   // Spotify.exe's own meter on the default output (media::audible)
        *HEARD.lock().unwrap() = Some(Instant::now());
    }
    let heard = HEARD.lock().unwrap().map_or(false, |t| t.elapsed() < Duration::from_secs(120));
    let playing = status_playing || heard;
    let tv_hdmi4 = tv_on_hdmi4(sh);
    // keep Windows' 10 min screen-off timer from blanking the TV while music plays here (the service does the same
    // from HA's state, which lags or can be wrong); one reset a minute is plenty
    if tv_hdmi4 && heard {
        let mut w = WOKE.lock().unwrap();
        if w.map_or(true, |t| t.elapsed() > Duration::from_secs(60)) {
            win::wake_display(false);
            *w = Some(Instant::now());
        }
    }
    if !tv_hdmi4 || playing || stream || sh.active.lock().unwrap().is_some() {
        return;
    }
    let fg = win::foreground();
    if fg != sh.hwnd.load(SeqCst) && !win::foreground_is_shell() {
        return;
    }
    let pad_idle = sh.last_input.lock().unwrap().elapsed();
    let kbd_idle = Duration::from_millis(win::input_idle_ms());
    if !idle_over(pad_idle, kbd_idle, since_busy) {
        return;
    }
    *last = Some(Instant::now());
    let np = sh.cfg.lock().unwrap().nowplaying.clone();
    log(&format!("idle 15 min on this input -> Feierabend (TV off): {:?} (spotify: local={} ha={} present={} heard_ago={:?})",
        ha_run(&np, &scenes().off), local_playing, ha_playing, media::now().present,
        HEARD.lock().unwrap().map(|t| t.elapsed().as_secs())));
}

fn wallpaper_dir() -> PathBuf {
    setup::get().home().join("wallpapers")
}

#[tauri::command]
fn wallpapers() -> Vec<String> {
    let _ = std::fs::create_dir_all(wallpaper_dir());
    let mut v: Vec<String> = std::fs::read_dir(wallpaper_dir())
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .map(|e| e.file_name().to_string_lossy().to_string())
                .filter(|n| {
                    let l = n.to_lowercase();
                    // pictures, and video loops (streamed by the page through the asset protocol, scope = this folder)
                    [".jpg", ".jpeg", ".png", ".webp", ".mp4", ".webm"].iter().any(|x| l.ends_with(x))
                })
                .collect()
        })
        .unwrap_or_default();
    v.sort();
    v
}

#[tauri::command(async)]
fn wallpaper(name: String) -> Result<String, String> {
    use base64::Engine;
    if name.contains(['/', '\\']) || name.contains("..") {
        return Err("bad name".into());
    }
    let p = wallpaper_dir().join(&name);
    let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
    let l = name.to_lowercase();
    let mime = if l.ends_with(".png") { "image/png" } else if l.ends_with(".webp") { "image/webp" } else { "image/jpeg" };
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

// ---------- overlay (Xbox button over a running app or game stream, like Steam's) ----------
// The launcher snapshots the screen, comes to the front and shows a quick menu over the frozen, blurred frame:
// resume, Couch home (app keeps running), quit the app/stream, turn off.
static OVERLAY_SHOT: Mutex<Option<String>> = Mutex::new(None);
/// overlay is built in the background first; the launcher comes to the front only when the page says it is ready
/// (overlay_ready) or after 800 ms at the latest - so the first visible frame is the snapshot, not the home screen
static OVERLAY_PENDING: AtomicBool = AtomicBool::new(false);

fn raise_launcher(app: &AppHandle, sh: &Shared) {
    main_render(app, true);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
    }
    win::force_foreground(sh.hwnd.load(SeqCst));
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_focus();
    }
    win::park_cursor();
}

fn open_overlay(app: &AppHandle, sh: &Shared, why: &str) {
    use base64::Engine;
    let t = Instant::now();
    let shot = win::capture_bmp(1280).map(|b| format!("data:image/bmp;base64,{}", base64::engine::general_purpose::STANDARD.encode(b)));
    let has_shot = shot.is_some();
    *OVERLAY_SHOT.lock().unwrap() = shot;
    let id = sh.active.lock().unwrap().as_ref().map(|a| a.id.clone()).unwrap_or_default();
    if inapp_active(sh) {
        inapp::eval(app, "__couch.hold()"); // pause under the overlay
    }
    let stream = sh.stream.load(SeqCst);
    OVERLAY_PENDING.store(true, SeqCst);
    main_render(app, true); // the overlay is drawn behind the app first
    let _ = app.emit("overlay", json!({ "id": id, "stream": stream }));
    log(&format!("overlay ({why}): app '{id}', stream {stream}, snapshot {has_shot} in {} ms", t.elapsed().as_millis()));
    let (app2, sh2) = (app.clone(), shared(app));
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(800));
        if OVERLAY_PENDING.swap(false, SeqCst) {
            log("overlay: page not ready after 800 ms, raising anyway");
            raise_launcher(&app2, &sh2);
        }
    });
}

#[tauri::command]
fn overlay_shot() -> Option<String> {
    OVERLAY_SHOT.lock().unwrap().take()
}

/// Quick menu over the launcher itself (2026-12-04): a fresh snapshot of the screen as its frozen backdrop. Blurring
/// the live layers in the page left sharp specks (WebView2 tiles), the blurred snapshot looks like the app overlay.
#[tauri::command(async)]
fn overlay_snap() -> Option<String> {
    use base64::Engine;
    win::capture_bmp(1280).map(|b| format!("data:image/bmp;base64,{}", base64::engine::general_purpose::STANDARD.encode(b)))
}

/// The page has drawn the overlay (snapshot decoded): now bring the launcher to the front.
#[tauri::command]
fn overlay_ready(app: AppHandle) {
    if OVERLAY_PENDING.swap(false, SeqCst) {
        let sh = shared(&app);
        raise_launcher(&app, &sh);
    }
}

/// Back to the game / app: its window comes to the front again.
#[tauri::command]
fn overlay_resume(app: AppHandle) -> Result<(), String> {
    let sh = shared(&app);
    if inapp_active(&sh) && !sh.stream.load(SeqCst) {
        return if inapp::raise(&app) {
            log("overlay: resume");
            Ok(())
        } else {
            Err("App läuft nicht mehr".into())
        };
    }
    let pids = {
        let mut sys = System::new();
        let procs = snapshot(&mut sys);
        if sh.stream.load(SeqCst) {
            procs.iter().filter(|p| p.name == "moonlight.exe" && p.cmd.contains(" stream ")).map(|p| p.pid).collect::<Vec<_>>()
        } else if let Some(a) = sh.active.lock().unwrap().as_ref() {
            // a video player started from the app (Seanime -> MPV) goes back to the front first
            let player: Vec<u32> = procs.iter().filter(|p| p.name == "mpv.exe").map(|p| p.pid).collect();
            if !win::windows_of(&player).is_empty() { player } else { matching(&procs, &a.watch) }
        } else {
            vec![]
        }
    };
    match win::windows_of(&pids).first() {
        Some(w) => {
            win::force_foreground(*w);
            win::park_cursor();
            log("overlay: resume");
            Ok(())
        }
        None => Err("App läuft nicht mehr".into()),
    }
}

/// End the stream (Moonlight "quit" ends the app on the gaming PC, like Feierabend) or close the app.
#[tauri::command]
fn overlay_quit(app: AppHandle) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    let sh = shared(&app);
    if sh.stream.load(SeqCst) {
        let g = &setup::get().gaming;
        let ps = format!(
            "$q = Start-Process '{}' -ArgumentList 'quit {}' -WindowStyle Hidden -PassThru; Start-Sleep 25; if (-not $q.HasExited) {{ $q.Kill() }}",
            g.moonlight.replace('\'', "''"), if g.host.contains(' ') { format!("\"{}\"", g.host) } else { g.host.clone() }.replace('\'', "''")
        );
        Command::new("powershell.exe")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .spawn()
            .map_err(|e| format!("Start fehlgeschlagen: {e}"))?;
        log("overlay: quit stream (Moonlight quit)");
        return Ok("Stream wird beendet".into());
    }
    let w = sh.active.lock().unwrap().take().map(|a| a.watch);
    if inapp::alive(&app) && w.as_ref().map_or(false, |w| w.process == "__inapp__") {
        inapp::close(&app);
        log("overlay: app closed");
        return Ok("Beendet".into());
    }
    match w {
        Some(w) => {
            close_app(&Watch { process: "mpv.exe".into(), cmdline: String::new() }); // player opened by the app
            close_app(&w);
            log("overlay: app closed");
            Ok("Beendet".into())
        }
        None => Err("Keine App aktiv".into()),
    }
}

/// Volume row of the overlay (2026-12-04): `d` steps up (+) or down (-) on the TV/soundbar, `mute` sets mute, then
/// answers the TV's state {level (0-100, -1 unknown), muted}. d = 0 and no mute = only read. Max 10 steps per call;
/// the page collects further presses while a call runs and sends them in the next one.
#[tauri::command(async)]
fn ov_volume(d: i32, mute: Option<bool>) -> Result<Value, String> {
    if let Some(m) = mute {
        tv::mute(m)?;
        log(&format!("overlay: mute {m}"));
    }
    let d = d.clamp(-10, 10);
    if d != 0 && mute != Some(true) {
        for _ in 0..d.abs() {
            tv::volume_step(d > 0)?;
        }
    }
    let (level, muted) = tv::volume()?;
    if d != 0 {
        log(&format!("overlay: volume {d:+} -> {level}"));
    }
    Ok(json!({ "level": level, "muted": muted }))
}

/// TV known (status from the service) to be off or on another input than HDMI 4: a Guide press there only wakes the
/// TV (wake_tv), it must not also open the overlay on the home screen nobody sees yet
fn tv_elsewhere(sh: &Shared) -> bool {
    if !setup::get().ha.enabled {
        return false;
    }
    if going_off() {
        return true;   // "TV off" is on its way, the status still says on
    }
    let s = sh.status.lock().unwrap();
    let tv = s.get("tv").and_then(|v| v.as_str()).unwrap_or("");
    let on_hdmi4 = tv == "on" && s.get("source").and_then(|v| v.as_str()) == Some(setup::get().ha.input.as_str());
    s.get("service").and_then(|v| v.as_bool()) == Some(true) && !on_hdmi4
}

/// "TV off" was sent a moment ago: Home Assistant reports the TV as on for up to 5 s more
fn going_off() -> bool {
    LAST_OFF.lock().unwrap().map_or(false, |t| t.elapsed() < GOING_OFF)
}
const GOING_OFF: Duration = Duration::from_secs(8);

static LAST_TV_WAKE: Mutex<Option<Instant>> = Mutex::new(None);
/// last time the status said that the TV is on (status_loop)
static TV_SEEN_ON: Mutex<Option<Instant>> = Mutex::new(None);

/// May the TV be switched on (again)? Normally at most every 45 s, because it takes up to 30 s to start. Not counted:
/// a wake before the last "TV off". A press of the Xbox button on a TV that never came on may try again after 15 s.
fn wake_again(now: Instant, wake: Option<Instant>, off: Option<Instant>, seen_on: Option<Instant>, press: bool) -> bool {
    let Some(w) = wake else { return true };
    if off.map_or(false, |o| o > w) {
        return true;
    }
    let came_on = seen_on.map_or(false, |t| t > w);
    now.saturating_duration_since(w) >= Duration::from_secs(if press && !came_on { 15 } else { 45 })
}

#[cfg(test)]
#[test]
fn xbox_button_wakes_the_tv_again() {
    let t = Instant::now();
    let s = |n| t + Duration::from_secs(n);
    assert!(wake_again(s(0), None, None, None, true));
    assert!(!wake_again(s(5), Some(s(0)), None, None, true)); // still starting
    assert!(wake_again(s(16), Some(s(0)), None, None, true)); // it did not come on
    assert!(!wake_again(s(16), Some(s(0)), None, None, false));
    assert!(!wake_again(s(38), Some(s(0)), None, Some(s(28)), true)); // the soundbar reset after a cold start
    assert!(wake_again(s(12), Some(s(0)), Some(s(11)), Some(s(4)), true)); // switched off since
    assert!(!wake_again(s(14), Some(s(12)), Some(s(11)), Some(s(4)), true));
}

/// Controller switched on, or Guide pressed, while the TV is off or on another input:
/// run Szene Couch (TV on -> HDMI 4), like "Alexa, Couch-Modus". Never during a stream; how often: wake_again.
fn wake_tv(sh: &Arc<Shared>, why: &str, press: bool) {
    if sh.stream.load(SeqCst) || !setup::get().ha.enabled {
        return;
    }
    let (on_hdmi4, known) = {
        let s = sh.status.lock().unwrap();
        let tv = s.get("tv").and_then(|v| v.as_str()).unwrap_or("");
        (tv == "on" && s.get("source").and_then(|v| v.as_str()) == Some(setup::get().ha.input.as_str()), s.get("service").and_then(|v| v.as_bool()) == Some(true))
    };
    if !known {
        log(&format!("{why}: no TV status from the service, nothing done"));
        return;
    }
    if on_hdmi4 && !going_off() {
        return;
    }
    let off = *LAST_OFF.lock().unwrap();
    let mine = Instant::now();
    {
        let mut last = LAST_TV_WAKE.lock().unwrap();
        if !wake_again(mine, *last, off, *TV_SEEN_ON.lock().unwrap(), press) {
            log(&format!("{why}: TV is already starting ({} s ago)", last.map_or(0, |t| t.elapsed().as_secs())));
            return;
        }
        *last = Some(mine);
    }
    *sh.last_input.lock().unwrap() = mine;   // counts as activity for the idle TV-off rule
    let (sh, why) = (sh.clone(), why.to_string());
    let np = sh.cfg.lock().unwrap().nowplaying.clone();
    thread::spawn(move || {
        // the TV is just switching off: the scene would find it "on" and do nothing
        if let Some(rest) = off.and_then(|o| GOING_OFF.checked_sub(o.elapsed())) {
            thread::sleep(rest);
        }
        log(&format!("{why} while TV off/elsewhere -> Szene Couch: {:?}", ha_run(&np, &scenes().couch)));
        // A cold TV shows up as "unavailable" after 8-16 s. Still plain "off" by now: it missed the call (2026-12-21, 60 s dark).
        thread::sleep(Duration::from_secs(25));
        let current = *LAST_TV_WAKE.lock().unwrap() == Some(mine) && LAST_OFF.lock().unwrap().is_none();
        let came_on = TV_SEEN_ON.lock().unwrap().map_or(false, |t| t > mine);
        let still_off = sh.status.lock().unwrap().get("tv").and_then(|v| v.as_str()) == Some("off");
        if current && !came_on && still_off && !sh.stream.load(SeqCst) {
            log(&format!("TV still off after 25 s -> Szene Couch again: {:?}", ha_run(&np, &scenes().couch)));
        }
    });
}

/// volume step from the Netflix page (D-pad in the player), same path as in MPV
pub fn inapp_volume(d: i32) {
    VOL_DELTA.fetch_add(d, SeqCst);
}

/// Close the in-launcher web app and show the home screen
pub fn inapp_exit(app: &AppHandle, why: &str) {
    let sh = shared(app);
    let id = {
        let mut a = sh.active.lock().unwrap();
        match a.as_ref() {
            Some(x) if x.kind == "inapp" => a.take().map(|x| x.id).unwrap_or_default(),
            _ => return,
        }
    };
    log(&format!("{id}: closed ({why})"));
    // launcher to the front first, so the desktop never shows in between
    home(app, &sh, &format!("{id} ended"));
    inapp::close(app);
}

fn inapp_active(sh: &Shared) -> bool {
    sh.active.lock().unwrap().as_ref().map_or(false, |a| a.kind == "inapp")
}

/// Controller = TV remote while a TV app is on screen (tv.rs has the rules)
static REMOTE: Mutex<tv::Remote> = Mutex::new(tv::Remote::new());
fn remote() -> std::sync::MutexGuard<'static, tv::Remote> {
    REMOTE.lock().unwrap()
}

/// From a TV app back to the Couch OS home screen: no scene and no 45 s limit like wake_tv, the TV is already on.
fn tv_home(app: &AppHandle, sh: &Arc<Shared>, why: &str) {
    remote().stop(Instant::now());
    keys::REMOTE.store(false, SeqCst);
    *sh.last_input.lock().unwrap() = Instant::now();
    win::wake_display(true);
    home(app, sh, why);
    let np = sh.cfg.lock().unwrap().nowplaying.clone();
    thread::spawn(move || {
        let t = Instant::now();
        match tv::select(&setup::get().ha.input) {
            Ok(()) => log(&format!("tv remote: back to this input in {} ms", t.elapsed().as_millis())),
            Err(e) => log(&format!("tv remote: input failed ({e}) -> Szene Couch: {:?}", ha_run(&np, &scenes().couch))),
        }
    });
}

/// Watches what the TV shows (status of the Now Playing service) and hands the controller to the TV and back.
fn tv_loop(app: AppHandle, sh: Arc<Shared>) {
    if !setup::get().ha.enabled {
        return;
    }
    let mut woke = Instant::now();
    match tv::state() {
        Ok((st, _)) => log(&format!("tv remote: Home Assistant sign-in ok (TV {st})")),
        Err(e) => log(&format!("tv remote: Home Assistant: {e}")),
    }
    loop {
        thread::sleep(Duration::from_millis(500));
        let apps: Vec<String> = sh.cfg.lock().unwrap().tiles.iter().filter(|t| t.kind == "tv_app").map(|t| t.source.clone()).collect();
        let tv: Option<(String, String)> = {
            let s = sh.status.lock().unwrap();
            let get = |k: &str| s.get(k).and_then(|v| v.as_str()).map(str::to_string);
            if s.get("ha").and_then(|v| v.as_bool()) == Some(true) {
                get("tv").map(|st| (st, get("source").unwrap_or_default()))
            } else {
                None
            }
        };
        let (ev, on, src) = {
            let mut r = remote();
            let ev = r.step(Instant::now(), tv.as_ref().map(|(a, b)| (a.as_str(), b.as_str())), &apps, sh.stream.load(SeqCst));
            let src = r.session.as_ref().map(|s| s.source.clone()).unwrap_or_default();
            (ev, r.session.is_some(), src)
        };
        keys::REMOTE.store(on, SeqCst);
        match ev {
            tv::Ev::Started => log(&format!("tv remote: TV shows '{src}' -> controller drives the TV")),
            tv::Ev::Ended => log("tv remote: TV left its apps (HDMI, off or stream) -> controller back to Couch OS"),
            tv::Ev::Failed => {
                log("tv remote: the app never appeared");
                let _ = app.emit("tvfail", "Die TV-App ist nicht gestartet");
            }
            tv::Ev::GoHome => tv_home(&app, &sh, "TV app ended"),
            tv::Ev::Nothing => {}
        }
        // keep this PC's picture signal up meanwhile, so the way back shows the home screen without waiting for HDMI
        if on && woke.elapsed() > Duration::from_secs(50) {
            woke = Instant::now();
            win::wake_display(false);
        }
    }
}

/// True when the active app is a web app with `pad_keys` and its own window is in front
/// (not the launcher, not a player like MPV that it started).
fn pad_keys_front(sh: &Shared) -> bool {
    match sh.active.lock().unwrap().as_ref() {
        Some(a) if a.kind == "web_app" && a.pad_keys => {}
        _ => return false,
    };
    app_in_front(sh)
}

/// The active app's own window is in front (pids from the watcher, no snapshot of its own).
fn app_in_front(sh: &Shared) -> bool {
    let fg_pid = win::window_pid(win::foreground());
    fg_pid != 0 && sh.active_pids.lock().unwrap().contains(&fg_pid)
}

fn player_in_front(sh: &Shared) -> bool {
    let fg_pid = win::window_pid(win::foreground());
    fg_pid != 0 && sh.player_pids.lock().unwrap().contains(&fg_pid)
}

/// a command to MPV through its control pipe (the one Seanime also uses); fire and forget
fn mpv_send(sh: &Shared, cmd: Value) {
    let pipe = sh.player_pipe.lock().unwrap().clone();
    if pipe.is_empty() {
        return;
    }
    let msg = format!("{}\n", json!({ "command": cmd }));
    if let Ok(mut f) = std::fs::OpenOptions::new().write(true).open(&pipe) {
        let _ = f.write_all(msg.as_bytes());
    }
}

/// text on MPV's own on-screen display
fn player_osd(sh: &Shared, text: &str) {
    mpv_send(sh, json!(["show-text", text, 1800]));
}

/// the opening/ending MPV is in right now (kind, end in s): A skips it
static SKIP_NOW: Mutex<Option<(String, f64)>> = Mutex::new(None);

/// While MPV plays: which file (-> AniSkip times through Seanime) and where; inside an opening or ending it shows
/// "A  Skip opening" in MPV and A jumps to its end (pad_loop). Own pipe connection, polled 3 times a second.
fn player_loop(_app: AppHandle, sh: Arc<Shared>) {
    let mut cur_pipe = String::new();
    let mut cur_path = String::new();
    let mut mpv: Option<fx::Mpv> = None;
    let mut skips: Vec<fx::Skip> = vec![];
    let mut shown = Instant::now() - Duration::from_secs(5);
    loop {
        thread::sleep(Duration::from_millis(330));
        let pipe = sh.player_pipe.lock().unwrap().clone();
        if pipe.is_empty() {
            if mpv.take().is_some() {
                cur_pipe.clear();
                cur_path.clear();
                skips.clear();
            }
            *SKIP_NOW.lock().unwrap() = None;
            continue;
        }
        if pipe != cur_pipe || mpv.is_none() {
            mpv = fx::Mpv::open(&pipe);
            if mpv.is_none() {
                thread::sleep(Duration::from_millis(700));
                continue;
            }
            cur_pipe = pipe;
            cur_path.clear();
        }
        let m = mpv.as_mut().unwrap();
        let Ok(path) = m.get("path") else { mpv = None; continue };
        let path = path.as_str().unwrap_or("").to_string();
        if !path.is_empty() && path != cur_path {
            cur_path = path.clone();
            skips = fx::skips_for(&path);
        }
        let Ok(t) = m.get("time-pos") else { mpv = None; continue };
        let t = t.as_f64().unwrap_or(-1.0);
        let now = skips.iter().find(|s| t >= s.start && t < s.end - 2.0).cloned();
        if let Some(s) = &now {
            if shown.elapsed() > Duration::from_millis(900) {
                shown = Instant::now();
                let what = if s.kind == "ed" { fx::t("Abspann überspringen", "Skip ending") } else { fx::t("Opening überspringen", "Skip opening") };
                // top right (subtitles live at the bottom), a bit larger than MPV's normal messages (ASS tags through osd-ass-cc)
                // the key to press matches the device used last (keyboard: Enter, controller: A)
                let key = if keys::kbd() { "Enter" } else { "Ⓐ" };
                m.cmd(json!(["expand-properties", "show-text", format!("${{osd-ass-cc/0}}{{\\an9\\fs21\\bord1.2\\shad0\\3c&H000000&}}{key}  {what}  ▸"), 1200]));
            }
        }
        *SKIP_NOW.lock().unwrap() = now.map(|s| (s.kind, s.end));
    }
}

/// volume steps asked for with the D-pad in MPV (+ up, - down), sent one after another by vol_loop
static VOL_DELTA: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(0);

/// Sends the D-pad volume steps to the TV/soundbar through the Now Playing service (same as Now Playing ↑↓), one
/// step per press, in order, and shows the TV's new level in MPV.
fn vol_loop(_app: AppHandle, sh: Arc<Shared>) {
    loop {
        let d = VOL_DELTA.swap(0, SeqCst).clamp(-10, 10);
        if d == 0 {
            thread::sleep(Duration::from_millis(30));
            continue;
        }
        let (a, arrow) = if d > 0 { ("volup", "▲") } else { ("voldown", "▼") };
        let word = fx::t("Lautstärke", "Volume");
        player_osd(&sh, &format!("{word} {arrow}"));
        let np = sh.cfg.lock().unwrap().nowplaying.clone();
        let mut level: Option<String> = None;
        if !setup::get().ha.enabled {
            for _ in 0..d.abs() {
                let _ = sysvol::step(d > 0);
            }
            if let Ok((l, _)) = sysvol::get() {
                player_osd(&sh, &format!("{word} {arrow} {l}"));
            }
            continue;
        }
        for _ in 0..d.abs() {
            match ureq::get(&format!("{np}/cmd")).query("a", a).timeout(Duration::from_secs(5)).call() {
                Ok(r) => level = r.into_string().ok().and_then(|t| t.strip_prefix("ok ").map(|n| n.trim().to_string())),
                Err(e) => {
                    log(&format!("volume from MPV: {e}"));
                    player_osd(&sh, &fx::t("Lautstärke: keine Antwort vom TV", "Volume: no answer from the TV"));
                    level = None;
                    break;
                }
            }
        }
        if let Some(n) = level {
            player_osd(&sh, &format!("{word} {arrow} {n}"));
        }
    }
}

fn pad_loop(app: AppHandle, sh: Arc<Shared>) {
    let mut p = pad::Pad::new();
    let mut guide_since: Option<Instant> = None;
    let mut guide_fired = false;
    let mut kcache: (win::Hwnd, bool, Instant) = (0, false, Instant::now() - Duration::from_secs(5));
    let mut last_scroll = Instant::now();
    let mut connected_at: Option<Instant> = None;
    let (mut pads_at, mut pads_soon) = (Instant::now(), false);
    let mut gone_at: Option<Instant> = None;   // controller switched off (controller_off_tv_off)
    loop {
        thread::sleep(Duration::from_millis(16));
        let mut presses = p.poll();
        if !presses.is_empty() {
            keys::set_mode(&app, false);   // controller used: controller labels
        }
        keys::STREAM.store(sh.stream.load(SeqCst), std::sync::atomic::Ordering::Relaxed);
        hid::QUIET.store(sh.stream.load(SeqCst), std::sync::atomic::Ordering::Relaxed);
        // controller shortcuts typed on the keyboard (F1 = Xbox button; Enter/Up/Down while MPV is in front), see kbd_loop
        let from_kbd = keys::take();
        let kbd_only = presses.is_empty() && !from_kbd.is_empty();
        presses.extend(from_kbd);
        // controllers for the UI: at every change, batteries once a minute (right after connecting they read "unknown")
        let changed = p.take_changed();
        if changed || pads_at.elapsed() > Duration::from_secs(if pads_soon || bt::busy() { 3 } else { 60 }) {
            pads_soon = changed;
            pads_at = Instant::now();
            // in its own thread: asking Windows for the Bluetooth list must not delay a button press
            let (app, sh) = (app.clone(), sh.clone());
            thread::spawn(move || {
                static ONE: Mutex<()> = Mutex::new(());
                let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
                let l = pad::list(&bt::known());
                let old = std::mem::replace(&mut *sh.pads.lock().unwrap(), l.clone());
                if old != l {
                    log(&format!("controllers: {}", bt::short(&l)));
                    let _ = app.emit("pads", l);
                }
            });
        }
        if p.take_disconnected() {
            gone_at = Some(Instant::now());
        }
        if bt::busy() {
            gone_at = None;   // the controller screen is open (a controller being paired again goes off)
        }
        if gone_at.map_or(false, |t| t.elapsed() > Duration::from_secs(8)) {
            gone_at = None;
            controller_off_tv_off(&sh);
        }
        if p.take_reconnected() {
            gone_at = None;
            log("controller back after a dropout (falling asleep or radio): not counted as switching it on");
        }
        if p.take_connected() {
            gone_at = None;
            connected_at = Some(Instant::now());
            // a TV app is on screen (the controller had gone to sleep during the film): stay there
            if remote().session.is_some() {
                log("controller connected (TV app on screen, staying there)");
            } else {
                log("controller connected");
                wake_tv(&sh, "controller switched on", false);
            }
        }
        // Netflix / Prime Video on the TV: the controller is the remote, whatever window is in front on this PC
        if !sh.stream.load(SeqCst) && remote().session.is_some() {
            if presses.is_empty() {
                continue;
            }
            *sh.last_input.lock().unwrap() = Instant::now();
            let combo = p.holds(pad::VIEW | pad::MENU);
            // the press that switches a sleeping controller on is the Xbox button itself: that one does not leave the film
            let waking = connected_at.map_or(false, |t| t.elapsed() < Duration::from_millis(2500));
            if combo {
                tv_home(&app, &sh, "View+Menu");
                continue;
            }
            // Xbox button: back to HDMI 4 and the overlay over the home screen; its first row reopens the TV app
            // (2026-12-04, before: home screen only)
            if presses.contains(&"guide") && (!waking || kbd_only) {
                let src = remote().session.as_ref().map(|s| s.source.clone()).unwrap_or_default();
                let id = sh.cfg.lock().unwrap().tiles.iter().find(|t| t.kind == "tv_app" && t.source == src).map(|t| t.id.clone());
                tv_home(&app, &sh, "Guide button");
                let _ = app.emit("overlay", json!({ "id": id.clone().unwrap_or_default(), "tvapp": id.is_some(), "local": true }));
                log(&format!("overlay (Guide in TV app '{src}'): over the home screen"));
                continue;
            }
            let mut r = remote();
            r.pressed(Instant::now());
            for b in presses {
                if b == "x" {
                    // separate play and pause buttons on the LG side: alternate, starting with pause
                    if let Some(s) = r.session.as_mut() {
                        tv::button(if s.paused { "PLAY" } else { "PAUSE" });
                        s.paused = !s.paused;
                    }
                } else if let Some(k) = tv::map(b) {
                    tv::button(k);
                }
            }
            continue;
        }
        // Netflix inside Couch OS: every button except the Xbox button goes into the page
        if !sh.stream.load(SeqCst) && inapp::front() {
            let ry = p.right_y();
            if ry.abs() > 9000 && last_scroll.elapsed() > Duration::from_millis(45) {
                last_scroll = Instant::now();
                *sh.last_input.lock().unwrap() = Instant::now();
                inapp::eval(&app, &format!("__couch.scroll({})", -(ry as i32) * 90 / 32767));
            }
            if presses.is_empty() {
                continue;
            }
            if !presses.contains(&"guide") {
                *sh.last_input.lock().unwrap() = Instant::now();
                win::wake_display(false);
                if p.holds(pad::VIEW | pad::MENU) {
                    inapp::eval(&app, "__couch.hold()");
                    home(&app, &sh, "View+Menu");
                    continue;
                }
                if presses.contains(&"view") {
                    inapp_exit(&app, "View");
                    continue;
                }
                for b in presses {
                    inapp::eval(&app, &format!("__couch.press('{b}')"));
                }
                continue;
            }
        }
        presses.retain(|b| !matches!(*b, "lt" | "rt")); // triggers only mean something to the TV
        // during a game stream a short Guide press belongs to Steam on the gaming PC; holding it ~0.9 s opens our overlay
        if p.holds(pad::GUIDE) {
            guide_since.get_or_insert_with(Instant::now);
        } else {
            guide_since = None;
            guide_fired = false;
        }
        if !guide_fired
            && sh.stream.load(SeqCst)
            && guide_since.map_or(false, |t| t.elapsed() >= Duration::from_millis(900))
            && win::foreground() != sh.hwnd.load(SeqCst)
        {
            guide_fired = true;
            *sh.last_input.lock().unwrap() = Instant::now();
            open_overlay(&app, &sh, "Guide held during stream");
            continue;
        }
        // web page driven by the controller (Seanime): right stick scrolls, buttons become keys
        let ry = p.right_y();
        if (!presses.is_empty() || ry.abs() > 9000) && kcache.2.elapsed() > Duration::from_millis(120) {
            kcache = (win::foreground(), pad_keys_front(&sh), Instant::now());
        }
        let keys_on = kcache.1 && kcache.0 == win::foreground() && !sh.stream.load(SeqCst);
        if keys_on && ry.abs() > 9000 && last_scroll.elapsed() > Duration::from_millis(45) {
            last_scroll = Instant::now();
            // faster the further the stick is pushed; up on the stick = scroll up
            let step = (ry as i32 * 120 / 32767).clamp(-120, 120);
            win::wheel(step);
            *sh.last_input.lock().unwrap() = Instant::now();
        }
        if presses.is_empty() {
            continue;
        }
        if presses.contains(&"guide") {
            wake_tv(&sh, "Guide button", true);
        }
        // watching an episode (MPV in front): D-pad up/down = TV/soundbar volume (held = repeats); MPV itself ignores them
        if !sh.stream.load(SeqCst) && player_in_front(&sh) {
            let d: i32 = presses.iter().map(|b| match *b { "up" => 1, "down" => -1, _ => 0 }).sum();
            if d != 0 {
                *sh.last_input.lock().unwrap() = Instant::now();
                VOL_DELTA.fetch_add(d, SeqCst);
            }
            // A: skip the opening/ending while its prompt shows, otherwise play/pause (MPV's own A is "ignore")
            if presses.contains(&"a") {
                *sh.last_input.lock().unwrap() = Instant::now();
                let skip = SKIP_NOW.lock().unwrap().take();
                match skip {
                    Some((kind, end)) => {
                        mpv_send(&sh, json!(["set_property", "time-pos", end]));
                        player_osd(&sh, &if kind == "ed" { fx::t("Abspann übersprungen", "Ending skipped") } else { fx::t("Opening übersprungen", "Opening skipped") });
                        pad::rumble(vec![(0, 0x6000, 50)]);
                        log(&format!("skipped {kind} to {end:.0} s"));
                    }
                    None => mpv_send(&sh, json!(["cycle", "pause"])),
                }
            }
        }
        if keys_on && !kbd_only && !presses.contains(&"guide") {
            *sh.last_input.lock().unwrap() = Instant::now();
            win::wake_display(false);
            if presses.contains(&"view") {
                if let Some(a) = sh.active.lock().unwrap().take() {
                    close_app(&a.watch);
                }
                home(&app, &sh, "View in controller-driven app");
                continue;
            }
            for b in &presses {
                // F24 (no function anywhere) right before each key tells webnav that this key came from the
                // controller, so Seanime's help line shows controller buttons (webnav/nav.js, 2026-11-18)
                if matches!(*b, "up" | "down" | "left" | "right" | "a" | "b" | "x" | "y" | "lb" | "rb" | "menu") {
                    win::key_tap(&[0x87]);
                }
                match *b {
                    "up" => win::key_tap(&[0x26]),
                    "down" => win::key_tap(&[0x28]),
                    "left" => win::key_tap(&[0x25]),
                    "right" => win::key_tap(&[0x27]),
                    "a" => win::key_tap(&[0x0D]),          // Enter
                    "b" => win::key_tap(&[0x12, 0x25]),    // Alt+Left = back
                    "x" => win::key_tap(&[0x1B]),          // Esc = close a dialog
                    "y" => win::key_tap(&[0x20]),          // Space = page down
                    "lb" => win::key_tap(&[0x10, 0x09]),   // Shift+Tab
                    "rb" => win::key_tap(&[0x09]),         // Tab
                    "menu" => win::key_tap(&[0x24]),       // Home = top of the page
                    _ => {}
                }
            }
            continue;
        }
        let idle = {
            let mut li = sh.last_input.lock().unwrap();
            let e = li.elapsed();
            *li = Instant::now();
            e
        };
        let nudge = idle > Duration::from_secs(50);
        win::wake_display(nudge);
        if nudge {
            win::park_cursor(); // the wake nudge must not leave a visible pointer behind
        }
        let own = sh.hwnd.load(SeqCst);
        if win::foreground() == own {
            // Xbox button in the launcher itself (home, hub, Now Playing) = the overlay as a quick menu (2026-12-04);
            // not while the TV is off / elsewhere: then that press only turns it on (wake_tv above)
            if presses.contains(&"guide") && tv_elsewhere(&sh) {
                presses.retain(|b| *b != "guide");
            }
            // whose press it was: the controller screen lights up that one
            if bt::busy() && !kbd_only {
                let _ = app.emit("padwho", pad::LAST.load(std::sync::atomic::Ordering::Relaxed));
            }
            for b in presses {
                let _ = app.emit("pad", b);
            }
            continue;
        }
        // Launcher is in the background: only a few shortcuts, never during a Moonlight stream
        if sh.stream.load(SeqCst) {
            continue;
        }
        let combo = p.holds(pad::VIEW | pad::MENU);
        let web = sh
            .active
            .lock()
            .unwrap()
            .as_ref()
            .filter(|a| a.kind == "web_app")
            .map(|a| (a.watch.clone(), a.close_on_b));
        // Guide over a running app (Kodi, Edge app, Moonlight menu): open the overlay instead of jumping home
        if presses.contains(&"guide") && !combo && sh.active.lock().unwrap().is_some() {
            open_overlay(&app, &sh, "Guide button");
            continue;
        }
        if presses.contains(&"guide") || combo {
            if let Some((w, _)) = &web {
                close_app(w);
                *sh.active.lock().unwrap() = None;
            }
            home(&app, &sh, if combo { "View+Menu" } else { "Guide button" });
        } else if presses.contains(&"b") {
            if let Some((w, true)) = &web {
                if app_in_front(&sh) {
                    close_app(w);
                    *sh.active.lock().unwrap() = None;
                    home(&app, &sh, "B in web app");
                }
            }
        }
    }
}

/// Real keyboard presses (keys.rs hook): marks the keyboard as the device in use and turns the controller
/// shortcuts the launcher owns into presses for pad_loop: F1 / Browser-Home = Xbox button (overlay over an app,
/// wakes the TV; passed to the game during a stream); while MPV is in front Enter = A (skip opening/ending or
/// play/pause) and Up/Down = TV/soundbar volume (MPV's own Enter/Up/Down are `ignore` in input.conf).
/// Held keys repeat like the D-pad (first repeat after 420 ms, then every 140 ms); Enter does not repeat.
/// Esc held for 2 s = Xbox button too (2026-11-21, user request): wakes the TV with Szene Couch when it is off or on
/// another input, opens the overlay over an app; on the home screen (TV on HDMI 4, launcher in front) it asks whether
/// to turn everything off (UI event "eschold"). keys.rs holds the real Esc back from the apps; a short press is sent
/// on as an ordinary Esc when the key is released, so a hold never also means "back".
fn kbd_loop(app: AppHandle, sh: Arc<Shared>) {
    let rx = keys::start();
    let mut held: Vec<u32> = vec![];
    let mut next_rep = Instant::now();
    let mut esc_since: Option<Instant> = None;   // Esc pressed and not released yet; fires once per hold
    let mut esc_at: Option<Instant> = None;      // for the log: when Esc went down
    let mut esc_back = false;                    // the current Esc press is held back (keys.rs) and not used up yet
    let mut esc_reps = (0u32, 0u32);             // for the log: Esc repeats seen (held back, passed through)
    let mut first_key_logged = false;
    loop {
        // wake up every 100 ms while Esc is held, so the hold is noticed even if the keyboard sends no repeats
        let ev = match rx.recv_timeout(Duration::from_millis(100)) {
            Ok(e) => Some(e),
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => None,
            Err(_) => break,
        };
        if esc_since.map_or(false, |t| t.elapsed() >= ESC_HOLD) {
            esc_since = None;
            esc_back = false;   // used up by the hold: no Esc for the app on release
            if !sh.stream.load(SeqCst) {
                if win::foreground() == sh.hwnd.load(SeqCst) && (tv_on_hdmi4(&sh) || !setup::get().ha.enabled) {
                    log("Esc held 2 s on the home screen -> ask to turn off");
                    let _ = app.emit("eschold", ());
                } else {
                    log("Esc held 2 s -> Xbox button");
                    keys::push("guide");
                }
            }
        }
        let Some((vk, down, held_back)) = ev else { continue };
        if !first_key_logged {
            first_key_logged = true;
            log(&format!("keyboard: first real key since start (vk {vk:#x})"));
        }
        if !down {
            held.retain(|&k| k != vk);
            if vk == keys::VK_ESCAPE {
                log(&format!("Esc up after {} ms ({} repeats held back, {} passed)", esc_at.map_or(0, |t| t.elapsed().as_millis()), esc_reps.0, esc_reps.1));
                esc_reps = (0, 0);
                if esc_back && keys::REMOTE.load(SeqCst) {
                    keys::push("b"); // TV app on screen: Esc = back on the TV
                } else if esc_back {
                    win::key_tap(&[0x1B]);   // short press: the app gets its Esc now (injected, so the hook lets it pass)
                }
                esc_since = None;
                esc_at = None;
                esc_back = false;
            }
            continue;
        }
        let repeat = held.contains(&vk);
        if repeat && vk == keys::VK_ESCAPE {
            if held_back { esc_reps.0 += 1 } else { esc_reps.1 += 1 }
        }
        if !repeat {
            held.push(vk);
            if vk == keys::VK_ESCAPE {
                log(if held_back { "Esc down" } else { "Esc down (passed through)" });
                esc_since = if held_back { Some(Instant::now()) } else { None };
                esc_at = Some(Instant::now());
                esc_back = held_back;
            }
        }
        keys::set_mode(&app, true);
        let stream = sh.stream.load(SeqCst);
        if keys::is_home(vk) {
            if !repeat && !stream {
                keys::push("guide");
            }
            continue;
        }
        // TV app on screen: the keyboard is the remote too (keys.rs keeps these keys from the hidden launcher)
        if !stream && keys::REMOTE.load(SeqCst) {
            if let Some(b) = keys::remote_key(vk) {
                let now = Instant::now();
                let moves = matches!(b, "up" | "down" | "left" | "right" | "lt" | "rt");
                if !repeat || (moves && now >= next_rep) {
                    next_rep = now + Duration::from_millis(if repeat { 140 } else { 420 });
                    keys::push(b);
                }
            }
            continue;
        }
        if stream || !player_in_front(&sh) {
            continue;
        }
        match vk {
            keys::VK_RETURN if !repeat => keys::push("a"),
            keys::VK_UP | keys::VK_DOWN => {
                let now = Instant::now();
                if repeat && now < next_rep {
                    continue;
                }
                next_rep = now + Duration::from_millis(if repeat { 140 } else { 420 });
                keys::push(if vk == keys::VK_UP { "up" } else { "down" });
            }
            _ => {}
        }
    }
}

const ESC_HOLD: Duration = Duration::from_millis(2000);

fn status_loop(app: AppHandle, sh: Arc<Shared>) {
    // The Now Playing service counts "show Now Playing" requests (playback started on this PC, or /open);
    // a new count brings the launcher to the front with its Now Playing view (never over a stream).
    let mut seen_seq: Option<i64> = None;
    loop {
        if let Some(seq) = sh.status.lock().unwrap().get("open_seq").and_then(|v| v.as_i64()) {
            if seen_seq.map_or(false, |s| seq > s) {   // lower = service restarted, just re-sync
                if LOCAL_NP_AT.lock().unwrap().map_or(false, |t| t.elapsed() < Duration::from_secs(90)) {
                    log("now playing request from the service skipped (local playback start already shown)");
                } else if sh.stream.load(SeqCst) {
                    log("now playing requested, but a stream is running – ignored");
                } else {
                    home(&app, &sh, "now playing");
                    let _ = app.emit("nowplaying", ());
                }
            }
            seen_seq = Some(seq);
        }
        let np = sh.cfg.lock().unwrap().nowplaying.clone();
        if !setup::get().ha.enabled {
            // no Home Assistant: the gaming PC is asked directly, everything about the TV stays unknown
            let g = &setup::get().gaming;
            let pc = g.enabled && port_up(&format!("{}:47989", if g.ip.is_empty() { &g.host } else { &g.ip }));
            *sh.status.lock().unwrap() = json!({ "service": true, "ha": false, "tv": null, "source": null, "weather": null, "gamepc": pc, "spotify": null });
            let _ = app.emit("status", status_json(&sh));
            thread::sleep(Duration::from_secs(4));
            continue;
        }
        let v = match ureq::get(&format!("{np}/ha/status")).timeout(Duration::from_secs(4)).call() {
            Ok(r) => r.into_string().ok().and_then(|s| serde_json::from_str::<Value>(&s).ok()).map(|mut v| {
                if let Value::Object(m) = &mut v {
                    m.insert("service".into(), json!(true));
                }
                v
            }),
            Err(_) => None,
        }
        .unwrap_or_else(|| json!({ "service": false }));
        if v.get("tv").and_then(|t| t.as_str()).map_or(false, |t| !matches!(t, "off" | "unavailable" | "unknown" | "")) && !going_off() {
            *TV_SEEN_ON.lock().unwrap() = Some(Instant::now());
        }
        *sh.status.lock().unwrap() = v;
        let _ = app.emit("status", status_json(&sh));
        thread::sleep(Duration::from_secs(4));
    }
}

/// last time the local Spotify session reported a playback start (and the view was shown for it)
static LOCAL_NP_AT: Mutex<Option<Instant>> = Mutex::new(None);

/// Spotify on this PC through the Windows media session (media.rs): reads it twice a second, pushes a status event
/// the moment something changes (mini player, tile line, idle clock follow at once), and opens the Now Playing view
/// when playback starts here, like the service did after HA's 10-30 s delay.
fn media_loop(app: AppHandle, sh: Arc<Shared>) {
    let mut p = media::Poller::new();
    let mut last = p.poll();
    let mut stopped = Instant::now() - Duration::from_secs(60);
    let mut pending: Option<Instant> = None;
    loop {
        thread::sleep(Duration::from_millis(if last.present { 500 } else { 1500 }));
        let n = p.poll();
        let started = n.playing && !last.playing;
        if !n.playing && last.playing {
            stopped = Instant::now();
        }
        // a start after at least 4 s of silence (skips the short gaps of a track change); it counts only once this
        // PC really plays it (audible within 5 s) - otherwise the app is just the remote for the desk or the phone
        if started && stopped.elapsed() > Duration::from_secs(4) {
            pending = Some(Instant::now());
        }
        if let Some(p) = pending {
            if !n.playing {
                pending = None;
            } else if media::audible() {
                pending = None;
                *LOCAL_NP_AT.lock().unwrap() = Some(Instant::now());
                if sh.stream.load(SeqCst) {
                    log("now playing: local playback started during a stream - ignored");
                } else if sh.active.lock().unwrap().is_some() {
                    log("now playing: local playback started while an app is open - view not forced");
                } else {
                    log(&format!("now playing -> view (local playback started: {} - {})", n.title, n.artist));
                    home(&app, &sh, "now playing");
                    let _ = app.emit("nowplaying", ());
                }
            } else if p.elapsed() > Duration::from_secs(5) {
                pending = None;
                log(&format!("now playing: '{}' plays on another device (silent here) - no view", n.title));
            }
        }
        let changed = n.playing != last.playing || n.title != last.title || n.artist != last.artist || n.present != last.present;
        last = n;
        if changed {
            let _ = app.emit("status", status_json(&sh));
        }
    }
}

fn config_loop(app: AppHandle, sh: Arc<Shared>) {
    loop {
        thread::sleep(Duration::from_secs(2));
        let m = config::mtime();
        if m != *sh.cfg_mtime.lock().unwrap() {
            reload(&app, &sh);
        }
    }
}

fn api_token() -> String {
    let p = data_dir().join("launcher_api_token.txt");
    if let Ok(t) = std::fs::read_to_string(&p) {
        let t = t.trim().to_string();
        if t.len() >= 32 {
            return t;
        }
    }
    use std::hash::{BuildHasher, Hasher};
    let nanos = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default().as_nanos() as u64;
    let mut t = String::new();
    for i in 0..4u64 {
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        h.write_u64(nanos ^ (i.wrapping_mul(0x9E37_79B9_7F4A_7C15)) ^ std::process::id() as u64);
        t.push_str(&format!("{:016x}", h.finish()));
    }
    let _ = std::fs::write(&p, &t);
    log("api: new token written");
    t
}

fn api_loop(app: AppHandle, sh: Arc<Shared>) {
    let token = format!("Bearer {}", api_token());
    let addr = format!("{}:{API_PORT}", if setup::get().api_lan { "0.0.0.0" } else { "127.0.0.1" });
    let server = match tiny_http::Server::http(&addr) {
        Ok(s) => s,
        Err(e) => {
            log(&format!("api: cannot listen on {addr}: {e}"));
            return;
        }
    };
    log(&format!("api: listening on {addr}"));
    let ctype = tiny_http::Header::from_bytes(&b"Content-Type"[..], &b"application/json"[..]).unwrap();
    for mut req in server.incoming_requests() {
        let authed = req.headers().iter().any(|h| h.field.equiv("Authorization") && h.value.as_str() == token);
        let (code, body) = if !authed {
            (401, json!({ "error": "unauthorized" }))
        } else {
            let url = req.url().split('?').next().unwrap_or("").to_string();
            match (req.method().clone(), url.as_str()) {
                (tiny_http::Method::Get, "/v1/status") => (200, status_json(&sh)),
                (tiny_http::Method::Post, "/v1/home") => {
                    home(&app, &sh, "API");
                    (200, json!({ "ok": true }))
                }
                (tiny_http::Method::Post, "/v1/launch") => {
                    let mut s = String::new();
                    let _ = req.as_reader().take(4096).read_to_string(&mut s);
                    let id = serde_json::from_str::<Value>(&s)
                        .ok()
                        .and_then(|v| v.get("tile").and_then(|t| t.as_str()).map(String::from))
                        .unwrap_or_default();
                    match launch(&app, &sh, &id, true, None) {
                        Ok(m) => (200, json!({ "ok": true, "message": m })),
                        Err(e) => (400, json!({ "ok": false, "error": e })),
                    }
                }
                _ => (404, json!({ "error": "not found" })),
            }
        };
        let _ = req.respond(tiny_http::Response::from_string(body.to_string()).with_status_code(code).with_header(ctype.clone()));
    }
}

/// The pages are drawn for a 16:9 TV. On any other screen they get a centred 16:9 area, the rest stays black.
fn fit_16x9(w: &tauri::WebviewWindow) {
    static FITTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    let Ok(s) = w.inner_size() else { return };
    let Some((x, y, cw, ch)) = box_16x9(s.width, s.height, FITTED.load(SeqCst)) else { return };
    FITTED.store(true, SeqCst);
    let v: &tauri::Webview = w.as_ref();
    let r = v.set_bounds(tauri::Rect { position: tauri::PhysicalPosition::new(x as i32, y as i32).into(), size: tauri::PhysicalSize::new(cw, ch).into() });
    log(&format!("screen {}x{}: picture {cw}x{ch} in the middle {}", s.width, s.height, r.err().map(|e| e.to_string()).unwrap_or_default()));
}
/// (x, y, width, height), None = leave the webview alone (a 16:9 screen that was never fitted)
fn box_16x9(w: u32, h: u32, fitted: bool) -> Option<(u32, u32, u32, u32)> {
    let (a, b) = (w as u64 * 9, h as u64 * 16);
    if w == 0 || h == 0 || (!fitted && a.abs_diff(b) * 100 < b) {
        return None;
    }
    let (cw, ch) = if a > b { ((h as u64 * 16 / 9) as u32, h) } else { (w, (w as u64 * 9 / 16) as u32) };
    Some(((w - cw) / 2, (h - ch) / 2, cw, ch))
}
#[cfg(test)]
#[test]
fn other_screens_get_a_16x9_box() {
    for (w, h) in [(3840, 2160), (1920, 1080), (1366, 768)] {
        assert_eq!(box_16x9(w, h, false), None);
    }
    assert_eq!(box_16x9(1024, 768, false), Some((0, 96, 1024, 576)));
    assert_eq!(box_16x9(2560, 1080, false), Some((320, 0, 1920, 1080)));
    assert_eq!(box_16x9(1920, 1080, true), Some((0, 0, 1920, 1080)));
}

fn main() {
    // after the wizard the launcher starts itself again: wait for the old one to be gone
    let after = std::env::args().any(|a| a == "--after-setup");
    let t0 = Instant::now();
    while !win::single_instance("Local\\CouchOS-Launcher") {
        if !after || t0.elapsed() > Duration::from_secs(10) {
            return;
        }
        thread::sleep(Duration::from_millis(200));
    }
    let st = setup::get();
    let wizard = !st.locked && (!st.done || std::env::args().any(|a| a == "--setup"));
    log("launcher starting");
    // a film rate left over from a crash mid-film
    std::thread::spawn(|| display::restore(true));
    let (cfg, err) = match config::load() {
        Ok(c) => (c, None),
        Err(e) => {
            log(&format!("tiles.json error: {e}"));
            (Config::default(), Some(e))
        }
    };
    let sh = Arc::new(Shared {
        cfg: Mutex::new(cfg),
        cfg_err: Mutex::new(err),
        cfg_mtime: Mutex::new(config::mtime()),
        active: Mutex::new(None),
        status: Mutex::new(json!({ "service": false })),
        last_input: Mutex::new(Instant::now()),
        pads: Mutex::new(json!([])),
        last_home: Mutex::new(Instant::now()),
        stream: AtomicBool::new(false),
        hwnd: AtomicIsize::new(0),
        active_pids: Mutex::new(vec![]),
        player_pids: Mutex::new(vec![]),
        player_pipe: Mutex::new(String::new()),
    });
    let sh2 = sh.clone();
    // engine switches of the main page for tests (tauri.conf.json additionalBrowserArgs is what normally counts)
    let mut ctx = tauri::generate_context!();
    if let (Ok(a), Some(w)) = (std::env::var("COUCHOS_WV_ARGS"), ctx.config_mut().app.windows.first_mut()) {
        w.additional_browser_args = Some(a);
    }
    if wizard {
        log("setup wizard");
        if let Some(w) = ctx.config_mut().app.windows.first_mut() {
            w.url = tauri::WebviewUrl::App("setup.html".into());
        }
    }
    // the pages know the setup from their first line on (only the launcher's own pages, never a web app's)
    let facts = format!("if (/(^|\\.)tauri\\.localhost$/.test(location.hostname)) window.COUCH_SETUP = {};", st.page());
    tauri::Builder::default()
        .plugin(tauri::plugin::Builder::<tauri::Wry>::new("couch-setup").js_init_script(facts).build())
        .manage(sh.clone())
        .register_asynchronous_uri_scheme_protocol("wall", |_, req, reply| { thread::spawn(move || reply.respond(walls::serve(&req))); })
        .invoke_handler(tauri::generate_handler![get_config, get_status, launch_tile, action, ui_ready, wallpapers, wallpaper, walls::wallpaper_play, walls::ui_log, save_tiles,
            save_tile, delete_tile, save_presets, list_programs, np_state, np_cover, np_cmd, jam, anime_feed, anime_play, anime_library, anime_show, anime_seen, dl::anime_dl_list, dl::anime_dl_search, dl::anime_dl, dl::anime_refresh, hub::anime_hub_home, hub::anime_hub_lists, hub::anime_hub_browse, hub::anime_hub_media, hub::anime_hub_set, hub::anime_hub_calendar, anime_seanime, audio_watch, lyrics, rumble, pads_view, pads_search, pads_forget, ui_lang, overlay_shot, overlay_ready, overlay_resume, overlay_quit, overlay_snap, ov_volume,
            wizard::wiz_get, wizard::wiz_ha_connect, wizard::wiz_ha_entities, wizard::wiz_find_pc, wizard::wiz_pick, wizard::wiz_save, wizard::wiz_open])
        .setup(move |app| {
            let h = app.handle().clone();
            if let Some(w) = app.get_webview_window("main") {
                if let Ok(hw) = w.hwnd() {
                    sh2.hwnd.store(hw.0 as isize, SeqCst);
                }
                fit_16x9(&w);
                let w2 = w.clone();
                w.on_window_event(move |e| {
                    if matches!(e, tauri::WindowEvent::Resized(_)) {
                        fit_16x9(&w2);
                    }
                });
            }
            let spawn = |f: fn(AppHandle, Arc<Shared>)| {
                let (h, s) = (h.clone(), sh2.clone());
                thread::spawn(move || f(h, s));
            };
            let _ = std::fs::create_dir_all(wallpaper_dir());
            let _ = std::fs::create_dir_all(st.home().join("logs"));
            // live wallpapers are read by the page through the asset protocol: only this folder
            let _ = app.asset_protocol_scope().allow_directory(wallpaper_dir(), true);
            spawn(pad_loop);
            thread::spawn(hid::run); // PlayStation and Switch controllers
            if wizard {
                return Ok(()); // only the wizard page and the controllers
            }
            let fresh = update::version_changed(); // after an update the service must run its new script
            if st.ha.enabled && st.ha.start_service {
                thread::spawn(move || wizard::start_service(fresh));
            }
            let uh = h.clone();
            thread::spawn(move || update::run(uh));
            spawn(watcher);
            spawn(kbd_loop);
            spawn(status_loop);
            spawn(config_loop);
            spawn(api_loop);
            spawn(media_loop);
            spawn(vol_loop);
            spawn(tv_loop);
            spawn(player_loop);
            win::watch_display_state(); // screen on/off -> TV off instead of "No signal" (screen_off_tv_off)
            let ah = h.clone();
            thread::spawn(move || audio::run(ah));
            let dh = h.clone();
            if st.anime.enabled && st.anime.downloads {
                thread::spawn(dl::auto_loop); // new episodes of Watching shows, every 15 min
            }
            if st.anime.enabled {
            let gh = h.clone();
            thread::spawn(move || signin::watch_loop(gh)); // Seanime signed out of AniList? remember, then catch up (signin.rs)
            thread::spawn(move || dl::watch_loop(dh)); // a download finished -> library scan + UI reload (dl.rs)
            }
            let wsh = sh2.clone();
            thread::spawn(move || walls::prep_loop(wsh)); // playback copies of new live wallpapers (walls.rs)
            Ok(())
        })
        .run(ctx)
        .expect("Couch OS failed to start");
}
