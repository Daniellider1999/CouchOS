// Couch OS · Anime hub (2026-11-26): the Anime tile opens this instead of Seanime.
// Tabs (LB/RB, keyboard Q/E): Start · Entdecken · Meine Liste · Kalender (calendar.js) · Bibliothek · Mitteilungen · Laden · Seanime.
//  - Start: hero for the focused show + rows: Weiterschauen (episodes on disk), Watching, Im Trend, Diese Saison,
//    Demnächst, Beliebt, Bestbewertet, Filme, Genres (A on a genre = Entdecken filtered by it).
//  - Entdecken: search (Y, on-screen keyboard; the K400 just types) + filters (genre, format, status, season, sort)
//    over a poster grid, 30 per page, the next page loads on the way down.
//  - Meine Liste: the AniList list by status (Watching, Rewatch, Pausiert, Geplant, Gesehen, Abgebrochen).
//  - Show page (A on any show): banner, cover, score, rank, studios, genres, description; buttons Abspielen (next
//    episode on this PC), Liste (status + progress), Folgen laden, In Seanime; rows: episodes on this PC,
//    Staffeln & Verbundenes (AniList relations: prequel/sequel/side story/movie, manga source), Ähnliche Serien
//    (AniList recommendations), Figuren. B goes back one page.
//  - X on any show = list status: Watching (aired episodes after the progress load now, then every new one by itself
//    via the AutoRules task), Geplant, Pausiert (= partly watched, progress kept), Gesehen, Abgebrochen, remove.
//    ←→ sets the progress ("watched up to episode n").
//  - Seanime: the full Seanime web app (as the tile opened it before), also "In Seanime" on a show page.
// Playing from the hub (and the shelf) starts MPV through Seanime's server without the Seanime window; when MPV
// closes, the hub is back where it was. Data: Rust hub.rs (AniList through Seanime, cached), anime_show for episodes.

const IC_HOME = '<svg class="ic" viewBox="0 0 24 24"><path d="M4 11l8-6.5 8 6.5"/><path d="M6 9.5V19h12V9.5"/><path d="M10 19v-5h4v5"/></svg>';
const IC_COMPASS = '<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/></svg>';
const IC_LIST = '<svg class="ic" viewBox="0 0 24 24"><path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4 6.5h.01M4 12h.01M4 17.5h.01"/></svg>';
const IC_EXT = '<svg class="ic" viewBox="0 0 24 24"><path d="M14 4.5h5.5V10"/><path d="M19.5 4.5L11 13"/><path d="M18 14v5.5H4.5V6H10"/></svg>';
const IC_PLAY = '<svg class="ic" viewBox="0 0 24 24"><path d="M7.5 5.5v13l11-6.5z"/></svg>';
const IC_PLUS = '<svg class="ic" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
const IC_STAR = '<svg class="ic" viewBox="0 0 24 24"><path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z"/></svg>';
const IC_SEARCH = '<svg class="ic" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg>';

