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
