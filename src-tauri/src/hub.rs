// Couch OS · Anime hub (2026-11-26)
// The Anime tile opens the launcher's own anime browser instead of Seanime: Start (trending, this season, coming soon,
// all-time popular, top rated, movies, genres), Entdecken (search + filters), Meine Liste (AniList by status), the
// show page (genres, score, studios, seasons + related works, similar shows, characters, local episodes) and the list
// status (Watching / Geplant / Pausiert / Gesehen / Abgebrochen, progress). Everything goes through the local Seanime
// API (it holds the AniList login and caches AniList); Seanime itself stays reachable from the hub's "Seanime" tab.
// Watching = the AutoRules task keeps a rule for the show (new episodes download by themselves); the hub also queues
// the aired episodes after the progress right away (dl.rs, same picker as the Laden tab).

use crate::{dl, log};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::Mutex;
use std::time::SystemTime;

static CACHE: Mutex<BTreeMap<String, (u64, Value)>> = Mutex::new(BTreeMap::new());

fn now() -> u64 {
    SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}
/// AniList answers are kept `ttl` seconds (AniList allows ~30 requests a minute)
fn cached(key: &str, ttl: u64, f: impl FnOnce() -> Result<Value, String>) -> Result<Value, String> {
    if let Some((t, v)) = CACHE.lock().unwrap().get(key) {
        if now().saturating_sub(*t) < ttl {
            return Ok(v.clone());
        }
    }
    let v = f()?;
    let mut c = CACHE.lock().unwrap();
    if c.len() > 300 {
        c.clear();
    }
    c.insert(key.to_string(), (now(), v.clone()));
    Ok(v)
}
pub(crate) fn forget(prefix: &str) {
    CACHE.lock().unwrap().retain(|k, _| !k.starts_with(prefix));
}

/// AniList descriptions carry <br>/<i> tags and "(Source: …)" notes
fn plain(s: &str) -> String {
    let mut out = String::new();
    let mut tag = false;
    for ch in s.chars() {
        match ch {
            '<' => tag = true,
            '>' => { tag = false; out.push(' '); }
            _ if !tag => out.push(ch),
            _ => {}
        }
    }
    let out = out.replace("&amp;", "&").replace("&quot;", "\"").replace("&#039;", "'").replace("&mdash;", "—");
    let out = out.split_whitespace().collect::<Vec<_>>().join(" ");
    match out.find("(Source:") {
        Some(i) if i > 40 => out[..i].trim().to_string(),
        _ => out,
    }
}
fn short(s: &str, n: usize) -> String {
    if s.chars().count() <= n {
        return s.to_string();
    }
    let t: String = s.chars().take(n).collect();
    format!("{}…", t.rsplit_once(' ').map(|x| x.0).unwrap_or(&t))
}
fn title(m: &Value) -> String {
    m["title"]["userPreferred"].as_str().or(m["title"]["english"].as_str()).or(m["title"]["romaji"].as_str()).unwrap_or("").to_string()
}
fn aired(m: &Value) -> i64 {
    if let Some(n) = m["nextAiringEpisode"]["episode"].as_i64() {
        return n - 1;
    }
    if m["status"] == "FINISHED" { m["episodes"].as_i64().unwrap_or(0) } else { 0 }
}