Object.assign(STR.de, {
  tabHome: 'Start', tabBrowse: 'Entdecken', tabList: 'Meine Liste', tabSeanime: 'Seanime',
  hbLoading: 'Wird geladen …', hbDown: 'Seanime nicht erreichbar', hbDownSub: 'Der Anime-Server startet vielleicht gerade · ⧉ versucht es erneut',
  rowCont: 'Weiterschauen', rowWatching: 'Schaue ich gerade', rowTrending: 'Gerade im Trend', rowSeason: (s, y) => 'Diese Saison · ' + tx('seasonN')[s] + ' ' + y,
  rowUpcoming: (s, y) => 'Demnächst · ' + tx('seasonN')[s] + ' ' + y, rowPopular: 'Beliebt aller Zeiten', rowTop: 'Bestbewertet', rowMovies: 'Beliebte Filme', rowGenres: 'Genres',
  rowEps: 'Folgen auf diesem PC', rowRel: 'Staffeln & Verbundenes', rowRecs: 'Ähnliche Serien', rowChars: 'Figuren',
  seasonN: { WINTER: 'Winter', SPRING: 'Frühling', SUMMER: 'Sommer', FALL: 'Herbst' },
  fmtN: { TV: 'TV-Serie', TV_SHORT: 'Kurzserie', MOVIE: 'Film', ONA: 'ONA', OVA: 'OVA', SPECIAL: 'Special', MUSIC: 'Musik', MANGA: 'Manga', NOVEL: 'Light Novel', ONE_SHOT: 'One-Shot' },
  stN: { RELEASING: 'Läuft', FINISHED: 'Abgeschlossen', NOT_YET_RELEASED: 'Demnächst', HIATUS: 'Pausiert', CANCELLED: 'Abgesetzt' },
  relN: { PREQUEL: 'Vorgänger', SEQUEL: 'Fortsetzung', PARENT: 'Hauptwerk', SIDE_STORY: 'Nebengeschichte', SPIN_OFF: 'Spin-off', ALTERNATIVE: 'Andere Fassung',
    SUMMARY: 'Zusammenfassung', COMPILATION: 'Zusammenschnitt', CONTAINS: 'Enthält', SOURCE: 'Vorlage', ADAPTATION: 'Adaption', OTHER: 'Verwandt' },
  genreN: { Adventure: 'Abenteuer', Comedy: 'Komödie', Romance: 'Romantik', Psychological: 'Psycho', Supernatural: 'Übernatürlich', Sports: 'Sport', Music: 'Musik' },
  roleN: { MAIN: 'Hauptrolle', SUPPORTING: 'Nebenrolle', BACKGROUND: 'Hintergrund' },
  hbEps: n => n === 1 ? '1 Folge' : n + ' Folgen', hbMin: m => m + ' Min', hbLocal: n => n + ' auf diesem PC', hbAiredOf: (a, t) => a + ' von ' + (t || '?') + ' erschienen',
  hbProg: (p, t) => 'Folge ' + p + (t ? ' / ' + t : ''), hbNextAir: (e, w) => 'Folge ' + e + ' · ' + w,
  hbRank: r => '#' + r.rank + ' ' + (r.type === 'RATED' ? 'bestbewertet' : 'beliebt') + (r.all ? ' aller Zeiten' : r.season ? ' ' + tx('seasonN')[r.season] + ' ' + r.year : r.year ? ' ' + r.year : ''),
  hbStudio: 'Studio', hbPop: n => n >= 1000 ? Math.round(n / 1000) + ' Tsd. Fans' : n + ' Fans',
  hbContEp: (e, t) => 'Folge ' + e + (t ? ' · ' + t : ''), hbMore: n => '+' + n + ' weitere',
  actPlay: e => 'Folge ' + e + ' abspielen', actResume: e => 'Weiter mit Folge ' + e, actAdd: 'Auf meine Liste', actDl: 'Folgen laden', actSeanime: 'In Seanime',
  actList: (s, p, t) => (tx('onList')[s] || s) + (p && s !== 'COMPLETED' && s !== 'PLANNING' ? ' · ' + p + (t ? '/' + t : '') : ''),
  hbManga: 'Manga · nur zur Info', hbMangaN: 'Manga / Light Novel – gibt es hier nicht zum Ansehen',
  // list status sheet
  pickT: 'Auf meiner Liste', pickProg: 'Gesehen bis Folge', pickProgSub: '←→ ändert', pickNone: 'noch keine',
  stCur: 'Schaue ich gerade', stCurSub: (p, a) => a > p ? 'Lädt jetzt Folge ' + (p + 1) + (a > p + 1 ? '–' + a : '') + ', danach jede neue Folge von selbst' : 'Jede neue Folge lädt dann von selbst',
  stPlan: 'Will ich sehen', stPlanSub: 'Merkliste · lädt nichts', stPause: 'Teilweise gesehen · pausiert', stPauseSub: 'Fortschritt bleibt, lädt nichts mehr von selbst',
  stDone: 'Schon gesehen', stDoneSub: 'Alle Folgen gesehen', stDrop: 'Abgebrochen', stDropSub: 'Nicht weitergeschaut', stRe: 'Nochmal schauen', stReSub: 'Rewatch, neue Folgen laden von selbst',
  stDel: 'Von der Liste nehmen', stDelSub: 'Fortschritt auf AniList wird gelöscht', stNow: 'jetzt',
  pickFoot: '<i>A</i>übernehmen · ←→ Folge · <i>B</i>abbrechen', pickFootL: '<i>A</i>wählen · <i>B</i>abbrechen',
  setOk: (t, s) => t + ': ' + (tx('onList')[s] || s), setSlow: t => t + ': AniList braucht länger, wird noch gespeichert …', setDel: t => t + ': von der Liste genommen', setQueued: n => n === 1 ? ' · 1 Folge wird geladen' : ' · ' + n + ' Folgen werden geladen',
  // browse
  fGenre: 'Genre', fFormat: 'Format', fStatus: 'Status', fSeason: 'Saison', fSort: 'Sortierung', fAll: 'Alle', fSearch: 'Suche', fSearchNone: 'Titel suchen …',
  sortN: { POPULARITY_DESC: 'Beliebt', TRENDING_DESC: 'Im Trend', SCORE_DESC: 'Bestbewertet', START_DATE_DESC: 'Neueste', TITLE_ROMAJI: 'Titel A–Z', SEARCH_MATCH: 'Beste Treffer' },
  hbSearchT: 'Anime suchen', hbNone: 'Nichts gefunden', hbNoneSub: 'Andere Filter oder ein anderer Suchbegriff', hbResults: n => n + (n >= 30 ? '+' : '') + ' Treffer',
  // seanime tab
  snT: 'Seanime', snSub: 'Die volle Seanime-Oberfläche: Einstellungen, Torrents von Hand suchen, Zeitplan, Auto-Downloader-Regeln und mehr.',
  snA: 'Seanime öffnen', snNote: 'Im Browser-Fenster wie früher · B oder View schließt es wieder',
  snOpening: 'Seanime wird geöffnet …',
  // footers
  hbFoot: '<i>A</i>öffnen · <i>X</i>Liste · <i>Y</i>suchen · <i>⧉</i>aktualisieren · <i>LB</i><i>RB</i>Tabs · <i>B</i>zurück',
  hbFootCont: '<i>A</i>abspielen · <i>X</i>Serie · <i>Y</i>suchen · <i>LB</i><i>RB</i>Tabs · <i>B</i>zurück',
  hbFootGenre: '<i>A</i>Genre ansehen · <i>Y</i>suchen · <i>LB</i><i>RB</i>Tabs · <i>B</i>zurück',
  hbFootDet: '<i>A</i>wählen · <i>X</i>Liste · <i>Y</i>suchen · <i>B</i>zurück', hbFootEp: '<i>A</i>abspielen · <i>X</i>Liste · <i>B</i>zurück',
  hbFootBar: '<i>A</i>Filter wählen · <i>X</i>Filter zurücksetzen · <i>Y</i>suchen · <i>LB</i><i>RB</i>Tabs · <i>B</i>zurück',
  hbFootSn: '<i>A</i>Seanime öffnen · <i>LB</i><i>RB</i>Tabs · <i>B</i>zurück',
});
// 2026-12-06: Weiterschauen also shows the next episode while it is on its way (or still has no release)
Object.assign(STR.de, {
  cmLoad: (p, eta) => 'Wird geladen · ' + p + ' %' + (eta ? ' · noch ' + eta : ''), cmQueued: 'Wartet auf den Download davor',
  cmStalled: 'Sucht Quellen …', cmChecking: 'Wird geprüft', cmPaused: 'Download pausiert', cmDone: 'Fertig · wird gleich einsortiert',
  cmSearch: 'Release wird gesucht …', cmMissing: 'Noch nicht geladen', cmRetry: t => 'Noch kein Release · nächster Versuch ' + t,
  cmBadge: { downloading: 'lädt', queued: 'wartet', stalled: 'lädt', checking: 'lädt', paused: 'pausiert', done: 'fertig', searching: 'sucht', missing: 'fehlt' },
  hbFootComing: '<i>A</i>jetzt laden · <i>X</i>Serie · <i>Y</i>suchen · <i>LB</i><i>RB</i>Tabs · <i>B</i>zurück',
  hbFootComingWay: '<i>X</i>Serie · <i>Y</i>suchen · <i>LB</i><i>RB</i>Tabs · <i>B</i>zurück',
  cmStarted: e => 'Folge ' + e + ' wird gesucht', cmOnWay: e => 'Folge ' + e + ' ist schon unterwegs',
});
Object.assign(STR.en, {
  cmLoad: (p, eta) => 'Downloading · ' + p + ' %' + (eta ? ' · ' + eta + ' left' : ''), cmQueued: 'Waiting for the download before it',
  cmStalled: 'Looking for peers …', cmChecking: 'Checking', cmPaused: 'Download paused', cmDone: 'Done · being added',
  cmSearch: 'Looking for a release …', cmMissing: 'Not downloaded yet', cmRetry: t => 'No release yet · next try ' + t,
  cmBadge: { downloading: 'loading', queued: 'waiting', stalled: 'loading', checking: 'loading', paused: 'paused', done: 'done', searching: 'searching', missing: 'missing' },
  hbFootComing: '<i>A</i>download now · <i>X</i>show · <i>Y</i>search · <i>LB</i><i>RB</i>tabs · <i>B</i>back',
  hbFootComingWay: '<i>X</i>show · <i>Y</i>search · <i>LB</i><i>RB</i>tabs · <i>B</i>back',
  cmStarted: e => 'Looking for episode ' + e, cmOnWay: e => 'Episode ' + e + ' is already on its way',
});
Object.assign(STR.en, {
  tabHome: 'Home', tabBrowse: 'Discover', tabList: 'My list', tabSeanime: 'Seanime',
  hbLoading: 'Loading …', hbDown: 'Seanime not reachable', hbDownSub: 'The anime server may be starting · ⧉ tries again',
  rowCont: 'Continue watching', rowWatching: 'Watching', rowTrending: 'Trending now', rowSeason: (s, y) => 'This season · ' + tx('seasonN')[s] + ' ' + y,
  rowUpcoming: (s, y) => 'Coming soon · ' + tx('seasonN')[s] + ' ' + y, rowPopular: 'All-time popular', rowTop: 'Top rated', rowMovies: 'Popular movies', rowGenres: 'Genres',
  rowEps: 'Episodes on this PC', rowRel: 'Seasons & related', rowRecs: 'Similar shows', rowChars: 'Characters',
  seasonN: { WINTER: 'Winter', SPRING: 'Spring', SUMMER: 'Summer', FALL: 'Fall' },
  fmtN: { TV: 'TV series', TV_SHORT: 'TV short', MOVIE: 'Movie', ONA: 'ONA', OVA: 'OVA', SPECIAL: 'Special', MUSIC: 'Music', MANGA: 'Manga', NOVEL: 'Light novel', ONE_SHOT: 'One-shot' },
  stN: { RELEASING: 'Airing', FINISHED: 'Finished', NOT_YET_RELEASED: 'Coming soon', HIATUS: 'On hiatus', CANCELLED: 'Cancelled' },
  relN: { PREQUEL: 'Prequel', SEQUEL: 'Sequel', PARENT: 'Parent story', SIDE_STORY: 'Side story', SPIN_OFF: 'Spin-off', ALTERNATIVE: 'Alternative',
    SUMMARY: 'Summary', COMPILATION: 'Compilation', CONTAINS: 'Contains', SOURCE: 'Source', ADAPTATION: 'Adaptation', OTHER: 'Related' },
  genreN: {},
  roleN: { MAIN: 'Main', SUPPORTING: 'Supporting', BACKGROUND: 'Background' },
  hbEps: n => n === 1 ? '1 episode' : n + ' episodes', hbMin: m => m + ' min', hbLocal: n => n + ' on this PC', hbAiredOf: (a, t) => a + ' of ' + (t || '?') + ' aired',
  hbProg: (p, t) => 'Episode ' + p + (t ? ' / ' + t : ''), hbNextAir: (e, w) => 'Episode ' + e + ' · ' + w,
  hbRank: r => '#' + r.rank + ' ' + (r.type === 'RATED' ? 'highest rated' : 'most popular') + (r.all ? ' all time' : r.season ? ' ' + tx('seasonN')[r.season] + ' ' + r.year : r.year ? ' ' + r.year : ''),
  hbStudio: 'Studio', hbPop: n => n >= 1000 ? Math.round(n / 1000) + 'k fans' : n + ' fans',
  hbContEp: (e, t) => 'Episode ' + e + (t ? ' · ' + t : ''), hbMore: n => '+' + n + ' more',
  actPlay: e => 'Play episode ' + e, actResume: e => 'Continue with episode ' + e, actAdd: 'Add to my list', actDl: 'Download episodes', actSeanime: 'In Seanime',
  actList: (s, p, t) => (tx('onList')[s] || s) + (p && s !== 'COMPLETED' && s !== 'PLANNING' ? ' · ' + p + (t ? '/' + t : '') : ''),
  hbManga: 'Manga · info only', hbMangaN: 'Manga / light novel – nothing to watch here',
  pickT: 'On my list', pickProg: 'Watched up to episode', pickProgSub: '←→ changes', pickNone: 'none yet',
  stCur: 'Watching', stCurSub: (p, a) => a > p ? 'Downloads episode ' + (p + 1) + (a > p + 1 ? '–' + a : '') + ' now, then every new one by itself' : 'Every new episode then downloads by itself',
  stPlan: 'Want to watch', stPlanSub: 'Watch list · downloads nothing', stPause: 'Partly watched · paused', stPauseSub: 'Progress stays, nothing downloads by itself',
  stDone: 'Already watched', stDoneSub: 'All episodes watched', stDrop: 'Dropped', stDropSub: 'Stopped watching', stRe: 'Rewatch', stReSub: 'Watching again, new episodes download by themselves',
  stDel: 'Remove from my list', stDelSub: 'Deletes the progress on AniList', stNow: 'now',
  pickFoot: '<i>A</i>apply · ←→ episode · <i>B</i>cancel', pickFootL: '<i>A</i>choose · <i>B</i>cancel',
  setOk: (t, s) => t + ': ' + (tx('onList')[s] || s), setSlow: t => t + ': AniList is slow, still saving …', setDel: t => t + ': removed from the list', setQueued: n => n === 1 ? ' · downloading 1 episode' : ' · downloading ' + n + ' episodes',
  fGenre: 'Genre', fFormat: 'Format', fStatus: 'Status', fSeason: 'Season', fSort: 'Sort', fAll: 'All', fSearch: 'Search', fSearchNone: 'Search titles …',
  sortN: { POPULARITY_DESC: 'Popular', TRENDING_DESC: 'Trending', SCORE_DESC: 'Top rated', START_DATE_DESC: 'Newest', TITLE_ROMAJI: 'Title A–Z', SEARCH_MATCH: 'Best match' },
  hbSearchT: 'Search anime', hbNone: 'Nothing found', hbNoneSub: 'Try other filters or another search', hbResults: n => n + (n >= 30 ? '+' : '') + ' results',
  snT: 'Seanime', snSub: 'The full Seanime interface: settings, manual torrent search, schedule, auto-downloader rules and more.',
  snA: 'Open Seanime', snNote: 'In the browser window as before · B or View closes it again',
  snOpening: 'Opening Seanime …',
  hbFoot: '<i>A</i>open · <i>X</i>list · <i>Y</i>search · <i>⧉</i>refresh · <i>LB</i><i>RB</i>tabs · <i>B</i>back',
  hbFootCont: '<i>A</i>play · <i>X</i>show · <i>Y</i>search · <i>LB</i><i>RB</i>tabs · <i>B</i>back',
  hbFootGenre: '<i>A</i>browse genre · <i>Y</i>search · <i>LB</i><i>RB</i>tabs · <i>B</i>back',
  hbFootDet: '<i>A</i>choose · <i>X</i>list · <i>Y</i>search · <i>B</i>back', hbFootEp: '<i>A</i>play · <i>X</i>list · <i>B</i>back',
  hbFootBar: '<i>A</i>pick filter · <i>X</i>reset filters · <i>Y</i>search · <i>LB</i><i>RB</i>tabs · <i>B</i>back',
  hbFootSn: '<i>A</i>open Seanime · <i>LB</i><i>RB</i>tabs · <i>B</i>back',
});

