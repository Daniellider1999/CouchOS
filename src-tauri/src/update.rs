//! Updates: asks GitHub for the newest release, offers it in the menu, installs it when the person chooses it.
//! Only for copies that came from the installer; a launcher built by hand is never replaced.

use crate::{data_dir, log, setup};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::sync::Mutex;
use std::time::Duration;
use tauri::AppHandle;

const FEED: &str = "https://api.github.com/repos/Daniellider1999/CouchOS/releases/latest";
const FILES: &str = "https://github.com/Daniellider1999/CouchOS/releases/download/";
const MAX: u64 = 200 * 1024 * 1024;

#[derive(Clone, Debug, PartialEq)]
struct Release {
    version: String,
    url: String,
    sha256: String,
}

static FOUND: Mutex<Option<Release>> = Mutex::new(None);
static BUSY: AtomicBool = AtomicBool::new(false);

/// another feed, only for tests (dev/smoke.ps1)
fn test_feed() -> Option<String> {
    std::env::var("COUCHOS_UPDATE_FEED").ok().filter(|f| f.starts_with("http://127.0.0.1:"))
}

fn enabled() -> bool {
    let st = setup::get();
    st.updates && !st.locked && std::env::current_exe().unwrap_or_default().with_file_name("uninstall.exe").exists()
}

fn parts(v: &str) -> Option<[u64; 3]> {
    let mut it = v.trim().trim_start_matches('v').split('.').map(|p| p.parse::<u64>().ok());
    let r = [it.next()??, it.next()??, it.next()??];
    if it.next().is_some() { None } else { Some(r) }
}

/// the release in GitHub's answer, if it is newer than `current` and its file can be checked
fn newer(v: &Value, current: &str, files: &str) -> Option<Release> {
    let version = v["tag_name"].as_str()?.trim_start_matches('v').to_string();
    if v["draft"] == true || v["prerelease"] == true || parts(&version)? <= parts(current)? {
        return None;
    }
    let name = format!("CouchOS-{version}-setup.exe");
    let a = v["assets"].as_array()?.iter().find(|a| a["name"] == name.as_str())?;
    let url = a["browser_download_url"].as_str().filter(|u| u.starts_with(files))?.to_string();
    let sha256 = a["digest"].as_str()?.strip_prefix("sha256:")?.to_lowercase();
    if sha256.len() != 64 {
        return None;
    }
    Some(Release { version, url, sha256 })
}

fn check() -> Result<(), String> {
    let test = test_feed();
    let files = if test.is_some() { "http://127.0.0.1:" } else { FILES };
    let text = ureq::get(test.as_deref().unwrap_or(FEED)).set("User-Agent", "CouchOS").timeout(Duration::from_secs(15))
        .call().map_err(|e| e.to_string())?.into_string().map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let r = newer(&v, env!("CARGO_PKG_VERSION"), files);
    let mut f = FOUND.lock().unwrap();
    if *f != r {
        log(&match &r { Some(r) => format!("update: {} is available", r.version), None => "update: up to date".into() });
        *f = r;
    }
    Ok(())
}

/// shortly after the start, then every 6 hours (sooner again while the network is not there yet)
pub fn run(app: AppHandle) {
    if !enabled() {
        return;
    }
    std::thread::sleep(Duration::from_secs(if test_feed().is_some() { 1 } else { 30 }));
    loop {
        let wait = match check() {
            Ok(()) => {
                if test_feed().is_some() {
                    let _ = install(&app);
                }
                6 * 3600
            }
            Err(e) => {
                log(&format!("update: {e}"));
                1800
            }
        };
        std::thread::sleep(Duration::from_secs(wait));
    }
}

/// for the pages: the version that can be installed, or null
pub fn status() -> Value {
    FOUND.lock().unwrap().as_ref().map(|r| json!(r.version)).unwrap_or(Value::Null)
}

/// true once after every change of version
pub fn version_changed() -> bool {
    let p = data_dir().join("version.txt");
    let v = env!("CARGO_PKG_VERSION");
    if std::fs::read_to_string(&p).map(|o| o.trim() == v).unwrap_or(false) {
        return false;
    }
    let _ = std::fs::write(p, v);
    true
}

fn fetch(r: &Release) -> Result<std::path::PathBuf, String> {
    let mut data = Vec::new();
    ureq::get(&r.url).set("User-Agent", "CouchOS").timeout(Duration::from_secs(600)).call().map_err(|e| e.to_string())?
        .into_reader().take(MAX).read_to_end(&mut data).map_err(|e| e.to_string())?;
    let sum: String = Sha256::digest(&data).iter().map(|b| format!("{b:02x}")).collect();
    if sum != r.sha256 {
        return Err("the checksum does not match".into());
    }
    let dir = data_dir().join("update");
    let _ = std::fs::remove_dir_all(&dir); // the installer of the last update
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(format!("CouchOS-{}-setup.exe", r.version));
    std::fs::write(&file, data).map_err(|e| e.to_string())?;
    Ok(file)
}

/// download, check, hand over to the installer (it shows its progress and starts Couch OS again)
pub fn install(app: &AppHandle) -> Result<String, String> {
    let r = FOUND.lock().unwrap().clone().filter(|_| enabled()).ok_or("no update")?;
    if BUSY.swap(true, SeqCst) {
        return Ok(String::new());
    }
    log(&format!("update: installing {}", r.version));
    let go = fetch(&r).and_then(|f| Command::new(f).args(["/P", "/UPDATE", "/R"]).spawn().map_err(|e| e.to_string()));
    if let Err(e) = go {
        BUSY.store(false, SeqCst);
        log(&format!("update: {e}"));
        return Err(e);
    }
    app.exit(0);
    Ok(String::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn feed(tag: &str, url: &str, digest: &str) -> Value {
        let v = tag.trim_start_matches('v');
        json!({ "tag_name": tag, "assets": [{ "name": format!("CouchOS-{v}-setup.exe"), "browser_download_url": url, "digest": digest }] })
    }

    #[test]
    fn only_newer_checked_releases() {
        let (sha, url) = (format!("sha256:{}", "a".repeat(64)), format!("{FILES}v1.10.0/CouchOS-1.10.0-setup.exe"));
        assert_eq!(newer(&feed("v1.10.0", &url, &sha), "1.9.3", FILES).unwrap().version, "1.10.0");
        assert!(newer(&feed("v1.10.0", &url, &sha), "1.10.0", FILES).is_none());
        assert!(newer(&feed("v1.10.0", &url, &sha), "2.0.0", FILES).is_none());
        assert!(newer(&feed("v1.10.0", "https://example.com/CouchOS-1.10.0-setup.exe", &sha), "1.0.0", FILES).is_none());
        assert!(newer(&feed("v1.10.0", &url, ""), "1.0.0", FILES).is_none());
        assert!(newer(&feed("next", &url, &sha), "1.0.0", FILES).is_none());
        assert!(newer(&json!({ "message": "rate limit" }), "1.0.0", FILES).is_none());
    }
}