/// the user's AniList list (every status) by media id, and the main episodes on disk; ~20 s fresh
struct Mine {
    list: BTreeMap<i64, Value>, // id -> { status, progress, score, updatedAt, media }
    local: BTreeMap<i64, i64>,
}
fn mine() -> Mine {
    let coll = cached("mine:coll", 20, || dl::get("/api/v1/anilist/collection", 10)).unwrap_or(Value::Null);
    // Seanime's library collection carries the episode count the raw AniList collection leaves out
    let libc = cached("mine:lib", 20, || dl::get("/api/v1/library/collection", 10)).unwrap_or(Value::Null);
    let mut eps: BTreeMap<i64, Value> = BTreeMap::new();
    for l in libc["lists"].as_array().into_iter().flatten() {
        for e in l["entries"].as_array().into_iter().flatten() {
            if e["media"].is_object() {
                eps.insert(e["mediaId"].as_i64().unwrap_or(0), e["media"].clone());
            }
        }
    }
    let mut list = BTreeMap::new();
    for l in coll["MediaListCollection"]["lists"].as_array().into_iter().flatten() {
        for e in l["entries"].as_array().into_iter().flatten() {
            let mut m = e["media"].clone();
            let id = m["id"].as_i64().unwrap_or(0);
            if id <= 0 {
                continue;
            }
            if let Some(full) = eps.get(&id) {
                if m["episodes"].is_null() {
                    m["episodes"] = full["episodes"].clone();
                }
            }
            dl::remember(&m);
            list.insert(id, json!({ "status": e["status"], "progress": e["progress"].as_i64().unwrap_or(0), "score": e["score"],
                "updatedAt": e["updatedAt"], "media": m }));
        }
    }
    let files = cached("mine:files", 20, || dl::get("/api/v1/library/local-files", 10)).unwrap_or(Value::Null);
    let mut local: BTreeMap<i64, i64> = BTreeMap::new();
    for f in files.as_array().into_iter().flatten() {
        let id = f["mediaId"].as_i64().unwrap_or(0);
        if id > 0 && f["ignored"] != true && f["metadata"]["type"] == "main" {
            *local.entry(id).or_default() += 1;
        }
    }
    Mine { list, local }
}

/// one show as a hub card
fn card(m: &Value, me: &Mine) -> Value {
    let id = m["id"].as_i64().unwrap_or(0);
    dl::remember(m);
    let e = me.list.get(&id);
    json!({
        "id": id, "title": title(m), "romaji": m["title"]["romaji"], "english": m["title"]["english"],
        "cover": m["coverImage"]["extraLarge"].as_str().or(m["coverImage"]["large"].as_str()), "banner": m["bannerImage"],
        "color": m["coverImage"]["color"], "format": m["format"], "status": m["status"],
        "season": m["season"], "year": m["seasonYear"].as_i64().or(m["startDate"]["year"].as_i64()),
        "eps": m["episodes"], "aired": aired(m), "next": m["nextAiringEpisode"], "score": m["meanScore"].as_i64().or(m["averageScore"].as_i64()),
        "genres": m["genres"], "dur": m["duration"], "desc": short(&plain(m["description"].as_str().unwrap_or("")), 320),
        "list": e.map(|e| e["status"].clone()), "progress": e.and_then(|e| e["progress"].as_i64()).unwrap_or(0),
        "local": me.local.get(&id).copied().unwrap_or(0), "adult": m["isAdult"],
    })
}

fn list_anime(q: &Value, ttl: u64) -> Result<Vec<Value>, String> {
    let key = format!("list:{q}");
    let d = cached(&key, ttl, || {
        let mut body = q.clone();
        body["isAdult"] = json!(false);
        dl::post("/api/v1/anilist/list-anime", &body, 12)
    })?;
    Ok(d["Page"]["media"].as_array().cloned().unwrap_or_default().into_iter().filter(|m| m["format"] != "MUSIC" && m["isAdult"] != true).collect())
}
fn season_next(s: &str, y: i64) -> (&'static str, i64) {
    match s {
        "WINTER" => ("SPRING", y),
        "SPRING" => ("SUMMER", y),
        "SUMMER" => ("FALL", y),
        _ => ("WINTER", y + 1),
    }
}

const GENRES: [&str; 18] = ["Action", "Adventure", "Comedy", "Drama", "Fantasy", "Romance", "Slice of Life", "Sci-Fi", "Mystery",
    "Psychological", "Supernatural", "Thriller", "Sports", "Music", "Mecha", "Horror", "Mahou Shoujo", "Ecchi"];

