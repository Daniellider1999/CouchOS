//! First start: the setup wizard (ui/setup.html). Finds what it can by itself (programs, the gaming PC, the TV and
//! Spotify in Home Assistant), then writes setup.json, tiles.json and the Home Assistant scripts and restarts the launcher.

use crate::setup::{self, Setup};
use crate::{data_dir, log};
use serde_json::{json, Value};
use std::net::ToSocketAddrs;
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;
use std::time::Duration;

const HIDDEN: u32 = 0x0800_0000; // CREATE_NO_WINDOW
const NP: &str = "http://localhost:8099/";

fn env(k: &str) -> String {
    std::env::var(k).unwrap_or_default()
}
fn first(paths: &[String]) -> String {
    paths.iter().find(|p| Path::new(p).is_file()).cloned().unwrap_or_default()
}
fn on_path(exe: &str) -> String {
    std::env::split_paths(&env("PATH")).map(|d| d.join(exe)).find(|p| p.is_file()).map(|p| p.to_string_lossy().into()).unwrap_or_default()
}
fn programs() -> Value {
    let (local, roam, pf) = (env("LOCALAPPDATA"), env("APPDATA"), env("ProgramFiles"));
    // the Store version of Spotify is only an alias, is_file() is false for it
    let store = format!(r"{local}\Microsoft\WindowsApps\Spotify.exe");
    let mut spotify = first(&[format!(r"{roam}\Spotify\Spotify.exe")]);
    if spotify.is_empty() && std::fs::symlink_metadata(&store).is_ok() {
        spotify = store;
    }
    json!({
        "moonlight": first(&[format!(r"{pf}\Moonlight Game Streaming\Moonlight.exe")]),
        "spotify": spotify,
        "vacuumtube": first(&[format!(r"{local}\Programs\VacuumTube\VacuumTube.exe"), format!(r"{pf}\VacuumTube\VacuumTube.exe")]),
        "seanime": first(&[format!(r"{local}\Programs\Seanime\seanime.exe"), format!(r"{pf}\Seanime\seanime.exe"), r"C:\Seanime\seanime.exe".into()]),
        "mpv": Some(on_path("mpv.exe")).filter(|p| !p.is_empty()).unwrap_or_else(|| first(&[format!(r"{pf}\MPV Player\mpv.exe"), format!(r"{pf}\mpv\mpv.exe")])),
        "ffmpeg": on_path("ffmpeg.exe"),
    })
}

fn saved() -> Option<Setup> {
    std::fs::read_to_string(setup::path()).ok().and_then(|t| Setup::parse(&t).ok())
}

#[tauri::command(async)]
pub fn wiz_get() -> Value {
    // a setup that is there already is the starting point (wizard opened again from the settings)
    let tiles: Vec<String> = crate::config::load().map(|c| c.tiles.iter().filter(|t| t.visible).map(|t| t.id.clone()).collect()).unwrap_or_default();
    json!({ "setup": saved().unwrap_or_default(), "pc": env("COMPUTERNAME"), "programs": programs(), "tiles": tiles,
        "videos": format!(r"{}\Videos", env("USERPROFILE")), "autostart": autostart_get() })
}

// ---------- Home Assistant ----------

