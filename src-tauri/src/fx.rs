//! Extras (2026-11-17): synced lyrics (LRCLIB), anime opening/ending skip times (AniSkip), a small client for MPV's
//! control pipe, and the UI language for texts the launcher shows outside the page (MPV on-screen messages).

use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const UA: &str = "CouchOS/0.2 (private living-room TV launcher)";

static LANG: Mutex<String> = Mutex::new(String::new());
pub fn set_lang(l: &str) {
    *LANG.lock().unwrap() = l.to_string();
}
/// German or English text by the launcher's UI language (Menu -> Sprache)
pub fn t(de: &str, en: &str) -> String {
    if LANG.lock().unwrap().as_str() == "en" { en.into() } else { de.into() }
}

fn unix() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn get_json(url: &str, q: &[(&str, &str)], secs: u64) -> Result<Value, String> {
    let mut r = ureq::get(url).set("User-Agent", UA).timeout(Duration::from_secs(secs));
    for (k, v) in q {
        r = r.query(k, v);
    }
    match r.call() {
        Ok(r) => serde_json::from_str(&r.into_string().map_err(|e| e.to_string())?).map_err(|e| e.to_string()),
        Err(ureq::Error::Status(404, _)) => Ok(Value::Null),
        Err(e) => Err(e.to_string()),
    }
}

// ---------- lyrics ----------

/// Time-synced lyrics (LRC text) for a track from lrclib.net, cached in %LOCALAPPDATA%\CouchOS\lyrics.
/// Misses are cached too and asked again after 3 days. -> {"synced": "[00:12.30] …" | null, "plain", "instrumental"}
pub fn lyrics(artist: &str, title: &str, album: &str, dur: f64) -> Result<Value, String> {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    (artist.to_lowercase(), title.to_lowercase()).hash(&mut h);
    let dir = crate::data_dir().join("lyrics");
    let _ = std::fs::create_dir_all(&dir);
    let file = dir.join(format!("{:016x}.json", h.finish()));
    if let Some(v) = std::fs::read_to_string(&file).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok()) {
        let fresh = unix().saturating_sub(v["at"].as_u64().unwrap_or(0)) < 3 * 86400;
        if !v["synced"].is_null() || v["instrumental"].as_bool() == Some(true) || fresh {
            return Ok(v);
        }
    }
    let d = format!("{}", dur.round() as i64);
    let mut q = vec![("artist_name", artist), ("track_name", title)];
    if !album.is_empty() {
        q.push(("album_name", album));
    }
    if dur > 0.0 {
        q.push(("duration", d.as_str()));
    }
    let mut hit = get_json("https://lrclib.net/api/get", &q, 6)?;
    if hit["syncedLyrics"].is_null() {
        // not exact: search and take the closest duration that has synced lyrics
        let s = get_json("https://lrclib.net/api/search", &[("artist_name", artist), ("track_name", title)], 6)?;
        if let Some(best) = s.as_array().into_iter().flatten().filter(|x| x["syncedLyrics"].is_string())
            .min_by_key(|x| ((x["duration"].as_f64().unwrap_or(0.0) - dur).abs() * 10.0) as i64)
        {
            if dur <= 0.0 || (best["duration"].as_f64().unwrap_or(0.0) - dur).abs() < 6.0 {
                hit = best.clone();
            }
        }
    }
    let out = json!({ "synced": hit["syncedLyrics"], "plain": hit["plainLyrics"], "instrumental": hit["instrumental"].as_bool().unwrap_or(false), "at": unix() });
    let _ = std::fs::write(&file, out.to_string());
    Ok(out)
}

// ---------- anime: skip times ----------

#[derive(Clone, Debug)]
pub struct Skip {
    pub kind: String,   // "op" | "ed"
    pub start: f64,
    pub end: f64,
}

static SKIP_CACHE: Mutex<Option<HashMap<String, Vec<Skip>>>> = Mutex::new(None);