/// Start tab: the rows of shows (AniList through Seanime, 30 min cache), with the user's list status on every card
#[tauri::command(async)]
pub fn anime_hub_home() -> Result<Value, String> {
    let t0 = std::time::Instant::now();
    let me = mine();
    let (season, year) = dl::season_now();
    let (ns, ny) = season_next(season, year);
    let rows: Vec<(&str, Value)> = vec![
        ("trending", json!({ "page": 1, "perPage": 24, "sort": ["TRENDING_DESC", "POPULARITY_DESC"] })),
        ("season", json!({ "page": 1, "perPage": 24, "sort": ["POPULARITY_DESC"], "season": season, "seasonYear": year })),
        ("upcoming", json!({ "page": 1, "perPage": 24, "sort": ["POPULARITY_DESC"], "season": ns, "seasonYear": ny })),
        ("popular", json!({ "page": 1, "perPage": 24, "sort": ["POPULARITY_DESC"] })),
        ("top", json!({ "page": 1, "perPage": 24, "sort": ["SCORE_DESC"], "format": "TV" })),
        ("movies", json!({ "page": 1, "perPage": 24, "sort": ["POPULARITY_DESC"], "format": "MOVIE" })),
    ];
    let mut out = serde_json::Map::new();
    let mut failed = 0;
    for (k, q) in rows {
        match list_anime(&q, 1800) {
            Ok(ms) => { out.insert(k.into(), json!(ms.iter().map(|m| card(m, &me)).collect::<Vec<_>>())); }
            Err(e) => { failed += 1; log(&format!("hub: row {k} failed: {e}")); out.insert(k.into(), json!([])); }
        }
    }
    if failed == 6 {
        return Err("Seanime nicht erreichbar".into());
    }
    out.insert("watching".into(), json!(by_status(&me, "CURRENT")));
    out.insert("season".to_string() + "Name", json!([season, year]));
    out.insert("upcomingName".into(), json!([ns, ny]));
    out.insert("genres".into(), json!(GENRES));
    out.insert("signedOut".into(), json!(crate::signin::signed_out()));
    log(&format!("hub: home in {} ms", t0.elapsed().as_millis()));
    Ok(Value::Object(out))
}

fn by_status(me: &Mine, st: &str) -> Vec<Value> {
    let mut v: Vec<&Value> = me.list.values().filter(|e| e["status"] == st).collect();
    v.sort_by_key(|e| -e["updatedAt"].as_i64().unwrap_or(0));
    v.iter().map(|e| card(&e["media"], me)).collect()
}

/// Meine Liste: every AniList status, newest change first
#[tauri::command(async)]
pub fn anime_hub_lists() -> Result<Value, String> {
    forget("mine:");
    let me = mine();
    if me.list.is_empty() && dl::get("/api/v1/status", 4).is_err() {
        return Err("Seanime nicht erreichbar".into());
    }
    let mut out = serde_json::Map::new();
    for st in ["CURRENT", "REPEATING", "PAUSED", "PLANNING", "COMPLETED", "DROPPED"] {
        out.insert(st.into(), json!(by_status(&me, st)));
    }
    Ok(Value::Object(out))
}