const HUB_TABS = ['home', 'browse', 'list', 'cal', 'seanime'];   // cal = Kalender (calendar.js, 2026-12-09)
const isHubTab = t => HUB_TABS.includes(t);
const LIST_ORDER = ['CURRENT', 'REPEATING', 'PAUSED', 'PLANNING', 'COMPLETED', 'DROPPED'];
const LIST_ROW = { CURRENT: 'rowWatching' };
const ST_COLOR = { CURRENT: 'var(--acc)', REPEATING: 'var(--acc)', PLANNING: '120,160,220', PAUSED: '220,180,90', COMPLETED: 'var(--ok)', DROPPED: '140,136,130' };
const genreName = g => (tx('genreN') || {})[g] || g;
const genreHue = g => [...g].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

// lib.hub: { home, list, browse, det: [page], pick, built, }
function hub() {
  if (!lib.hub) lib.hub = {
    home: { data: null, state: 'loading', r: 0, c: {} },
    list: { data: null, state: 'loading', r: 0, c: {} },
    browse: { q: { sort: 'POPULARITY_DESC' }, items: [], page: 0, more: false, state: 'idle', i: 0, bar: -1, loading: false },
    det: [], pick: null, built: '',
  };
  return lib.hub;
}

// ---------- data ----------
async function hubLoadHome(force) {
  const H = hub().home;
  if ((H.data && !force) || H.busy) return;
  H.busy = true;
  try { H.data = await invoke('anime_hub_home'); H.state = 'ok'; } catch (e) { if (!H.data) H.state = 'down'; }
  H.busy = false;
  if (lib && lib.hub) { lib.hub.built = ''; libRender(); }
}
async function hubLoadLists() {
  const L = hub().list;
  if (L.busy) return;
  L.busy = true;
  try { L.data = await invoke('anime_hub_lists'); L.state = 'ok'; } catch (e) { if (!L.data) L.state = 'down'; }
  L.busy = false;
  if (lib && lib.hub) { lib.hub.built = ''; libRender(); }
}
async function hubBrowse(reset) {
  const B = hub().browse;
  if (B.loading && !reset) return;   // a new filter while the old answer is on its way: that answer is dropped below
  if (reset) { B.items = []; B.page = 0; B.more = true; B.i = 0; B.state = 'loading'; lib.hub.built = ''; libRender(); }
  if (!B.more) return;
  B.loading = true;
  const q = { ...B.q, page: B.page + 1 };
  let d = null;
  try { d = await invoke('anime_hub_browse', { q }); } catch (e) { if (!B.items.length) B.state = 'down'; }
  B.loading = false;
  if (!lib || !lib.hub || lib.hub.browse !== B || JSON.stringify({ ...B.q, page: B.page + 1 }) !== JSON.stringify(q)) return;
  if (d) {
    const seen = new Set(B.items.map(x => x.id));
    const add = (d.items || []).filter(x => !seen.has(x.id));
    B.items.push(...add);
    B.page = d.page; B.more = !!d.more && add.length > 0; B.state = 'ok';   // nothing new on it: the end
  }
  lib.hub.built = ''; libRender();
}
// list status changed: every copy of the show (rows, grid, open pages) shows it at once
function hubPatch(id, list, progress) {
  const H = lib && lib.hub;
  if (!H) return;
  const fix = c => { if (c && c.id === id) { c.list = list; c.progress = progress; } };
  const each = arr => (arr || []).forEach(fix);
  if (H.home.data) Object.values(H.home.data).forEach(v => Array.isArray(v) && each(v));
  if (H.list.data) Object.values(H.list.data).forEach(each);
  if (H.cal && H.cal.data) each(H.cal.data.shows);
  each(H.browse.items);
  H.det.forEach(p => { if (p.d) { fix(p.d); each(p.d.relations); each(p.d.recs); } fix(p.card); });
  H.built = '';
}

