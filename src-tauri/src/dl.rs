// Couch OS · anime downloads from the couch (2026-11-23)
// The library's third tab "Laden": what is downloading right now, episodes of Watching shows that aired but are not
// on disk yet, new seasons of finished shows, this season's popular shows and a search. One press queues episodes:
// Seanime searches its torrent provider (smart search for that AniList entry and episode), this module picks the
// best release itself (1080p, most seeders, no raws, no dub-only) and hands it to Seanime's torrent client (the
// mini-PC qBittorrent), destination C:/Anime/<show>. "Anfangen" also sets the show to Watching on AniList, so the
// "Seanime AutoRules" task keeps loading new episodes later. Queued episodes are written to C:\CouchOS\anime-queued.json,
// which the AutoRules script reads so it does not queue the same episodes a second time.
//
// 2026-12-06: the launcher is now the only downloader for Watching shows. Seanime's auto-downloader only
// reads nyaa's newest-releases feed, so an episode that aired a few hours before its rule was set never matched
// (Student Council ep 9 waited a day), and its "recent" rules also grabbed SubsPlease's absolute numbering ("Black
// Clover - 180") next to the same episode from Erai-raws. Instead `auto_loop` looks every 15 minutes for aired episodes
// after the AniList progress that are neither on disk nor on their way and queues them with the same search + pick as
// the Laden tab. "On its way" is no longer a 2-day timestamp guess: each queued episode keeps the torrent's info hash,
// and it counts as on its way only while that torrent is in qBittorrent and not broken. `prune` removes torrents whose
// files are gone (the nightly cleanup moves watched episodes to the trash; qBittorrent then showed them as
// "missingFiles", and the Laden tab took those for running downloads and blocked the show with "wird schon geladen").

use crate::log;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::thread;
use std::time::{Duration, SystemTime};

fn seanime() -> &'static str {
    &crate::setup::get().anime.seanime
}
fn queued_file() -> std::path::PathBuf {
    crate::setup::get().home().join("anime-queued.json")
}
/// the library folder the way Seanime writes it: "C:/Anime/"
fn root() -> String {
    format!("{}/", crate::setup::get().anime.dir.replace('\\', "/"))
}
const QUEUED_KEEP: u64 = 2 * 86400; // a queued episode counts as "on its way" this long
const MAX_EPS: usize = 30; // per press, episode by episode (a batch torrent covers a whole finished season)

static MEDIA: std::sync::Mutex<BTreeMap<i64, Value>> = std::sync::Mutex::new(BTreeMap::new()); // AniList media seen in lists/search
static JOBS: std::sync::Mutex<Vec<Value>> = std::sync::Mutex::new(Vec::new());
// sequels + popular this season (AniList, rate-limited): fetched at most every 10 minutes
static DISCOVER: std::sync::Mutex<Option<(u64, Vec<Value>, Vec<Value>)>> = std::sync::Mutex::new(None);

pub(crate) fn now() -> u64 {
    SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}