/// Entdecken: search and filters, 30 per page
#[tauri::command(async)]
pub fn anime_hub_browse(q: Value) -> Result<Value, String> {
    let me = mine();
    let page = q["page"].as_i64().unwrap_or(1).clamp(1, 50);
    let mut body = json!({ "page": page, "perPage": 30 });
    let search: String = q["search"].as_str().unwrap_or("").trim().chars().take(60).collect();
    let sort = q["sort"].as_str().filter(|s| ["POPULARITY_DESC", "TRENDING_DESC", "SCORE_DESC", "START_DATE_DESC", "TITLE_ROMAJI"].contains(s));
    body["sort"] = json!([if !search.is_empty() && sort.is_none() { "SEARCH_MATCH" } else { sort.unwrap_or("POPULARITY_DESC") }]);
    if !search.is_empty() {
        body["search"] = json!(search);
    }
    if let Some(g) = q["genre"].as_str().filter(|g| GENRES.contains(g)) {
        body["genres"] = json!([g]);
    }
    if let Some(f) = q["format"].as_str().filter(|f| ["TV", "MOVIE", "ONA", "OVA", "SPECIAL", "TV_SHORT"].contains(f)) {
        body["format"] = json!(f);
    }
    if let Some(s) = q["status"].as_str().filter(|s| ["RELEASING", "FINISHED", "NOT_YET_RELEASED"].contains(s)) {
        body["status"] = json!([s]);
    }
    if let (Some(s), Some(y)) = (q["season"].as_str().filter(|s| ["WINTER", "SPRING", "SUMMER", "FALL"].contains(s)), q["year"].as_i64()) {
        body["season"] = json!(s);
        body["seasonYear"] = json!(y);
    } else if let Some(y) = q["year"].as_i64().filter(|y| (1960..2100).contains(y)) {
        body["seasonYear"] = json!(y);
    }
    let key = format!("list:{body}");
    let d = cached(&key, 600, || {
        let mut b = body.clone();
        b["isAdult"] = json!(false);
        dl::post("/api/v1/anilist/list-anime", &b, 12)
    })?;
    let items: Vec<Value> = d["Page"]["media"].as_array().into_iter().flatten()
        .filter(|m| m["format"] != "MUSIC" && m["isAdult"] != true).map(|m| card(m, &me)).collect();
    Ok(json!({ "items": items, "page": page, "more": d["Page"]["pageInfo"]["hasNextPage"] }))
}

const REL_ORDER: [&str; 12] = ["PREQUEL", "SEQUEL", "PARENT", "SIDE_STORY", "SPIN_OFF", "ALTERNATIVE", "SUMMARY", "COMPILATION", "CONTAINS", "SOURCE", "ADAPTATION", "OTHER"];