// ---------- cards ----------
function cardSub(c) {
  if (c.rel) return tx('relN')[c.rel] || c.rel;
  return [c.format ? (tx('fmtN')[c.format] || c.format) : '', c.year || '', c.score ? '★ ' + c.score + '%' : ''].filter(Boolean).join(' · ');
}
function posterHtml(c, r, k) {
  const st = c.list ? `<b class="hc-l" style="--s:${ST_COLOR[c.list] || 'var(--acc)'}">${esc(tx('onList')[c.list] || c.list)}</b>` : '';
  const loc = c.local ? `<b class="hc-loc">${IC_DL}${c.local}</b>` : '';
  const air = c.status === 'RELEASING' ? '<i class="hc-live"></i>' : '';
  return `<div class="hc" data-r="${r}" data-c="${k}" style="--c:${esc(c.color || '#8d8a84')}"><div class="hc-img">
    ${c.cover ? `<img src="${esc(c.cover)}" alt="" loading="lazy">` : `<span class="lp-t">${esc(c.title)}</span>`}${st}${loc}${air}
    ${c.list && c.eps && c.progress && c.list !== 'COMPLETED' ? `<div class="lp-bar"><i style="width:${Math.min(100, Math.round(c.progress / c.eps * 100))}%"></i></div>` : ''}
    ${c.manga ? `<b class="hc-m">${esc(tx('fmtN')[c.format] || 'Manga')}</b>` : ''}</div>
    <div class="hc-n">${esc(c.title)}</div><div class="hc-s">${esc(cardSub(c))}</div></div>`;
}
function itemHtml(row, it, r, k) {
  if (row.kind === 'genre') return `<div class="hc g" data-r="${r}" data-c="${k}" style="--h:${genreHue(it)}"><span>${esc(genreName(it))}</span></div>`;
  if (row.kind === 'char') return `<div class="hc ch" data-r="${r}" data-c="${k}"><div class="hc-img">${it.img ? `<img src="${esc(it.img)}" alt="" loading="lazy">` : ''}</div>
    <div class="hc-n">${esc(it.name || '')}</div><div class="hc-s">${esc((tx('roleN') || {})[it.role] || '')}</div></div>`;
  if (row.kind === 'cont' && it.coming) {
    const d = it.dl || {}, pct = Math.round((d.progress || 0) * 100), run = d.status === 'downloading' || d.status === 'stalled' || d.status === 'checking';
    return `<div class="hc w cm ${esc(d.status || '')}" data-r="${r}" data-c="${k}" style="--c:${esc(it.color || '#8d8a84')}"><div class="hc-img">
      ${it.banner || it.cover ? `<img class="blur" src="${esc(it.banner || it.cover)}" alt="" loading="lazy">` : ''}
      <span class="hc-no">${String(it.ep).padStart(2, '0')}</span><b class="cm-b">${esc((tx('cmBadge') || {})[d.status] || '')}</b>
      ${run || d.status === 'queued' ? `<div class="lp-bar"><i style="width:${pct}%"></i></div>` : ''}</div>
      <div class="hc-n">${esc(it.title)}</div><div class="hc-s">${esc(comingText(it))}</div></div>`;
  }
  if (row.kind === 'cont' || row.kind === 'ep') {
    const ep = row.kind === 'cont' ? it.ep : it.ep, still = it.still;
    const name = row.kind === 'cont' ? it.title : (it.title && !/^episode \d+$/i.test(it.title) ? it.title : (it.type === 'main' ? tx('asEp', it.ep) : tx('libSpecial') + ' ' + it.ep));
    const sub = row.kind === 'cont' ? tx('hbContEp', it.ep, it.epTitle && !/^episode \d+$/i.test(it.epTitle) ? it.epTitle : '')
      : [it.len ? tx('hbMin', it.len) : '', it.watched ? tx('libWatched') : ''].filter(Boolean).join(' · ');
    const badge = row.kind === 'cont' ? (animeNew(it) ? `<b class="ac-new">${esc(tx('asNew'))}</b>` : (it.unwatched || 0) > 1 ? `<b class="ac-more">${esc(tx('asMore', it.unwatched - 1))}</b>` : '')
      : it.watched ? `<b class="hc-ok">${IC_CHECK}</b>` : '';
    return `<div class="hc w${it.watched ? ' seen' : ''}" data-r="${r}" data-c="${k}" style="--c:${esc(it.color || row.color || '#8d8a84')}"><div class="hc-img">
      ${still ? `<img src="${esc(still)}" alt="" loading="lazy">` : it.banner || it.cover ? `<img class="blur" src="${esc(it.banner || it.cover)}" alt="" loading="lazy">` : ''}
      <span class="hc-no">${it.type && it.type !== 'main' ? 'SP' : String(ep).padStart(2, '0')}</span>${badge}<span class="hc-pl">${IC_PLAY}</span></div>
      <div class="hc-n">${esc(name)}</div><div class="hc-s">${esc(sub)}</div></div>`;
  }
  return posterHtml(it, r, k);
}
function rowsHtml(rows, cls = '') {
  return rows.map((row, r) => `<div class="hb-row ${row.kind}${cls}" data-r="${r}"><div class="hb-rt">${esc(row.t)}${row.n ? `<span>${row.n}</span>` : ''}</div>
    <div class="hb-strip">${row.items.map((it, k) => itemHtml(row, it, r, k)).join('')}</div></div>`).join('');
}

// ---------- hero (info about the focused show) ----------
function metaLine(c) {
  return [c.format ? tx('fmtN')[c.format] || c.format : '', c.season && c.year ? tx('seasonN')[c.season] + ' ' + c.year : c.year || '',
    c.eps ? tx('hbEps', c.eps) : c.status === 'RELEASING' && c.aired ? tx('hbAiredOf', c.aired, c.eps) : '',
    c.dur ? tx('hbMin', c.dur) : '', c.status ? tx('stN')[c.status] || '' : ''].filter(Boolean);
}
function pills(c) {
  const out = [];
  if (c.score) out.push(`<span class="hp sc">${IC_STAR}${c.score}%</span>`);
  if (c.list) out.push(`<span class="hp ls" style="--s:${ST_COLOR[c.list] || 'var(--acc)'}">${esc(tx('actList', c.list, c.progress, c.eps))}</span>`);
  if (c.local) out.push(`<span class="hp lc">${IC_DL}${esc(tx('hbLocal', c.local))}</span>`);
  if (c.next && c.next.airingAt) out.push(`<span class="hp nx">${esc(tx('hbNextAir', c.next.episode, airWhen(c.next.airingAt)))}</span>`);
  return out.join('');
}
function heroHtml(row, it) {
  if (!it) return '';
  if (row.kind === 'genre') return `<div class="al-kick">${esc(row.t)}</div><div class="al-title">${esc(genreName(it))}</div>`;
  if (row.kind === 'cont' && it.coming) {
    return `<div class="al-kick">${esc(row.t)}</div><div class="al-title">${esc(it.title)}</div>
      <div class="hh-meta">${esc(tx('hbContEp', it.ep, ''))} · ${esc(comingText(it))}</div>`;
  }
  if (row.kind === 'cont') {
    return `<div class="al-kick">${esc(row.t)}</div><div class="al-title">${esc(it.title)}</div>
      <div class="hh-meta">${esc(tx('hbContEp', it.ep, it.epTitle && !/^episode \d+$/i.test(it.epTitle) ? it.epTitle : ''))}${(it.unwatched || 0) > 1 ? ' · ' + esc(tx('hbMore', it.unwatched - 1)) : ''}</div>`;
  }
  const g = (it.genres || []).slice(0, 5).map(x => `<span>${esc(genreName(x))}</span>`).join('');
  return `<div class="al-kick">${esc(row.t)}</div><div class="al-title">${esc(it.title)}</div>
    <div class="hh-meta">${metaLine(it).map(esc).join(' <i>·</i> ')}</div>
    <div class="hh-pills">${pills(it)}</div>${g ? `<div class="al-gen">${g}</div>` : ''}
    ${it.desc ? `<p class="hh-desc">${esc(it.desc)}</p>` : ''}`;
}

// ---------- next episode on its way (2026-12-06) ----------
// anime.coming (Rust dl::coming via anime_feed): aired, after the progress, not on disk. dl.status: downloading |
// stalled | checking | queued | paused | done | searching | missing (retry = when the catch-up looks again)
const comingWay = it => { const s = it.dl && it.dl.status; return !!s && s !== 'missing'; };
function comingText(it) {
  const d = it.dl || {};
  switch (d.status) {
    case 'downloading': return tx('cmLoad', Math.round((d.progress || 0) * 100), d.eta || '');
    case 'stalled': return tx('cmStalled');
    case 'checking': return tx('cmChecking');
    case 'queued': return tx('cmQueued');
    case 'paused': return tx('cmPaused');
    case 'done': return tx('cmDone');
    case 'searching': return tx('cmSearch');
    default: return d.retry && d.retry * 1000 > Date.now() ? tx('cmRetry', airWhen(d.retry)) : tx('cmMissing');
  }
}
async function comingLoad(it) {
  if (comingWay(it)) { buzz('edge'); toast(tx('cmOnWay', it.ep), 2500); return; }
  buzz('select');
  try { await invoke('anime_dl', { id: it.id, mode: 'missing' }); toast(tx('cmStarted', it.ep), 2500); it.dl = { status: 'searching' }; libRender(); }
  catch (e) { buzz('edge'); toast(rmsg(e), 3500); }
  setTimeout(animeFetch, 4000); setTimeout(animeFetch, 15000);
}

