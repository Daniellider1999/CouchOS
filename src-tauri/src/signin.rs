// Couch OS · Seanime's AniList sign-in (2026-12-29)
// Seanime signs itself out as soon as one AniList answer contains "invalid token" or "user not found". From then on it
// keeps a list of its own on this PC and still reports "Updated progress on AniList", so nobody notices while AniList
// stands still. This module watches the sign-in: signed out, the Anime section says so and every change of the local
// list is remembered; signed in again, those changes go to AniList by themselves. Progress only ever moves forward, and
// a status changed on AniList in the meantime stays. Until that is done nothing is downloaded: the old progress would
// fetch watched episodes again.
use crate::{dl, hub, log};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

static OUT: AtomicBool = AtomicBool::new(false);
static BUSY: Mutex<()> = Mutex::new(()); // one catch-up at a time
static APP: Mutex<Option<AppHandle>> = Mutex::new(None);
const TRIES: i64 = 5; // an entry AniList keeps refusing must not hold up the downloads for ever

pub fn signed_out() -> bool {
    OUT.load(SeqCst)
}

/// { name, since, entries: [{ id, title, status, progress, startedAt, updatedAt, tries }] }; since = signed out at
fn file() -> std::path::PathBuf {
    crate::data_dir().join("anime-signin.json")
}
fn load() -> Value {
    std::fs::read_to_string(file()).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(json!({}))
}
fn save(v: &Value) -> Result<(), String> {
    if load() == *v {
        return Ok(());
    }
    let tmp = file().with_extension("tmp");
    std::fs::write(&tmp, v.to_string()).and_then(|_| std::fs::rename(&tmp, file())).map_err(|e| format!("anime-signin.json: {e}"))
}

/// what changed in Seanime's own list since the sign-out
fn changes(coll: &Value, since: i64) -> Vec<Value> {
    let mut v = vec![];
    for l in coll["MediaListCollection"]["lists"].as_array().into_iter().flatten() {
        for e in l["entries"].as_array().into_iter().flatten() {
            let (id, at) = (e["media"]["id"].as_i64().unwrap_or(0), e["updatedAt"].as_i64().unwrap_or(0));
            if id > 0 && at >= since {
                let st = if e["status"].is_null() { &l["status"] } else { &e["status"] };
                v.push(json!({ "id": id, "title": e["media"]["title"]["userPreferred"], "status": st,
                    "progress": e["progress"].as_i64().unwrap_or(0), "startedAt": e["startedAt"], "updatedAt": at }));
            }
        }
    }
    v
}

/// What AniList should get for one remembered change: (status, progress), or None when it already has that or more
fn decide(real: Option<&Value>, mine: &Value) -> Option<(String, i64)> {
    let ms = mine["status"].as_str()?;
    let mp = mine["progress"].as_i64().unwrap_or(0);
    let Some(r) = real else { return Some((ms.into(), mp)) };
    let rs = r["status"].as_str().unwrap_or("");
    let rp = r["progress"].as_i64().unwrap_or(0);
    let real_newer = r["updatedAt"].as_i64().unwrap_or(0) > mine["updatedAt"].as_i64().unwrap_or(0);
    if mp < rp {
        return None;
    }
    let status = if ms != "COMPLETED" && (real_newer || rs == "REPEATING") { rs } else { ms };
    if mp == rp && (real_newer || status == rs || matches!(rs, "COMPLETED" | "REPEATING")) {
        return None;
    }
    Some((status.into(), mp))
}

/// (signed out, account name)
fn state() -> Result<(bool, String), String> {
    let u = dl::get("/api/v1/status", 10)?["user"].clone();
    if !u.is_object() {
        return Err("Seanime: no user in the status".into());
    }
    Ok((u["isSimulated"] == true, u["viewer"]["name"].as_str().unwrap_or("").to_string()))
}