/// One show: AniList details (Seanime's anime entry + media details, 30 min cache) with relations, recommendations,
/// characters, studios and rankings, the user's list entry and the number of episodes on the mini-PC
#[tauri::command(async)]
pub fn anime_hub_media(id: i64) -> Result<Value, String> {
    if id <= 0 {
        return Err("Unbekannte Serie".into());
    }
    let entry = cached(&format!("entry:{id}"), 1800, || dl::get(&format!("/api/v1/library/anime-entry/{id}"), 15))?;
    let det = cached(&format!("det:{id}"), 1800, || dl::get(&format!("/api/v1/anilist/media-details/{id}"), 15)).unwrap_or(Value::Null);
    let me = mine();
    let m = &entry["media"];
    let mut c = card(m, &me);
    c["desc"] = json!(plain(m["description"].as_str().or(det["description"].as_str()).unwrap_or("")));
    c["native"] = m["title"]["native"].clone();
    c["avg"] = det["averageScore"].clone();
    c["popularity"] = det["popularity"].clone();
    c["dur"] = m["duration"].clone();
    c["start"] = det["startDate"].clone();
    c["end"] = det["endDate"].clone();
    c["studios"] = json!(det["studios"]["nodes"].as_array().into_iter().flatten().filter_map(|s| s["name"].as_str()).take(3).collect::<Vec<_>>());
    c["ranks"] = json!(det["rankings"].as_array().into_iter().flatten().take(2)
        .map(|r| json!({ "rank": r["rank"], "type": r["type"], "all": r["allTime"], "year": r["year"], "season": r["season"], "format": r["format"] })).collect::<Vec<_>>());
    c["trailer"] = if det["trailer"]["site"] == "youtube" { det["trailer"]["id"].clone() } else { Value::Null };
    // Seanime's entry knows a currently airing show's episode count better than a stale card
    if let Some(n) = entry["currentEpisodeCount"].as_i64().filter(|n| *n > 0) {
        if c["aired"].as_i64().unwrap_or(0) == 0 {
            c["aired"] = json!(n);
        }
    }
    // seasons and connected works, in a sensible order: before, after, side stories, the rest
    let mut rel: Vec<(usize, Value)> = vec![];
    for e in det["relations"]["edges"].as_array().into_iter().flatten() {
        let n = &e["node"];
        let rt = e["relationType"].as_str().unwrap_or("OTHER");
        if n["format"] == "MUSIC" || rt == "CHARACTER" {
            continue;
        }
        let anime = n["type"] == "ANIME";
        let mut x = if anime { card(n, &me) } else {
            json!({ "id": n["id"], "title": title(n), "cover": n["coverImage"]["extraLarge"].as_str().or(n["coverImage"]["large"].as_str()),
                "banner": n["bannerImage"], "color": n["coverImage"]["color"], "format": n["format"], "status": n["status"],
                "year": n["startDate"]["year"], "genres": n["genres"], "desc": short(&plain(n["description"].as_str().unwrap_or("")), 320) })
        };
        x["rel"] = json!(rt);
        x["manga"] = json!(!anime);
        let o = REL_ORDER.iter().position(|r| *r == rt).unwrap_or(REL_ORDER.len());
        rel.push((o * 10000 + x["year"].as_i64().unwrap_or(9999) as usize % 10000, x));
    }
    rel.sort_by_key(|r| r.0);
    c["relations"] = json!(rel.into_iter().map(|r| r.1).collect::<Vec<_>>());
    c["recs"] = json!(det["recommendations"]["edges"].as_array().into_iter().flatten()
        .map(|e| &e["node"]["mediaRecommendation"]).filter(|m| m.is_object() && m["isAdult"] != true).take(20).map(|m| card(m, &me)).collect::<Vec<_>>());
    c["chars"] = json!(det["characters"]["edges"].as_array().into_iter().flatten().take(16)
        .map(|e| json!({ "name": e["node"]["name"]["full"], "img": e["node"]["image"]["large"], "role": e["role"] })).collect::<Vec<_>>());
    Ok(c)
}

/// Set the list status of a show on AniList (through Seanime). status: CURRENT | PLANNING | PAUSED | COMPLETED |
/// DROPPED | REPEATING | REMOVE. `progress`: episodes watched. `load` with CURRENT: queue the aired episodes after
/// the progress now (AutoRules then keeps loading every new one).
#[tauri::command(async)]
pub fn anime_hub_set(id: i64, status: String, progress: i64, load: bool) -> Result<Value, String> {
    const OK: [&str; 7] = ["CURRENT", "PLANNING", "PAUSED", "COMPLETED", "DROPPED", "REPEATING", "REMOVE"];
    if id <= 0 || !OK.contains(&status.as_str()) {
        return Err("Ungültiger Status".into());
    }
    let progress = progress.clamp(0, 5000);
    let r = save_entry(id, &status, progress);
    if matches!(&r, Ok(v) if v["superseded"] == true) {
        return Ok(json!({ "ok": true, "superseded": true }));
    }
    log(&format!("hub: {id} -> {status} (progress {progress}): {}", r.as_ref().map(|_| "ok".to_string()).unwrap_or_else(|e| e.clone())));
    r.map_err(|e| save_message(&e).to_string())?;
    // Seanime re-reads the list, so library, shelf, Laden tab and the AutoRules task see the change
    let _ = dl::post("/api/v1/anilist/collection", &json!({}), 20);
    forget("mine:");
    forget(&format!("entry:{id}"));
    let mut queued = Value::Null;
    if load && status == "CURRENT" {
        match dl::run(id, "missing".into(), Some(progress + 1)) {
            Ok(v) => queued = v,
            Err(e) => queued = json!({ "eps": 0, "note": e }),
        }
    }
    Ok(json!({ "ok": true, "queued": queued }))
}