// ---------- rows views (Start, Meine Liste) ----------
function hubRows(view) {
  const H = lib.hub;
  if (view === 'home') {
    const d = H.home.data || {};
    const rows = [];
    const add = (t, kind, items) => { if (items && items.length) rows.push({ t, kind, items }); };
    add(tx('rowCont'), 'cont', anime.items.concat(anime.coming || []));
    add(tx('rowWatching'), 'media', d.watching);
    add(tx('rowTrending'), 'media', d.trending);
    if (d.seasonName) add(tx('rowSeason', ...d.seasonName), 'media', d.season);
    if (d.upcomingName) add(tx('rowUpcoming', ...d.upcomingName), 'media', d.upcoming);
    add(tx('rowPopular'), 'media', d.popular);
    add(tx('rowTop'), 'media', d.top);
    add(tx('rowMovies'), 'media', d.movies);
    add(tx('rowGenres'), 'genre', d.genres);
    return rows;
  }
  const d = H.list.data || {};
  return LIST_ORDER.filter(s => d[s] && d[s].length).map(s => ({ t: tx(LIST_ROW[s] || '') || tx('onList')[s], kind: 'media', items: d[s], n: d[s].length }));
}
function hubCur(view) {
  const S = lib.hub[view], rows = hubRows(view);
  if (!rows.length) return { rows, row: null, it: null, S };
  S.r = Math.max(0, Math.min(S.r, rows.length - 1));
  const row = rows[S.r], key = row.t;
  const k = Math.max(0, Math.min(S.c[key] || 0, row.items.length - 1));
  return { rows, row, it: row.items[k], k, S };
}
function renderRowsView(view) {
  const H = lib.hub, S = H[view], body = $('al-body');
  const { rows, row, it, k } = hubCur(view);
  if (!rows.length) {
    const st = S.state;
    $('al-foot').innerHTML = tx('hbFoot');
    body.innerHTML = `<div class="al-empty">${view === 'list' ? IC_LIST : IC_HOME}<b>${esc(tx(st === 'loading' ? 'hbLoading' : st === 'down' ? 'hbDown' : 'hbNone'))}</b>${st === 'down' ? `<span>${esc(tx('hbDownSub'))}</span>` : ''}</div>`;
    H.built = ''; libBg(''); return;
  }
  const sig = view + '|' + prefs.lang + '|' + rows.map(r => r.t + r.items.length).join(',') + '|' + S.state
    + '|' + (anime.coming || []).map(c => c.ep + comingText(c)).join(',');
  if (H.built !== sig) {
    body.innerHTML = `<div class="hb"><section class="hb-hero" id="hb-hero"></section><section class="hb-rows" id="hb-rows">${rowsHtml(rows)}</section></div>`;
    H.built = sig; imgFade(body);
    body.querySelectorAll('.hb-strip, .hb-rows').forEach(e => { e.style.scrollBehavior = 'auto'; });
    hubFocusRows(view, true);
    requestAnimationFrame(() => body.querySelectorAll('.hb-strip, .hb-rows').forEach(e => { e.style.scrollBehavior = ''; }));
  } else hubFocusRows(view, false);
  $('al-foot').innerHTML = row.kind === 'cont' && it && it.coming ? tx(comingWay(it) ? 'hbFootComingWay' : 'hbFootComing') : row.kind === 'cont' ? tx('hbFootCont') : row.kind === 'genre' ? tx('hbFootGenre') : tx('hbFoot');
  const bg = row.kind === 'genre' ? '' : it && (it.banner || it.cover) || '';
  libBg(bg);
  $('alib').classList.toggle('poster', !!(it && !it.banner));
}
function hubFocusRows(view, all) {
  const { rows, row, it, k, S } = hubCur(view), body = $('al-body');
  body.querySelectorAll('.hc.sel').forEach(e => e.classList.remove('sel'));
  body.querySelectorAll('.hb-row.on').forEach(e => e.classList.remove('on'));
  const rowEl = body.querySelector(`.hb-row[data-r="${S.r}"]`);
  const el = rowEl && rowEl.querySelector(`.hc[data-c="${k}"]`);
  if (rowEl) rowEl.classList.add('on');
  if (el) el.classList.add('sel');
  const hero = $('hb-hero');
  if (hero) { hero.innerHTML = heroHtml(row, it); imgFade(hero); }
  stripTo(el);
  const box = $('hb-rows');
  if (box && rowEl) box.scrollTop = rowEl.offsetTop - box.offsetTop;
  if (all) body.querySelectorAll('.hb-row').forEach(re => {
    const r = +re.dataset.r, rw = rows[r], kk = rw ? Math.min(S.c[rw.t] || 0, rw.items.length - 1) : 0;
    stripTo(re.querySelector(`.hc[data-c="${kk}"]`));
  });
}
// keep the focused card in view: it sits at the left edge, the end of the row does not leave a gap
function stripTo(el) {
  if (!el) return;
  const s = el.parentElement;
  const max = s.scrollWidth - s.clientWidth;
  const pad = parseFloat(getComputedStyle(s).paddingLeft) || 0;
  s.scrollLeft = Math.max(0, Math.min(max, el.offsetLeft - s.offsetLeft - pad));
}
function rowsKey(view, b) {
  const { rows, row, it, k, S } = hubCur(view);
  if (b === 'b') {
    if (S.r > 0) { buzz('tick'); S.r = 0; libRender(); return; }
    vt(libHide); return;
  }
  if (!rows.length) return;
  if (b === 'up' || b === 'down') {
    const r = S.r + (b === 'up' ? -1 : 1);
    if (r < 0 || r >= rows.length) { buzz('edge'); return; }
    buzz('tick'); S.r = r; libRender(); return;
  }
  if (b === 'left' || b === 'right') {
    const n = k + (b === 'left' ? -1 : 1);
    if (n < 0 || n >= row.items.length) { buzz('edge'); return; }
    buzz('tick'); S.c[row.t] = n; libRender(); return;
  }
  if (!it) return;
  if (row.kind === 'genre') {
    if (b === 'a') { buzz('select'); const B = hub().browse; B.q = { sort: 'POPULARITY_DESC', genre: it }; B.bar = -1; lib.tab = 'browse'; hubBrowse(true); vt(libRender); }
    return;
  }
  if (row.kind === 'cont' && it.coming) {
    if (b === 'a') comingLoad(it);
    else if (b === 'x') hubOpen({ id: it.id, title: it.title, cover: it.cover, banner: it.banner, color: it.color });
    return;
  }
  if (row.kind === 'cont') {
    if (b === 'a') hubPlay({ id: it.id, title: it.title, cover: it.cover, banner: it.banner }, it);
    else if (b === 'x') hubOpen({ id: it.id, title: it.title, cover: it.cover, banner: it.banner, color: it.color });
    return;
  }
  if (b === 'a') hubOpen(it);
  else if (b === 'x') pickStatus(it);
}