/// Look at the sign-in now; send what was remembered. Ok = AniList (or the local list) is up to date.
pub fn settle() -> Result<(), String> {
    let _one = BUSY.lock().unwrap_or_else(|e| e.into_inner());
    let (out, name) = state()?;
    let mut f = load();
    if out {
        // without a sign-in ever seen, this Seanime is meant to run without AniList
        if f["name"].is_null() && f["since"].is_null() {
            return Ok(());
        }
        if f["since"].is_null() {
            f["since"] = json!(dl::now() as i64 - 60);
            log("signin: Seanime signed itself out of AniList; progress stays on this PC until the next sign-in");
        }
        let coll = dl::get("/api/v1/anilist/collection", 10)?;
        f["entries"] = json!(changes(&coll, f["since"].as_i64().unwrap_or(0)));
        save(&f)?;
        if !OUT.swap(true, SeqCst) {
            tell(json!({ "out": true }));
        }
        return Ok(());
    }
    let was_out = OUT.swap(false, SeqCst);
    let todo = f["entries"].as_array().cloned().unwrap_or_default();
    let other = f["name"].as_str().is_some_and(|n| n != name);
    if todo.is_empty() || other {
        if other && !todo.is_empty() {
            log("signin: another AniList account, the remembered progress is not sent");
        }
        save(&json!({ "name": name }))?;
        if was_out {
            hub::forget("mine:");
            tell(json!({ "out": false, "sent": 0, "failed": 0 }));
        }
        return Ok(());
    }
    log(&format!("signin: signed in again, {} remembered change(s) to compare with AniList", todo.len()));
    dl::post("/api/v1/anilist/collection", &json!({}), 30)?; // the real list, not Seanime's memory
    let (mut left, mut sent, mut failed) = (vec![], 0, 0);
    for (i, e) in todo.iter().enumerate() {
        match send(e) {
            Ok(None) => {}
            Ok(Some((s, p))) => {
                sent += 1;
                log(&format!("signin: {} -> {s}, episode {p}", e["title"].as_str().unwrap_or("")));
                std::thread::sleep(Duration::from_millis(2500)); // AniList allows about 30 requests a minute
            }
            Err(x) => {
                let n = e["tries"].as_i64().unwrap_or(0) + 1;
                log(&format!("signin: {} not saved (try {n}): {x}", e["title"].as_str().unwrap_or("")));
                if state().map_or(true, |(out, _)| out) {
                    left.extend_from_slice(&todo[i..]); // signed out again or Seanime gone: all of the rest later
                    break;
                }
                if n < TRIES {
                    let mut e = e.clone();
                    e["tries"] = json!(n);
                    left.push(e);
                } else {
                    failed += 1;
                }
            }
        }
    }
    hub::forget("mine:");
    let rest = left.len();
    f["name"] = json!(name);
    f["entries"] = json!(left);
    save(&if rest == 0 { json!({ "name": name }) } else { f })?;
    log(&format!("signin: {sent} sent to AniList, {rest} left, {failed} given up"));
    if rest > 0 {
        return Err(format!("{rest} remembered change(s) still have to go to AniList"));
    }
    tell(json!({ "out": false, "sent": sent, "failed": failed }));
    Ok(())
}
fn send(e: &Value) -> Result<Option<(String, i64)>, String> {
    let id = e["id"].as_i64().unwrap_or(0);
    // read again for every show: an episode may end while this runs
    let coll = dl::get("/api/v1/anilist/collection", 10)?;
    if !coll["MediaListCollection"]["lists"].is_array() {
        return Err("no list from AniList".into());
    }
    let Some((status, progress)) = decide(hub::list_entry(&coll, id).as_ref(), e) else { return Ok(None) };
    if state()?.0 {
        return Err("signed out".into());
    }
    hub::save_entry_at(id, &status, progress, e)?;
    Ok(Some((status, progress)))
}
fn tell(v: Value) {
    if let Some(a) = APP.lock().unwrap().as_ref() {
        let _ = a.emit("anime-signin", v);
    }
}

pub fn watch_loop(app: AppHandle) {
    *APP.lock().unwrap() = Some(app);
    let mut said = String::new();
    loop {
        let wait = match settle() {
            Ok(()) => { said.clear(); 30 }
            Err(e) => {
                if e != said {
                    log(&format!("signin: {e}"));
                    said = e;
                }
                60
            }
        };
        std::thread::sleep(Duration::from_secs(wait));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn e(s: &str, p: i64, at: i64) -> Value {
        json!({ "status": s, "progress": p, "updatedAt": at })
    }
    fn d(real: Value, mine: Value) -> Option<(String, i64)> {
        decide(Some(&real), &mine)
    }
    #[test]
    fn progress_only_moves_forward() {
        assert_eq!(d(e("CURRENT", 8, 1), e("CURRENT", 12, 5)), Some(("CURRENT".into(), 12)));
        assert_eq!(d(e("CURRENT", 8, 1), e("COMPLETED", 12, 5)), Some(("COMPLETED".into(), 12)));
        assert_eq!(d(e("CURRENT", 9, 1), e("CURRENT", 4, 5)), None);
        assert_eq!(d(e("COMPLETED", 12, 1), e("CURRENT", 3, 5)), None);
        assert_eq!(d(e("COMPLETED", 12, 1), e("COMPLETED", 12, 5)), None);
        assert_eq!(decide(None, &e("CURRENT", 0, 5)), Some(("CURRENT".into(), 0)));
    }
    #[test]
    fn a_newer_status_on_anilist_stays() {
        assert_eq!(d(e("PLANNING", 0, 1), e("CURRENT", 0, 5)), Some(("CURRENT".into(), 0)));
        assert_eq!(d(e("DROPPED", 3, 9), e("CURRENT", 3, 5)), None);
        assert_eq!(d(e("PAUSED", 3, 9), e("CURRENT", 5, 5)), Some(("PAUSED".into(), 5)));
        assert_eq!(d(e("REPEATING", 3, 1), e("CURRENT", 5, 5)), Some(("REPEATING".into(), 5)));
    }
    #[test]
    fn only_changes_since_the_sign_out() {
        let m = |id: i64, at: i64| json!({ "media": { "id": id }, "status": null, "progress": 2, "updatedAt": at });
        let c = json!({ "MediaListCollection": { "lists": [{ "status": "CURRENT", "entries": [m(1, 50), m(2, 150)] }] } });
        let v = changes(&c, 100);
        assert_eq!((v.len(), v[0]["id"].as_i64(), v[0]["status"].as_str()), (1, Some(2), Some("CURRENT")));
    }
}
