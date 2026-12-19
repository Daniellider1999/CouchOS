//! Web apps inside the launcher (2026-11-30): a full-screen WebView2 window that belongs to Couch OS, with its own
//! profile, the Couch OS controls injected (`ui/netflix.js`) and the controller sent straight into the page.
//! Used by tiles of type "inapp" (Netflix). The page has no access to the launcher's commands (capabilities list only
//! the main window); it can only send short messages through its title: volume step, exit, log line.
//!
//! Tiles with `"browser": "edge"` (2026-12-04) get the same page, script and messages in a real full-screen Edge window
//! instead, driven over the DevTools protocol on a local port (module `edge` below): Netflix froze for a moment every few
//! seconds inside the WebView2 window (same engine version, same flags, with or without our script) but plays smoothly
//! in Edge's own window.

use serde_json::Value;
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering::SeqCst};
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const LABEL: &str = "inapp";
const SCRIPT: &str = include_str!("../../ui/netflix.js");

static HWND: AtomicIsize = AtomicIsize::new(0);
/// a window is being created (tile pressed twice, API + tile)
static OPENING: AtomicBool = AtomicBool::new(false);

pub fn window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(LABEL)
}

pub fn alive(app: &AppHandle) -> bool {
    OPENING.load(SeqCst) || window(app).is_some() || edge::on()
}

/// the window is in front (cheap: compares window handles)
pub fn front() -> bool {
    let h = HWND.load(SeqCst);
    h != 0 && crate::win::foreground() == h
}

pub fn eval(app: &AppHandle, js: &str) {
    if edge::on() {
        edge::call("Runtime.evaluate", serde_json::json!({ "expression": format!("window.__couch&&({js})") }));
    } else if let Some(w) = window(app) {
        let _ = w.eval(format!("window.__couch&&({js})"));
    }
}

pub fn raise(app: &AppHandle) -> bool {
    if edge::on() {
        edge::find_window();
        crate::win::force_foreground(HWND.load(SeqCst));
    } else {
        let Some(w) = window(app) else { return false };
        crate::win::force_foreground(HWND.load(SeqCst));
        let _ = w.set_focus();
    }
    crate::win::park_cursor();
    eval(app, "__couch.resume()");
    true
}

pub fn close(app: &AppHandle) {
    HWND.store(0, SeqCst);
    std::thread::spawn(|| crate::display::restore(false)); // the refresh rate a film had switched to
    edge::close();
    if let Some(w) = window(app) {
        let _ = w.destroy();
    }
}

/// Open (or bring back) the app. Returns at once; the window is built on its own thread, because building a window
/// inside a Tauri command blocks the main thread it needs.
pub fn open(app: &AppHandle, id: &str, url: &str, in_edge: bool, on_fail: fn(&AppHandle, String)) -> Result<(), String> {
    if raise(app) {
        return Ok(());
    }
    let target: tauri::Url = url.parse().map_err(|_| format!("Adresse prüfen, z. B. {url}"))?;
    if OPENING.swap(true, SeqCst) {
        return Ok(());
    }
    let (app, id) = (app.clone(), id.to_string());
    if in_edge {
        let url = target.to_string();
        std::thread::spawn(move || {
            if let Err(e) = edge::open(&app, &id, &url) {
                OPENING.store(false, SeqCst);
                on_fail(&app, e);
            }
        });
        return Ok(());
    }
    std::thread::spawn(move || {
        let dir = crate::data_dir().join("web").join(format!("{id}-inapp"));
        let h = app.clone();
        // A/B switch, no rebuild: file inapp-noscript in %LOCALAPPDATA%\CouchOS = the page without the Couch OS controls
        let bare = crate::data_dir().join("inapp-noscript").exists();
        if bare {
            crate::log(&format!("{id}: without the Couch OS script (inapp-noscript)"));
        }
        let built = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::External(target))
            .title("Couch OS Netflix")
            .initialization_script(if bare { "" } else { SCRIPT })
            .data_directory(dir)
            .background_color(tauri::window::Color(0, 0, 0, 255))
            .decorations(false)
            .skip_taskbar(true)
            .fullscreen(true)
            .focused(true)
            .on_navigation(|u| u.scheme() == "https" || u.as_str() == "about:blank")
            .on_document_title_changed(move |_w, t| message(&h, &t))
            .build();
        match built {
            Ok(w) => {
                if let Ok(hw) = w.hwnd() {
                    HWND.store(hw.0 as isize, SeqCst);
                }
                OPENING.store(false, SeqCst);
                crate::log(&format!("{id}: window open"));
                std::thread::sleep(Duration::from_millis(150));
                raise(&app);
            }
            Err(e) => {
                OPENING.store(false, SeqCst);
                on_fail(&app, format!("Start fehlgeschlagen: {e}"));
            }
        }
    });
    Ok(())
}