// ---------- Entdecken (search + filters + grid) ----------
const BR_COLS = 8;
function seasonOpts() {
  const d = (lib.hub.home.data && lib.hub.home.data.seasonName) || null;
  const S = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
  const out = [{ v: null, n: tx('fAll') }];
  if (d) {
    let i = S.indexOf(d[0]), y = d[1];
    const step = n => { i += n; while (i < 0) { i += 4; y--; } while (i > 3) { i -= 4; y++; } };
    step(1); out.push({ v: { season: S[i], year: y }, n: tx('seasonN')[S[i]] + ' ' + y });
    step(-1); out.push({ v: { season: S[i], year: y }, n: tx('seasonN')[S[i]] + ' ' + y + ' · ' + tx('stNow') });
    for (let n = 0; n < 4; n++) { step(-1); out.push({ v: { season: S[i], year: y }, n: tx('seasonN')[S[i]] + ' ' + y }); }
  }
  const y0 = new Date().getFullYear() + 1;
  for (let y = y0; y >= 1990; y--) out.push({ v: { year: y }, n: String(y) });
  return out;
}
function filters() {
  const q = lib.hub.browse.q;
  const G = (lib.hub.home.data && lib.hub.home.data.genres) || ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Romance', 'Slice of Life', 'Sci-Fi', 'Mystery', 'Psychological', 'Supernatural', 'Thriller', 'Sports', 'Music', 'Mecha', 'Horror'];
  const seasonV = q.season ? tx('seasonN')[q.season] + ' ' + q.year : q.year ? String(q.year) : tx('fAll');
  return [
    { k: 'search', n: tx('fSearch'), v: q.search || '', ph: tx('fSearchNone'), ic: IC_SEARCH },
    { k: 'genre', n: tx('fGenre'), v: q.genre ? genreName(q.genre) : tx('fAll'), on: !!q.genre, opts: [{ v: null, n: tx('fAll') }, ...G.map(g => ({ v: g, n: genreName(g) }))], cur: q.genre || null },
    { k: 'format', n: tx('fFormat'), v: q.format ? tx('fmtN')[q.format] : tx('fAll'), on: !!q.format, opts: [{ v: null, n: tx('fAll') }, ...['TV', 'MOVIE', 'ONA', 'OVA', 'SPECIAL', 'TV_SHORT'].map(f => ({ v: f, n: tx('fmtN')[f] }))], cur: q.format || null },
    { k: 'status', n: tx('fStatus'), v: q.status ? tx('stN')[q.status] : tx('fAll'), on: !!q.status, opts: [{ v: null, n: tx('fAll') }, ...['RELEASING', 'FINISHED', 'NOT_YET_RELEASED'].map(s => ({ v: s, n: tx('stN')[s] }))], cur: q.status || null },
    { k: 'season', n: tx('fSeason'), v: seasonV, on: !!(q.season || q.year), opts: seasonOpts(), cur: q.season || q.year ? { season: q.season, year: q.year } : null },
    { k: 'sort', n: tx('fSort'), v: tx('sortN')[q.sort || (q.search ? 'SEARCH_MATCH' : 'POPULARITY_DESC')], opts: (q.search ? ['SEARCH_MATCH'] : []).concat(['POPULARITY_DESC', 'TRENDING_DESC', 'SCORE_DESC', 'START_DATE_DESC', 'TITLE_ROMAJI']).map(s => ({ v: s, n: tx('sortN')[s] })), cur: q.sort || (q.search ? 'SEARCH_MATCH' : 'POPULARITY_DESC') },
  ];
}
function renderBrowse() {
  const H = lib.hub, B = H.browse, body = $('al-body');
  if (B.state === 'idle') { hubBrowse(true); return; }
  const F = filters();
  const sig = 'browse|' + prefs.lang + '|' + JSON.stringify(B.q) + '|' + B.items.length + '|' + B.state + '|' + B.items.map(x => x.list || '').join('');
  if (H.built !== sig) {
    const grid = B.items.length ? B.items.map((c, i) => posterHtml(c, 0, i)).join('') + (B.more ? '<div class="hc more"><span class="dl-spin"></span></div>' : '')
      : `<div class="al-empty sm">${B.state === 'loading' ? `<b>${esc(tx('hbLoading'))}</b>` : B.state === 'down' ? `<b>${esc(tx('hbDown'))}</b>` : `<b>${esc(tx('hbNone'))}</b><span>${esc(tx('hbNoneSub'))}</span>`}</div>`;
    body.innerHTML = `<div class="hbz"><div class="hbz-bar">${F.map((f, i) => `<div class="hf${f.on || (f.k === 'search' && f.v) ? ' set' : ''}" data-f="${i}">${f.ic || ''}<small>${esc(f.n)}</small><b>${esc(f.v || f.ph || '')}</b></div>`).join('')}
      <span class="hbz-n">${B.items.length ? esc(tx('hbResults', B.items.length)) : ''}</span></div>
      <div class="hbz-info" id="hbz-info"></div><div class="hbz-grid" id="hbz-grid">${grid}</div></div>`;
    H.built = sig; imgFade(body);
  }
  // focus
  body.querySelectorAll('.hf.on, .hc.sel').forEach(e => e.classList.remove('on', 'sel'));
  let cur = null;
  if (B.bar >= 0 || !B.items.length) {
    if (B.bar < 0) B.bar = 0;
    const f = body.querySelector(`.hf[data-f="${B.bar}"]`); if (f) f.classList.add('on');
    $('al-foot').innerHTML = tx('hbFootBar');
  } else {
    B.i = Math.min(B.i, B.items.length - 1);
    const el = body.querySelector(`#hbz-grid .hc[data-c="${B.i}"]`);
    if (el) { el.classList.add('sel'); const g = $('hbz-grid'); g.scrollTop = Math.max(0, el.offsetTop - g.offsetTop - g.clientHeight * 0.12); }
    cur = B.items[B.i];
    $('al-foot').innerHTML = tx('hbFoot');
    if (B.more && !B.loading && B.i >= B.items.length - BR_COLS * 2) hubBrowse(false);
  }
  const info = $('hbz-info');
  if (info) info.innerHTML = cur ? `<b>${esc(cur.title)}</b><span>${metaLine(cur).map(esc).join(' · ')}</span>${pills(cur)}` : '';
  libBg(cur ? cur.banner || cur.cover || '' : '');
  $('alib').classList.toggle('poster', !!(cur && !cur.banner));
}
function browseSearch() {
  const B = hub().browse;
  oskOpen(tx('hbSearchT'), B.q.search || '', { max: 60 }, v => {
    v = (v || '').trim();
    if (!lib) return;
    B.q = { ...B.q, search: v || undefined };
    if (v) delete B.q.sort; else B.q.sort = 'POPULARITY_DESC';
    lib.hub.det = []; lib.tab = 'browse'; B.bar = -1; hubBrowse(true);
  });
}
function browseKey(b) {
  const B = lib.hub.browse, n = B.items.length;
  if (b === 'y') { browseSearch(); return; }
  if (b === 'b') {
    if (B.q.search) { buzz('tick'); B.q = { ...B.q, search: undefined, sort: 'POPULARITY_DESC' }; hubBrowse(true); return; }
    vt(libHide); return;
  }
  if (B.bar >= 0 || !n) {
    const F = filters();
    if (b === 'left' || b === 'right') {
      const k = B.bar + (b === 'left' ? -1 : 1);
      if (k < 0 || k >= F.length) { buzz('edge'); return; }
      buzz('tick'); B.bar = k; libRender();
    } else if (b === 'down') { if (!n) { buzz('edge'); return; } buzz('tick'); B.lastBar = B.bar; B.bar = -1; B.i = Math.min(B.i, Math.min(n - 1, BR_COLS - 1)); libRender(); }
    else if (b === 'up') buzz('edge');
    else if (b === 'x') { buzz('select'); B.q = { sort: 'POPULARITY_DESC' }; hubBrowse(true); }
    else if (b === 'a') {
      const f = F[B.bar];
      if (f.k === 'search') { browseSearch(); return; }
      pickList(f.n, f.opts, f.opts.findIndex(o => JSON.stringify(o.v) === JSON.stringify(f.cur)), o => {
        const q = { ...B.q };
        if (f.k === 'season') { delete q.season; delete q.year; if (o.v) Object.assign(q, o.v); }
        else if (o.v == null) delete q[f.k]; else q[f.k] = o.v;
        B.q = q; hubBrowse(true);
      });
    }
    return;
  }
  const d = { left: -1, right: 1, up: -BR_COLS, down: BR_COLS }[b];
  if (d) {
    let k = B.i + d;
    if (b === 'up' && k < 0) { buzz('tick'); B.bar = B.lastBar || 0; libRender(); return; }
    if (b === 'down' && k >= n) { if (Math.floor(B.i / BR_COLS) < Math.floor((n - 1) / BR_COLS)) k = n - 1; else { buzz('edge'); return; } }
    if (Math.abs(d) === 1 && (k < 0 || k >= n || Math.floor(k / BR_COLS) !== Math.floor(B.i / BR_COLS))) { buzz('edge'); return; }
    buzz('tick'); B.i = k; libRender(); return;
  }
  const c = B.items[B.i];
  if (b === 'a' && c) hubOpen(c);
  else if (b === 'x' && c) pickStatus(c);
}