static WRITES: Mutex<BTreeMap<i64, u64>> = Mutex::new(BTreeMap::new()); // show -> number of its newest change

/// Seanime or AniList did not answer (timeout, connection, busy): worth another try. A refusal is not.
fn worth_retry(e: &str) -> bool {
    if !e.starts_with("Seanime ") {
        return true; // no answer from Seanime at all
    }
    let t = e.replace('\\', "").to_lowercase();
    t.contains("\"code\":429") || !(e.starts_with("Seanime 4") || t.contains("\"code\":4") || t.contains("validation") || t.contains("invalid token"))
}
fn save_message(e: &str) -> &'static str {
    if worth_retry(e) {
        "AniList antwortet gerade nicht, Status nicht gespeichert. Bitte in ein paar Minuten nochmal"
    } else {
        "AniList hat die Änderung abgelehnt (Details in launcher.log)"
    }
}
/// Up to three tries with a pause in between. None = a newer change of the same show took over.
fn retrying(waits: [u64; 2], newest: impl Fn() -> bool, mut f: impl FnMut() -> Result<Value, String>) -> Option<Result<Value, String>> {
    let mut r = f();
    for w in waits {
        match &r {
            Err(e) if worth_retry(e) => log(&format!("hub: no answer, trying again in {w} s: {}", e.chars().take(120).collect::<String>())),
            _ => break,
        }
        std::thread::sleep(std::time::Duration::from_secs(w));
        if !newest() {
            return None;
        }
        r = f();
    }
    if newest() { Some(r) } else { None }
}
pub(crate) fn list_entry(coll: &Value, id: i64) -> Option<Value> {
    coll["MediaListCollection"]["lists"].as_array().into_iter().flatten()
        .flat_map(|l| l["entries"].as_array().into_iter().flatten().map(move |e| (l, e)))
        .filter(|(_, e)| e["media"]["id"].as_i64() == Some(id)).last()
        .map(|(l, e)| { let mut e = e.clone(); if e["status"].is_null() { e["status"] = l["status"].clone(); } e })
}
/// After a failure: AniList may have taken the change although the answer never came back
fn arrived(id: i64, status: &str, progress: i64) -> bool {
    if dl::post("/api/v1/anilist/collection", &json!({}), 20).is_err() {
        return false;
    }
    let Ok(coll) = dl::get("/api/v1/anilist/collection", 10) else { return false };
    if !coll["MediaListCollection"]["lists"].is_array() {
        return false;
    }
    match list_entry(&coll, id) {
        None => status == "REMOVE",
        Some(e) => e["status"] == status && e["progress"].as_i64().unwrap_or(0) == progress,
    }
}
/// Every list change goes through here (hub and downloads): tries again when nobody answers, and never lets an old try
/// overwrite a newer choice ({ "superseded": true }).
pub(crate) fn save_entry(id: i64, status: &str, progress: i64) -> Result<Value, String> {
    save_entry_at(id, status, progress, &Value::Null)
}
/// `past` = the change as it was made earlier ({ startedAt, updatedAt }, signin.rs): its days instead of today
pub(crate) fn save_entry_at(id: i64, status: &str, progress: i64, past: &Value) -> Result<Value, String> {
    let n = { let mut w = WRITES.lock().unwrap(); let n = w.entry(id).or_insert(0); *n += 1; *n };
    let newest = || WRITES.lock().unwrap().get(&id) == Some(&n);
    let r = retrying([3, 8], newest, || if status == "REMOVE" {
        dl::send("DELETE", "/api/v1/anilist/list-entry", &json!({ "mediaId": id, "type": "anime" }), 15)
    } else {
        write_entry(id, status, progress, past)
    });
    match r {
        None => { log(&format!("hub: {id} -> {status}: replaced by a newer change")); Ok(json!({ "superseded": true })) }
        Some(Err(e)) if arrived(id, status, progress) => { log(&format!("hub: {id} -> {status}: saved although the answer was: {e}")); Ok(Value::Null) }
        Some(Err(_)) if !newest() => Ok(json!({ "superseded": true })),
        Some(r) => r,
    }
}