/// A real mouse click (or only a move) at CSS pixels inside the page, through the browser's own input pipeline: the page
/// sees a trusted event with user activation. The pointer then leaves, so no hover preview opens.
fn mouse(app: &AppHandle, x: i64, y: i64, click: bool) {
    if !(0..10000).contains(&x) || !(0..10000).contains(&y) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let ev = |kind: &str, x: i64, y: i64, extra: &str| cdp(&app, format!(r#"{{"type":"{kind}","x":{x},"y":{y}{extra}}}"#));
        ev("mouseMoved", x, y, "");
        if click {
            std::thread::sleep(Duration::from_millis(30));
            ev("mousePressed", x, y, r#","button":"left","buttons":1,"clickCount":1"#);
            std::thread::sleep(Duration::from_millis(50));
            ev("mouseReleased", x, y, r#","button":"left","clickCount":1"#);
            std::thread::sleep(Duration::from_millis(60));
            ev("mouseMoved", 1, 1, "");
        }
    });
}

fn cdp(app: &AppHandle, params: String) {
    if edge::on() {
        if let Ok(p) = serde_json::from_str::<Value>(&params) {
            edge::call("Input.dispatchMouseEvent", p);
        }
        return;
    }
    let Some(w) = window(app) else { return };
    let _ = w.with_webview(move |pw| unsafe {
        let p = windows::core::HSTRING::from(params);
        let r = pw
            .controller()
            .CoreWebView2()
            .and_then(|c| c.CallDevToolsProtocolMethod(windows::core::w!("Input.dispatchMouseEvent"), &p, None));
        if let Err(e) = r {
            crate::log(&format!("inapp mouse: {e}"));
        }
    });
}

/// "couch!<n>!{json}" from the page; anything else is an ordinary page title
fn message(app: &AppHandle, title: &str) {
    let Some(v) = parse(title) else { return };
    // the browser may report one title twice
    static LAST: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());
    {
        let mut l = LAST.lock().unwrap();
        if *l == title {
            return;
        }
        *l = title.to_string();
    }
    match v["a"].as_str() {
        Some("vol") => crate::inapp_volume(v["d"].as_i64().unwrap_or(0).signum() as i32),
        Some("click") => mouse(app, v["x"].as_i64().unwrap_or(-1), v["y"].as_i64().unwrap_or(-1), true),
        Some("move") => mouse(app, 60, 60, false),
        Some("fps") => {
            let f = v["f"].as_f64().unwrap_or(0.0);
            std::thread::spawn(move || crate::display::match_fps(f));
        }
        Some("exit") => {
            let app = app.clone();
            std::thread::spawn(move || crate::inapp_exit(&app, "B"));
        }
        Some("log") => {
            let t: String = v["t"].as_str().unwrap_or("").chars().filter(|c| !c.is_control()).take(300).collect();
            crate::log(&format!("netflix page: {t}"));
        }
        _ => {}
    }
}

fn parse(title: &str) -> Option<Value> {
    let (_, j) = title.strip_prefix("couch!")?.split_once('!')?;
    serde_json::from_str(j).ok()
}

/// The page in a real Edge window (tiles with `"browser": "edge"`): Edge started with its own profile and a DevTools
/// port on 127.0.0.1, our script added through `Page.addScriptToEvaluateOnNewDocument`, its messages sent through the
/// binding `__couchSend` (`Runtime.bindingCalled`), JS and mouse input sent as DevTools calls. One thread owns the socket:
/// it sends what `call` queued and reads events, so nothing else ever blocks on Edge.
pub(crate) mod edge {
    use serde_json::{json, Value};
    use std::io::{Read, Write};
    use std::net::TcpStream;
    use std::sync::atomic::{AtomicU32, AtomicU64, Ordering::SeqCst};
    use std::sync::{mpsc, Mutex};
    use std::time::{Duration, Instant};

    /// local only; Edge refuses connections from other machines on this port
    const PORT: u16 = 9233;
    static TX: Mutex<Option<mpsc::Sender<String>>> = Mutex::new(None);
    static PID: AtomicU32 = AtomicU32::new(0);
    static ID: AtomicU64 = AtomicU64::new(1);

    pub fn on() -> bool {
        TX.lock().unwrap().is_some()
    }

    pub fn call(method: &str, params: Value) {
        let msg = json!({ "id": ID.fetch_add(1, SeqCst), "method": method, "params": params }).to_string();
        if let Some(tx) = TX.lock().unwrap().as_ref() {
            let _ = tx.send(msg);
        }
    }

    /// Edge's top-level window, once it shows (for raise / front)
    pub fn find_window() {
        let pid = PID.load(SeqCst);
        if pid != 0 {
            if let Some(w) = crate::win::windows_of(&[pid]).first() {
                super::HWND.store(*w as isize, SeqCst);
            }
        }
    }

    /// Edge closes itself (no "restore pages?" bubble next time); if it hangs it is ended after 5 s
    pub fn close() {
        if !on() {
            return;
        }
        call("Browser.close", json!({}));
        let pid = PID.load(SeqCst);
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(5));
            if pid != 0 && PID.load(SeqCst) == pid {
                kill(pid);
            }
        });
    }

    fn kill(pid: u32) {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(0x0800_0000)
            .output();
    }

    /// Edge windows of this profile from before (a crash, a test): they would take over the start without the port
    fn end_leftovers(dir: &str) {
        use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
        let mut sys = System::new();
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_cmd(UpdateKind::Always));
        let want = format!("--user-data-dir={}", dir.to_lowercase());
        for (pid, p) in sys.processes() {
            if p.name().to_string_lossy().to_lowercase() != "msedge.exe" {
                continue;
            }
            let args: Vec<String> = p.cmd().iter().map(|a| a.to_string_lossy().to_lowercase().replace('"', "")).collect();
            if args.iter().any(|a| *a == want) && !args.iter().any(|a| a.starts_with("--type=")) {
                crate::log(&format!("edge: ending a leftover window of this profile (pid {pid})"));
                kill(pid.as_u32());
            }
        }
    }

    pub fn open(app: &tauri::AppHandle, id: &str, url: &str) -> Result<(), String> {
        let dir = crate::data_dir().join("web").join(id);
        let dir = dir.to_string_lossy().to_string();
        end_leftovers(&dir);
        let exe = [
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        ]
        .into_iter()
        .find(|p| std::path::Path::new(p).exists())
        .ok_or("Edge fehlt")?;
        let child = std::process::Command::new(exe)
            .args([
                format!("--user-data-dir={dir}"),
                format!("--remote-debugging-port={PORT}"),
                "--no-first-run".into(),
                "--no-default-browser-check".into(),
                "--disable-sync".into(),
                "--hide-crash-restore-bubble".into(),
                "--start-fullscreen".into(),
                "--autoplay-policy=no-user-gesture-required".into(),
                "about:blank".into(),
            ])
            .spawn()
            .map_err(|e| format!("Edge-Start fehlgeschlagen: {e}"))?;
        let pid = child.id();
        // the page target and its socket address
        let t0 = Instant::now();
        let (target, path) = loop {
            std::thread::sleep(Duration::from_millis(250));
            let list = ureq::get(&format!("http://127.0.0.1:{PORT}/json/list"))
                .timeout(Duration::from_secs(2))
                .call()
                .ok()
                .and_then(|r| r.into_string().ok())
                .and_then(|t| serde_json::from_str::<Value>(&t).ok());
            let page = list.as_ref().and_then(|l| l.as_array()).and_then(|a| a.iter().find(|t| t["type"] == "page").cloned());
            if let Some(p) = page {
                let ws = p["webSocketDebuggerUrl"].as_str().unwrap_or("");
                if let Some(i) = ws.find("/devtools/") {
                    break (p["id"].as_str().unwrap_or("").to_string(), ws[i..].to_string());
                }
            }
            if t0.elapsed() > Duration::from_secs(20) {
                kill(pid);
                return Err("Edge antwortet nicht".into());
            }
        };
        let mut s = connect(&path).map_err(|e| {
            kill(pid);
            format!("Edge-Verbindung: {e}")
        })?;
        let (tx, rx) = mpsc::channel::<String>();
        PID.store(pid, SeqCst);
        *TX.lock().unwrap() = Some(tx);
        super::OPENING.store(false, SeqCst);
        call("Page.enable", json!({})); // without it Edge keeps the script but never runs it (tested)
        // our messages: Edge reports no title changes on a page connection, so the script calls this binding instead
        call("Runtime.enable", json!({})); // without it the binding is gone after the first page load (tested)
        call("Runtime.addBinding", json!({ "name": "__couchSend" }));
        call("Page.addScriptToEvaluateOnNewDocument", json!({ "source": super::SCRIPT }));
        call("Target.setDiscoverTargets", json!({ "discover": true }));
        call("Page.navigate", json!({ "url": url }));
        crate::log(&format!("{id}: Edge window open (pid {pid})"));
        // to the front once its window shows
        {
            let app = app.clone();
            std::thread::spawn(move || {
                for _ in 0..40 {
                    std::thread::sleep(Duration::from_millis(250));
                    find_window();
                    if super::HWND.load(SeqCst) != 0 {
                        super::raise(&app);
                        return;
                    }
                }
            });
        }
        let _ = s.set_read_timeout(Some(Duration::from_millis(10)));
        let why = pump(app, &mut s, &rx, &target);
        *TX.lock().unwrap() = None;
        PID.store(0, SeqCst);
        super::HWND.store(0, SeqCst);
        crate::log(&format!("{id}: Edge window closed ({why})"));
        Ok(())
    }

    /// the socket loop: queued calls out, events in, until Edge or the page goes away
    fn pump(app: &tauri::AppHandle, s: &mut TcpStream, rx: &mpsc::Receiver<String>, target: &str) -> String {
        let (mut buf, mut text, mut tmp) = (Vec::<u8>::new(), Vec::<u8>::new(), vec![0u8; 65536]);
        loop {
            while let Ok(m) = rx.try_recv() {
                if let Err(e) = s.write_all(&frame_out(1, m.as_bytes())) {
                    return format!("send: {e}");
                }
            }
            match s.read(&mut tmp) {
                Ok(0) => return "socket closed".into(),
                Ok(n) => buf.extend_from_slice(&tmp[..n]),
                Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => continue,
                Err(e) => return format!("read: {e}"),
            }
            while let Some((fin, op, p, used)) = frame_in(&buf) {
                buf.drain(..used);
                match op {
                    0 | 1 => {
                        if op == 1 {
                            text.clear();
                        }
                        text.extend_from_slice(&p);
                        if fin {
                            if let Ok(v) = serde_json::from_slice::<Value>(&text) {
                                if let Some(e) = v.get("error") {
                                    crate::log(&format!("edge: call {} failed: {e}", v["id"]));
                                }
                                let m = v["method"].as_str().unwrap_or("");
                                let info = &v["params"]["targetInfo"];
                                if m == "Runtime.bindingCalled" && v["params"]["name"] == "__couchSend" {
                                    super::message(app, v["params"]["payload"].as_str().unwrap_or(""));
                                } else if m == "Target.targetInfoChanged" && info["targetId"] == target {
                                    super::message(app, info["title"].as_str().unwrap_or(""));
                                } else if m == "Inspector.detached" || (m == "Target.targetDestroyed" && v["params"]["targetId"] == target) {
                                    return m.to_string();
                                }
                            }
                        }
                    }
                    8 => return "Edge closed the connection".into(),
                    9 => {
                        let _ = s.write_all(&frame_out(10, &p));
                    }
                    _ => {}
                }
            }
        }
    }

    fn connect(path: &str) -> std::io::Result<TcpStream> {
        let mut s = TcpStream::connect(("127.0.0.1", PORT))?;
        s.set_read_timeout(Some(Duration::from_secs(5)))?;
        let _ = s.set_nodelay(true);
        write!(
            s,
            "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{PORT}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
             Sec-WebSocket-Key: Y291Y2hvcy1sYXVuY2hlcg==\r\nSec-WebSocket-Version: 13\r\n\r\n"
        )?;
        let mut head = Vec::new();
        let mut b = [0u8; 1];
        while !head.ends_with(b"\r\n\r\n") {
            s.read_exact(&mut b)?;
            head.push(b[0]);
            if head.len() > 16384 {
                return Err(std::io::Error::other("handshake too long"));
            }
        }
        if !head.starts_with(b"HTTP/1.1 101") {
            let first = String::from_utf8_lossy(&head).lines().next().unwrap_or("").to_string();
            return Err(std::io::Error::other(first));
        }
        Ok(s)
    }

    /// a client frame (always masked, never fragmented)
    pub(crate) fn frame_out(op: u8, p: &[u8]) -> Vec<u8> {
        let mut f = vec![0x80 | op];
        let n = p.len();
        if n < 126 {
            f.push(0x80 | n as u8);
        } else if n < 65536 {
            f.push(0x80 | 126);
            f.extend_from_slice(&(n as u16).to_be_bytes());
        } else {
            f.push(0x80 | 127);
            f.extend_from_slice(&(n as u64).to_be_bytes());
        }
        let seed = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.subsec_nanos()).unwrap_or(7);
        let m = (seed | 1).to_le_bytes();
        f.extend_from_slice(&m);
        f.extend(p.iter().enumerate().map(|(i, b)| b ^ m[i % 4]));
        f
    }

    /// one complete frame at the start of `b`: (fin, opcode, payload, bytes used); None while it is incomplete
    pub(crate) fn frame_in(b: &[u8]) -> Option<(bool, u8, Vec<u8>, usize)> {
        if b.len() < 2 {
            return None;
        }
        let (fin, op, masked) = (b[0] & 0x80 != 0, b[0] & 0x0f, b[1] & 0x80 != 0);
        let (mut len, mut i) = ((b[1] & 0x7f) as usize, 2usize);
        if len == 126 {
            len = u16::from_be_bytes([*b.get(2)?, *b.get(3)?]) as usize;
            i = 4;
        } else if len == 127 {
            len = u64::from_be_bytes(b.get(2..10)?.try_into().ok()?) as usize;
            i = 10;
        }
        let mask = if masked {
            let m: [u8; 4] = b.get(i..i + 4)?.try_into().ok()?;
            i += 4;
            Some(m)
        } else {
            None
        };
        let mut p = b.get(i..i + len)?.to_vec();
        if let Some(m) = mask {
            p.iter_mut().enumerate().for_each(|(k, x)| *x ^= m[k % 4]);
        }
        Some((fin, op, p, i + len))
    }
}

#[cfg(test)]
mod tests {
    use super::parse;
    #[test]
    fn titles() {
        assert_eq!(parse("couch!12!{\"a\":\"vol\",\"d\":-1}").unwrap()["d"], -1);
        assert!(parse("Netflix").is_none());
        assert!(parse("couch!x").is_none());
        assert!(parse("couch!1!not json").is_none());
    }
    #[test]
    fn ws_frames() {
        for n in [0usize, 5, 125, 126, 300, 70000] {
            let text = "x".repeat(n);
            let f = super::edge::frame_out(1, text.as_bytes());
            let (fin, op, p, used) = super::edge::frame_in(&f).unwrap();
            assert!(fin && op == 1 && used == f.len() && p == text.as_bytes());
            assert!(super::edge::frame_in(&f[..f.len() - 1]).is_none());
        }
    }
}