// ---------- show page ----------
async function hubOpen(c) {
  if (!c || !c.id) return;
  if (c.manga) { toast(tx('hbMangaN'), 2500); return; }
  buzz('select');
  const H = hub();
  if (H.det.length >= 12) H.det.shift();
  const page = { id: c.id, card: c, d: null, eps: null, r: 0, c: {}, a: 0 };
  H.det.push(page); H.built = '';
  vt(libRender);
  let d = null;
  try { d = await invoke('anime_hub_media', { id: c.id }); } catch (e) { toast(rmsg(e), 3500); }
  if (!lib || !lib.hub || !lib.hub.det.includes(page)) return;
  page.d = d || { ...c, relations: [], recs: [], chars: [] };
  lib.hub.built = ''; libRender();
  if (page.d.local) {
    let s = null;
    try { s = await invoke('anime_show', { id: c.id }); } catch (e) { }
    if (!lib || !lib.hub || !lib.hub.det.includes(page)) return;
    page.eps = (s && s.episodes) || [];
    lib.hub.built = ''; libRender();
  }
}
const detTop = () => lib.hub.det[lib.hub.det.length - 1];
function detNextEp(p) {
  const eps = (p.eps || []).filter(e => e.type === 'main');
  return eps.find(e => !e.watched) || null;
}
function detAnyEp(p) {   // everything watched: offer episode 1 again
  const eps = (p.eps || []).filter(e => e.type === 'main');
  return eps.length ? eps[0] : null;
}
function detActions(p) {
  const d = p.d || p.card, out = [];
  const nx = detNextEp(p);
  if (nx) out.push({ k: 'play', n: (d.progress ? tx('actResume', nx.ep) : tx('actPlay', nx.ep)), ic: IC_PLAY, main: true });
  else if (detAnyEp(p)) out.push({ k: 'play', n: tx('actPlay', detAnyEp(p).ep), ic: IC_PLAY, main: true });
  out.push({ k: 'list', n: d.list ? tx('actList', d.list, d.progress, d.eps) : tx('actAdd'), ic: d.list ? IC_CHECK : IC_PLUS, st: d.list });
  const aired = d.aired || 0;
  if (aired > 0 && (d.local || 0) < aired) out.push({ k: 'dl', n: tx('actDl'), ic: IC_DL });
  out.push({ k: 'seanime', n: tx('actSeanime'), ic: IC_EXT });
  return out;
}
function detRows(p) {
  const d = p.d || {}, rows = [];
  if (p.eps && p.eps.length) rows.push({ t: tx('rowEps'), kind: 'ep', items: p.eps, color: d.color, n: p.eps.length });
  if (d.relations && d.relations.length) rows.push({ t: tx('rowRel'), kind: 'media', items: d.relations });
  if (d.recs && d.recs.length) rows.push({ t: tx('rowRecs'), kind: 'media', items: d.recs });
  if (d.chars && d.chars.length) rows.push({ t: tx('rowChars'), kind: 'char', items: d.chars });
  return rows;
}
function renderDet() {
  const H = lib.hub, p = detTop(), body = $('al-body');
  const d = p.d || p.card;
  const rows = detRows(p), acts = detActions(p);
  p.a = Math.min(p.a, acts.length - 1);
  p.r = Math.min(p.r, rows.length);
  const sig = 'det|' + H.det.length + '|' + p.id + '|' + prefs.lang + '|' + !!p.d + '|' + (p.eps ? p.eps.length : -1) + '|' + d.list + d.progress + '|' + rows.length;
  if (H.built !== sig) {
    const g = (d.genres || []).map(x => `<span>${esc(genreName(x))}</span>`).join('');
    const facts = [];
    if (d.studios && d.studios.length) facts.push(`<span><small>${esc(tx('hbStudio'))}</small>${esc(d.studios.join(', '))}</span>`);
    (d.ranks || []).forEach(r => facts.push(`<span class="rk">${IC_STAR}${esc(tx('hbRank', r))}</span>`));
    if (d.popularity) facts.push(`<span>${esc(tx('hbPop', d.popularity))}</span>`);
    const alt = d.native || (d.romaji && d.romaji !== d.title ? d.romaji : '');
    body.innerHTML = `<div class="hd" id="hd"><section class="hd-top">
        <div class="hd-cov" id="al-cover" style="--c:${esc(d.color || '#8d8a84')}">${d.cover ? `<img src="${esc(d.cover)}" alt="">` : ''}</div>
        <div class="hd-info"><div class="al-kick">${esc(metaLine(d).slice(0, 2).join(' · '))}</div>
          <div class="al-title sm hd-t">${esc(d.title)}</div>${alt ? `<div class="hd-alt">${esc(alt)}</div>` : ''}
          <div class="hh-meta">${metaLine(d).slice(2).map(esc).join(' <i>·</i> ')}</div>
          <div class="hh-pills">${pills(d)}</div>
          ${g ? `<div class="al-gen">${g}</div>` : ''}${facts.length ? `<div class="hd-facts">${facts.join('')}</div>` : ''}
          ${d.desc ? `<p class="hd-desc">${esc(d.desc)}</p>` : !p.d ? `<p class="hd-desc">${esc(tx('hbLoading'))}</p>` : ''}
          <div class="hd-acts">${acts.map((a, i) => `<div class="ha${a.main ? ' main' : ''}" data-a="${i}"${a.st ? ` style="--s:${ST_COLOR[a.st]}"` : ''}>${a.ic}<span>${esc(a.n)}</span></div>`).join('')}</div>
        </div></section>
      <section class="hd-rows">${rowsHtml(rows, ' sm')}</section></div>`;
    H.built = sig; imgFade(body);
  }
  body.querySelectorAll('.ha.on, .hc.sel, .hb-row.on').forEach(e => e.classList.remove('on', 'sel'));
  const box = $('hd');
  let foot = tx('hbFootDet');
  if (p.r === 0) {
    const a = body.querySelector(`.ha[data-a="${p.a}"]`); if (a) a.classList.add('on');
    if (box) box.scrollTop = 0;
  } else {
    const row = rows[p.r - 1], k = Math.min(p.c[row.t] || 0, row.items.length - 1);
    const re = body.querySelector(`.hd-rows .hb-row[data-r="${p.r - 1}"]`);
    if (re) { re.classList.add('on'); const el = re.querySelector(`.hc[data-c="${k}"]`); if (el) { el.classList.add('sel'); stripTo(el); } if (box) box.scrollTop = re.offsetTop - box.clientHeight * 0.32; }
    if (row.kind === 'ep') foot = tx('hbFootEp');
  }
  $('al-foot').innerHTML = foot;
  libBg(d.banner || d.cover || '');
  $('alib').classList.toggle('poster', !d.banner);
}
function detKey(b) {
  const H = lib.hub, p = detTop(), d = p.d || p.card, rows = detRows(p), acts = detActions(p);
  if (b === 'b') { buzz('tick'); H.det.pop(); H.built = ''; vt(libRender); return; }
  if (b === 'y') { browseSearch(); return; }
  if (b === 'x') { pickStatus(d); return; }
  if (b === 'up' || b === 'down') {
    const r = p.r + (b === 'up' ? -1 : 1);
    if (r < 0 || r > rows.length) { buzz('edge'); return; }
    buzz('tick'); p.r = r; libRender(); return;
  }
  if (b === 'left' || b === 'right') {
    const dd = b === 'left' ? -1 : 1;
    if (p.r === 0) { const a = p.a + dd; if (a < 0 || a >= acts.length) { buzz('edge'); return; } buzz('tick'); p.a = a; libRender(); return; }
    const row = rows[p.r - 1], k = (p.c[row.t] || 0) + dd;
    if (k < 0 || k >= row.items.length) { buzz('edge'); return; }
    buzz('tick'); p.c[row.t] = k; libRender(); return;
  }
  if (b !== 'a') return;
  if (p.r === 0) {
    const a = acts[p.a];
    if (!a) return;
    if (a.k === 'play') hubPlay(d, detNextEp(p) || detAnyEp(p));
    else if (a.k === 'list') pickStatus(d);
    else if (a.k === 'dl') pickDownload(d);
    else if (a.k === 'seanime') hubSeanime(d.id);
    return;
  }
  const row = rows[p.r - 1], it = row.items[Math.min(p.c[row.t] || 0, row.items.length - 1)];
  if (!it) return;
  if (row.kind === 'ep') hubPlay(d, it);
  else if (row.kind === 'media') hubOpen(it);
}