/// AniList list entry through Seanime (2026-11-26 fix): AniList refuses the mutation unless the score is an integer,
/// and Seanime passes a missing score on as null ("The score raw must be an integer"). So every write carries the
/// entry's current score (Seanime reads it as POINT_100 = AniList's raw score) and its dates; a show going to
/// Watching / Rewatch gets today as start date, a finished one today as end date, when none is set yet.
fn write_entry(id: i64, status: &str, progress: i64, past: &Value) -> Result<Value, String> {
    forget("mine:coll");
    // without the current entry its score and dates would be overwritten with nothing: then rather an error
    let coll = dl::get("/api/v1/anilist/collection", 10)?;
    let cur = list_entry(&coll, id).unwrap_or(Value::Null);
    let score = cur["score"].as_f64().map(|s| s.round() as i64).unwrap_or(0);
    let date = |v: &Value| if v["year"].is_number() { json!({ "year": v["year"], "month": v["month"], "day": v["day"] }) } else { json!({}) };
    let mut started = date(&cur["startedAt"]);
    if started.get("year").is_none() {
        started = date(&past["startedAt"]);
    }
    let mut completed = date(&cur["completedAt"]);
    let today = {
        let (y, m, d) = civil(past["updatedAt"].as_u64().unwrap_or_else(now));
        json!({ "year": y, "month": m, "day": d })
    };
    if matches!(status, "CURRENT" | "REPEATING" | "COMPLETED") && started.get("year").is_none() {
        started = today.clone();
    }
    if status == "COMPLETED" && completed.get("year").is_none() {
        completed = today;
    }
    dl::post("/api/v1/anilist/list-entry", &json!({ "mediaId": id, "status": status, "score": score, "progress": progress,
        "startedAt": started, "completedAt": completed, "type": "anime" }), 15)
}
/// (year, month, day) of a unix time, UTC (Howard Hinnant's civil_from_days)
fn civil(t: u64) -> (i64, i64, i64) {
    let z = (t / 86400) as i64 + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + if m <= 2 { 1 } else { 0 }, m, d)
}

/// "Seanime" in the hub: the full Seanime web app (optionally on one show's page), as the tile opened it before
pub fn seanime_url(base: &str, id: Option<i64>) -> String {
    let b = base.trim_end_matches('/');
    match id.filter(|i| *i > 0) {
        Some(i) => format!("{b}/entry?id={i}"),
        None => b.to_string(),
    }
}

/// "2026-12-11T16:23:00Z" -> unix seconds (Seanime's schedule times are UTC)
fn unix_of(s: &str) -> Option<i64> {
    let n = |a: usize, b: usize| s.get(a..b).and_then(|x| x.parse::<i64>().ok());
    let (y, m, d, hh, mm) = (n(0, 4)?, n(5, 7)?, n(8, 10)?, n(11, 13)?, n(14, 16)?);
    let ss = n(17, 19).unwrap_or(0);
    // Howard Hinnant's days_from_civil
    let y2 = if m <= 2 { y - 1 } else { y };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some((era * 146097 + doe - 719468) * 86400 + hh * 3600 + mm * 60 + ss)
}

