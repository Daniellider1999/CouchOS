// Live wallpapers for style Lichtspiel (2026-12-18): the page plays the prepared copies from wallpapers\play
// (tools\wallpaper-prep.ps1: no sound track, seamless loop, a 1440p spare for videos above that).
use crate::{log, wallpaper_dir, Shared};
use serde_json::{json, Map, Value};
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::{atomic::Ordering::SeqCst, Arc};
use std::time::Duration;

fn is_video(n: &str) -> bool {
    let l = n.to_lowercase();
    l.ends_with(".mp4") || l.ends_with(".webm")
}

/// original file name -> {"play": copy, "lite": 1440p copy or null, "pic": first picture or null}; only copies newer than their original count
#[tauri::command(async)]
pub fn wallpaper_play() -> Value {
    let mut out = Map::new();
    for n in crate::wallpapers().into_iter().filter(|n| is_video(n)) {
        let time = |p: std::path::PathBuf| std::fs::metadata(p).and_then(|m| m.modified()).ok();
        let play = format!("{n}.play.mp4");
        let lite = format!("{n}.lite.mp4");
        let dir = wallpaper_dir().join("play");
        if let (Some(o), Some(c)) = (time(wallpaper_dir().join(&n)), time(dir.join(&play))) {
            if c >= o {
                let l = if dir.join(&lite).exists() { Value::from(lite) } else { Value::Null };
                // the first picture, shown at once when the focus moves; null = not made yet
                let pic = format!("{n}.pic.jpg");
                let p = if time(dir.join(&pic)).map_or(false, |t| t >= c) { Value::from(pic) } else { Value::Null };
                out.insert(n, json!({ "play": play, "lite": l, "pic": p }));
            }
        }
    }
    Value::Object(out)
}

/// the page reports smoothness and which copy it plays
#[tauri::command(async)]
pub fn ui_log(msg: String) {
    log(&format!("ui: {}", msg.chars().filter(|c| !c.is_control()).take(300).collect::<String>()));
}

/// new files in the folder get their copies by themselves, while nothing is open on the TV
pub fn prep_loop(sh: Arc<Shared>) {
    let mut tried = String::new();
    loop {
        std::thread::sleep(Duration::from_secs(60));
        let ready = wallpaper_play();
        let open: Vec<String> = crate::wallpapers().into_iter().filter(|n| is_video(n) && ready.get(n).map_or(true, |c| c["pic"].is_null())).collect();
        let key = open.join("|");
        if open.is_empty() || key == tried || sh.stream.load(SeqCst) || sh.active.lock().unwrap().is_some() {
            continue;
        }
        log(&format!("wallpapers: preparing {}", open.join(", ")));
        let r = Command::new("powershell.exe")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(crate::setup::tool("wallpaper-prep.ps1"))
            .creation_flags(0x0800_0000 | 0x0000_0040) // CREATE_NO_WINDOW | IDLE_PRIORITY_CLASS
            .status();
        log(&format!("wallpapers: done ({})", r.map(|s| s.to_string()).unwrap_or_else(|e| e.to_string())));
        // a file still being copied is tried again; one that failed waits for a change in the folder
        let ready = wallpaper_play();
        let left: Vec<String> = open.into_iter().filter(|n| ready.get(n).map_or(true, |c| c["pic"].is_null())).collect();
        let fresh = left.iter().any(|n| {
            std::fs::metadata(wallpaper_dir().join(n)).and_then(|m| m.modified()).ok()
                .and_then(|m| m.elapsed().ok()).map_or(true, |e| e < Duration::from_secs(180))
        });
        tried = if fresh { String::new() } else { left.join("|") };
    }
}

/// "loops%5Csnow%5Cframes.bin" -> the file, only below the wallpaper folder
fn inside(uri_path: &str) -> Option<std::path::PathBuf> {
    let (b, mut out, mut i) = (uri_path.trim_start_matches('/').as_bytes(), vec![], 0);
    while i < b.len() {
        if b[i] == b'%' {
            out.push(u8::from_str_radix(std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    let name = String::from_utf8(out).ok()?;
    let parts: Vec<&str> = name.split(['/', '\\']).collect();
    if parts.iter().any(|p| p.is_empty() || p.ends_with('.') || p.contains([':', '\0'])) {
        return None;
    }
    Some(wallpaper_dir().join(parts.join("\\")))
}

/// "bytes=a-b" of a file with n bytes -> first byte, how many
fn span(range: Option<&str>, n: u64) -> Option<(u64, u64)> {
    let Some(r) = range else { return Some((0, n)) };
    let (a, b) = r.strip_prefix("bytes=")?.split_once('-')?;
    let a: u64 = a.parse().ok()?;
    let b = if b.is_empty() { n.checked_sub(1)? } else { b.parse::<u64>().ok()?.min(n.checked_sub(1)?) };
    (a <= b).then(|| (a, b - a + 1))
}

/// Files of the wallpaper folder for our own page, http://wall.localhost/<file>. Unlike the asset protocol, which hands out
/// at most 1000 KB per request, one request gets everything it asks for: a painting needs 48 MB a second in its big moment.
pub fn serve(req: &tauri::http::Request<Vec<u8>>) -> tauri::http::Response<Vec<u8>> {
    use std::io::{Read, Seek, SeekFrom};
    let head = |k: &str| req.headers().get(k).and_then(|v| v.to_str().ok());
    let answer = |code: u16| {
        let r = tauri::http::Response::builder().status(code).header("Accept-Ranges", "bytes");
        match head("origin") {
            Some(o) if o == "http://tauri.localhost" => r.header("Access-Control-Allow-Origin", o).header("Access-Control-Expose-Headers", "content-range"),
            _ => r,
        }
    };
    let read = || -> Option<_> {
        let mut f = std::fs::File::open(inside(req.uri().path())?).ok()?;
        let n = f.metadata().ok().filter(|m| m.is_file())?.len();
        let Some((at, len)) = span(head("range"), n) else { return answer(416).body(vec![]).ok() };
        let mut buf = vec![0; len as usize];
        f.seek(SeekFrom::Start(at)).ok()?;
        f.read_exact(&mut buf).ok()?;
        if head("range").is_some() { answer(206).header("Content-Range", format!("bytes {at}-{}/{n}", at + len - 1)) } else { answer(200) }.body(buf).ok()
    };
    read().unwrap_or_else(|| answer(404).body(vec![]).unwrap_or_default())
}

#[test]
fn only_the_wallpaper_folder_is_served() {
    assert!(inside("/loops%5Csnow%5Cframes.bin").unwrap().ends_with("loops\\snow\\frames.bin"));
    assert!(inside("/a%20b%C3%A4.jpg").unwrap().ends_with("a bä.jpg"));
    for bad in ["/", "/..%5Csetup.json", "/loops/../../setup.json", "/C%3A%5CWindows%5Cwin.ini", "/%5C%5Cserver%5Cx", "/x%", "/.."] {
        assert!(inside(bad).is_none(), "{bad}");
    }
    assert_eq!(span(None, 10), Some((0, 10)));
    assert_eq!(span(Some("bytes=2-4"), 10), Some((2, 3)));
    assert_eq!(span(Some("bytes=8-99"), 10), Some((8, 2)));
    assert_eq!(span(Some("bytes=5-"), 10), Some((5, 5)));
    assert_eq!(span(Some("bytes=10-12"), 10), None);
    assert_eq!(span(Some("bytes=0-1"), 0), None);
}