// ---------- sheets: list status, generic picker, download ----------
function pickStatus(c) {
  if (!c || !c.id || c.manga) { if (c && c.manga) toast(tx('hbMangaN'), 2500); return; }
  buzz('select');
  const max = c.eps || (c.aired > 0 ? c.aired : 0) || 0;
  const opts = [{ v: 'CURRENT', n: tx('stCur'), sub: () => tx('stCurSub', lib.hub.pick.prog, c.aired || 0) },
    { v: 'PLANNING', n: tx('stPlan'), sub: () => tx('stPlanSub') }, { v: 'PAUSED', n: tx('stPause'), sub: () => tx('stPauseSub') },
    { v: 'COMPLETED', n: tx('stDone'), sub: () => tx('stDoneSub') }, { v: 'DROPPED', n: tx('stDrop'), sub: () => tx('stDropSub') }];
  if (c.list === 'COMPLETED' || c.list === 'REPEATING') opts.splice(4, 0, { v: 'REPEATING', n: tx('stRe'), sub: () => tx('stReSub') });
  if (c.list) opts.push({ v: 'REMOVE', n: tx('stDel'), sub: () => tx('stDelSub'), del: true });
  const sel = c.list ? Math.max(0, opts.findIndex(o => o.v === c.list)) : 1;   // not on the list yet: "want to watch" (nothing downloads)
  lib.hub.pick = { kind: 'status', c, opts, sel, prog: c.progress || 0, max };
  pickRender();
}
function pickList(title, opts, sel, done) {
  buzz('select');
  lib.hub.pick = { kind: 'list', title, opts, sel: Math.max(0, sel), done };
  pickRender();
}
function pickDownload(c) {
  if (c.list === 'CURRENT' || c.list === 'REPEATING') { dlGo(c, 'missing'); return; }
  const n = Math.max(0, (c.aired || 0) - (c.list === 'COMPLETED' ? 0 : c.progress || 0) - (c.local || 0));
  const opts = [{ v: 'start', n: tx('askStart', n), s: tx('askStartSub') }];
  if (c.aired > 0 && n > 1) opts.push({ v: 'one', n: tx('askTry'), s: tx('askTrySub') });
  pickList(c.title, opts, 0, o => { dlGo(c, o.v); setTimeout(() => hubRefreshMine(c.id), 2500); });
}
function pickRender() {
  let el = $('hb-pick');
  const P = lib && lib.hub && lib.hub.pick;
  if (!P) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'hb-pick'; $('alib').appendChild(el); }
  if (P.kind === 'list') {
    el.innerHTML = `<div class="hk"><div class="hk-t">${esc(P.title)}</div><div class="hk-l">${P.opts.map((o, i) =>
      `<div class="dl-opt${i === P.sel ? ' on' : ''}"><b>${esc(o.n)}</b>${o.s ? `<small>${esc(o.s)}</small>` : ''}</div>`).join('')}</div>
      <div class="hk-f">${tx('pickFootL')}</div></div>`;
  } else {
    const c = P.c;
    el.innerHTML = `<div class="hk st"><div class="hk-p" style="--c:${esc(c.color || '#8d8a84')}">${c.cover ? `<img src="${esc(c.cover)}" alt="">` : ''}</div>
      <div class="hk-b"><div class="al-kick">${esc(tx('pickT'))}</div><div class="hk-t">${esc(c.title)}</div>
      <div class="hk-prog"><span>${esc(tx('pickProg'))}</span><b><i>‹</i>${P.prog || esc(tx('pickNone'))}${P.max ? `<small> / ${P.max}</small>` : ''}<i>›</i></b></div>
      <div class="hk-l">${P.opts.map((o, i) => `<div class="dl-opt${i === P.sel ? ' on' : ''}${o.del ? ' del' : ''}${o.v === c.list ? ' cur' : ''}" style="--s:${ST_COLOR[o.v] || '200,90,80'}"><b>${esc(o.n)}</b><small>${esc(o.sub())}</small></div>`).join('')}</div>
      <div class="hk-f">${tx('pickFoot')}</div></div></div>`;
  }
  el.querySelectorAll('img').forEach(im => { im.onload = () => im.classList.add('ld'); if (im.complete && im.naturalWidth) im.classList.add('ld'); });
  const on = el.querySelector('.dl-opt.on'); if (on) on.scrollIntoView({ block: 'nearest' });
}
function pickKey(b) {
  const P = lib.hub.pick;
  if (b === 'up' || b === 'down') {
    const k = P.sel + (b === 'up' ? -1 : 1);
    if (k < 0 || k >= P.opts.length) { buzz('edge'); return; }
    buzz('tick'); P.sel = k;
  } else if ((b === 'left' || b === 'right' || b === 'lb' || b === 'rb') && P.kind === 'status') {
    const step = b === 'lb' || b === 'rb' ? 5 : 1, k = P.prog + (b === 'left' || b === 'lb' ? -step : step);
    const max = P.max || 2000;
    if (k < 0 || k > max) { buzz('edge'); return; }
    buzz('tick'); P.prog = Math.max(0, Math.min(max, k));
  } else if (b === 'a') {
    const o = P.opts[P.sel];
    lib.hub.pick = null; pickRender();
    if (P.kind === 'list') P.done(o); else hubSet(P.c, o.v, o.v === 'COMPLETED' ? (P.max || P.prog) : P.prog);
    return;
  } else if (b === 'b' || b === 'menu' || b === 'view' || b === 'x' || b === 'y') { lib.hub.pick = null; }
  else return;
  pickRender();
}
async function hubSet(c, status, progress) {
  buzz('select');
  const was = { list: c.list, progress: c.progress };
  hubPatch(c.id, status === 'REMOVE' ? null : status, progress);
  libRender();
  let r = null;
  const slow = setTimeout(() => toast(tx('setSlow', c.title), 8000), 6000);
  try { r = await invoke('anime_hub_set', { id: c.id, status, progress, load: status === 'CURRENT' }); }
  catch (e) { hubPatch(c.id, was.list, was.progress); if (lib) libRender(); buzz('edge'); toast(c.title + ': ' + rmsg(e), 7000); return; }
  finally { clearTimeout(slow); }
  if (r && r.superseded) return;   // a newer choice for the same show took over
  const q = r && r.queued && r.queued.eps;
  toast(status === 'REMOVE' ? tx('setDel', c.title) : tx('setOk', c.title, status) + (q ? tx('setQueued', q) : ''), 3200);
  hubRefreshMine(c.id);
}
// after a change: lists, shelf, library; the open show page gets its local episodes again
function hubRefreshMine() {
  if (!lib || !lib.hub) return;
  hubLoadLists(); hubLoadHome(true); animeFetch();
  if (lib.hub.cal) calLoad();
  if (lib.dl) dlLoad();
  const p = lib.hub.det.length ? detTop() : null;
  if (p) hubDetReload(p);
}
// the open show page again (list entry, local episodes), quietly in place
async function hubDetReload(p) {
  let d = null, s = null;
  try { d = await invoke('anime_hub_media', { id: p.id }); } catch (e) { return; }
  if (d && d.local) { try { s = await invoke('anime_show', { id: p.id }); } catch (e) { } }
  if (!lib || !lib.hub || !lib.hub.det.includes(p) || !d) return;
  p.d = d; if (s) p.eps = s.episodes || [];
  lib.hub.built = ''; libRender();
}

// ---------- play, Seanime ----------
function hubPlay(s, e) {
  if (!e || !e.path) return;
  const it = { id: s.id, path: e.path, title: s.title, ep: e.ep, still: e.still, banner: s.banner, cover: s.cover };
  if (lib) lib.keep = true;   // the hub stays open behind MPV and is there again when MPV closes
  animePlay(it, true);
}
async function hubSeanime(id) {
  buzz('launch'); toast(tx('snOpening'), 2500);
  try { await invoke('anime_seanime', { id: id || null }); } catch (e) { buzz('edge'); toast(rmsg(e), 4000); }
}
function renderSeanime() {
  $('al-foot').innerHTML = tx('hbFootSn');
  $('al-body').innerHTML = `<div class="hsn"><div class="hsn-c"><div class="hsn-ic">${IC_EXT}</div><div class="al-title sm">${esc(tx('snT'))}</div>
    <p>${esc(tx('snSub'))}</p><div class="ha main on">${IC_EXT}<span>${esc(tx('snA'))}</span></div><small>${esc(tx('snNote'))}</small></div></div>`;
  lib.hub.built = ''; libBg('');
}

// ---------- entry points used by library.js ----------
function hubRender() {
  const H = hub();
  if (H.det.length) { $('alib').dataset.tab = 'det'; renderDet(); }
  else if (lib.tab === 'home') { if (!H.home.data && H.home.state !== 'down') hubLoadHome(); renderRowsView('home'); }
  else if (lib.tab === 'list') { if (!H.list.data && H.list.state !== 'down') hubLoadLists(); renderRowsView('list'); }
  else if (lib.tab === 'browse') renderBrowse();
  else if (lib.tab === 'cal') renderCal();
  else renderSeanime();
  pickRender();
}
function hubKey(b) {
  const H = hub();
  if (H.pick) { pickKey(b); return true; }
  if (H.det.length) {
    if (b === 'lb' || b === 'rb') { H.det = []; H.built = ''; return false; }   // tab switch leaves the show page
    detKey(b); return true;
  }
  if (!isHubTab(lib.tab)) return false;
  if (b === 'lb' || b === 'rb' || b === 'menu' || b === 'view') return false;
  if (lib.tab === 'browse') { browseKey(b); return true; }
  if (lib.tab === 'cal') { calKey(b); return true; }
  if (lib.tab === 'seanime') {
    if (b === 'a') hubSeanime(null); else if (b === 'b') vt(libHide); else if (b === 'y') browseSearch();
    return true;
  }
  if (b === 'y') { browseSearch(); return true; }
  rowsKey(lib.tab, b); return true;
}
// View (refresh) in the hub also reloads the AniList rows
function hubReload() {
  if (!lib || !lib.hub) return;
  hubLoadHome(true); hubLoadLists();
  if (lib.hub.cal) calLoad(true);
  if (lib.hub.det.length) hubDetReload(detTop());
}
// Seanime's sign-in changed (Rust signin.rs): signed out, or signed in and the progress of the meantime is on AniList
Object.assign(STR.de, { siOut: 'Seanime ist bei AniList abgemeldet. Bitte in Seanime neu anmelden', siSent: n => 'Wieder bei AniList angemeldet' + (n ? ' · ' + (n === 1 ? '1 Serie' : n + ' Serien') + ' nachgetragen' : ''), siFail: n => (n === 1 ? '1 Serie' : n + ' Serien') + ' konnte AniList nicht übernehmen (Details in launcher.log)' });
Object.assign(STR.en, { siOut: 'Seanime is signed out of AniList. Please sign in again in Seanime', siSent: n => 'Signed in to AniList again' + (n ? ' · ' + (n === 1 ? '1 show' : n + ' shows') + ' caught up' : ''), siFail: n => 'AniList did not take ' + (n === 1 ? '1 show' : n + ' shows') + ' (details in launcher.log)' });
listen('anime-signin', e => {
  const p = e.payload || {};
  if (lib) { toast(p.out ? tx('siOut') : p.failed ? tx('siFail', p.failed) : tx('siSent', p.sent || 0), 6000); hubReload(); }
  libReload();
});
listen('anime-hub', () => {
  if (!lib) libOpen('home');
  else { if (lib.hub) { lib.hub.det = []; lib.hub.pick = null; } lib.tab = 'home'; libRender(); }
});