/// Opening/ending times for the file MPV plays: Seanime knows which show and episode it is (local files) and the
/// show's MyAnimeList id (collection); AniSkip (api.aniskip.com, community data) has the times. Empty = none known.
pub fn skips_for(path: &str) -> Vec<Skip> {
    let key = path.replace('/', "\\").to_lowercase();
    if let Some(v) = SKIP_CACHE.lock().unwrap().as_ref().and_then(|m| m.get(&key)) {
        return v.clone();
    }
    let v = lookup(&key).unwrap_or_else(|e| {
        crate::log(&format!("aniskip: {e}"));
        vec![]
    });
    SKIP_CACHE.lock().unwrap().get_or_insert_with(HashMap::new).insert(key, v.clone());
    v
}

fn lookup(key: &str) -> Result<Vec<Skip>, String> {
    let files = get_json(&format!("{}/api/v1/library/local-files", crate::setup::get().anime.seanime), &[], 6)?;
    let f = files["data"].as_array().into_iter().flatten()
        .find(|f| f["path"].as_str().map(|p| p.replace('/', "\\").to_lowercase()) == Some(key.to_string()))
        .ok_or("file not in Seanime's library")?;
    let (media, ep) = (f["mediaId"].as_i64().unwrap_or(0), f["metadata"]["episode"].as_i64().unwrap_or(0));
    if media == 0 || ep <= 0 {
        return Err(format!("not matched ({key})"));
    }
    let col = get_json(&format!("{}/api/v1/library/collection", crate::setup::get().anime.seanime), &[], 8)?;
    let mal = col["data"]["lists"].as_array().into_iter().flatten()
        .flat_map(|l| l["entries"].as_array().cloned().unwrap_or_default())
        .find(|e| e["media"]["id"].as_i64() == Some(media))
        .and_then(|e| e["media"]["idMal"].as_i64())
        .ok_or("no MyAnimeList id")?;
    let r = get_json(&format!("https://api.aniskip.com/v2/skip-times/{mal}/{ep}"), &[("types[]", "op"), ("types[]", "ed"), ("episodeLength", "0")], 6)?;
    let v: Vec<Skip> = r["results"].as_array().into_iter().flatten().filter_map(|x| {
        Some(Skip {
            kind: x["skipType"].as_str()?.to_string(),
            start: x["interval"]["startTime"].as_f64()?,
            end: x["interval"]["endTime"].as_f64()?,
        })
    }).collect();
    crate::log(&format!("aniskip: MAL {mal} episode {ep}: {}", if v.is_empty() { "no times".to_string() } else {
        v.iter().map(|s| format!("{} {:.0}-{:.0}s", s.kind, s.start, s.end)).collect::<Vec<_>>().join(", ") }));
    Ok(v)
}

// ---------- MPV control pipe ----------

pub struct Mpv {
    w: std::fs::File,
    r: BufReader<std::fs::File>,
    id: u64,
}

impl Mpv {
    pub fn open(pipe: &str) -> Option<Mpv> {
        let f = std::fs::OpenOptions::new().read(true).write(true).open(pipe).ok()?;
        let r = BufReader::new(f.try_clone().ok()?);
        Some(Mpv { w: f, r, id: 1000 })
    }

    fn request(&mut self, cmd: Value) -> Option<Value> {
        self.id += 1;
        let id = self.id;
        let mut msg = json!({ "command": cmd, "request_id": id }).to_string();
        msg.push('\n');
        self.w.write_all(msg.as_bytes()).ok()?;
        let mut line = String::new();
        for _ in 0..400 {
            line.clear();
            if self.r.read_line(&mut line).ok()? == 0 {
                return None;   // pipe closed
            }
            if let Ok(v) = serde_json::from_str::<Value>(&line) {
                if v["request_id"].as_u64() == Some(id) {
                    return Some(v);
                }
            }
        }
        None
    }

    /// property value; Err = the pipe is gone
    pub fn get(&mut self, prop: &str) -> Result<Value, ()> {
        match self.request(json!(["get_property", prop])) {
            Some(v) => Ok(if v["error"] == "success" { v["data"].clone() } else { Value::Null }),
            None => Err(()),
        }
    }

    pub fn cmd(&mut self, cmd: Value) -> bool {
        self.request(cmd).is_some()
    }
}