/// Kalender (2026-12-09): when the shows being watched (AniList Watching / Rewatch) release which episode.
/// Seanime's /library/schedule = AniList's airingSchedule of the list (every past and future episode, finale flag);
/// each show comes as a hub card plus the main episodes on disk, so the UI can mark watched / ready / missing.
#[tauri::command(async)]
pub fn anime_hub_calendar(force: Option<bool>) -> Result<Value, String> {
    if force == Some(true) {
        forget("cal:");
    }
    let sched = cached("cal:sched", 900, || dl::get("/api/v1/library/schedule", 20))?;
    let me = mine();
    let files = cached("mine:files", 20, || dl::get("/api/v1/library/local-files", 10)).unwrap_or(Value::Null);
    let mut disk: BTreeMap<i64, Vec<i64>> = BTreeMap::new();
    for f in files.as_array().into_iter().flatten() {
        let id = f["mediaId"].as_i64().unwrap_or(0);
        if id > 0 && f["ignored"] != true && f["metadata"]["type"] == "main" {
            if let Some(e) = f["metadata"]["episode"].as_i64() {
                disk.entry(id).or_default().push(e);
            }
        }
    }
    let watching: Vec<(&i64, &Value)> = me.list.iter().filter(|(_, e)| e["status"] == "CURRENT" || e["status"] == "REPEATING").collect();
    let ids: std::collections::BTreeSet<i64> = watching.iter().map(|(id, _)| **id).collect();
    let mut items = vec![];
    for s in sched.as_array().into_iter().flatten() {
        let id = s["mediaId"].as_i64().unwrap_or(0);
        let Some(at) = s["dateTime"].as_str().and_then(unix_of) else { continue };
        if !ids.contains(&id) {
            continue;
        }
        items.push(json!({ "id": id, "ep": s["episodeNumber"], "at": at, "finale": s["isSeasonFinale"], "movie": s["isMovie"] }));
    }
    let shows: Vec<Value> = watching.iter().map(|(id, e)| {
        let mut c = card(&e["media"], &me);
        let mut d = disk.get(id).cloned().unwrap_or_default();
        d.sort_unstable();
        d.dedup();
        c["disk"] = json!(d);
        c
    }).collect();
    Ok(json!({ "now": now(), "shows": shows, "items": items }))
}

#[cfg(test)]
mod tests {
    use super::*;
    const LATE: &str = "http://127.0.0.1:43211/api/v1/anilist/list-entry: Network Error: timed out";
    const REFUSED: &str = r#"Seanime 500: {"error":"{"networkErrors":{"code":400,"message":"validation"}}"}"#;

    #[test]
    fn retries_only_without_an_answer() {
        assert!(worth_retry(LATE) && worth_retry("Seanime 500: AniList timeout") && worth_retry(r#"Seanime 500: {\"code\":429}"#));
        assert!(!worth_retry(REFUSED) && !worth_retry("Seanime 401: no") && !worth_retry(r#"Seanime 500: {\"code\":400}"#));
        assert_ne!(save_message(LATE), save_message(REFUSED));
        let run = |fails: usize, e: &str| {
            let mut n = 0;
            let r = retrying([0, 0], || true, || { n += 1; if n <= fails { Err(e.to_string()) } else { Ok(json!(n)) } });
            (r.unwrap().is_ok(), n)
        };
        assert_eq!(run(0, LATE), (true, 1));
        assert_eq!(run(2, LATE), (true, 3));
        assert_eq!(run(9, LATE), (false, 3));
        assert_eq!(run(9, REFUSED), (false, 1));
    }
    #[test]
    fn newer_change_wins() {
        let mut n = 0;
        assert!(retrying([0, 0], || false, || { n += 1; Err(LATE.into()) }).is_none());
        assert_eq!(n, 1);
    }
    #[test]
    fn finds_the_entry_with_its_list_status() {
        let c = json!({ "MediaListCollection": { "lists": [{ "status": "PLANNING", "entries": [{ "media": { "id": 7 }, "score": 80 }] }] } });
        let e = list_entry(&c, 7).unwrap();
        assert!(e["status"] == "PLANNING" && e["score"] == 80 && list_entry(&c, 8).is_none());
    }
}