/// the Now Playing service holds the Home Assistant sign-in; `again` = stop ours first (new address)
pub fn start_service(again: bool) {
    let script = std::env::current_exe().unwrap_or_default().with_file_name("nowplaying").join("server.ps1");
    if again {
        // only a PowerShell that runs exactly this script
        let ps = "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Contains($env:COUCHOS_SERVICE) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }";
        let _ = Command::new("powershell.exe").args(["-NoProfile", "-Command", ps]).env("COUCHOS_SERVICE", &script).creation_flags(HIDDEN).status();
    }
    // the service itself makes sure that it runs only once
    let r = Command::new("powershell.exe")
        .args(["-NoProfile", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File"])
        .arg(&script)
        .env("COUCHOS_SETUP", setup::path())
        .creation_flags(HIDDEN)
        .spawn();
    log(&format!("now playing service: {}", r.map(|_| "started".to_string()).unwrap_or_else(|e| e.to_string())));
}

fn get(url: &str, token: Option<&str>) -> Result<String, String> {
    let mut r = ureq::get(url).timeout(Duration::from_secs(6));
    if let Some(t) = token {
        r = r.set("Authorization", &format!("Bearer {t}"));
    }
    r.call().map_err(|e| e.to_string())?.into_string().map_err(|e| e.to_string())
}

/// Step 1: is this Home Assistant? Then its own sign-in page opens in the browser; Couch OS never sees the password.
#[tauri::command(async)]
pub fn wiz_ha_connect(url: String) -> Result<(), String> {
    let mut url = url.trim().trim_end_matches('/').to_string();
    if !url.contains("://") {
        url = format!("http://{url}");
    }
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("address".into());
    }
    get(&format!("{url}/auth/providers"), None).map_err(|e| {
        log(&format!("wizard: {url}: {e}"));
        "unreachable".to_string()
    })?;
    let mut s = saved().unwrap_or_default();
    if s.locked {
        return Err("locked".into());
    }
    if s.ha.url != url {
        let _ = std::fs::remove_file(data_dir().join("ha_refresh.bin")); // the sign-in of another Home Assistant
    }
    s.ha.url = url;
    s.done = false; // the wizard is still running; the last step switches it on
    write(&setup::path(), &serde_json::to_string_pretty(&s).unwrap_or_default())?;
    start_service(true);
    for _ in 0..40 {
        if get(&format!("{NP}state"), None).is_ok() {
            return open(&format!("{NP}auth/start"));
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    Err("service".into())
}

fn signed_in() -> Result<(String, String), String> {
    let url = saved().map(|s| s.ha.url).filter(|u| !u.is_empty()).ok_or("no address")?;
    let t = crate::tv::access_at(&url)?;
    Ok((url, t))
}

/// Step 2, asked again and again: signed in yet? Then the TVs (with their inputs) and the Spotify players.
#[tauri::command(async)]
pub fn wiz_ha_entities() -> Result<Value, String> {
    let st: Value = serde_json::from_str(&get(&format!("{NP}state"), None)?).map_err(|e| e.to_string())?;
    if st["authed"] != true {
        return Ok(json!({ "signedIn": false }));
    }
    let (url, token) = signed_in()?;
    let all: Value = serde_json::from_str(&get(&format!("{url}/api/states"), Some(&token))?).map_err(|e| e.to_string())?;
    Ok(players(&all))
}
fn players(all: &Value) -> Value {
    let (mut tvs, mut spotify) = (vec![], vec![]);
    for e in all.as_array().into_iter().flatten() {
        let id = e["entity_id"].as_str().unwrap_or("");
        if !id.starts_with("media_player.") {
            continue;
        }
        let a = &e["attributes"];
        let item = json!({ "id": id, "name": a["friendly_name"].as_str().unwrap_or(id), "inputs": a["source_list"], "input": a["source"] });
        if id.contains("spotify") {
            spotify.push(item);
        } else if a["device_class"] == "tv" || a["source_list"].as_array().map_or(false, |l| !l.is_empty()) {
            tvs.push(item);
        }
    }
    json!({ "signedIn": true, "tvs": tvs, "spotify": spotify })
}

const SCRIPTS: [(&str, &str); 6] = [
    ("couch", include_str!("../defaults/scripts/couch.json")),
    ("off", include_str!("../defaults/scripts/off.json")),
    ("music", include_str!("../defaults/scripts/music.json")),
    ("gaming", include_str!("../defaults/scripts/gaming.json")),
    ("anime", include_str!("../defaults/scripts/open.json")),
    ("youtube", include_str!("../defaults/scripts/open.json")),
];

/// the scripts this setup needs: (name in Home Assistant, config)
fn ha_scripts(s: &Setup, tiles: &[String]) -> Result<Vec<(String, Value)>, String> {
    let has = |id: &str| tiles.iter().any(|t| t == id);
    let sc = &s.ha.scenes;
    let mut out = vec![];
    for (k, text) in SCRIPTS {
        let (name, on, label) = match k {
            "couch" => (&sc.couch, true, "Couch"),
            "off" => (&sc.off, true, "Off"),
            "music" => (&sc.music, has("musik") && !s.ha.spotify.is_empty(), "Music"),
            "gaming" => (&sc.gaming, has("gaming") && s.gaming.enabled, "Gaming"),
            "anime" => (&sc.anime, has("anime") && s.anime.enabled, "Anime"),
            _ => (&sc.youtube, has("youtube"), "YouTube"),
        };
        if !on {
            continue;
        }
        let mut v: Value = serde_json::from_str(&fill(text, s)).map_err(|e| format!("{k}: {e}"))?;
        v["alias"] = json!(format!("Couch OS {label}"));
        if s.ha.spotify.is_empty() {
            // no Spotify in Home Assistant: the step that pauses it has nothing to act on
            if let Some(seq) = v["sequence"].as_array_mut() {
                seq.retain(|x| !x.to_string().contains("media_pause"));
            }
        }
        out.push((name.clone(), v));
    }
    Ok(out)
}

// ---------- gaming PC ----------

#[tauri::command(async)]
pub fn wiz_find_pc(host: String) -> Result<Value, String> {
    let unknown = || "unknown".to_string();
    let a = (host.trim(), 47989u16).to_socket_addrs().map_err(|_| unknown())?.find(|a| a.is_ipv4()).ok_or_else(unknown)?;
    let std::net::IpAddr::V4(ip) = a.ip() else { return Err(unknown()) };
    let up = crate::port_up(&a.to_string());
    Ok(json!({ "ip": ip.to_string(), "up": up, "mac": mac_of(ip) }))
}
/// the hardware address from the network itself (ARP), for Wake-on-LAN; only while the PC is on
fn mac_of(ip: std::net::Ipv4Addr) -> String {
    use windows_sys::Win32::NetworkManagement::IpHelper::SendARP;
    let (mut b, mut n) = ([0u8; 8], 8u32);
    let r = unsafe { SendARP(u32::from_ne_bytes(ip.octets()), 0, b.as_mut_ptr() as *mut _, &mut n) };
    if r != 0 || n != 6 {
        return String::new();
    }
    b[..6].iter().map(|x| format!("{x:02X}")).collect::<Vec<_>>().join(":")
}

/// Windows' own folder / file dialog ("" = cancelled)
#[tauri::command(async)]
pub fn wiz_pick(kind: String) -> String {
    let (class, prep, field) = if kind == "folder" { ("FolderBrowserDialog", "", "SelectedPath") } else { ("OpenFileDialog", "$d.Filter = 'Programs (*.exe)|*.exe';", "FileName") };
    let ps = format!("[Console]::OutputEncoding = [Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object Windows.Forms.{class}; {prep} $o = New-Object Windows.Forms.Form -Property @{{TopMost=$true}}; if ($d.ShowDialog($o) -eq 'OK') {{ $d.{field} }}");
    Command::new("powershell.exe").args(["-NoProfile", "-STA", "-Command", &ps]).creation_flags(HIDDEN).output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().trim_start_matches('\u{feff}').to_string()).unwrap_or_default()
}

fn open(url: &str) -> Result<(), String> {
    Command::new("explorer.exe").arg(url).spawn().map(|_| ()).map_err(|e| e.to_string())
}
/// the pages the wizard links to
#[tauri::command]
pub fn wiz_open(what: String) -> Result<(), String> {
    open(match what.as_str() {
        "moonlight" => "https://moonlight-stream.org",
        "spotify" => "https://www.spotify.com/download/windows/",
        "vacuumtube" => "https://github.com/shy1132/VacuumTube/releases",
        "seanime" => "https://github.com/5rahim/seanime/releases/latest",
        "mpv" => "https://mpv.io/installation/",
        "ha" => "https://www.home-assistant.io/installation/",
        "guide" => "https://github.com/Daniellider1999/CouchOS/blob/main/docs/SETUP.md",
        "guide-tv" => "https://github.com/Daniellider1999/CouchOS/blob/main/docs/SETUP.md#3-control-the-tv-optional",
        "guide-gaming" => "https://github.com/Daniellider1999/CouchOS/blob/main/docs/SETUP.md#4-stream-from-a-gaming-pc-optional",
        "guide-anime" => "https://github.com/Daniellider1999/CouchOS/blob/main/docs/SETUP.md#5-anime-library-optional",
        _ => return Err("unknown".into()),
    })
}

// ---------- the last step ----------

/// {{...}} in the templates; every value is escaped for the JSON text it lands in
fn fill(text: &str, s: &Setup) -> String {
    let p = programs();
    let tools = std::env::current_exe().unwrap_or_default().with_file_name("tools");
    let (tools, device) = (tools.to_string_lossy().to_string(), s.device());
    let esc = |v: &str| {
        let t = serde_json::to_string(v).unwrap_or_default();
        t[1..t.len() - 1].to_string()
    };
    let unnamed = s.gaming.name.is_empty() || s.gaming.name == "Gaming PC";
    let mut out = text.to_string();
    for (k, v) in [
        ("TV", s.ha.tv.as_str()),
        ("INPUT", &s.ha.input),
        ("SPOTIFY", &s.ha.spotify),
        ("DEVICE", &device),
        ("PC_NAME_EN", if unnamed { "the gaming PC" } else { &s.gaming.name }),
        ("PC_NAME_DE", if unnamed { "dem Gaming-PC" } else { &s.gaming.name }),
        ("PC_HOST", &s.gaming.host),
        ("PC_ADDR", if s.gaming.ip.is_empty() { &s.gaming.host } else { &s.gaming.ip }),
        ("PC_MAC", &s.gaming.mac),
        ("PC_APP", &s.gaming.app),
        ("MOONLIGHT", &s.gaming.moonlight),
        ("VACUUMTUBE", p["vacuumtube"].as_str().unwrap_or("")),
        ("SEANIME", &s.anime.seanime),
        ("SEANIME_PORT", s.anime.seanime.split("://").nth(1).unwrap_or("")),
        ("SORT_DIR", if s.anime.sort { &s.anime.dir } else { "" }),
        ("TOOLS", &tools),
        ("S_MUSIC", &s.ha.scenes.music),
        ("S_GAMING", &s.ha.scenes.gaming),
    ] {
        out = out.replace(&format!("{{{{{k}}}}}"), &esc(v));
    }
    out
}

/// the chosen tiles from the template, in the chosen order
fn tiles_for(s: &Setup, pick: &[String]) -> Result<Value, String> {
    let mut v: Value = serde_json::from_str(&fill(include_str!("../defaults/tiles.json"), s)).map_err(|e| format!("tiles: {e}"))?;
    let all = v["tiles"].as_array().cloned().unwrap_or_default();
    let no_vt = programs()["vacuumtube"] == "";
    let mut tiles = vec![];
    for id in pick {
        // "<id>@web" = the same thing in the browser, when the program or the TV remote it needs is missing
        let web = (id == "youtube" && no_vt) || (id == "prime" && !s.ha.enabled);
        let want = if web { format!("{id}@web") } else { id.clone() };
        if let Some(t) = all.iter().find(|t| t["id"] == want.as_str()) {
            let mut t = t.clone();
            t["id"] = json!(id);
            tiles.push(t);
        }
    }
    if tiles.is_empty() {
        return Err("no tiles".into());
    }
    v["tiles"] = json!(tiles);
    Ok(v)
}

/// written beside the old file first, the old one stays as .bak
fn write(p: &Path, text: &str) -> Result<(), String> {
    let err = |e: std::io::Error| format!("{}: {e}", p.display());
    let tmp = p.with_extension("json.tmp");
    std::fs::write(&tmp, text).map_err(err)?;
    if p.exists() {
        let _ = std::fs::copy(p, p.with_extension("json.bak"));
    }
    std::fs::rename(&tmp, p).map_err(err)
}

const RUN: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
const RUN_NAME: &str = "CouchOS Launcher";
fn reg(args: &[&str]) -> bool {
    Command::new("reg.exe").args(args).creation_flags(HIDDEN).output().map_or(false, |o| o.status.success())
}
fn autostart_get() -> bool {
    reg(&["query", RUN, "/v", RUN_NAME])
}
fn autostart_set(on: bool) {
    let exe = format!("\"{}\"", std::env::current_exe().unwrap_or_default().to_string_lossy());
    if on {
        reg(&["add", RUN, "/v", RUN_NAME, "/t", "REG_SZ", "/d", &exe, "/f"]);
    } else {
        reg(&["delete", RUN, "/v", RUN_NAME, "/f"]);
    }
}

/// -> {"scripts": [made in Home Assistant], "failed": text or null}; the launcher restarts by itself afterwards
#[tauri::command(async)]
pub fn wiz_save(app: tauri::AppHandle, setup: Value, tiles: Vec<String>, autostart: bool) -> Result<Value, String> {
    let mut s = Setup::parse(&setup.to_string())?;
    if saved().map_or(false, |o| o.locked) {
        return Err("locked".into());
    }
    s.done = true;
    let t = tiles_for(&s, &tiles)?;
    let (mut made, mut failed) = (vec![], None);
    if s.ha.enabled {
        match signed_in() {
            Ok((url, token)) => {
                for (name, body) in ha_scripts(&s, &tiles)? {
                    // own names ("couchos_..."), so nothing that was built by hand is ever replaced
                    let r = ureq::post(&format!("{url}/api/config/script/config/{name}"))
                        .set("Authorization", &format!("Bearer {token}"))
                        .set("Content-Type", "application/json")
                        .timeout(Duration::from_secs(8))
                        .send_string(&body.to_string());
                    match r {
                        Ok(_) => made.push(name),
                        Err(e) => {
                            log(&format!("wizard: script {name}: {e}"));
                            failed = Some(e.to_string());
                        }
                    }
                }
            }
            Err(e) => failed = Some(e),
        }
    }
    // same tiles as before: keep the file, with everything that was arranged and renamed on the couch
    let before = crate::config::load().map(|c| c.tiles.iter().filter(|t| t.visible && !t.custom).map(|t| t.id.clone()).collect::<Vec<_>>()).unwrap_or_default();
    let same = before.len() == tiles.len() && tiles.iter().all(|t| before.contains(t)) && saved().map_or(false, |o| json!(o.gaming) == json!(s.gaming) && json!(o.anime) == json!(s.anime) && o.ha.enabled == s.ha.enabled);
    if !same {
        write(&crate::config::path(), &serde_json::to_string_pretty(&t).map_err(|e| e.to_string())?)?;
    }
    write(&setup::path(), &serde_json::to_string_pretty(&s).map_err(|e| e.to_string())?)?;
    autostart_set(autostart);
    if s.ha.enabled {
        start_service(true);
    }
    log(&format!("wizard: saved (tiles {tiles:?}, home assistant {}, gaming pc {}, anime {})", s.ha.enabled, s.gaming.enabled, s.anime.enabled));
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(2500));
        let _ = Command::new(std::env::current_exe().unwrap_or_default()).arg("--after-setup").spawn();
        app.exit(0);
    });
    Ok(json!({ "scripts": made, "failed": failed }))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn full() -> Setup {
        let mut s = Setup::default();
        s.ha.enabled = true;
        s.ha.url = "http://ha".into();
        s.ha.tv = "media_player.tv".into();
        s.ha.input = "HDMI \"2\"".into(); // quotes must survive the templates
        s.ha.spotify = "media_player.spotify_me".into();
        s.gaming.enabled = true;
        s.gaming.host = "TOWER".into();
        s.anime.enabled = true;
        s.anime.dir = r"D:\Anime".into();
        s
    }
    fn ids() -> Vec<String> {
        ["gaming", "anime", "musik", "youtube", "prime", "netflix", "moonlight", "livetv"].map(String::from).to_vec()
    }
    #[test]
    fn every_tile_loads() {
        for s in [full(), Setup::default()] {
            let v = tiles_for(&s, &ids()).unwrap();
            let c: crate::config::Config = serde_json::from_value(v.clone()).unwrap();
            assert_eq!(c.tiles.len(), 8);
            assert!(!v.to_string().contains("{{"), "{v}");
            assert!(c.tiles.iter().filter(|t| t.kind == "ha_script").all(|t| t.script.starts_with("couchos_") && t.fallback.is_some()));
        }
        assert_eq!(tiles_for(&Setup::default(), &ids()).unwrap()["tiles"][4]["type"], "web_app"); // no TV remote without HA
        assert!(tiles_for(&full(), &[]).is_err());
    }
    #[test]
    fn scripts_follow_the_choice() {
        let mut s = full();
        let all = ha_scripts(&s, &ids()).unwrap();
        assert_eq!(all.len(), 6);
        assert!(all.iter().all(|(n, v)| n.starts_with("couchos_") && !v.to_string().contains("{{TV") && v["sequence"].is_array()));
        assert_eq!(all[0].1["sequence"].as_array().unwrap().last().unwrap()["data"]["source"], "HDMI \"2\"");
        s.ha.spotify.clear();
        let few = ha_scripts(&s, &["netflix".into()]).unwrap();
        assert_eq!(few.iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), ["couchos_couch", "couchos_off"]);
        assert!(few.iter().all(|x| !x.1.to_string().contains("spotify")));
    }
    #[test]
    fn finds_tvs_and_spotify() {
        let v = players(&json!([
            { "entity_id": "light.sofa", "attributes": {} },
            { "entity_id": "media_player.lg", "attributes": { "device_class": "tv", "friendly_name": "LG", "source_list": ["HDMI 1"] } },
            { "entity_id": "media_player.spotify_me", "attributes": { "source_list": ["PC"] } },
            { "entity_id": "media_player.speaker", "attributes": {} }]));
        assert_eq!((v["tvs"].as_array().unwrap().len(), v["spotify"].as_array().unwrap().len()), (1, 1));
        assert_eq!(v["tvs"][0]["name"], "LG");
    }
}