pub(crate) fn get(path: &str, secs: u64) -> Result<Value, String> {
    let r = ureq::get(&format!("{}{path}", seanime())).set("Origin", seanime()).timeout(Duration::from_secs(secs)).call().map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&r.into_string().map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    Ok(v["data"].clone())
}
pub(crate) fn post(path: &str, body: &Value, secs: u64) -> Result<Value, String> {
    send("POST", path, body, secs)
}
/// Seanime call with a JSON body (POST, DELETE …); Seanime's answer is {"data": …} or an error text
pub(crate) fn send(method: &str, path: &str, body: &Value, secs: u64) -> Result<Value, String> {
    match ureq::request(method, &format!("{}{path}", seanime()))
        .set("Origin", seanime())
        .set("Content-Type", "application/json")
        .timeout(Duration::from_secs(secs))
        .send_string(&body.to_string())
    {
        Ok(r) => {
            let v: Value = serde_json::from_str(&r.into_string().map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
            Ok(v["data"].clone())
        }
        // AniList's reason sits deep inside Seanime's nested error text: keep enough of it for the log
        Err(ureq::Error::Status(c, r)) => Err(format!("Seanime {c}: {}", r.into_string().unwrap_or_default().replace("\\\"", "\"").chars().take(600).collect::<String>())),
        Err(e) => Err(e.to_string()),
    }
}

// ---------- qBittorrent directly (2026-11-26) ----------
// Seanime 3.10 reports qBittorrent's "queuedDL" as "downloading", so the Laden tab could not tell a waiting torrent
// from a running one, and it cannot switch a batch to sequential order. The launcher therefore logs in to the WebUI
// itself, with the credentials Seanime already has (read from Seanime's settings at run time, never logged or stored).
// The one-after-another order itself is qBittorrent's own queue (Options > BitTorrent > Torrent Queueing: max 1 active
// download, set once by tools\qbit-queue.ps1), so it also covers the AutoRules downloads and Seanime on another PC.
static QB: std::sync::Mutex<Option<(String, String)>> = std::sync::Mutex::new(None); // (base url, session cookie)

fn qb_login() -> Result<(String, String), String> {
    let s = get("/api/v1/settings", 5)?;
    let t = &s["torrent"];
    if t["defaultTorrentClient"] != "qbittorrent" {
        return Err("kein qBittorrent".into());
    }
    let host = t["qbittorrentHost"].as_str().filter(|h| !h.is_empty()).unwrap_or("127.0.0.1");
    let base = format!("http://{host}:{}", t["qbittorrentPort"].as_i64().unwrap_or(8080));
    let r = ureq::post(&format!("{base}/api/v2/auth/login"))
        .set("Referer", &base)
        .timeout(Duration::from_secs(5))
        .send_form(&[("username", t["qbittorrentUsername"].as_str().unwrap_or("")), ("password", t["qbittorrentPassword"].as_str().unwrap_or(""))])
        .map_err(|e| format!("qBittorrent login: {e}"))?;
    // qBittorrent 5 names the cookie SID or QBT_SID_<port>: take whatever it sets
    let cookie = r.header("set-cookie").and_then(|c| c.split(';').next()).map(String::from).ok_or("qBittorrent login abgelehnt")?;
    Ok((base, cookie))
}
fn qb_call(path: &str, form: Option<&[(&str, &str)]>) -> Result<String, String> {
    for attempt in 0..2 {
        let cur = QB.lock().unwrap().clone();
        let (base, cookie) = match cur {
            Some(c) => c,
            None => {
                let c = qb_login()?;
                *QB.lock().unwrap() = Some(c.clone());
                c
            }
        };
        let url = format!("{base}/api/v2/{path}");
        let r = match form {
            Some(f) => ureq::post(&url).set("Cookie", &cookie).set("Referer", &base).timeout(Duration::from_secs(5)).send_form(f),
            None => ureq::get(&url).set("Cookie", &cookie).set("Referer", &base).timeout(Duration::from_secs(5)).call(),
        };
        match r {
            Ok(r) => return r.into_string().map_err(|e| e.to_string()),
            Err(ureq::Error::Status(403, _)) if attempt == 0 => *QB.lock().unwrap() = None, // session expired: log in again
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("qBittorrent: keine Sitzung".into())
}
/// every torrent in qBittorrent (name, hash, state, progress, dlspeed, eta, priority = queue position, content_path, …)
fn qb_torrents() -> Result<Vec<Value>, String> {
    let s = qb_call("torrents/info", None)?;
    serde_json::from_str::<Value>(&s).map_err(|e| e.to_string()).map(|v| v.as_array().cloned().unwrap_or_default())
}
fn human_speed(b: i64) -> String {
    let b = b as f64;
    if b >= 1048576.0 { format!("{:.1} MB/s", b / 1048576.0) } else if b >= 1024.0 { format!("{:.0} KB/s", b / 1024.0) } else { format!("{b:.0} B/s") }
}
fn human_size(b: i64) -> String {
    let b = b as f64;
    if b >= 1073741824.0 { format!("{:.1} GB", b / 1073741824.0) } else { format!("{:.0} MB", b / 1048576.0) }
}
fn human_eta(s: i64) -> String {
    if s <= 0 || s >= 8640000 { return String::new(); } // 8640000 = qBittorrent's "infinite"
    if s < 60 { "< 1 min".into() } else if s < 3600 { format!("{} min", s / 60) } else { format!("{} h {} min", s / 3600, s % 3600 / 60) }
}
/// torrents whose files are gone (state missingFiles: the nightly cleanup moved the watched episode to the trash, or the
/// file was deleted by hand) are removed from qBittorrent, keeping whatever is still on disk (deleteFiles=false).
/// A finished torrent whose content path no longer exists goes too. Returns how many were removed.
pub(crate) fn prune() -> usize {
    let Ok(ts) = qb_torrents() else { return 0 };
    let mut gone: Vec<String> = vec![];
    for t in &ts {
        let st = t["state"].as_str().unwrap_or("");
        let path = t["content_path"].as_str().unwrap_or("");
        let done = t["progress"].as_f64().unwrap_or(0.0) >= 0.999;
        let missing = st == "missingFiles" || (done && !path.is_empty() && !std::path::Path::new(path).exists());
        if missing {
            if let Some(h) = t["hash"].as_str() {
                log(&format!("anime_dl: prune ({st}) {}", t["name"].as_str().unwrap_or("")));
                gone.push(h.to_string());
            }
        }
    }
    if gone.is_empty() {
        return 0;
    }
    let hs = gone.join("|");
    match qb_call("torrents/delete", Some(&[("hashes", hs.as_str()), ("deleteFiles", "false")])) {
        Ok(_) => gone.len(),
        Err(e) => { log(&format!("anime_dl: prune failed: {e}")); 0 }
    }
}

/// unfinished torrents for the Laden tab, in the order they will load: running first, then the queue (position 1, 2, …)
/// status: downloading | stalled (running, no peers yet) | queued (waiting its turn) | checking | paused | error
fn unfinished() -> Result<Vec<Value>, String> {
    let all = match qb_torrents() {
        Ok(v) => v,
        Err(e) => {
            // fallback: Seanime's list (no queue information)
            log(&format!("anime_dl: qBittorrent direct failed ({e}), using Seanime's list"));
            return Ok(get("/api/v1/torrent-client/list?sort=", 5).ok().as_ref().and_then(|v| v.as_array()).into_iter().flatten()
                .filter(|t| t["progress"].as_f64().unwrap_or(0.0) < 0.999 || t["status"] == "error")
                .map(|t| json!({ "name": t["name"], "hash": t["hash"], "progress": t["progress"], "speed": t["downSpeed"], "eta": t["eta"],
                    "status": t["status"], "size": t["size"], "path": t["contentPath"], "seeds": t["seeds"], "queue": 0 }))
                .collect());
        }
    };
    let mut out: Vec<(u8, i64, Value)> = vec![];
    for t in &all {
        let st = t["state"].as_str().unwrap_or("");
        let p = t["progress"].as_f64().unwrap_or(0.0);
        // missingFiles = the episode was moved to the trash / deleted: not a download (prune removes it)
        if st == "missingFiles" {
            continue;
        }
        let err = st == "error";
        if p >= 0.999 && !err {
            continue;
        }
        let (status, rank) = match st {
            "downloading" | "forcedDL" | "metaDL" | "forcedMetaDL" | "allocating" => ("downloading", 0),
            "stalledDL" => ("stalled", 1),
            "checkingDL" | "checkingResumeData" | "moving" => ("checking", 1),
            "queuedDL" => ("queued", 2),
            "pausedDL" | "stoppedDL" => ("paused", 3),
            _ if err => ("error", 4),
            _ => ("downloading", 1),
        };
        let q = t["priority"].as_i64().unwrap_or(0);
        out.push((rank, if q > 0 { q } else { i64::MAX }, json!({ "name": t["name"], "hash": t["hash"], "progress": p,
            "speed": human_speed(t["dlspeed"].as_i64().unwrap_or(0)), "eta": human_eta(t["eta"].as_i64().unwrap_or(0)), "status": status,
            "size": human_size(t["size"].as_i64().unwrap_or(0)), "path": t["content_path"], "seeds": t["num_seeds"], "queue": q })));
    }
    out.sort_by(|a, b| (a.0, a.1).cmp(&(b.0, b.1)));
    // queue position as the user sees it: 1 = next to start
    let mut n = 0;
    Ok(out.into_iter().map(|(_, _, mut v)| {
        if v["status"] == "queued" {
            n += 1;
            v["queue"] = json!(n);
        }
        v
    }).collect())
}
/// a batch (whole season in one torrent) loads its files front to back, so episode 1 is ready first
fn batch_sequential(name: &str) {
    for _ in 0..10 {
        thread::sleep(Duration::from_secs(2));
        let Ok(ts) = qb_torrents() else { continue };
        if let Some(t) = ts.iter().find(|t| t["name"].as_str() == Some(name)) {
            let h = t["hash"].as_str().unwrap_or("");
            let mut r = Ok(String::new());
            if t["seq_dl"] != true {
                r = qb_call("torrents/toggleSequentialDownload", Some(&[("hashes", h)]));
            }
            if r.is_ok() && t["f_l_piece_prio"] != true {
                r = qb_call("torrents/toggleFirstLastPiecePrio", Some(&[("hashes", h)]));
            }
            log(&format!("anime_dl: batch sequential: {}", r.map(|_| "ok".to_string()).unwrap_or_else(|e| e)));
            return;
        }
    }
    log("anime_dl: batch sequential: torrent not found in qBittorrent");
}

// ---------- refresh (2026-11-26) ----------
// Like Seanime's own refresh buttons: re-read the AniList list and scan C:\Anime, so new files are matched to their
// show. The UI reloads afterwards (event "anime-refresh"). Runs by itself after a download finishes (watch_loop) and
// on View / R / F5 in the Anime library.
static SCANNING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn scan() -> Result<usize, String> {
    if SCANNING.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return Err("Scan läuft schon".into());
    }
    let r = post("/api/v1/library/scan", &json!({ "enhanced": false, "enhanceWithOfflineDatabase": false, "skipLockedFiles": true, "skipIgnoredFiles": true }), 180);
    SCANNING.store(false, std::sync::atomic::Ordering::SeqCst);
    r.map(|v| v.as_array().map(|a| a.len()).unwrap_or(0))
}

#[tauri::command(async)]
pub fn anime_refresh() -> Result<Value, String> {
    let t = std::time::Instant::now();
    let al = post("/api/v1/anilist/collection", &json!({}), 20);
    let files = scan()?;
    *DISCOVER.lock().unwrap() = None; // new seasons / popular are fetched again too
    log(&format!("anime_refresh: AniList {}, scan {files} files, {} ms", if al.is_ok() { "ok" } else { "failed" }, t.elapsed().as_millis()));
    Ok(json!({ "files": files, "anilist": al.is_ok() }))
}

/// Background: notices when a torrent finishes (or is removed), then scans the library and tells the UI to reload,
/// so a new episode shows up on the shelf, in the library and under Mitteilungen without pressing anything.
pub fn watch_loop(app: tauri::AppHandle) {
    use tauri::Emitter;
    let mut open: BTreeSet<String> = BTreeSet::new(); // hashes of unfinished torrents at the last look
    let mut first = true;
    let mut pruned_at = 0u64;
    loop {
        // dead torrents (files moved to the trash) out of qBittorrent: at start, then every 10 minutes
        if now().saturating_sub(pruned_at) >= 600 {
            pruned_at = now();
            let n = prune();
            if n > 0 {
                log(&format!("anime_dl: pruned {n} torrent(s) without files"));
            }
        }
        let now_open: Option<BTreeSet<String>> = match qb_torrents() {
            Ok(ts) => Some(ts.iter().filter(|t| t["progress"].as_f64().unwrap_or(0.0) < 0.999 && t["state"] != "missingFiles")
                .filter_map(|t| t["hash"].as_str().map(String::from)).collect()),
            Err(_) => get("/api/v1/torrent-client/list?sort=", 5).ok().and_then(|v| v.as_array().cloned())
                .map(|a| a.iter().filter(|t| t["progress"].as_f64().unwrap_or(0.0) < 0.999).filter_map(|t| t["hash"].as_str().map(String::from)).collect()),
        };
        if let Some(n) = now_open {
            let finished = open.difference(&n).count();
            if finished > 0 && !first {
                thread::sleep(Duration::from_secs(5)); // qBittorrent finishes writing / renaming the file
                let r = scan();
                log(&format!("anime_dl: {finished} download(s) finished -> scan: {}", r.as_ref().map(|n| format!("{n} files")).unwrap_or_else(|e| e.clone())));
                let _ = app.emit("anime-refresh", finished);
            }
            open = n;
            first = false;
        }
        thread::sleep(Duration::from_secs(if open.is_empty() { 30 } else { 10 }));
    }
}

/// a Watching show the catch-up keeps loading: it airs now, or its last episode aired within 21 days (the final
/// episode of a season must not be lost when AniList flips the show to FINISHED)
fn airs_now(m: &Value) -> bool {
    match m["status"].as_str() {
        Some("RELEASING") => true,
        Some("FINISHED") => {
            let e = &m["endDate"];
            let (Some(y), Some(mo), Some(d)) = (e["year"].as_i64(), e["month"].as_i64(), e["day"].as_i64()) else { return false };
            let yy = if mo <= 2 { y - 1 } else { y };
            let era = (if yy >= 0 { yy } else { yy - 399 }) / 400;
            let yoe = yy - era * 400;
            let doy = (153 * (if mo > 2 { mo - 3 } else { mo + 9 }) + 2) / 5 + d - 1;
            let days = era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468;
            (now() / 86400) as i64 - days <= 21
        }
        _ => false,
    }
}
/// Watching shows (CURRENT) that air now, from the AniList collection (it also has shows without any file yet, which
/// Seanime's library collection leaves out): (media id, the fullest media record we have, progress)
fn watching_now() -> Result<Vec<(i64, Value, i64)>, String> {
    let coll = get("/api/v1/anilist/collection", 10)?;
    let mut cur = vec![];
    for l in coll["MediaListCollection"]["lists"].as_array().into_iter().flatten() {
        for e in l["entries"].as_array().into_iter().flatten() {
            let id = e["media"]["id"].as_i64().unwrap_or(0);
            if id > 0 && (e["status"] == "CURRENT" || (e["status"].is_null() && l["status"] == "CURRENT")) {
                remember(&e["media"]);
                cur.push((id, e["progress"].as_i64().unwrap_or(0)));
            }
        }
    }
    let media = MEDIA.lock().unwrap();
    Ok(cur.into_iter().filter_map(|(id, prog)| media.get(&id).filter(|m| airs_now(m)).map(|m| (id, m.clone(), prog))).collect())
}

/// (status, progress) of one show on the AniList list
fn anilist_entry(id: i64) -> Option<(String, i64)> {
    let coll = get("/api/v1/anilist/collection", 10).ok()?;
    for l in coll["MediaListCollection"]["lists"].as_array().into_iter().flatten() {
        for e in l["entries"].as_array().into_iter().flatten() {
            if e["media"]["id"].as_i64() == Some(id) {
                let st = e["status"].as_str().or(l["status"].as_str()).unwrap_or("").to_string();
                return Some((st, e["progress"].as_i64().unwrap_or(0)));
            }
        }
    }
    None
}

/// Background catch-up (2026-12-06), replaces Seanime's auto-downloader rules: every 15 minutes, for every Watching
/// show that airs now, the aired episodes after the AniList progress that are neither on disk nor on their way are
/// queued (same search + pick as the Laden tab, one show after another). An episode without a release yet is looked
/// for again after RETRY_SECS.
pub fn auto_loop() {
    thread::sleep(Duration::from_secs(90)); // Seanime and qBittorrent start with Windows too
    loop {
        if let Err(e) = catch_up() {
            log(&format!("anime_dl: catch-up skipped: {e}"));
        }
        thread::sleep(Duration::from_secs(15 * 60));
    }
}
fn catch_up() -> Result<(), String> {
    crate::signin::settle()?; // after a sign-in AniList first gets what was watched meanwhile, or it would load again
    let _ = post("/api/v1/anilist/collection", &json!({}), 20); // fresh progress from AniList (another device may have watched)
    let l = lib()?;
    let q = queued_load();
    let ts = torrent_map();
    let failed = FAILED.lock().unwrap().clone();
    let t = now();
    let mut todo = vec![];
    for (id, m, prog) in watching_now()? {
        let have = l.local.get(&id).cloned().unwrap_or_default();
        let way = on_way(&q, id, ts.as_ref());
        let eps: Vec<i64> = ((prog + 1)..=aired(&m)).filter(|e| !have.contains(e) && !way.contains_key(e)).collect();
        if eps.is_empty() || eps.iter().all(|e| failed.get(&(id, *e)).is_some_and(|at| t.saturating_sub(*at) < RETRY_SECS)) {
            continue;
        }
        todo.push((id, title(&m), eps));
    }
    for (id, name, eps) in todo {
        log(&format!("anime_dl: catch-up {name}: eps {eps:?}"));
        if let Err(e) = run_ex(id, "missing".into(), None, true) {
            log(&format!("anime_dl: catch-up {name}: {e}"));
            continue;
        }
        // one show at a time: wait for its search to finish (at most 10 minutes)
        for _ in 0..200 {
            thread::sleep(Duration::from_secs(3));
            if !JOBS.lock().unwrap().iter().any(|j| j["id"] == id && j["state"] == "running") {
                break;
            }
        }
    }
    Ok(())
}

/// For the hub's Weiterschauen row: Watching shows that air now whose next episode (progress + 1) has aired but is not
/// on disk yet, with what is happening to it: on its way (torrent state) or missing (and when it is looked for again).
pub(crate) fn coming() -> Vec<Value> {
    if !crate::setup::get().anime.downloads {
        return vec![];
    }
    let Ok(l) = lib() else { return vec![] };
    let q = queued_load();
    let ts = torrent_map();
    let failed = FAILED.lock().unwrap().clone();
    let jobs = JOBS.lock().unwrap().clone();
    let mut out = vec![];
    for (id, m, prog) in watching_now().unwrap_or_default() {
        let ep = prog + 1;
        let have = l.local.get(&id).cloned().unwrap_or_default();
        if ep > aired(&m) || have.contains(&ep) {
            continue;
        }
        let way = on_way(&q, id, ts.as_ref());
        let searching = jobs.iter().any(|j| j["id"] == id && j["state"] == "running");
        let state = match way.get(&ep) {
            Some(s) => s.clone(),
            None if searching => json!({ "status": "searching" }),
            None => json!({ "status": "missing", "retry": failed.get(&(id, ep)).map(|at| at + RETRY_SECS) }),
        };
        out.push(json!({ "id": id, "title": title(&m), "ep": ep, "cover": m["coverImage"]["extraLarge"].as_str().or(m["coverImage"]["large"].as_str()),
            "banner": m["bannerImage"], "color": m["coverImage"]["color"], "dl": state, "coming": true }));
    }
    out
}

/// the hub (hub.rs) hands over every AniList media it shows, so "Laden" works for any of them
pub(crate) fn remember(m: &Value) {
    if let Some(id) = m["id"].as_i64().filter(|i| *i > 0) {
        let mut mc = MEDIA.lock().unwrap();
        // a fuller record (with episodes / nextAiringEpisode) is not replaced by a thinner one
        if mc.get(&id).map_or(true, |o| !o["episodes"].is_number() || m["episodes"].is_number()) {
            mc.insert(id, m.clone());
        }
    }
}
fn title(m: &Value) -> String {
    m["title"]["userPreferred"].as_str().or(m["title"]["english"].as_str()).or(m["title"]["romaji"].as_str()).unwrap_or("").to_string()
}
/// same folder name as tools\seanime-autorules.ps1 (English title, else romaji)
fn folder(m: &Value) -> String {
    let t = m["title"]["english"].as_str().filter(|s| !s.is_empty()).or(m["title"]["romaji"].as_str()).unwrap_or("Anime");
    let t: String = t.chars().filter(|c| !r#"\/:*?"<>|"#.contains(*c)).collect();
    t.trim().trim_end_matches('.').to_string()
}
/// last aired episode: next airing - 1, or the episode count of a finished show
fn aired(m: &Value) -> i64 {
    if let Some(n) = m["nextAiringEpisode"]["episode"].as_i64() {
        return n - 1;
    }
    if m["status"] == "FINISHED" { m["episodes"].as_i64().unwrap_or(0) } else { 0 }
}

fn queued_load() -> serde_json::Map<String, Value> {
    std::fs::read_to_string(queued_file()).ok().and_then(|s| serde_json::from_str::<Value>(s.trim_start_matches('\u{feff}')).ok())
        .and_then(|v| v.as_object().cloned()).unwrap_or_default()
}
/// a queued entry is either the old plain timestamp or { "at": unix secs, "hash": info hash (lower case), "name": release }
fn q_at(v: &Value) -> u64 {
    v.as_u64().or_else(|| v["at"].as_u64()).unwrap_or(0)
}
fn q_hash(v: &Value) -> Option<String> {
    v["hash"].as_str().filter(|h| !h.is_empty()).map(|h| h.to_lowercase())
}

/// qBittorrent's torrents by (lower-case) hash, or None when qBittorrent cannot be asked
fn torrent_map() -> Option<BTreeMap<String, Value>> {
    qb_torrents().ok().map(|ts| ts.into_iter().filter_map(|t| t["hash"].as_str().map(|h| (h.to_lowercase(), t.clone()))).collect())
}
/// what a torrent is doing, for the UI: { status, progress, speed, eta, size }
fn tor_state(t: &Value) -> Value {
    let st = t["state"].as_str().unwrap_or("");
    let p = t["progress"].as_f64().unwrap_or(0.0);
    let status = match st {
        _ if p >= 0.999 => "done",
        "downloading" | "forcedDL" | "metaDL" | "forcedMetaDL" | "allocating" => "downloading",
        "stalledDL" => "stalled",
        "checkingDL" | "checkingResumeData" | "moving" => "checking",
        "queuedDL" => "queued",
        "pausedDL" | "stoppedDL" => "paused",
        _ => "downloading",
    };
    json!({ "status": status, "progress": p, "speed": human_speed(t["dlspeed"].as_i64().unwrap_or(0)),
        "eta": human_eta(t["eta"].as_i64().unwrap_or(0)), "size": human_size(t["size"].as_i64().unwrap_or(0)) })
}

/// episodes of a show that are on their way, with the state of their torrent. With a hash: only while that torrent is
/// in qBittorrent and not broken (removed / error / files gone -> missing again, so it can be loaded anew). Old entries
/// without a hash, or qBittorrent not reachable: the old rule (queued in the last QUEUED_KEEP seconds).
fn on_way(q: &serde_json::Map<String, Value>, id: i64, ts: Option<&BTreeMap<String, Value>>) -> BTreeMap<i64, Value> {
    let t = now();
    let mut out = BTreeMap::new();
    let Some(o) = q.get(&id.to_string()).and_then(|v| v.as_object()) else { return out };
    for (e, v) in o {
        let Ok(ep) = e.parse::<i64>() else { continue };
        match (q_hash(v), ts) {
            (Some(h), Some(ts)) => {
                if let Some(tor) = ts.get(&h) {
                    let st = tor["state"].as_str().unwrap_or("");
                    if st != "error" && st != "missingFiles" {
                        out.insert(ep, tor_state(tor));
                    }
                }
            }
            _ => {
                if t.saturating_sub(q_at(v)) < QUEUED_KEEP {
                    out.insert(ep, json!({ "status": "queued", "progress": 0.0 }));
                }
            }
        }
    }
    out
}
/// release search failures per (media id, episode): when it was last looked for in vain. The catch-up waits
/// RETRY_SECS before it searches that episode again (a fresh episode needs a few hours for its subtitled release).
static FAILED: std::sync::Mutex<BTreeMap<(i64, i64), u64>> = std::sync::Mutex::new(BTreeMap::new());
const RETRY_SECS: u64 = 45 * 60;

fn queued_add(id: i64, eps: &[i64], tor: &Value) {
    let mut q = queued_load();
    let t = now();
    // drop old entries (14 days: a slow torrent keeps its record while it loads)
    for v in q.values_mut() {
        if let Some(o) = v.as_object_mut() {
            o.retain(|_, x| t.saturating_sub(q_at(x)) < 14 * 86400);
        }
    }
    q.retain(|_, v| v.as_object().is_some_and(|o| !o.is_empty()));
    let e = q.entry(id.to_string()).or_insert_with(|| json!({}));
    let hash = tor["infoHash"].as_str().unwrap_or("").to_lowercase();
    for n in eps {
        e[n.to_string()] = json!({ "at": t, "hash": hash, "name": tor["name"] });
        FAILED.lock().unwrap().remove(&(id, *n));
    }
    let file = queued_file();
    let tmp = file.with_extension("json.tmp");
    if std::fs::write(&tmp, Value::Object(q).to_string()).is_ok() {
        let _ = std::fs::rename(&tmp, &file);
    }
}

/// what the library knows: list entry per media id, main episodes on disk per media id, auto-downloader folders
struct Lib {
    list: BTreeMap<i64, (String, i64)>, // id -> (status, progress)
    local: BTreeMap<i64, BTreeSet<i64>>,
    dest: BTreeMap<i64, String>,
}
fn lib() -> Result<Lib, String> {
    let coll = get("/api/v1/library/collection", 8)?;
    let mut list = BTreeMap::new();
    {
        let mut mc = MEDIA.lock().unwrap();
        for l in coll["lists"].as_array().into_iter().flatten() {
            for e in l["entries"].as_array().into_iter().flatten() {
                let id = e["mediaId"].as_i64().unwrap_or(0);
                list.insert(id, (l["status"].as_str().unwrap_or("").to_string(), e["listData"]["progress"].as_i64().unwrap_or(0)));
                if e["media"].is_object() {
                    mc.insert(id, e["media"].clone());
                }
            }
        }
    }
    let mut local: BTreeMap<i64, BTreeSet<i64>> = BTreeMap::new();
    for f in get("/api/v1/library/local-files", 8)?.as_array().into_iter().flatten() {
        let id = f["mediaId"].as_i64().unwrap_or(0);
        if id > 0 && f["ignored"] != true && f["metadata"]["type"] == "main" {
            local.entry(id).or_default().insert(f["metadata"]["episode"].as_i64().unwrap_or(0));
        }
    }
    let mut dest = BTreeMap::new();
    for r in get("/api/v1/auto-downloader/rules", 5).ok().as_ref().and_then(|v| v.as_array()).into_iter().flatten() {
        if let (Some(id), Some(d)) = (r["mediaId"].as_i64(), r["destination"].as_str()) {
            dest.insert(id, d.to_string());
        }
    }
    Ok(Lib { list, local, dest })
}

/// one show as the UI shows it
fn row(m: &Value, l: &Lib) -> Value {
    let id = m["id"].as_i64().unwrap_or(0);
    let (st, prog) = l.list.get(&id).cloned().unwrap_or_default();
    json!({ "id": id, "title": title(m), "cover": m["coverImage"]["large"], "banner": m["bannerImage"], "color": m["coverImage"]["color"],
        "status": m["status"], "format": m["format"], "year": m["seasonYear"].as_i64().or(m["startDate"]["year"].as_i64()),
        "total": m["episodes"], "aired": aired(m), "next": m["nextAiringEpisode"], "list": if st.is_empty() { Value::Null } else { json!(st) },
        "progress": prog, "local": l.local.get(&id).map(|s| s.len()).unwrap_or(0), "genres": m["genres"] })
}

pub(crate) fn season_now() -> (&'static str, i64) {
    // civil date from unix days (Howard Hinnant)
    let z = (now() / 86400) as i64 + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + if month <= 2 { 1 } else { 0 };
    match month {
        12 => ("WINTER", year + 1),
        1 | 2 => ("WINTER", year),
        3..=5 => ("SPRING", year),
        6..=8 => ("SUMMER", year),
        _ => ("FALL", year),
    }
}

/// The "Laden" tab: active torrents, missing episodes of Watching shows, new seasons, popular this season, running jobs.
#[tauri::command(async)]
pub fn anime_dl_list() -> Result<Value, String> {
    let l = lib()?;
    let q = queued_load();
    let media = MEDIA.lock().unwrap().clone();
    // which show + episode each queued torrent is (by hash), so a row reads "Student Council · Folge 9", not the release
    let mut by_hash: BTreeMap<String, (i64, i64)> = BTreeMap::new();
    for (id, o) in &q {
        for (e, v) in o.as_object().into_iter().flatten() {
            if let (Some(h), Ok(id), Ok(ep)) = (q_hash(v), id.parse::<i64>(), e.parse::<i64>()) {
                by_hash.insert(h, (id, ep));
            }
        }
    }
    // unfinished torrents in qBittorrent, in loading order (running, then the queue); finished + seeding ones are not shown
    let mut active = vec![];
    for mut t in unfinished().unwrap_or_default() {
        let cp = t["path"].as_str().unwrap_or("").replace('\\', "/");
        let (r, n) = (root(), root().len());
        let fold = if cp.len() > n && cp.is_char_boundary(n) && cp[..n].eq_ignore_ascii_case(&r) { cp[n..].split('/').next().unwrap_or("").to_string() } else { String::new() };
        t["folder"] = json!(fold);
        if let Some((id, ep)) = t["hash"].as_str().and_then(|h| by_hash.get(&h.to_lowercase())) {
            if let Some(m) = media.get(id) {
                t["show"] = json!(title(m));
            }
            t["ep"] = json!(ep);
        }
        active.push(t);
    }
    let ts = torrent_map();
    let failed = FAILED.lock().unwrap().clone();
    // Watching shows with aired episodes that are neither on disk nor on their way
    let mut missing = vec![];
    for (id, (st, prog)) in &l.list {
        if st != "CURRENT" && st != "REPEATING" {
            continue;
        }
        let Some(m) = media.get(id) else { continue };
        let have = l.local.get(id).cloned().unwrap_or_default();
        let way = on_way(&q, *id, ts.as_ref());
        let eps: Vec<i64> = ((prog + 1)..=aired(m)).filter(|e| !have.contains(e) && !way.contains_key(e)).collect();
        if eps.is_empty() {
            continue;
        }
        let mut r = row(m, &l);
        r["eps"] = json!(eps);
        r["way"] = json!(way.len());
        // searched in vain a moment ago (no subtitled release yet): when the catch-up looks again
        if let Some(at) = failed.get(&(*id, eps[0])) {
            r["retry"] = json!(at + RETRY_SECS);
        }
        missing.push(r);
    }
    let (season, year) = season_now();
    let cached = DISCOVER.lock().unwrap().clone().filter(|c| now().saturating_sub(c.0) < 600);
    let (seq_raw, pop_raw) = match cached {
        Some((_, a, b)) => (a, b),
        None => {
            let a = get("/api/v1/anilist/list-missed-sequels", 10).ok().and_then(|v| v.as_array().cloned()).unwrap_or_default();
            let body = json!({ "page": 1, "perPage": 30, "sort": ["POPULARITY_DESC"], "season": season, "seasonYear": year, "isAdult": false, "format": "TV" });
            let b = post("/api/v1/anilist/list-anime", &body, 10).ok().and_then(|d| d["Page"]["media"].as_array().cloned());
            if let Some(b) = &b {
                *DISCOVER.lock().unwrap() = Some((now(), a.clone(), b.clone()));
            }
            (a, b.unwrap_or_default())
        }
    };
    // sequels of finished shows that are not on the list (Seanime asks AniList)
    let mut sequels = vec![];
    for m in &seq_raw {
        let id = m["id"].as_i64().unwrap_or(0);
        if id > 0 && !l.list.contains_key(&id) && m["status"] != "NOT_YET_RELEASED" {
            MEDIA.lock().unwrap().insert(id, m.clone());
            sequels.push(row(m, &l));
        }
    }
    // this season's most popular shows that are not on the list
    let mut popular = vec![];
    for m in &pop_raw {
        let id = m["id"].as_i64().unwrap_or(0);
        if id > 0 && !l.list.contains_key(&id) && aired(m) > 0 {
            MEDIA.lock().unwrap().insert(id, m.clone());
            popular.push(row(m, &l));
        }
        if popular.len() >= 12 {
            break;
        }
    }
    let jobs: Vec<Value> = JOBS.lock().unwrap().iter().filter(|j| now().saturating_sub(j["at"].as_u64().unwrap_or(0)) < 600).cloned().collect();
    Ok(json!({ "active": active, "missing": missing, "sequels": sequels, "popular": popular, "jobs": jobs, "season": season, "year": year }))
}

/// AniList search (through Seanime) for the "Laden" tab
#[tauri::command(async)]
pub fn anime_dl_search(q: String) -> Result<Value, String> {
    let q: String = q.trim().chars().take(60).collect();
    if q.is_empty() {
        return Ok(json!([]));
    }
    let l = lib()?;
    let d = post("/api/v1/anilist/list-anime", &json!({ "page": 1, "perPage": 15, "search": q, "isAdult": false, "sort": ["SEARCH_MATCH"] }), 10)?;
    let mut out = vec![];
    for m in d["Page"]["media"].as_array().into_iter().flatten() {
        let id = m["id"].as_i64().unwrap_or(0);
        if id > 0 && m["format"] != "MUSIC" {
            MEDIA.lock().unwrap().insert(id, m.clone());
            out.push(row(m, &l));
        }
    }
    Ok(json!(out))
}

/// season numbers a title or release name mentions: "S2", "S03E03", "Season 02", "3rd Season"
fn seasons(name: &str) -> BTreeSet<i64> {
    let t: Vec<String> = name.to_lowercase().split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()).map(String::from).collect();
    let mut out = BTreeSet::new();
    for (i, w) in t.iter().enumerate() {
        let next = t.get(i + 1).map(|s| s.as_str()).unwrap_or("");
        // s2, s02, s03e05
        if let Some(r) = w.strip_prefix('s') {
            let d: String = r.chars().take_while(|c| c.is_ascii_digit()).collect();
            let rest = &r[d.len()..];
            if !d.is_empty() && d.len() <= 2 && (rest.is_empty() || (rest.starts_with('e') && rest[1..].chars().all(|c| c.is_ascii_digit()) && rest.len() > 1)) {
                out.insert(d.parse().unwrap_or(0));
            }
        }
        // season 2 / season02
        if let Some(r) = w.strip_prefix("season") {
            let n = if r.is_empty() { next } else { r };
            if !n.is_empty() && n.len() <= 2 && n.chars().all(|c| c.is_ascii_digit()) {
                out.insert(n.parse().unwrap_or(0));
            }
        }
        // 2nd season / 3rd season
        if next == "season" {
            for suf in ["st", "nd", "rd", "th"] {
                if let Some(d) = w.strip_suffix(suf).filter(|d| !d.is_empty() && d.len() <= 2 && d.chars().all(|c| c.is_ascii_digit())) {
                    out.insert(d.parse().unwrap_or(0));
                }
            }
        }
    }
    out.remove(&0);
    out
}
/// the season of an AniList entry, from its titles and synonyms (none named = 1)
fn media_season(m: &Value) -> i64 {
    let mut names: Vec<&str> = vec![m["title"]["english"].as_str().unwrap_or(""), m["title"]["romaji"].as_str().unwrap_or("")];
    names.extend(m["synonyms"].as_array().into_iter().flatten().filter_map(|v| v.as_str()));
    names.iter().flat_map(|n| seasons(n)).max().unwrap_or(1)
}

/// lower-case words of a release name ("[Ohys-Raws] Show - 05" -> ohys, raws, show, 05)
fn words(name: &str) -> Vec<String> {
    name.to_lowercase().split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()).map(String::from).collect()
}
/// a raw release (no subtitles): the word "raw"/"raws" ("[Ohys-Raws]", "[RAW]"), but not Erai-raws (subbed) and not
/// a title that merely contains the letters ("Yasei no Last Boss ga Arawareta" was refused for weeks)
fn is_raw(name: &str) -> bool {
    let w = words(name);
    w.iter().enumerate().any(|(i, x)| (x == "raw" || x == "raws") && !(x == "raws" && i > 0 && w[i - 1] == "erai"))
}
/// dub-only: a word like "dub", "dubbed", "engdub", unless the release also says dual audio / multi
fn is_dub_only(name: &str) -> bool {
    let w = words(name);
    let dub = w.iter().any(|x| x == "dub" || x == "dubbed" || (x.ends_with("dub") && x.len() <= 6));
    dub && !w.iter().any(|x| x.starts_with("dual") || x.starts_with("multi"))
}

/// best release among Seanime's search results: 1080p before 720p before the rest, then the most seeders (SubsPlease /
/// Erai-raws slightly preferred); never raws (no subtitles) or dub-only releases; at least one seeder
fn pick(ts: &[Value], ep: Option<i64>, season: i64) -> Option<Value> {
    let mut best: Option<((u8, i64), Value)> = None;
    for t in ts {
        let batch = t["isBatch"] == true;
        match ep {
            Some(e) => {
                if batch || t["episodeNumber"].as_i64() != Some(e) {
                    continue;
                }
            }
            None => {
                if !batch {
                    continue;
                }
            }
        }
        let name = t["name"].as_str().unwrap_or("").to_lowercase();
        let seeds = t["seeders"].as_i64().unwrap_or(0);
        if seeds < 1 {
            continue;
        }
        if is_raw(&name) {
            continue;
        }
        // Seanime's smart search also returns other seasons of the same show (e.g. "S2 - 05" for season 1)
        let ss = seasons(&name);
        if !ss.is_empty() && !ss.contains(&season) {
            continue;
        }
        if is_dub_only(&name) {
            continue;
        }
        let res = t["resolution"].as_str().unwrap_or("").to_lowercase();
        let tier = if res.contains("1080") || name.contains("1080p") { 0 } else if res.contains("720") || name.contains("720p") { 1 } else if res.contains("2160") || res.contains("4k") { 2 } else { 3 };
        let g = t["releaseGroup"].as_str().unwrap_or("").to_lowercase();
        let score = if g == "subsplease" || g == "erai-raws" { seeds * 13 / 10 } else { seeds };
        let key = (tier, -score);
        if best.as_ref().map_or(true, |(k, _)| key < *k) {
            best = Some((key, t.clone()));
        }
    }
    best.map(|(_, t)| t)
}

fn search(m: &Value, ep: Option<i64>) -> Result<Vec<Value>, String> {
    let provider = get("/api/v1/settings", 5).ok().and_then(|s| s["library"]["torrentProvider"].as_str().map(String::from)).filter(|p| !p.is_empty())
        .unwrap_or_else(|| "nyaa".into());
    let body = json!({ "type": "smart", "provider": provider, "episodeNumber": ep.unwrap_or(0), "batch": ep.is_none(), "media": m,
        "bestRelease": false, "resolution": "" });
    let d = post("/api/v1/torrent/search", &body, 40)?;
    Ok(d["torrents"].as_array().cloned().unwrap_or_default())
}
fn download(t: &Value, dest: &str, m: &Value) -> Result<(), String> {
    let body = json!({ "torrents": [t], "destination": dest, "smartSelect": { "enabled": false, "missingEpisodeNumbers": [] },
        "deselect": { "enabled": false, "indices": [] }, "media": m });
    post("/api/v1/torrent-client/download", &body, 30).map(|_| ())
}

fn job_set(key: &str, f: impl FnOnce(&mut Value)) {
    let mut j = JOBS.lock().unwrap();
    if let Some(x) = j.iter_mut().find(|x| x["key"] == key) {
        f(x);
        x["at"] = json!(now());
    }
}

/// Queue episodes of a show. mode "missing" = every aired episode after the AniList progress that is not on disk;
/// "start" = the same, and the show goes to Watching on AniList (new episodes then come by themselves);
/// "one" = only the next such episode. Runs in the background; anime_dl_list reports the job.
#[tauri::command(async)]
pub fn anime_dl(id: i64, mode: String) -> Result<Value, String> {
    run(id, mode, None)
}
/// `from`: first episode to load (hub: "Watching from episode n"), else after the AniList progress
pub(crate) fn run(id: i64, mode: String, from_ep: Option<i64>) -> Result<Value, String> {
    run_ex(id, mode, from_ep, false)
}
/// `auto`: started by the catch-up (auto_loop), not by a button. Such a job shows in the Laden tab while it runs; if it
/// finds nothing it disappears again (the "Fehlt noch" row then says when it looks again) instead of an error row.
fn run_ex(id: i64, mode: String, from_ep: Option<i64>, auto: bool) -> Result<Value, String> {
    if !crate::setup::get().anime.downloads {
        return Err("Downloads sind nicht eingerichtet".into());
    }
    let m = MEDIA.lock().unwrap().get(&id).cloned().ok_or("Serie unbekannt, Liste neu laden")?;
    let l = lib()?;
    let q = queued_load();
    // a show without any file is missing from Seanime's library collection: its list entry then comes from AniList
    let (st, prog) = l.list.get(&id).cloned().or_else(|| anilist_entry(id)).unwrap_or_default();
    let have = l.local.get(&id).cloned().unwrap_or_default();
    let ts = torrent_map();
    let qd: BTreeSet<i64> = on_way(&q, id, ts.as_ref()).into_keys().collect();
    let last = aired(&m);
    // a show that is finished on the list starts from 1 again only if nothing is on disk; otherwise after the progress
    let from = from_ep.unwrap_or(if st == "COMPLETED" { 1 } else { prog + 1 }).max(1);
    let mut eps: Vec<i64> = (from..=last).filter(|e| !have.contains(e) && !qd.contains(e)).collect();
    if mode == "one" {
        eps.truncate(1);
    }
    if eps.is_empty() && mode != "start" {
        return Err(if last <= 0 { "Noch keine Folge erschienen".into() } else { "Alle Folgen sind schon da oder unterwegs".into() });
    }
    let key = format!("{id}:{}", now());
    let t = title(&m);
    {
        let mut j = JOBS.lock().unwrap();
        if j.iter().any(|x| x["id"] == id && x["state"] == "running") {
            return Err("Läuft schon".into());
        }
        j.retain(|x| now().saturating_sub(x["at"].as_u64().unwrap_or(0)) < 600);
        j.push(json!({ "key": key, "id": id, "title": t, "total": eps.len(), "done": 0, "failed": [], "state": "running", "at": now(), "mode": mode,
            "pick": "", "eps": eps, "auto": auto }));
    }
    let dest = l.dest.get(&id).cloned().unwrap_or_else(|| format!("{}{}", root(), folder(&m)));
    log(&format!("anime_dl: {t} ({id}) mode {mode}{}, eps {eps:?} -> {dest}", if auto { " (auto)" } else { "" }));
    let n = eps.len();
    let k2 = key.clone();
    thread::spawn(move || {
        let key = k2;
        if mode == "start" && st != "CURRENT" && st != "REPEATING" {
            let r = crate::hub::save_entry(id, "CURRENT", if st == "COMPLETED" { 0 } else { prog });
            log(&format!("anime_dl: {id} -> Watching: {}", r.as_ref().map(|_| "ok".to_string()).unwrap_or_else(|e| e.clone())));
        }
        let mut done: Vec<i64> = vec![];
        let mut failed: Vec<i64> = vec![];
        // a finished show with many missing episodes: one batch torrent of the whole season first
        if m["status"] == "FINISHED" && n >= 6 && from == 1 && have.is_empty() {
            match search(&m, None).map(|ts| pick(&ts, None, media_season(&m))) {
                Ok(Some(b)) => match download(&b, &dest, &m) {
                    Ok(()) => {
                        log(&format!("anime_dl: batch {}", b["name"].as_str().unwrap_or("")));
                        let bn = b["name"].as_str().unwrap_or("").to_string();
                        thread::spawn(move || batch_sequential(&bn));
                        done = eps.clone();
                        queued_add(id, &done, &b);
                        job_set(&key, |x| { x["done"] = json!(n); x["pick"] = b["name"].clone(); x["batch"] = json!(true); });
                    }
                    Err(e) => log(&format!("anime_dl: batch download failed: {e}")),
                },
                Ok(None) => log("anime_dl: no batch release, episode by episode"),
                Err(e) => log(&format!("anime_dl: batch search failed: {e}")),
            }
        }
        if done.is_empty() {
            for &e in eps.iter().take(MAX_EPS) {
                let r = search(&m, Some(e)).and_then(|ts| pick(&ts, Some(e), media_season(&m)).ok_or_else(|| "kein passender Release".to_string()))
                    .and_then(|t| download(&t, &dest, &m).map(|_| t));
                match r {
                    Ok(t) => {
                        log(&format!("anime_dl: ep {e}: {}", t["name"].as_str().unwrap_or("")));
                        done.push(e);
                        queued_add(id, &[e], &t);
                        job_set(&key, |x| { x["done"] = json!(done.len()); x["pick"] = t["name"].clone(); });
                    }
                    Err(err) => {
                        log(&format!("anime_dl: ep {e} failed: {err}"));
                        failed.push(e);
                        FAILED.lock().unwrap().insert((id, e), now());
                        job_set(&key, |x| x["failed"] = json!(failed));
                    }
                }
            }
        }
        let state = if done.is_empty() && n > 0 { "error" } else { "done" };
        if auto && state == "error" {
            JOBS.lock().unwrap().retain(|x| x["key"] != key.as_str());
        } else {
            job_set(&key, |x| { x["state"] = json!(state); });
        }
    });
    Ok(json!({ "eps": n, "title": t }))   // eps 0 + "start" = only put on Watching (AutoRules loads episode 1 when it airs)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn raw_and_dub_words() {
        assert!(is_raw("[Ohys-Raws] Sousou no Frieren - 05 (1080p)"));
        assert!(is_raw("[RAW] Show - 05 [1080p]"));
        assert!(!is_raw("[Erai-raws] Black Clover 2nd Season - 10 [1080p CR WEB-DL AVC AAC][MultiSub]"));
        assert!(!is_raw("A Wild Last Boss Appeared S02E12 1080p CR WEB-DL AAC2.0 H.264-VARYG (Yasei no Last Boss ga Arawareta! 2nd Season, Multi-Subs)"));
        assert!(is_dub_only("[X] Sousou no Frieren - 05 (720p) [Dub]"));
        assert!(is_dub_only("Show S01E05 1080p ENGDUB"));
        assert!(!is_dub_only("Overgeared S01E11 1080p CR WEB-DL DUAL AAC2.0 H.264-VARYG (Dual-Audio, Multi-Subs)"));
        let t = json!({ "name": "A Wild Last Boss Appeared S02E12 1080p CR WEB-DL AAC2.0 H.264-VARYG (Yasei no Last Boss ga Arawareta! 2nd Season, Multi-Subs)",
            "seeders": 200, "episodeNumber": 12, "resolution": "1080p" });
        assert!(pick(&[t], Some(12), 2).is_some());
    }

    #[test]
    fn season_markers() {
        let v = |s: &str| seasons(s).into_iter().collect::<Vec<_>>();
        assert_eq!(v("[SubsPlease] Sousou no Frieren S2 - 05 (1080p) [6AAEC79A].mkv"), vec![2]);
        assert_eq!(v("[Judas] Sousou no Frieren (Frieren Beyond Journey`s End) (Season 02) [1080p][HEVC]"), vec![2]);
        assert_eq!(v("[Erai-raws] Kusuriya no Hitorigoto 3rd Season - 03 [1080p CR WEB-DL AVC AAC]"), vec![3]);
        assert_eq!(v("[Cytox] The Apothecary Diaries S03E03 1080p CR WEBRip x265"), vec![3]);
        assert_eq!(v("[SubsPlease] Sousou no Frieren - 05 (1080p) [8E3F8FA5].mkv"), Vec::<i64>::new());
        assert_eq!(v("[EMBER] Frieren (2023) (Season 1) [BDRip] [1080p Dual Audio HEVC 10 bits DDP]"), vec![1]);
        assert_eq!(v("[ASW] Show - 05 [1080p HEVC x265 10Bit][AAC] h264 s"), Vec::<i64>::new());
        let m = json!({ "title": { "english": "The Apothecary Diaries Season 3", "romaji": "Kusuriya no Hitorigoto 3rd Season" }, "synonyms": [] });
        assert_eq!(media_season(&m), 3);
        let t = |n: &str, s: i64| json!({ "name": n, "seeders": s, "episodeNumber": 5, "resolution": "1080p" });
        let ts = vec![t("[SubsPlease] Sousou no Frieren S2 - 05 (1080p)", 480), t("[SubsPlease] Sousou no Frieren - 05 (1080p)", 111),
            t("[Ohys-Raws] Sousou no Frieren - 05 (1080p)", 900), t("[X] Sousou no Frieren - 05 (720p) [Dub]", 999)];
        assert_eq!(pick(&ts, Some(5), 1).unwrap()["seeders"], 111);
        assert_eq!(pick(&ts, Some(5), 2).unwrap()["seeders"], 480);
    }
}
