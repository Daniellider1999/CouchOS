// Couch OS · Horizont. Controller input arrives from Rust as "pad" events (XInput);
// the keyboard works the same way: arrows, Enter, Esc, M for the menu.
'use strict';
const T = window.__TAURI__;
const invoke = T ? T.core.invoke : async () => { throw 'no tauri'; };
const listen = T ? T.event.listen : () => {};
const $ = id => document.getElementById(id);
const RM_SYS = matchMedia('(prefers-reduced-motion: reduce)');
// style Lichtspiel has its own Motion switch (Settings -> Look); the other styles follow Windows as before
const RM = { get matches() { return licht() ? prefs.motion === 'calm' : RM_SYS.matches; } };
const licht = () => prefs.style === 'licht';   // ui/licht.js; every hook for it in this file asks this first
const DIM_AFTER = 120, BLACK_AFTER = 300;   // seconds without input (OLED)

// ---------- icons (generic glyphs, no brand logos) ----------
const IC = {
  gaming: '<path d="M7 8h10a4 4 0 0 1 4 4v2.5a2.5 2.5 0 0 1-4.6 1.4l-.9-.9h-7l-.9.9A2.5 2.5 0 0 1 3 14.5V12a4 4 0 0 1 4-4z"/><path d="M8 10.5v3M6.5 12h3M15.8 11h.1M17.8 13h.1"/>',
  musik: '<path d="M9 17V6l10-2v11"/><circle cx="6.5" cy="17" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/>',
  youtube: '<rect x="3" y="6" width="18" height="12" rx="4"/><path d="M10.5 9.5v5l4-2.5z"/>',
  prime: '<circle cx="12" cy="10.5" r="6"/><path d="M10.5 8.3v4.4l3.6-2.2z"/><path d="M5 19c4 2 10 2 14 0"/>',
  netflix: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4"/>',
  moonlight: '<path d="M19 14.5A8 8 0 0 1 9.5 5a7 7 0 1 0 9.5 9.5z"/>',
  tv: '<rect x="3" y="8" width="18" height="11" rx="2"/><path d="M8 3l4 5 4-5"/>',
  media: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M10.5 11v4l3.5-2z"/>',
  anime: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18.5 16.5v4M16.5 18.5h4"/>',
  web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>',
  app: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  load: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  pc: '<rect x="3" y="5" width="18" height="11" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
  hdmi: '<path d="M4 8h16v5l-3 3H7l-3-3z"/>',
  power: '<path d="M12 3v8.5"/><path d="M6.6 6.8a8 8 0 1 0 10.8 0"/>',
  vol: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M16 10l4 4M20 10l-4 4"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>',
};
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function icon(t) {
  const k = t.icon && IC[t.icon] ? t.icon : null;
  if (k) return `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;
  if (t.icon) return `<span class="em">${esc(t.icon)}</span>`;   // any emoji/text still works from tiles.json
  return `<svg class="ic" viewBox="0 0 24 24">${IC[t.type === 'web_app' ? 'web' : 'app']}</svg>`;
}
const svg = k => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;

// ---------- preferences (per launcher, kept in WebView2 storage) ----------
const ACC = [['Bernstein', '219,162,78'], ['Eisblau', '127,178,212'], ['Altrosa', '212,138,143'], ['Salbei', '143,181,154']];
// wallpaper modes: 'live' (Horizont sky) | 'draw:<scene>' (ui/wanderer.js, or loop-<id> = ui/loops.js; drawn live, style Lichtspiel only) | 'scene:auto|meadow|town|ruins' (ui/scenes.js) | 'img:<group>' | 'rotate' | 'black'.
// Own files come from the wallpapers folder (pictures and video loops). Variants of one picture share a base name and
// carry tags after "@": "field@night.mp4", "field@dusk@rain.jpg" (times: dawn, day, dusk, night; weather: clear,
// clouds, fog, rain, snow, storm). The best match for the current light and weather is shown.
let ownImages = [];
const SCENE_MODES = ['scene:auto', 'scene:meadow', 'scene:town', 'scene:ruins'];
const DRAWN = ['draw:wanderer'];
const VIDEO_RE = /\.(mp4|webm)$/i;
const fileBase = n => n.replace(/\.[^.]+$/, '').split('@')[0].trim();
const fileTags = n => n.replace(/\.[^.]+$/, '').split('@').slice(1).map(s => s.trim().toLowerCase());
const fileGroups = () => [...new Set(ownImages.map(fileBase))];
// Horizont sky moods (2026-11-16): the live sky with a colour cast, each tile's own wallpaper in style Horizont
const MOODS = { rose: [214, 120, 140], ice: [110, 170, 215], violet: [150, 108, 205], ember: [215, 104, 72],
  teal: [56, 160, 150], amber: [219, 162, 78], silver: [150, 162, 195] };
function wpModes() {
  const g = fileGroups(), m = ['live', ...(licht() ? [...LOOP_LIST.map(l => 'draw:loop-' + l.id), ...DRAWN] : []), ...Object.keys(MOODS).map(k => 'live:' + k), ...SCENE_MODES, ...g.map(n => 'img:' + n)];
  if (g.length > 1) m.push('rotate');
  m.push('black');
  return m;
}
function wpLabel(m) {
  if (m === 'live') return tx('wpLive');
  if (m.startsWith('live:')) return tx('wpMood')[m.slice(5)] || m;
  if (m === 'black') return tx('wpBlack');
  if (m.startsWith('draw:')) return loopText(m, prefs.lang) || tx('wpDraw')[m.slice(5)] || m;
  if (m === 'rotate') return tx('wpRotate');
  if (m.startsWith('scene:')) return tx('wpScene')[m.slice(6)] || m;
  const n = m.slice(4), v = ownImages.filter(f => fileBase(f) === n).length;
  return tx('wpImg', n) + (v > 1 ? ' · ' + tx('wpVariants', v) : '');
}
// this installation (setup.json, put in by the launcher before the page starts)
const SETUP = { lang: 'en', device: '', home: '', input: '', ha: true, pc: true, pcName: 'Gaming PC', anime: true, animeDir: '', downloads: true, locked: false, ...(window.COUCH_SETUP || {}) };
// inside a sentence an unnamed gaming PC needs its article
const pcIn = () => (SETUP.pcName === 'Gaming PC' ? (prefs.lang === 'de' ? 'dem Gaming-PC' : 'the gaming PC') : SETUP.pcName);
const WP_DIR = SETUP.home + '\\wallpapers\\';
const prefs = { acc: 0, wpMode: 'live', focus: null, layout: 'dock', style: 'horizont', wpSpeed: 1 };
// wallpaper speed (Menu -> Aussehen -> Tempo Hintergrund): scenes, the Horizont sky and video loops
const WP_SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const wpSpeed = () => (WP_SPEEDS.includes(prefs.wpSpeed) ? prefs.wpSpeed : 1);
try { Object.assign(prefs, JSON.parse(localStorage.getItem('couchos.prefs') || '{}')); } catch (e) {}
if (!localStorage.getItem('couchos.prefs')) Object.assign(prefs, { style: 'licht', wpMode: 'scene:auto', tileWp: { licht: { gaming: 'scene:ruins', anime: 'scene:meadow', musik: 'scene:town', youtube: 'scene:meadow', prime: 'scene:town', netflix: 'scene:ruins', moonlight: 'scene:meadow', livetv: 'scene:town' } } });   // first start
function savePrefs() { try { localStorage.setItem('couchos.prefs', JSON.stringify(prefs)); } catch (e) {} }
// ---- wallpaper per tile (2026-11-16): every tile has its own wallpaper per style; it crossfades in once the focus
// rests on the tile (debounced, so holding a direction never starts a fade storm), the neighbours are preloaded.
// Order: the couch choice (Menu -> Aussehen -> Hintergrund dieser Kachel, prefs.tileWp[style][id]) -> "wallpaper"
// in tiles.json (one mode for both styles, or {"saga": ..., "horizont": ...}) -> the defaults below.
// "global" = follow the menu's Hintergrund. Hintergrund "Nur Schwarz" (e.g. preset Kinoabend) wins over every tile,
// and Menu -> Aussehen -> Hintergrund je Kachel: Aus brings back one wallpaper for all.
const TILE_WP_DEFAULT = {
  saga: { gaming: 'scene:ruins', anime: 'scene:meadow', musik: 'scene:town', youtube: 'scene:meadow', prime: 'scene:town',
          netflix: 'scene:ruins', moonlight: 'scene:meadow', livetv: 'scene:town' },
  horizont: { gaming: 'live:violet', anime: 'live:rose', musik: 'live:amber', youtube: 'live:ember', prime: 'live:teal',
              netflix: 'live:ember', moonlight: 'live:silver', livetv: 'live:ice' },
};
const wpValid = m => m === 'global' || wpModes().includes(m);
function tileWpDefault(t) {
  let w = t.wallpaper; if (w && typeof w === 'object') w = w[prefs.style];
  if (typeof w === 'string' && wpValid(w)) return w;
  return (TILE_WP_DEFAULT[prefs.style] || {})[t.id] || 'global';
}
function tileWpChoice(t) { const m = t && ((prefs.tileWp || {})[prefs.style] || {})[t.id]; return m && wpValid(m) ? m : ''; }
const isScene = m => m.startsWith('scene:') || m.startsWith('img:') || m === 'rotate';
// the wallpaper mode for tile t right now
function wpFor(t) {
  let m = prefs.wpMode;
  if (m !== 'black' && prefs.tileWpOn !== false && t) { const c = tileWpChoice(t) || tileWpDefault(t); if (c !== 'global') m = c; }
  if (preview.until && m !== 'black' && !isScene(m)) m = 'scene:auto';   // the time/weather preview needs a scene
  return m;
}
let curWp = '';   // what is on screen (follows the focus after the debounce; set by the first setWp)
// style Lichtspiel shows the same four accents with more colour (2026-12-19): there they are the colour of the light
const ACC_LI = { Bernstein: '238,168,70', Eisblau: '92,176,232', Altrosa: '236,122,136', Salbei: '98,196,136' };
function applyAccent() { const a = ACC[prefs.acc % ACC.length]; document.documentElement.style.setProperty('--acc', licht() ? ACC_LI[a[0]] : a[1]); }
applyAccent();
// layouts (Phase 3): 'dock' = Horizont bottom dock, 'grid' = big tiles in rows, 'list' = sidebar with the hero on the right
const LAYOUTS = [['dock', 'Dock unten'], ['grid', 'Kachelraster'], ['list', 'Seitenleiste']];
const GRID_COLS = 4;   // keep in sync with style.css (body[data-layout="grid"] #dock)
function layoutLabel(l) { return tx('layout')[LAYOUTS.some(a => a[0] === l) ? l : 'dock']; }
function applyLayout() {
  if (!LAYOUTS.some(a => a[0] === prefs.layout)) prefs.layout = 'dock';
  document.body.dataset.layout = licht() ? 'dock' : prefs.layout;
}
applyLayout();
// styles: 'horizont' = the look up to 2026-11-16 (kept as is), 'saga' = scene wallpapers + storybook serif + glass tiles
const STYLES = ['horizont', 'saga', 'licht'];
function applyStyle() {
  if (!STYLES.includes(prefs.style)) prefs.style = 'horizont';
  document.body.dataset.style = prefs.style;
  applyLayout();
  applyAccent();
  if (applyStyle.ready) LI.enter();
}
applyStyle();

// ---------- UI language (Menu -> Sprache / Language). Alexa phrases stay German in both. ----------
const LANGS = [['de', 'Deutsch'], ['en', 'English']];
if (!LANGS.some(l => l[0] === prefs.lang)) prefs.lang = localStorage.getItem('couchos.prefs') ? 'de' : SETUP.lang === 'de' ? 'de' : 'en';
const STR = {
  de: {
    acc: { Bernstein: 'Bernstein', Eisblau: 'Eisblau', Altrosa: 'Altrosa', Salbei: 'Salbei' },
    layout: { dock: 'Dock unten', grid: 'Kachelraster', list: 'Seitenleiste' },
    wpLive: 'Horizont: Himmel live', wpBlack: 'Nur Schwarz', wpRotate: 'Eigene Bilder im Wechsel', wpImg: n => 'Eigenes: ' + n,
    wpDraw: { wanderer: 'Wanderer · live gezeichnet' },
    wpScene: { auto: 'Szenen: automatisch', meadow: 'Blumenwiese', town: 'Stilles Dorf', ruins: 'Alte Ruinen' },
    wpVariants: n => n + ' Varianten',
    wpMood: { rose: 'Himmel · Rosé', ice: 'Himmel · Eisblau', violet: 'Himmel · Violett', ember: 'Himmel · Glut',
              teal: 'Himmel · Petrol', amber: 'Himmel · Bernstein', silver: 'Himmel · Mondsilber' },
    backgroundSub: 'für Kacheln „Wie Hintergrund“ · Schwarz gilt für alle',
    tileWpRow: 'Hintergrund dieser Kachel', tileWpSub: (n, st) => n + ' · im Stil ' + st, tileWpStd: v => 'Standard · ' + v, tileWpGlobal: 'Wie Hintergrund',
    tileWpOnRow: 'Hintergrund je Kachel', tileWpOnSub: 'jede Kachel ihr eigenes Bild, sanft überblendet', onOff: ['Aus', 'An'], updRow: () => 'Couch OS ' + status.update + ' installieren', updSub: 'lädt die neue Version und startet Couch OS neu', updBusy: 'Couch OS wird aktualisiert', updFail: 'Das Update hat nicht geklappt. Versuch es später noch einmal.', setupRow: 'Einrichtung', setupSub: 'Fernseher, Gaming-PC und Apps noch einmal einrichten',
    styleRow: 'Stil', styleSub: 'Saga = Szenen und Erzählschrift · Horizont = der bisherige Look',
    styles: { horizont: 'Horizont', saga: 'Saga' },
    wpSpeedRow: 'Tempo Hintergrund', wpSpeedSub: 'Szenen, Himmel und Videos',
    prevWx: 'Vorschau Wetter', prevTod: 'Vorschau Tageszeit', prevSub: 'nur zum Ansehen, nach 10 Minuten wieder live',
    live: 'Live', todN: { dawn: 'Morgen', day: 'Tag', dusk: 'Abend', night: 'Nacht' },
    wxN: { clear: 'Klar', partly: 'Heiter', clouds: 'Bewölkt', fog: 'Nebel', rain: 'Regen', snow: 'Schnee', storm: 'Gewitter' },
    config: e => 'Konfiguration: ' + e,
    streamRunning: 'Stream läuft', pcReady: '{pc} online · bereit zum Streamen', pcDown: '{pc} nicht erreichbar',
    playing: (t, a) => 'Läuft: ' + t + (a ? ' – ' + a : ''), spotifyReady: 'Spotify bereit',
    voiceHint: v => 'wie „Alexa, ' + v + '“', noTiles: 'Keine Kacheln', checkTiles: 'tiles.json prüfen',
    arrange: 'Kacheln anordnen', arrangeGrab: '←→ verschieben · A ablegen', arrangeHelp: 'A greifen · Y ein-/ausblenden · B speichern',
    hidden: 'ausgeblendet', visible: 'sichtbar', oneVisible: 'Mindestens eine Kachel muss sichtbar bleiben',
    starting: n => n + ' wird gestartet', sceneSame: v => 'Szene „' + v + '“ – dieselbe wie per Sprache',
  tvHint: 'A wählen · B zurück · X Pause · LB/RB spulen · LT/RT Lautstärke · Xbox = Couch OS',
    presetApplied: n => 'Preset „' + n + '“', presetSaved: n => '„' + n + '“ gespeichert', presetMade: n => 'Preset „' + n + '“ angelegt',
    menuTitle: 'Anpassen', menuSub: 'Vom Sofa aus, nur mit dem Controller',
    menuFoot: '<i>A</i>ausführen · ←→ ändern · <i>B</i>schließen',
    askTitle: 'Couch OS ausschalten?', askSub: 'Der PC bleibt an. Esc halten weckt alles wieder.', askCancel: 'Abbrechen',
    askFoot: '<i>A</i>ausführen · <i>B</i>abbrechen · Esc halten = ausschalten',
    off: 'Ausschalten', offSub: 'TV aus · Musik pausieren · Stream beenden', offToast: 'Wird ausgeschaltet',
    gPresets: 'Presets', preset: 'Preset', presetSub: 'A übernimmt Akzent, Hintergrund und Kacheln',
    saveLook: 'Aktuelle Ansicht speichern', saveLookSub: n => 'als Preset „' + n + '“',
    newPreset: 'Neues Preset …', newPresetSub: 'aus der aktuellen Ansicht, mit eigenem Namen', newPresetName: 'Name für das neue Preset',
    gLook: 'Aussehen', lang: 'Sprache', layoutRow: 'Layout', layoutSub: 'Dock, Kachelraster oder Seitenleiste', accent: 'Akzent', background: 'Hintergrund',
    gTiles: 'Kacheln', arrangeSub: 'Reihenfolge ändern, ein- und ausblenden', editTile: 'Diese Kachel bearbeiten',
    editTileSub: n => '„' + n + '“: Name, Symbol, Alexa-Satz', newTile: 'Neue Kachel …', newTileSub: 'Webadresse oder Programm',
    gSystem: 'System', np: 'Läuft gerade', npSub: 'Zeigt, was Spotify spielt (ohne Szene)',
    screenOff: 'Bildschirm aus', screenOffSub: 'Bild des PCs aus, eine Taste weckt', reload: 'Kacheln neu laden', reloadSub: 'tiles.json einlesen',
    restart: 'Launcher neu starten',
    edName: 'Name', edMissing: '– fehlt –', edSymbol: 'Symbol', edVoice: 'Alexa-Satz', edVoiceVal: v => '„Alexa, ' + v + '“', edNone: 'keiner',
    edVoiceSub: 'nur der Hinweis; die Alexa-Routine selbst in der Alexa-App', edLine: 'Beschreibung', edNoneF: 'keine',
    edType: 'Art', edWeb: 'Webadresse', edProg: 'Programm', edWebSub: 'öffnet in Edge im Vollbild, B schließt', edChoose: 'auswählen …',
    edFromStart: 'aus dem Startmenü', edAdd: 'Hinzufügen', edSave: 'Speichern', edDelSure: 'Wirklich löschen? Nochmal A',
    edDel: 'Kachel löschen', edCancel: 'Abbrechen', edNew: 'Neue Kachel', edEdit: 'Kachel bearbeiten', edPrevName: 'Name',
    edFoot: '<i>A</i>ändern · ←→ wählen · <i>B</i>abbrechen', pickTitle: 'Programm wählen', pickLoading: 'Startmenü wird gelesen …',
    pickCount: n => n + ' Programme aus dem Startmenü', pickFoot: '<i>A</i>wählen · ↑↓ blättern · <i>B</i>zurück',
    notSaved: 'Nicht gespeichert', needName: 'Bitte einen Namen eingeben',
    oskRows: ['1234567890ß', 'qwertzuiopü', 'asdfghjklöä', 'yxcvbnm,.-'], oskSpace: 'Leerzeichen', oskDone: 'Fertig',
    oskFoot: '<i>A</i>Taste · <i>X</i>löschen · <i>Y</i>Leer · <i>≡</i>fertig · <i>B</i>abbrechen',
    oskFootKbd: 'einfach tippen · <i>⌫</i>löschen · <i>Enter</i>fertig · <i>Esc</i>abbrechen',
    npLoading: 'Spotify wird geladen …', npStarting: 'Musik startet …', serviceDown: 'Dienst nicht erreichbar', haNotSigned: 'Home Assistant nicht angemeldet',
    nothingLoaded: 'Nichts geladen', nothingPlaying: 'Gerade läuft nichts', playingOn: s => 'Spielt auf ' + (s || 'einem anderen Gerät'), paused: 'Pausiert',
    louder: 'Lauter', quieter: 'Leiser', musicPlaying: 'Musik läuft – Menü → Läuft gerade',
    haOk: 'Home Assistant ok', haOff: 'Home Assistant offline', tvOn: s => 'TV an · ' + s, tvOff: 'TV aus',
    pcStream: '{pc} · Stream läuft', pcOnline: '{pc} online', pcOffline: '{pc} offline', imgBad: n => 'Bild nicht lesbar: ' + n,
    days: ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'],
    months: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
    date: (d, D, M) => D[d.getDay()] + ', ' + d.getDate() + '. ' + M[d.getMonth()],
    hOpen: 'Öffnen', hBack: 'Zurück', hMenu: 'Anpassen', miniKick: 'Läuft gerade', miniFull: 'Vollbild', npKick: 'Läuft gerade · Spotify',
    npTitle: 'Titel', npVol: 'Lautstärke', langChanged: 'Sprache: Deutsch',
    nightBad: n => 'Nach dem Neustart in der Nacht fehlt: ' + n,
    sbar: 'Soundbar startet neu', sbarSub: 'Der Fernseher wird kurz schwarz und geht von selbst wieder an',
    running: 'Läuft im Hintergrund · A zum Fortsetzen',
    npLyrics: 'Liedtext', lyrOn: 'Liedtext an', lyrOff: 'Liedtext aus', noLyrics: 'Kein Liedtext gefunden',
    albumAccRow: 'Akzent folgt Album', albumAccSub: 'solange Musik läuft, nimmt die Oberfläche die Farbe des Covers an',
    vizRow: 'Musik-Visualizer', vizSub: '„Läuft gerade“ bewegt sich mit der Musik · dort auch mit ⧉ umschalten',
    vizBgRow: 'Hintergrund-Bewegung', vizBgSub: 'wie stark der Hintergrund in „Läuft gerade“ fließt und mit dem Bass pulsiert',
    vizFxRow: 'Visualizer-Stärke', vizFxSub: 'wie heftig Ring, Balken, Ringe und Partikel auf den Beat reagieren',
    vizModes: { off: 'Aus', flow: 'Fließend', bars: 'Balken', rings: 'Ringe', particles: 'Partikel' },
    npJam: 'Jam', npLook: 'Look', jamStarting: 'Jam wird gestartet …', jamTitle: 'Jam · mitmachen',
    jamSub: 'Mit der Handy-Kamera scannen', jamNear: 'Handys im selben WLAN bekommen die Einladung auch direkt in Spotify.',
    jamClose: '<i>X</i> QR-Code ausblenden · Jam beenden im Menü', jamIn: n => n === 1 ? '1 dabei' : n + ' dabei', jamHost: 'Host', jamBy: 'hinzugefügt von ', jamFrom: (c, h) => `aus <b>${c}</b>` + (h ? ` von ${h}` : ''),
    jamOn: 'Jam läuft', jamStopped: 'Der Jam ist zu Ende', jamErr: { nospotify: 'Spotify läuft auf diesem PC nicht', nojam: 'Gerade läuft kein Jam',
      elsewhere: d => 'Spotify spielt gerade auf ' + d + '. Ein Jam geht nur, wenn die Musik hier läuft.',
      other: 'Jam konnte nicht gestartet werden (Details: {home}\\logs\\jam.log)' },
    jamEnd: 'Spotify-Jam beenden', jamEndSub: 'beendet den Jam dieses Fernsehers', jamEnded: 'Jam beendet',
    rainRow: 'Regen auf Glas', rainSub: 'Tropfen auf der Scheibe, wenn es draußen regnet', rainModes: { auto: 'Bei Regen', always: 'Immer', off: 'Aus' },
    rumbleRow: 'Vibration', rumbleSub: 'kleine Rückmeldung im Controller',
    padsN: n => n ? `Controller: ${n} verbunden` : 'Controller: keiner verbunden', padsAdd: 'verbinden, Akku, neu koppeln',
    padsOn: n => `Controller ${n} ist dabei`, padsOff: n => `Controller ${n} ist aus`, padsBat: { full: 'voll', medium: 'mittel', low: 'schwach', empty: 'fast leer', wired: 'Kabel' },
    airKick: 'Diese Woche', airEp: n => 'Folge ' + n, airDays: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], airToday: 'heute', airTomorrow: 'morgen',
    asKick: 'Bereit zum Weiterschauen', asPick: up => (up ? '<i>↑</i><i>X</i>' : '<i>X</i>') + ' Folge wählen', asNav: '<i>A</i> abspielen <i>B</i> zurück',
    asStart: (t, e) => t + (e != null ? ' · Folge ' + e : ''), asStarting: 'Folge wird gestartet', asEp: n => 'Folge ' + n, asNew: 'Neu', asMore: n => '+' + n,
    animeReady: (e, s, n) => (e === 1 ? '1 Folge' : e + ' Folgen') + (s > 1 ? ' in ' + s + ' Serien' : '') + ' bereit' + (n ? ' · ' + n + ' neu' : ''),
    ovRunning: 'Läuft gerade', ovStreaming: 'Stream läuft', ovResume: 'Weiterspielen', ovResumeApp: 'Zurück zur App',
    ovHome: 'Couch-Startseite', ovHomeSub: 'läuft im Hintergrund weiter', ovQuit: n => n + ' beenden', ovQuitStream: 'Spiel beenden',
    ovQuitSub: 'Stream und Spiel auf {pc} schließen', ovFoot: '<i>A</i>auswählen · ↑↓ · <i>B</i>zurück zum Spiel',
    ovFootApp: '<i>A</i>auswählen · ↑↓ · <i>B</i>zurück zur App', ovStream: 'Stream von {pc}',
    ovApp: 'App', ovClose: 'Zurück', ovBackTo: n => 'Zurück zu ' + n, ovTvAppSub: 'öffnet die App auf dem Fernseher wieder',
    ovVol: 'Lautstärke', ovVolPc: 'dieser PC · A stumm', ovVolSub: 'Fernseher / Soundbar · A stumm', ovMuted: 'stumm', ovMusicStop: 'Musik beenden',
    ovMusicStopSub: 'pausiert Spotify, Mini-Player weg', ovSwitch: 'Wechseln zu', ovTvApp: 'TV-App', ovBackground: 'Läuft im Hintergrund',
    ovMenu: 'Schnellmenü', ovA: 'auswählen', ovLrVol: 'Lautstärke', ovLrMusic: 'Titel', ovLrApps: 'App wählen',
    ovBClose: 'schließen', ovBGame: 'zurück zum Spiel', ovBApp: 'zurück zur App',
    wx: { 'clear-night': 'Klare Nacht', sunny: 'Sonnig', partlycloudy: 'Teils bewölkt', cloudy: 'Bewölkt', fog: 'Nebel',
          rainy: 'Regen', pouring: 'Starkregen', snowy: 'Schnee', 'snowy-rainy': 'Schneeregen', hail: 'Hagel',
          lightning: 'Gewitter', 'lightning-rainy': 'Gewitter', windy: 'Windig', 'windy-variant': 'Windig', exceptional: 'Unwetter' },
  },
  en: {
    acc: { Bernstein: 'Amber', Eisblau: 'Ice blue', Altrosa: 'Old rose', Salbei: 'Sage' },
    layout: { dock: 'Dock at the bottom', grid: 'Tile grid', list: 'Sidebar' },
    wpLive: 'Horizont: live sky', wpBlack: 'Black only', wpRotate: 'Own pictures, rotating', wpImg: n => 'Own: ' + n,
    wpDraw: { wanderer: 'Wanderer · drawn live' },
    wpScene: { auto: 'Scenes: automatic', meadow: 'Flower meadow', town: 'Quiet town', ruins: 'Old ruins' },
    wpVariants: n => n + ' variants',
    wpMood: { rose: 'Sky · rose', ice: 'Sky · ice blue', violet: 'Sky · violet', ember: 'Sky · ember',
              teal: 'Sky · teal', amber: 'Sky · amber', silver: 'Sky · moon silver' },
    backgroundSub: 'for tiles set to “Like background” · black applies to all',
    tileWpRow: 'Wallpaper of this tile', tileWpSub: (n, st) => n + ' · in style ' + st, tileWpStd: v => 'Default · ' + v, tileWpGlobal: 'Like background',
    tileWpOnRow: 'Wallpaper per tile', tileWpOnSub: 'every tile its own picture, crossfaded', onOff: ['Off', 'On'], updRow: () => 'Update to Couch OS ' + status.update, updSub: 'downloads the new version and restarts Couch OS', updBusy: 'Updating Couch OS', updFail: 'The update did not work. Please try again later.', setupRow: 'Setup', setupSub: 'go through TV, gaming PC and apps again',
    styleRow: 'Style', styleSub: 'Saga = scenes and storybook type · Horizont = the previous look',
    styles: { horizont: 'Horizont', saga: 'Saga' },
    wpSpeedRow: 'Wallpaper speed', wpSpeedSub: 'scenes, sky and videos',
    prevWx: 'Preview weather', prevTod: 'Preview time of day', prevSub: 'just to look, back to live after 10 minutes',
    live: 'Live', todN: { dawn: 'Morning', day: 'Day', dusk: 'Evening', night: 'Night' },
    wxN: { clear: 'Clear', partly: 'Fair', clouds: 'Cloudy', fog: 'Fog', rain: 'Rain', snow: 'Snow', storm: 'Thunderstorm' },
    config: e => 'Configuration: ' + e,
    streamRunning: 'Stream running', pcReady: '{pc} online · ready to stream', pcDown: '{pc} not reachable',
    playing: (t, a) => 'Playing: ' + t + (a ? ' – ' + a : ''), spotifyReady: 'Spotify ready',
    voiceHint: v => 'say “Alexa, ' + v + '”', noTiles: 'No tiles', checkTiles: 'check tiles.json',
    arrange: 'Arrange tiles', arrangeGrab: '←→ move · A drop', arrangeHelp: 'A grab · Y show/hide · B save',
    hidden: 'hidden', visible: 'visible', oneVisible: 'At least one tile has to stay visible',
    starting: n => 'Starting ' + n, sceneSame: v => 'Scene “' + v + '” – the same as by voice',
  tvHint: 'A select · B back · X pause · LB/RB seek · LT/RT volume · Xbox = Couch OS',
    presetApplied: n => 'Preset “' + n + '”', presetSaved: n => '“' + n + '” saved', presetMade: n => 'Preset “' + n + '” created',
    menuTitle: 'Menu', menuSub: 'From the couch, with just the controller',
    menuFoot: '<i>A</i>select · ←→ change · <i>B</i>close',
    askTitle: 'Turn off Couch OS?', askSub: 'The PC stays on. Holding Esc wakes everything again.', askCancel: 'Cancel',
    askFoot: '<i>A</i>select · <i>B</i>cancel · hold Esc = turn off',
    off: 'Turn off', offSub: 'TV off · pause music · end stream', offToast: 'Turning off',
    gPresets: 'Presets', preset: 'Preset', presetSub: 'A applies accent, background and tiles',
    saveLook: 'Save current look', saveLookSub: n => 'as preset “' + n + '”',
    newPreset: 'New preset …', newPresetSub: 'from the current look, with its own name', newPresetName: 'Name for the new preset',
    gLook: 'Look', lang: 'Language', layoutRow: 'Layout', layoutSub: 'Dock, tile grid or sidebar', accent: 'Accent', background: 'Background',
    gTiles: 'Tiles', arrangeSub: 'Change the order, show and hide', editTile: 'Edit this tile',
    editTileSub: n => '“' + n + '”: name, symbol, Alexa phrase', newTile: 'New tile …', newTileSub: 'Web address or program',
    gSystem: 'System', np: 'Now playing', npSub: 'Shows what Spotify is playing (no scene)',
    screenOff: 'Screen off', screenOffSub: 'PC picture off, any button wakes it', reload: 'Reload tiles', reloadSub: 'read tiles.json again',
    restart: 'Restart launcher',
    edName: 'Name', edMissing: '– missing –', edSymbol: 'Symbol', edVoice: 'Alexa phrase', edVoiceVal: v => '“Alexa, ' + v + '”', edNone: 'none',
    edVoiceSub: 'only the hint; the routine itself is set up in the Alexa app', edLine: 'Description', edNoneF: 'none',
    edType: 'Type', edWeb: 'Web address', edProg: 'Program', edWebSub: 'opens full screen in Edge, B closes it', edChoose: 'choose …',
    edFromStart: 'from the Start menu', edAdd: 'Add', edSave: 'Save', edDelSure: 'Really delete? Press A again',
    edDel: 'Delete tile', edCancel: 'Cancel', edNew: 'New tile', edEdit: 'Edit tile', edPrevName: 'Name',
    edFoot: '<i>A</i>change · ←→ choose · <i>B</i>cancel', pickTitle: 'Choose a program', pickLoading: 'Reading the Start menu …',
    pickCount: n => n + ' programs from the Start menu', pickFoot: '<i>A</i>choose · ↑↓ scroll · <i>B</i>back',
    notSaved: 'Not saved', needName: 'Please enter a name',
    oskRows: ['1234567890-', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm,.'], oskSpace: 'Space', oskDone: 'Done',
    oskFoot: '<i>A</i>key · <i>X</i>delete · <i>Y</i>space · <i>≡</i>done · <i>B</i>cancel',
    oskFootKbd: 'just type · <i>⌫</i>delete · <i>Enter</i>done · <i>Esc</i>cancel',
    npLoading: 'Loading Spotify …', npStarting: 'Starting music …', serviceDown: 'Service not reachable', haNotSigned: 'Home Assistant not signed in',
    nothingLoaded: 'Nothing loaded', nothingPlaying: 'Nothing is playing', playingOn: s => 'Playing on ' + (s || 'another device'), paused: 'Paused',
    louder: 'Louder', quieter: 'Quieter', musicPlaying: 'Music is playing – Menu → Now playing',
    haOk: 'Home Assistant ok', haOff: 'Home Assistant offline', tvOn: s => 'TV on · ' + s, tvOff: 'TV off',
    pcStream: '{pc} · streaming', pcOnline: '{pc} online', pcOffline: '{pc} offline', imgBad: n => 'Picture not readable: ' + n,
    days: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    date: (d, D, M) => D[d.getDay()] + ', ' + d.getDate() + ' ' + M[d.getMonth()],
    hOpen: 'Open', hBack: 'Back', hMenu: 'Menu', miniKick: 'Now playing', miniFull: 'Full screen', npKick: 'Now playing · Spotify',
    npTitle: 'Track', npVol: 'Volume', langChanged: 'Language: English',
    nightBad: n => 'Not back after the restart in the night: ' + n,
    sbar: 'Soundbar is restarting', sbarSub: 'The TV goes dark for a few seconds and comes back by itself',
    running: 'Running in the background · A to continue',
    npLyrics: 'Lyrics', lyrOn: 'Lyrics on', lyrOff: 'Lyrics off', noLyrics: 'No lyrics found',
    albumAccRow: 'Accent follows album', albumAccSub: 'while music plays, the interface takes the colour of the cover',
    vizRow: 'Music visualizer', vizSub: '“Now playing” moves with the music · switch there with ⧉ too',
    vizBgRow: 'Background movement', vizBgSub: 'how much the “Now playing” background flows and pulses with the bass',
    vizFxRow: 'Visualizer strength', vizFxSub: 'how hard the halo, bars, rings and particles react to the beat',
    vizModes: { off: 'Off', flow: 'Flow', bars: 'Bars', rings: 'Rings', particles: 'Particles' },
    npJam: 'Jam', npLook: 'Look', jamStarting: 'Starting a Jam …', jamTitle: 'Jam · join in',
    jamSub: 'Scan with your phone camera', jamNear: 'Phones on the same Wi-Fi also get the invite right in Spotify.',
    jamClose: '<i>X</i> hide QR code · end the Jam in the menu', jamIn: n => n + ' in the Jam', jamHost: 'Host', jamBy: 'added by ', jamFrom: (c, h) => `from <b>${c}</b>` + (h ? ` by ${h}` : ''),
    jamOn: 'Jam is on', jamStopped: 'The Jam has ended', jamErr: { nospotify: 'Spotify is not running on this PC', nojam: 'No Jam is running',
      elsewhere: d => 'Spotify is playing on ' + d + '. A Jam only works when the music plays here.',
      other: 'Could not start the Jam (details: {home}\\logs\\jam.log)' },
    jamEnd: 'End Spotify Jam', jamEndSub: 'ends the Jam of this TV', jamEnded: 'Jam ended',
    rainRow: 'Rain on glass', rainSub: 'drops on the window when it rains outside', rainModes: { auto: 'When raining', always: 'Always', off: 'Off' },
    rumbleRow: 'Vibration', rumbleSub: 'small feedback in the controller',
    padsN: n => n ? `Controllers: ${n} connected` : 'Controllers: none connected', padsAdd: 'connect, battery, pair again',
    padsOn: n => `Controller ${n} joined`, padsOff: n => `Controller ${n} is off`, padsBat: { full: 'full', medium: 'medium', low: 'low', empty: 'almost empty', wired: 'cable' },
    airKick: 'This week', airEp: n => 'Episode ' + n, airDays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], airToday: 'today', airTomorrow: 'tomorrow',
    asKick: 'Ready to continue', asPick: up => (up ? '<i>↑</i><i>X</i>' : '<i>X</i>') + ' pick an episode', asNav: '<i>A</i> play <i>B</i> back',
    asStart: (t, e) => t + (e != null ? ' · episode ' + e : ''), asStarting: 'Starting the episode', asEp: n => 'Episode ' + n, asNew: 'New', asMore: n => '+' + n,
    animeReady: (e, s, n) => (e === 1 ? '1 episode' : e + ' episodes') + (s > 1 ? ' in ' + s + ' shows' : '') + ' ready' + (n ? ' · ' + n + ' new' : ''),
    ovRunning: 'Now running', ovStreaming: 'Streaming', ovResume: 'Resume game', ovResumeApp: 'Back to the app',
    ovHome: 'Couch home', ovHomeSub: 'keeps running in the background', ovQuit: n => 'Quit ' + n, ovQuitStream: 'Quit game',
    ovQuitSub: 'close the stream and the game on {pc}', ovFoot: '<i>A</i>select · ↑↓ · <i>B</i>back to the game',
    ovFootApp: '<i>A</i>select · ↑↓ · <i>B</i>back to the app', ovStream: 'Stream from {pc}',
    ovApp: 'App', ovClose: 'Back', ovBackTo: n => 'Back to ' + n, ovTvAppSub: 'opens the app on the TV again',
    ovVol: 'Volume', ovVolPc: 'this PC · A mute', ovVolSub: 'TV / soundbar · A mute', ovMuted: 'muted', ovMusicStop: 'Stop music',
    ovMusicStopSub: 'pauses Spotify, hides the mini player', ovSwitch: 'Switch to', ovTvApp: 'TV app', ovBackground: 'Running in the background',
    ovMenu: 'Quick menu', ovA: 'select', ovLrVol: 'volume', ovLrMusic: 'track', ovLrApps: 'pick app',
    ovBClose: 'close', ovBGame: 'back to the game', ovBApp: 'back to the app',
    wx: { 'clear-night': 'Clear night', sunny: 'Sunny', partlycloudy: 'Partly cloudy', cloudy: 'Cloudy', fog: 'Fog',
          rainy: 'Rain', pouring: 'Heavy rain', snowy: 'Snow', 'snowy-rainy': 'Sleet', hail: 'Hail',
          lightning: 'Thunderstorm', 'lightning-rainy': 'Thunderstorm', windy: 'Windy', 'windy-variant': 'Windy', exceptional: 'Severe weather' },
  },
};
function tx(k, ...a) {
  const s = (STR[prefs.lang] || STR.de)[k] ?? STR.de[k] ?? k;
  const t = typeof s === 'function' ? s(...a) : s;
  return typeof t === 'string' ? t.replace(/^\{pc\}/, SETUP.pcName).replace('{pc}', pcIn()).replace('{anime}', SETUP.animeDir).replace('{home}', SETUP.home) : t;
}
const isEn = () => prefs.lang === 'en';
// tile texts: tiles.json may carry "en": {"name", "line", "live"}; German stays the default
const tl = (t, f) => (t && isEn() && t.en && t.en[f]) || (t && t[f]) || '';
// messages that come from the Rust side (toasts) are German; translate the known ones
const RUST_EN = [
  [/^Erst den Stream beenden$/, 'End the stream first'], [/^Fernseher geht nicht an$/, 'The TV does not turn on'],
  [/^Die TV-App ist nicht gestartet$/, 'The TV app did not start'], [/^HA nicht erreichbar \((.*)\)$/, 'HA not reachable ($1)'], [/^HA antwortet (\d+)$/, 'HA answered $1'],
  [/^läuft schon$/, 'already running'], [/^lokal gestartet$/, 'started locally'],
  [/^Home Assistant nicht erreichbar [–-] starte direkt$/, 'Home Assistant not reachable – starting directly'],
  [/^Home Assistant nicht erreichbar \((.*)\)$/, 'Home Assistant not reachable ($1)'],
  [/^Dienst nicht erreichbar: (.*)$/, 'Service not reachable: $1'], [/^Unbekannte Kachel '(.*)'$/, "Unknown tile '$1'"],
  [/^Edge startet nicht: (.*)$/, 'Edge does not start: $1'], [/^Start fehlgeschlagen: (.*)$/, 'Start failed: $1'],
  [/^Keine Kacheln mehr [–-] nicht gespeichert$/, 'No tiles left – not saved'], [/^Name: 1 bis 24 Zeichen$/, 'Name: 1 to 24 characters'],
  [/^Adresse prüfen, z\. B\. (.*)$/, 'Check the address, e.g. $1'], [/^Programm nicht gefunden$/, 'Program not found'],
  [/^Art: Webadresse oder Programm$/, 'Type: web address or program'],
  [/^Nur eigene Kacheln lassen sich löschen [–-] andere ausblenden$/, 'Only your own tiles can be deleted – hide the others'],
  [/^„(.*)“ hinzugefügt$/, '“$1” added'], [/^„(.*)“ gespeichert$/, '“$1” saved'], [/^„(.*)“ gelöscht$/, '“$1” deleted'],
  [/^Preset ohne Namen$/, 'Preset without a name'], [/^Preset gespeichert$/, 'Preset saved'], [/^Kacheln gespeichert$/, 'Tiles saved'],
  [/^Kacheln neu geladen$/, 'Tiles reloaded'], [/^unbekannt$/, 'unknown'],
  [/^Stream wird beendet$/, 'Ending the stream'], [/^Beendet$/, 'Closed'], [/^App läuft nicht mehr$/, 'The app is no longer running'],
  [/^Keine App aktiv$/, 'No app is running'], [/^Seanime: Fehler (\d+)$/, 'Seanime: error $1'],
  [/^AniList antwortet gerade nicht, Status nicht gespeichert\. Bitte in ein paar Minuten nochmal$/, 'AniList is not answering, the status was not saved. Please try again in a few minutes'],
  [/^AniList hat die Änderung abgelehnt \(Details in launcher\.log\)$/, 'AniList refused the change (details in launcher.log)'],
  [/^Seanime nicht erreichbar: (.*)$/, 'Seanime not reachable: $1'], [/^Datei nicht in (.*)$/, 'File is not in $1'], [/^Home Assistant ist nicht eingerichtet$/, 'Home Assistant is not set up'],
  [/^Kachel hat keine lokale Aktion$/, 'This tile needs Home Assistant'], [/^Downloads sind nicht eingerichtet$/, 'Downloads are not set up'],
];
function rmsg(m) {
  m = String(m ?? '');
  if (m === 'Feierabend') return tx('offToast');   // result of the "off" action
  if (!isEn()) return m;
  for (const [re, en] of RUST_EN) if (re.test(m)) return m.replace(re, en);
  return m;
}
// static texts in index.html (data-t="key")
function applyLangStatic() {
  document.documentElement.lang = prefs.lang;
  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = tx(el.dataset.t); });
}
// language switched in the menu: redraw everything that holds text
function applyLang() {
  invoke('ui_lang', { lang: prefs.lang }).catch(() => {});
  applyLangStatic(); buildDock(); update(); renderStatus(); clock(); sheet(); renderOsk(); dockFresh();
  toast(tx('langChanged'));
}

// ---------- state ----------
let tiles = [], focus = 0, status = { service: false }, lastInput = Date.now(), busyId = null;
let menu = -1, launching = null, launchTimer = null, focused = true, idleLevel = 0;
let allTiles = [], arrange = null;   // arrange = { list, hidden:Set, idx, grab } while "Kacheln anordnen" is open
// Anime tile: next episodes ready on disk (Rust anime_feed -> Seanime). items: {id,title,ep,epTitle,still,cover,banner,color,unwatched,ageH}
const anime = { items: [], coming: [], airing: [], later: [], notes: [], library: null, key: '', shown: false, bd: '', sel: -1 };
// Anime library view (ui/library.js); declared here because the home screen code reads it from the start
let lib = null;
const IC_LIB = '<svg class="ic" viewBox="0 0 24 24"><path d="M4 4h3v16H4zM9 4h3v16H9z"/><path d="M14.5 5.2l2.9-.8 3.9 14.5-2.9.8z"/><path d="M3 20.5h18"/></svg>';
const IC_BELL = '<svg class="ic" viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 004 0"/></svg>';
const IC_CHECK = '<svg class="ic" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const ANIME_NEW_H = 48;   // an episode that arrived within 48 h counts as "new"
const animeNew = it => it.ageH != null && it.ageH < ANIME_NEW_H && !it.seen;   // marked seen in Mitteilungen -> no "Neu"
// 2026-12-03: the home screen (badge, counts, shelf cards) only shows fresh episodes: Watching + airing now (Rust anime_fresh).
// Rewatches / finished shows loaded in one go stay quiet; the hub's Weiterschauen row still gets every item.
const animeHome = () => anime.items.filter(it => it.fresh);
const animeEpisodes = () => animeHome().reduce((n, it) => n + Math.max(1, it.unwatched || 0), 0);

// ---------- tiles ----------
async function loadConfig() {
  let c;
  try { c = await invoke('get_config'); } catch (e) { return; }
  tiles = c.tiles || []; allTiles = c.all || tiles;
  presets = c.presets && c.presets.length ? c.presets : DEFAULT_PRESETS;
  $('error').textContent = c.error ? tx('config', c.error) : '';
  $('error').classList.toggle('show', !!c.error);
  const saved = tiles.findIndex(t => t.id === prefs.focus);
  focus = saved >= 0 ? saved : Math.min(focus, Math.max(0, tiles.length - 1));
  buildDock(); update(); animeFetch();
  if (!loadConfig.done) { loadConfig.done = true; playIntro(c.quiet); }   // intro once at start (not on every tiles.json reload)
}
function buildDock() {
  // <em class="sub"> = the tile's status line; only the grid and list layouts show it
  $('dock').innerHTML = tiles.map((t, i) => `<div class="it" data-i="${i}" style="--i:${i}">${icon(t)}<span>${esc(tl(t, 'name'))}</span><em class="sub"></em>${t.id === 'anime' ? '<b class="badge" hidden></b>' : ''}</div>`).join('');
}
// tiles rise in one after another (CSS #dock.fresh); used on start, wake, layout and language change
let freshTimer;
function dockFresh() {
  if (RM.matches) return;
  const d = $('dock'); d.classList.remove('fresh'); void d.offsetWidth; d.classList.add('fresh');
  clearTimeout(freshTimer); freshTimer = setTimeout(() => d.classList.remove('fresh'), 1500);
}
// hero title: letters rise in (CSS .ch); words stay together so the sidebar layout can wrap between them
function setHero(name, animate) {
  const n = $('h-name'); n.dataset.txt = name;
  if (!animate || RM.matches) { n.textContent = name; return; }
  let k = 0;
  n.innerHTML = name.split(' ').map(w => `<span class="w">${[...w].map(c => `<span class="ch" style="--i:${k++}">${esc(c)}</span>`).join('')}</span>`).join(' ');
  ['h-scene', 'h-line', 'h-live'].forEach(id => pulse($(id)));
}
function live(t) {
  const s = status;
  if (s.active && s.active === t.id) return tx('running');   // left running via the overlay's "Couch home"
  if (!s.service) return '';
  if (t.id === 'gaming' || t.id === 'moonlight') return s.stream ? tx('streamRunning') : s.gamepc ? tx('pcReady') : tx('pcDown');
  if (t.id === 'musik') { const m = s.spotify; return m && m.state === 'playing' && m.title ? tx('playing', m.title, m.artist) : tx('spotifyReady'); }
  if (t.id === 'anime' && animeHome().length) return tx('animeReady', animeEpisodes(), animeHome().length, animeHome().filter(animeNew).length);
  return tl(t, 'live');
}
let lastHero = -1;
function update() {
  if (arrange) { renderArrange(); return; }
  if (licht()) { LI.update(); wpFocus(); return; }
  [...$('dock').children].forEach((e, i) => {
    e.classList.toggle('on', i === focus); e.classList.toggle('busy', tiles[i] && tiles[i].id === busyId);
    const sub = e.querySelector('.sub'); if (sub && tiles[i]) sub.textContent = live(tiles[i]) || tl(tiles[i], 'line');
    const bd = e.querySelector('.badge');
    if (bd) { const n = animeEpisodes(); bd.hidden = !n; bd.textContent = n > 9 ? '9+' : n; bd.classList.toggle('new', animeHome().some(animeNew)); }
  });
  shelfUpdate();
  if (prefs.layout !== 'dock') { const on = $('dock').children[focus]; if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  const t = tiles[focus];
  $('h-scene').textContent = t && t.voice ? tx('voiceHint', t.voice) : '';
  $('h-line').textContent = t ? tl(t, 'line') : tx('checkTiles');
  $('h-live').textContent = t ? live(t) : '';
  const nm = t ? tl(t, 'name') : tx('noTiles');
  if (nm !== $('h-name').dataset.txt || focus !== lastHero) { lastHero = focus; setHero(nm, true); }   // reveal only when it changes
  wpFocus();
}
// ---------- "Kacheln anordnen": reorder and show/hide tiles from the couch ----------
function startArrange() {
  arrange = { list: allTiles.slice(), hidden: new Set(allTiles.filter(t => t.visible === false).map(t => t.id)), idx: 0, grab: false };
  renderArrange();
}
function renderArrange() {
  if (licht()) { LI.arrangeRender(); return; }
  const a = arrange;
  $('dock').innerHTML = a.list.map((t, i) =>
    `<div class="it${i === a.idx ? ' on' : ''}${a.hidden.has(t.id) ? ' off' : ''}${i === a.idx && a.grab ? ' grab' : ''}">${icon(t)}<span>${esc(tl(t, 'name'))}</span></div>`).join('');
  const t = a.list[a.idx];
  $('h-scene').textContent = tx('arrange');
  $('h-name').textContent = t ? tl(t, 'name') : ''; $('h-name').dataset.txt = '';   // home view re-renders it afterwards
  $('h-line').textContent = a.grab ? tx('arrangeGrab') : tx('arrangeHelp');
  $('h-live').textContent = t && a.hidden.has(t.id) ? tx('hidden') : tx('visible');
}
async function arrangeKey(b) {
  const a = arrange, n = a.list.length;
  if (b === 'up' || b === 'down') {                 // grid: a row up/down; list: one step (dock: nothing)
    if (document.body.dataset.layout === 'dock') return;
    b = b === 'up' ? 'left' : 'right';
    if (prefs.layout === 'grid' && !a.grab) { a.idx = Math.max(0, Math.min(n - 1, a.idx + (b === 'left' ? -GRID_COLS : GRID_COLS))); renderArrange(); return; }
  }
  if (b === 'left' || b === 'right' || b === 'lb' || b === 'rb') {
    const d = (b === 'left' || b === 'lb') ? -1 : 1, j = Math.max(0, Math.min(n - 1, a.idx + d));
    if (a.grab && j !== a.idx) { const [x] = a.list.splice(a.idx, 1); a.list.splice(j, 0, x); }
    a.idx = j;
  } else if (b === 'a') { a.grab = !a.grab; if (a.quick && !a.grab) return arrangeKey('b'); }
  else if (b === 'y' || b === 'x') { const id = a.list[a.idx].id; a.hidden.has(id) ? a.hidden.delete(id) : a.hidden.add(id); }
  else if (b === 'b' || b === 'menu' || b === 'view') {
    if (a.list.length && a.hidden.size === a.list.length) { toast(tx('oneVisible'), 3000); return; }
    arrange = null;
    try { toast(rmsg(await invoke('save_tiles', { order: a.list.map(t => t.id), hidden: [...a.hidden] }))); } catch (e) { toast(rmsg(e), 4500); }
    if (licht()) LI.s.k = {};
    await loadConfig();
    return;
  }
  renderArrange();
}
// controller rumble (Menu → Vibration): tick on a move, bump at the end of a row, launch on A
function buzz(k) { if (prefs.rumble !== false) invoke('rumble', { kind: k }).catch(() => {}); }
// View Transitions (2026-11-17): DOM changes inside fn morph elements that share a view-transition-name
function vt(fn, names) {   // Lichtspiel's anime section draws itself: no view transition there
  if (RM.matches || !document.startViewTransition || (lib && licht())) { fn(); return; }
  try { document.startViewTransition(fn); } catch (e) { fn(); }
}
function pulse(el) { if (RM.matches) return; el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); }
function move(d) {
  if (!tiles.length) return;
  const was = focus;
  focus = Math.max(0, Math.min(tiles.length - 1, focus + d));
  buzz(focus === was ? 'edge' : 'tick');
  prefs.focus = tiles[focus].id; savePrefs(); update(); wpFocus(true);
}
// up/down on the home screen: grid = one row, list = one tile, dock = nothing
function moveV(d) {
  if (prefs.layout === 'grid') {
    const j = focus + d * GRID_COLS;
    if (j >= 0 && j < tiles.length) move(d * GRID_COLS);
    else if (d > 0 && Math.floor(focus / GRID_COLS) < Math.floor((tiles.length - 1) / GRID_COLS)) move(tiles.length - 1 - focus);   // short last row
  } else if (prefs.layout === 'list') move(d);
}

// the last thing really opened, for the first card; only moving over a tile does not count (2026-12-19)
function opened(id) { if (id && prefs.lastOpen !== id) { prefs.lastOpen = id; savePrefs(); } }
async function updateNow() {
  menu = -1; sheet();
  $('launch').innerHTML = `<div class="l-box"><div class="l-ic">${svg('load')}</div><div class="l-t">${esc(tx('updBusy'))}</div><div class="l-s">${esc(tx('updSub'))}</div><div class="l-bar"></div></div>`;
  $('launch').hidden = false; clearTimeout(launchTimer); launchTimer = setTimeout(hideLaunch, 600000);
  try { await invoke('action', { name: 'update' }); } catch (e) { hideLaunch(); toast(tx('updFail'), 5000); }
}

async function open() {
  const t = tiles[focus];
  if (!t || busyId) return;
  // Anime tile (2026-11-26): the launcher's own anime hub (ui/hub.js); Rust only makes sure the Seanime server runs
  if (t.view === 'anime') { libOpen('home'); invoke('launch_tile', { id: t.id }).catch(e => toast(rmsg(e), 4000)); return; }
  busyId = t.id; update();
  buzz('launch');
  if (licht()) { showLaunch(t); LI.grow(); }
  else if (t.view === 'nowplaying') showLaunch(t);
  else {
    const ic = document.querySelector('#dock .it.on .ic, #dock .it.on .em');
    if (ic) ic.style.viewTransitionName = 'lic';
    vt(() => { if (ic) ic.style.viewTransitionName = ''; showLaunch(t); const l = document.querySelector('#launch .l-ic'); if (l) l.style.viewTransitionName = 'lic'; });
  }
  try {
    const msg = await invoke('launch_tile', { id: t.id });
    if (msg) toast(rmsg(msg));
    opened(t.id);
    if (msg === 'läuft schon') hideLaunch();
    if (t.view === 'nowplaying') { hideLaunch(); npStartAt = Date.now(); npShow(); }
  } catch (e) { hideLaunch(); toast(rmsg(e), 4500); }
  setTimeout(() => { busyId = null; update(); }, 2500);
}
function showLaunch(t) {
  launching = t;
  $('launch').innerHTML = `<div class="l-box"><div class="l-ic">${icon(t)}</div><div class="l-t">${esc(tx('starting', tl(t, 'name')))}</div>` +
    `<div class="l-s">${esc(t.type === 'tv_app' ? tx('tvHint') : t.voice && !t.fast ? tx('sceneSame', t.voice) : tl(t, 'line'))}</div><div class="l-bar"></div></div>`;
  $('launch').hidden = false;
  clearTimeout(launchTimer);
  launchTimer = setTimeout(hideLaunch, t.type === 'ha_script' ? 25000 : 12000);
}
function hideLaunch() { launching = null; $('launch').hidden = true; clearTimeout(launchTimer); }

// ---------- presets: accent + wallpaper + tile visibility (+ focused tile) in one step ----------
// Stored in tiles.json under "presets" (hand-editable); these defaults apply until the first save.
const DEFAULT_PRESETS = [
  { name: 'Standard', accent: 'Bernstein', wallpaper: 'live', hide: ['livetv'] },
  { name: 'Kinoabend', accent: 'Altrosa', wallpaper: 'black', hide: ['gaming', 'moonlight', 'livetv'], focus: 'prime' },
  { name: 'Spieleabend', accent: 'Eisblau', wallpaper: 'live', hide: ['youtube', 'prime', 'netflix', 'livetv'], focus: 'gaming' },
];
let presets = DEFAULT_PRESETS, presetSel = 0;
const hiddenNow = () => allTiles.filter(t => t.visible === false).map(t => t.id);
function presetMatches(p) {
  if (!p) return false;
  const acc = ACC.findIndex(a => a[0] === p.accent), hide = new Set((p.hide || []).filter(id => allTiles.some(t => t.id === id)));
  const now = hiddenNow();
  return (acc < 0 || acc === prefs.acc % ACC.length) && (!p.wallpaper || p.wallpaper === prefs.wpMode) &&
    (!p.layout || p.layout === prefs.layout) && (!p.style || p.style === prefs.style) &&
    (!p.hide || (now.length === hide.size && now.every(id => hide.has(id))));
}
async function applyPreset(p) {
  const acc = ACC.findIndex(a => a[0] === p.accent);
  if (acc >= 0) { prefs.acc = acc; applyAccent(); }
  if (p.layout) { prefs.layout = p.layout; applyLayout(); }   // presets without "layout" keep the current one
  if (p.style) { prefs.style = p.style; applyStyle(); }
  if (p.wallpaper) { prefs.wpMode = wpModes().includes(p.wallpaper) ? p.wallpaper : 'live'; applyWallpaper(); }
  if (p.focus) prefs.focus = p.focus;
  prefs.preset = p.name; savePrefs(); wpDirty = true;
  if (p.hide) {
    let hide = p.hide.filter(id => allTiles.some(t => t.id === id));
    if (hide.length >= allTiles.length) hide = hide.slice(0, allTiles.length - 1);   // one tile always stays
    try { await invoke('save_tiles', { order: allTiles.map(t => t.id), hidden: hide }); } catch (e) { toast(rmsg(e), 4500); return; }
    await loadConfig();
  } else update();
  toast(tx('presetApplied', p.name));
}
function presetFromNow(name) {
  return { name, accent: ACC[prefs.acc % ACC.length][0], wallpaper: prefs.wpMode, layout: prefs.layout, style: prefs.style, hide: hiddenNow(), ...(tiles[focus] ? { focus: tiles[focus].id } : {}) };
}
async function storePresets(list, msg) {
  try { await invoke('save_presets', { presets: list }); presets = list; toast(msg); } catch (e) { toast(rmsg(e), 4500); }
  sheet();
}

// ---------- options sheet ----------
// rows: n/s/g are dictionary keys (or functions); "off" is the big power button at the top of the menu
// ---------- several controllers (2026-12-19): all of them drive Couch OS ----------
const padList = () => Array.isArray(status.pads) ? status.pads : [];
const padsTitle = () => tx('padsN', padList().length);
const padsBats = () => padList().map(p => p.pct !== null && p.pct !== undefined ? `${p.n}: ${p.pct} %` : tx('padsBat')[p.bat] ? `${p.n}: ${tx('padsBat')[p.bat]}` : '').filter(Boolean).join(' · ');
listen('pads', e => {
  const was = padList().map(p => p.n), now = e.payload || []; status.pads = now;
  const add = now.filter(p => !was.includes(p.n)), gone = was.filter(n => !now.some(p => p.n === n));
  PD.changed(now);
  // the first one needs no message, nor does the last one going off
  if (add.length && now.length > 1) toast(tx('padsOn', add[add.length - 1].n), 3000); else if (gone.length && now.length) toast(tx('padsOff', gone[0]), 3000);
  if (ov) renderOv(); else if (menu >= 0) sheet();
});
const ROWS = [
  { n: 'off', s: 'offSub', a: 'feierabend', power: true },
  { g: 'gPresets', n: 'preset', s: 'presetSub',
    v: () => { const p = presets[presetSel]; return p ? p.name + (presetMatches(p) ? ' ✓' : '') : '–'; },
    cyc: d => { presetSel = (presetSel + d + presets.length) % presets.length; },
    act: () => { const p = presets[presetSel]; menu = -1; sheet(); if (p) applyPreset(p); } },
  { n: 'saveLook', s: () => presets[presetSel] ? tx('saveLookSub', presets[presetSel].name) : '',
    act: () => { const l = presets.slice(), p = l[presetSel]; if (!p) return; l[presetSel] = presetFromNow(p.name);
      prefs.preset = p.name; savePrefs(); storePresets(l, tx('presetSaved', p.name)); } },
  { n: 'newPreset', s: 'newPresetSub',
    act: () => { menu = -1; sheet(); oskOpen(tx('newPresetName'), '', { max: 20 }, async v => {
      v = v.trim(); if (!v) return;
      const l = presets.filter(p => p.name !== v).concat([presetFromNow(v)]);
      prefs.preset = v; savePrefs(); presetSel = l.length - 1; await storePresets(l, tx('presetMade', v));
    }); } },
  { g: 'gLook', n: 'lang', v: () => LANGS.find(l => l[0] === prefs.lang)[1], cyc: d => {
      const i = Math.max(0, LANGS.findIndex(l => l[0] === prefs.lang));
      prefs.lang = LANGS[(i + d + LANGS.length) % LANGS.length][0]; applyLang();
    } },
  { n: 'layoutRow', s: 'layoutSub', v: () => layoutLabel(prefs.layout), cyc: d => {
      const i = Math.max(0, LAYOUTS.findIndex(a => a[0] === prefs.layout));
      prefs.layout = LAYOUTS[(i + d + LAYOUTS.length) % LAYOUTS.length][0]; applyLayout(); update(); dockFresh();
    } },
  // style switches the whole look; it also picks that style's own background (Horizont = live sky, Saga = scenes),
  // so Horizont is exactly the previous look again. The background row can still change it afterwards.
  { n: 'styleRow', s: 'styleSub', v: () => tx('styles')[prefs.style], cyc: d => {
      const i = Math.max(0, STYLES.indexOf(prefs.style));
      prefs.styleWp = { ...(prefs.styleWp || {}), [prefs.style]: prefs.wpMode };   // each style remembers its background
      prefs.style = STYLES[(i + d + STYLES.length) % STYLES.length];
      prefs.wpMode = prefs.styleWp[prefs.style] || (prefs.style === 'horizont' ? 'live' : 'scene:auto');
      applyStyle(); LI.loadCopies(); applyWallpaper(); dockFresh(); update(); renderStatus();
    } },
  { n: 'accent', v: () => tx('acc')[ACC[prefs.acc % ACC.length][0]], cyc: d => { prefs.acc = (prefs.acc + d + ACC.length) % ACC.length; applyAccent(); } },
  { n: 'albumAccRow', s: 'albumAccSub', v: () => tx('onOff')[prefs.albumAcc === false ? 0 : 1], cyc: () => { prefs.albumAcc = prefs.albumAcc === false; albumAccent(); } },
  { n: 'vizRow', s: 'vizSub', v: () => tx('vizModes')[vizMode()], cyc: d => {
      const i = VIZ_MODES.indexOf(vizMode()); vizSet(VIZ_MODES[(i + d + VIZ_MODES.length) % VIZ_MODES.length]); } },
  // 2026-11-28: two sliders for the Now Playing visualizer (100 % = the look before); live while the view is behind the menu
  vizLevelRow('vizBgRow', 'vizBgSub', 'vizBg'),
  vizLevelRow('vizFxRow', 'vizFxSub', 'vizFx'),
  { n: 'rainRow', s: 'rainSub', v: () => tx('rainModes')[rainMode()], cyc: d => {
      const m = ['auto', 'always', 'off'], i = m.indexOf(rainMode()); prefs.rain = m[(i + d + 3) % 3]; wpDirty = true; } },
  { n: 'background', s: () => prefs.tileWpOn === false ? '' : tx('backgroundSub'), v: () => wpLabel(prefs.wpMode), cyc: d => {
      const m = wpModes(), i = Math.max(0, m.indexOf(prefs.wpMode));
      prefs.wpMode = m[(i + d + m.length) % m.length]; applyWallpaper();
    } },
  // wallpaper of the focused tile in the current style ('' = its default, 'global' = like Hintergrund)
  { n: 'tileWpRow', s: () => tiles[focus] ? tx('tileWpSub', tl(tiles[focus], 'name'), tx('styles')[prefs.style]) : '',
    v: () => { const t = tiles[focus]; if (!t) return '-'; const c = tileWpChoice(t), m = c || tileWpDefault(t);
      const l = m === 'global' ? tx('tileWpGlobal') : wpLabel(m); return c ? l : tx('tileWpStd', l); },
    cyc: d => {
      const t = tiles[focus]; if (!t) return;
      const opts = ['', 'global', ...wpModes()], i = Math.max(0, opts.indexOf(tileWpChoice(t))), v = opts[(i + d + opts.length) % opts.length];
      prefs.tileWp = prefs.tileWp || {}; const ps = prefs.tileWp[prefs.style] = prefs.tileWp[prefs.style] || {};
      if (v) ps[t.id] = v; else delete ps[t.id];
      prefs.tileWpOn = true;   // choosing one only makes sense with it on
      applyWallpaper();
    } },
  { n: 'tileWpOnRow', s: 'tileWpOnSub', v: () => tx('onOff')[prefs.tileWpOn === false ? 0 : 1], cyc: () => { prefs.tileWpOn = prefs.tileWpOn === false; applyWallpaper(); } },
  // shown as a slider (track + fill + value) instead of a text value
  { n: 'wpSpeedRow', s: 'wpSpeedSub', slider: () => (WP_SPEEDS.indexOf(wpSpeed())) / (WP_SPEEDS.length - 1),
    v: () => String(wpSpeed()).replace('.', isEn() ? '.' : ',') + '×', cyc: d => {
      const i = WP_SPEEDS.indexOf(wpSpeed());
      prefs.wpSpeed = WP_SPEEDS[Math.max(0, Math.min(WP_SPEEDS.length - 1, i + d))];   // stops at the ends, like a slider
      if (wpMedia && 'playbackRate' in wpMedia) wpMedia.playbackRate = wpSpeed();
    } },
  { n: 'prevTod', s: 'prevSub', v: () => preview.tod ? tx('todN')[preview.tod] : tx('live'), cyc: d => { previewCycle('tod', PREV_TOD, d); } },
  { n: 'prevWx', s: 'prevSub', v: () => preview.wx ? tx('wxN')[preview.wx] : tx('live'), cyc: d => { previewCycle('wx', PREV_WX, d); } },
  { g: 'gTiles', n: 'arrange', s: 'arrangeSub', a: 'arrange', local: true },
  { n: 'editTile', s: () => tiles[focus] ? tx('editTileSub', tl(tiles[focus], 'name')) : '', a: 'edit', local: true },
  { n: 'newTile', s: 'newTileSub', a: 'new', local: true },
  { g: 'gSystem', n: 'np', s: 'npSub', a: 'np', local: true },
  { n: 'jamEnd', s: 'jamEndSub', act: () => jamEnd() },
  { n: 'rumbleRow', s: 'rumbleSub', v: () => tx('onOff')[prefs.rumble === false ? 0 : 1], cyc: () => { prefs.rumble = prefs.rumble === false; buzz('select'); } },
  { n: padsTitle, s: 'padsAdd', act: () => PD.open() },
  { n: 'screenOff', s: 'screenOffSub', a: 'display_off' },
  { n: 'reload', s: 'reloadSub', a: 'reload' },
  { n: 'restart', a: 'restart' },
  ...(SETUP.locked ? [] : [{ n: 'setupRow', s: 'setupSub', a: 'setup' }]),
];
const txt = v => typeof v === 'function' ? v() : v ? tx(v) : '';
function openMenu() {
  if (licht()) { LI.openSet(np ? 2 : 0, np ? 1 : -1); return; }
  menu = 0; presetSel = Math.max(0, presets.findIndex(p => p.name === prefs.preset)); sheet();
  // slide-in + staggered rows only when the menu opens (sheet() re-renders on every key press)
  if (!RM.matches) { const el = $('sheet'); el.classList.remove('fresh'); void el.offsetWidth; el.classList.add('fresh');
    clearTimeout(openMenu.t); openMenu.t = setTimeout(() => el.classList.remove('fresh'), 900); }
}
function sheet() {
  const el = $('sheet');
  if (ed) { renderEditor(); return; }
  if (licht()) { el.hidden = true; document.body.classList.remove('sheet-on'); LI.sheetRender(); return; }
  document.body.classList.toggle('sheet-on', menu >= 0);
  if (menu < 0) { el.hidden = true; return; }
  el.hidden = false;
  // long menu: keep the focused row in view
  el.innerHTML = `<div class="sh-t">${tx('menuTitle')}</div><div class="sh-s">${tx('menuSub')}</div><div class="sh-list">` +
    ROWS.map((r, i) => (r.g ? `<div class="sh-g">${tx(r.g)}</div>` : '') +
      `<div class="sh-row${i === menu ? ' on' : ''}${r.power ? ' power' : ''}" style="--i:${i}"><span>${r.power ? svg('power') : ''}${txt(r.n)}${txt(r.s) ? `<small>${esc(txt(r.s))}</small>` : ''}</span>${r.slider ? `<b class="sl"><i class="sl-t"><i style="width:${(r.slider() * 100).toFixed(1)}%"></i></i>${esc(r.v())}</b>`
        : r.cyc ? `<b>‹ ${esc(r.v())} ›</b>` : ''}</div>`).join('') +
    `</div><div class="sh-f">${tx('menuFoot')}</div>`;
  const on = el.querySelector('.sh-row.on'); if (on) on.scrollIntoView({ block: 'nearest' });
}
async function menuKey(b) {
  const r = ROWS[menu];
  if (b === 'up') menu = (menu + ROWS.length - 1) % ROWS.length;
  else if (b === 'down') menu = (menu + 1) % ROWS.length;
  else if (b === 'b' || b === 'menu' || b === 'view') menu = -1;
  else { await menuDo(r, b); return; }
  sheet();
}
// one row: left/right change it, A runs it (also used by the settings of style Lichtspiel)
async function menuDo(r, b) {
  if ((b === 'left' || b === 'right') && r.cyc) { r.cyc(b === 'left' ? -1 : 1); if (!r.act) { savePrefs(); wpDirty = true; } }
  else if (b === 'a' && r.act) { r.act(); return; }
  else if (b === 'a' && r.cyc) { r.cyc(1); savePrefs(); wpDirty = true; }
  else if (b === 'a' && r.a) {
    menu = -1; sheet();
    if (r.local) {
      if (r.a === 'arrange') startArrange();
      else if (r.a === 'edit') { if (tiles[focus]) editTile(tiles[focus]); }
      else if (r.a === 'new') editTile(null);
      else if (r.a === 'np') npShow();
      return;
    }
    try { const msg = await invoke('action', { name: r.a }); if (msg) toast(rmsg(msg)); } catch (e) { toast(rmsg(e), 4500); }
    return;
  }
  sheet();
}

// ---------- tile editor (rename, glyph, Alexa phrase; own tiles: web address or program) ----------
const GLYPHS = ['gaming', 'musik', 'youtube', 'prime', 'netflix', 'moonlight', 'tv', 'media', 'anime', 'web', 'app',
  '🎬', '📺', '🍿', '⚽', '📰', '🎵', '🎮', '⭐', '🌐', '📷', '🍳'];
let ed = null;   // { t, isNew, custom, row, pick: null | { list, i, loading }, del }
function editTile(t) {
  const isNew = !t;
  ed = { isNew, custom: isNew || !!t.custom, row: 0, pick: null, del: false,
    t: isNew ? { id: '', name: '', icon: 'web', voice: '', line: '', type: 'web_app', url: 'https://', path: '', args: '' }
             : { id: t.id, name: t.name || '', icon: t.icon || '', voice: t.voice || '', line: t.line || '', type: t.type,
                 url: t.url || '', path: t.path || '', args: (t.args || []).map(a => /\s/.test(a) ? `"${a}"` : a).join(' ') } };
  renderEditor();
}
const base = p => String(p || '').split(/[\\/]/).pop();
function edRows() {
  const t = ed.t, r = [
    { k: 'name', n: tx('edName'), v: t.name || tx('edMissing'), text: { max: 24 } },
    { k: 'icon', n: tx('edSymbol'), glyph: true, cyc: d => { const i = GLYPHS.indexOf(t.icon); t.icon = GLYPHS[(i + d + GLYPHS.length) % GLYPHS.length]; } },
    { k: 'voice', n: tx('edVoice'), v: t.voice ? tx('edVoiceVal', t.voice) : tx('edNone'), s: tx('edVoiceSub'), text: { max: 60 } },
    { k: 'line', n: tx('edLine'), v: t.line || tx('edNoneF'), text: { max: 70 } },
  ];
  if (ed.custom) {
    r.push({ k: 'type', n: tx('edType'), v: t.type === 'web_app' ? tx('edWeb') : tx('edProg'), cyc: () => { t.type = t.type === 'web_app' ? 'local_app' : 'web_app'; } });
    if (t.type === 'web_app') r.push({ k: 'url', n: tx('edWeb'), v: t.url || '–', s: tx('edWebSub'), text: { max: 200, url: true } });
    else r.push({ k: 'path', n: tx('edProg'), v: t.path ? base(t.path) : tx('edChoose'), s: t.path || tx('edFromStart'), pick: true });
  }
  r.push({ k: 'save', n: ed.isNew ? tx('edAdd') : tx('edSave'), btn: true });
  if (ed.custom && !ed.isNew) r.push({ k: 'del', n: ed.del ? tx('edDelSure') : tx('edDel'), btn: true, warn: true });
  r.push({ k: 'cancel', n: tx('edCancel'), btn: true });
  return r;
}
function renderEditor() {
  const el = $('sheet'); el.hidden = false; document.body.classList.add('sheet-on');
  if (ed.pick) {
    const p = ed.pick, from = Math.max(0, Math.min(p.i - 6, p.list.length - 13));
    el.innerHTML = `<div class="sh-t">${tx('pickTitle')}</div><div class="sh-s">${p.loading ? tx('pickLoading') : tx('pickCount', p.list.length)}</div><div class="sh-list">` +
      p.list.slice(from, from + 13).map((x, j) => `<div class="sh-row${from + j === p.i ? ' on' : ''}"><span>${esc(x.name)}<small>${esc(base(x.path))}</small></span></div>`).join('') +
      `</div><div class="sh-f">${tx('pickFoot')}</div>`;
    return;
  }
  const rows = edRows(); ed.row = Math.min(ed.row, rows.length - 1);
  const t = ed.t;
  el.innerHTML = `<div class="sh-t">${ed.isNew ? tx('edNew') : tx('edEdit')}</div>` +
    `<div class="ed-prev"><div class="it on">${icon(t)}<span>${esc(t.name || tx('edPrevName'))}</span></div></div><div class="sh-list">` +
    rows.map((r, i) => `<div class="sh-row${i === ed.row ? ' on' : ''}${r.btn ? ' btn' : ''}${r.warn ? ' warn' : ''}"><span>${r.n}` +
      (r.s ? `<small>${esc(r.s)}</small>` : '') + `</span>` +
      (r.glyph ? `<b>‹ ${icon(t)} ›</b>` : r.cyc ? `<b>‹ ${esc(r.v)} ›</b>` : r.v !== undefined ? `<b class="val">${esc(r.v)}</b>` : '') + `</div>`).join('') +
    `</div><div class="sh-f">${tx('edFoot')}</div>`;
  const on = el.querySelector('.sh-row.on'); if (on) on.scrollIntoView({ block: 'nearest' });
}
async function pickKey(b) {
  const p = ed.pick, n = p.list.length;
  if (b === 'up' || b === 'lb') p.i = Math.max(0, p.i - (b === 'lb' ? 10 : 1));
  else if (b === 'down' || b === 'rb') p.i = Math.min(n - 1, p.i + (b === 'rb' ? 10 : 1));
  else if (b === 'a' && n) {
    const x = p.list[p.i]; ed.t.path = x.path; ed.t.args = x.args || '';
    if (!ed.t.name) ed.t.name = x.name.slice(0, 24);
    if (ed.t.icon === 'web') ed.t.icon = 'app';
    ed.pick = null;
  } else if (b === 'b') ed.pick = null;
  renderEditor();
}
async function editorKey(b) {
  if (ed.pick) return pickKey(b);
  const rows = edRows(), r = rows[ed.row], t = ed.t;
  if (r.k !== 'del') ed.del = false;
  if (b === 'up') ed.row = (ed.row + rows.length - 1) % rows.length;
  else if (b === 'down') ed.row = (ed.row + 1) % rows.length;
  else if ((b === 'left' || b === 'right') && r.cyc) r.cyc(b === 'left' ? -1 : 1);
  else if (b === 'b') { ed = null; sheet(); toast(tx('notSaved')); return; }
  else if (b === 'a') {
    if (r.cyc) r.cyc(1);
    else if (r.text) { oskOpen(r.n, t[r.k] || '', r.text, v => { t[r.k] = v.trim(); renderEditor(); }); return; }
    else if (r.pick) {
      ed.pick = { list: [], i: 0, loading: true }; renderEditor();
      try { ed.pick.list = await invoke('list_programs'); } catch (e) { toast(rmsg(e), 4500); }
      if (ed && ed.pick) { ed.pick.loading = false; const i = ed.pick.list.findIndex(x => x.path === t.path); ed.pick.i = Math.max(0, i); renderEditor(); }
      return;
    } else if (r.k === 'cancel') { ed = null; sheet(); return; }
    else if (r.k === 'del') {
      if (!ed.del) { ed.del = true; renderEditor(); return; }
      try { toast(rmsg(await invoke('delete_tile', { id: t.id }))); ed = null; sheet(); await loadConfig(); } catch (e) { toast(rmsg(e), 4500); }
      return;
    } else if (r.k === 'save') {
      if (!t.name.trim()) { toast(tx('needName'), 3000); return; }
      try {
        const msg = await invoke('save_tile', { tile: t });
        const wasNew = ed.isNew, name = t.name.trim(); ed = null; sheet(); toast(rmsg(msg));
        await loadConfig();
        if (wasNew) { const i = tiles.map(x => x.custom && x.name === name).lastIndexOf(true); if (i >= 0) { focus = i; prefs.focus = tiles[i].id; savePrefs(); update(); } }
      } catch (e) { toast(rmsg(e), 4500); }
      return;
    }
  }
  renderEditor();
}

// ---------- on-screen keyboard (controller), the real keyboard types straight in ----------
// letter rows follow the UI language: QWERTZ with umlauts (Deutsch) or QWERTY (English)
let osk = null;   // { title, val, orig, opt, r, c, shift, done }
function oskOpen(title, val, opt, done) { osk = { title, val, orig: val, opt: opt || {}, r: 1, c: 0, shift: false, done }; renderOsk(); }
function oskRows() {
  const rows = tx('oskRows').map(r => [...r].map(k => ({ k, l: osk.shift ? k.toUpperCase() : k })));
  if (osk.opt.url) rows.push(['https://', 'www.', '.de', '.com', '/', ':', '_', '?', '=', '&'].map(k => ({ k, l: k, s: k.length > 1 })));
  rows.push([{ k: 'shift', l: '⇧', w: 1 }, { k: ' ', l: tx('oskSpace'), w: 4 }, { k: 'del', l: '⌫', w: 1 }, { k: 'ok', l: tx('oskDone'), w: 2 }]);
  return rows;
}
function renderOsk() {
  const el = $('osk');
  if (!osk) { el.hidden = true; return; }
  const rows = oskRows(); osk.r = Math.min(osk.r, rows.length - 1); osk.c = Math.min(osk.c, rows[osk.r].length - 1);
  el.hidden = false;
  el.innerHTML = `<div class="k-t">${esc(osk.title)}</div><div class="k-v">${esc(osk.val.length > 46 ? '…' + osk.val.slice(-45) : osk.val)}<i></i></div>` +
    rows.map((r, i) => `<div class="k-r">${r.map((k, j) => `<b class="${i === osk.r && j === osk.c ? 'on' : ''}${k.s ? ' s' : ''}" style="flex:${k.w || 1}">${esc(k.l)}</b>`).join('')}</div>`).join('') +
    `<div class="sh-f">${tx(kbdMode ? 'oskFootKbd' : 'oskFoot')}</div>`;
}
function oskType(s) { const max = osk.opt.max || 200; if ((osk.val + s).length <= max) osk.val += s; }
function oskFinish(ok) { const o = osk; osk = null; renderOsk(); if (ok) o.done(o.val); else if (ed) renderEditor(); }
function oskKey(b) {
  const rows = oskRows(), n = rows[osk.r].length;
  if (b === 'left') osk.c = (osk.c + n - 1) % n;
  else if (b === 'right') osk.c = (osk.c + 1) % n;
  else if (b === 'up' || b === 'down') {   // keep roughly the same horizontal position between rows of different length
    const f = (osk.c + .5) / n; osk.r = (osk.r + (b === 'up' ? rows.length - 1 : 1)) % rows.length;
    osk.c = Math.min(rows[osk.r].length - 1, Math.floor(f * rows[osk.r].length));
  } else if (b === 'a') {
    const k = rows[osk.r][osk.c].k;
    if (k === 'ok') return oskFinish(true);
    if (k === 'del') osk.val = osk.val.slice(0, -1);
    else if (k === 'shift') osk.shift = !osk.shift;
    else { oskType(osk.shift ? k.toUpperCase() : k); if (osk.shift && k.length === 1) osk.shift = false; }
  } else if (b === 'x') osk.val = osk.val.slice(0, -1);
  else if (b === 'y') oskType(' ');
  else if (b === 'lb') osk.shift = !osk.shift;
  else if (b === 'menu' || b === 'view') return oskFinish(true);
  else if (b === 'b') return oskFinish(false);
  renderOsk();
}
function oskKeyboard(e) {
  if (e.key === 'Enter') oskFinish(true);
  else if (e.key === 'Escape') oskFinish(false);
  else if (e.key === 'Backspace') { osk.val = osk.val.slice(0, -1); renderOsk(); }
  else if (e.key.startsWith('Arrow')) oskKey(e.key.slice(5).toLowerCase());
  else if (e.key.length === 1 && !e.ctrlKey && !e.altKey) { oskType(e.key); renderOsk(); }
  else return;
  e.preventDefault();
}

// ---------- Now Playing view (replaces the separate Edge kiosk; data from the Now Playing service) ----------
const NP_CLOSE_AFTER = 600;   // back to the home screen after 10 min without playback
const NP_STARTING = 60;   // s: after a scene opened the view, "Paused" reads "Starting music …" until playback starts
let npStartAt = 0;   // when a Spotify scene (Alexa or the Musik tile) asked for the view
let np = null;   // { pic, playing, lastPlay, track:{title,pos,at,dur,playing}, shown, timer }
function npShow() {
  if (np) return;
  opened((tiles.find(t => t.view === 'nowplaying') || {}).id);
  np = { pic: null, playing: false, lastPlay: Date.now(), track: { title: null, pos: 0, at: Date.now(), dur: 0, playing: false }, shown: 0, opened: Date.now() };
  npStay(); $('np').hidden = false; document.body.classList.add('np-on');
  $('np-title').textContent = ''; $('np-artist').textContent = tx('npLoading'); $('np-album').textContent = ''; $('np-state').textContent = '';
  $('np-cover').style.opacity = 0; FX.viz.back(null); FX.viz.ba = 0; $('np-cover').hidden = true;
  // the mini player's cover is already known: show it at once (it is also what the morph lands on)
  const mc = $('mini-cover');
  if (mini.pic && mc.getAttribute('src')) { np.pic = mini.pic; np.picTitle = mini.picTitle; $('np-cover').src = mc.src; FX.viz.back(mc.src);
    $('np-cover').hidden = false; $('np-cover').style.opacity = 1; }
  $('np').classList.remove('lyr'); $('np-lyr-in').innerHTML = '';
  npTick(); np.timer = setInterval(npTick, 1000);   // cheap: Spotify on this PC is read locally (media session)
  $('np-by').hidden = true; $('np-by').dataset.k = ''; jam.n = 0; jamPoll();   // is a Jam running? (also one started on a phone)
  if (vizMode() !== 'off') { FX.viz.setMode(vizMode()); FX.viz.show(true); invoke('audio_watch', { on: true }).catch(() => {}); }
  wpDirty = true;
}
// ---- visualizer looks (2026-11-23): Aus / Fließend (the 2026-11-17 liquid + halo) / Balken / Ringe / Partikel ----
// prefs.viz === false = off (as before); prefs.vizMode = the look. The menu row cycles all five; View (⧉) in the view the four looks.
const VIZ_MODES = ['off', 'flow', 'bars', 'rings', 'particles'];
const vizMode = () => prefs.viz === false ? 'off' : (VIZ_MODES.includes(prefs.vizMode) && prefs.vizMode !== 'off' ? prefs.vizMode : 'flow');
// strengths 0..300 % (prefs.vizBg = background movement, prefs.vizFx = effect strength); 1 = as before 2026-11-28
const VIZ_LV = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const vizLv = k => (VIZ_LV.includes(prefs[k]) ? prefs[k] : 1);
function vizLevels() { FX.viz.setLevels(vizLv('vizBg'), vizLv('vizFx')); }
function vizLevelRow(n, s, k) {
  return { n, s, slider: () => VIZ_LV.indexOf(vizLv(k)) / (VIZ_LV.length - 1), v: () => Math.round(vizLv(k) * 100) + ' %',
    cyc: d => { const i = VIZ_LV.indexOf(vizLv(k)); prefs[k] = VIZ_LV[Math.max(0, Math.min(VIZ_LV.length - 1, i + d))]; vizLevels(); } };
}
function vizSet(m) {
  const was = vizMode();
  if (m === 'off') prefs.viz = false; else { prefs.viz = true; prefs.vizMode = m; FX.viz.setMode(m); }
  savePrefs();
  if (np && (was === 'off') !== (m === 'off')) { FX.viz.show(m !== 'off'); invoke('audio_watch', { on: m !== 'off' }).catch(() => {}); }
}

// ---- Spotify Jam (2026-11-23; inside the launcher 2026-11-26): X in Now Playing starts the TV's Jam and toggles its QR code ----
// Spotify has no API for Jam: Rust "jam" runs tools/jam.ps1, which presses Spotify's own Jam button in the desktop app
// (UI Automation, Spotify's window stays minimized) and returns the invite link; Spotify itself invites phones on the
// same Wi-Fi. While the view is open, jamPoll reads the Jam from Spotify (every 6 s while one runs, else every 30 s):
// who is in it (card + corner list) and who queued the song that plays ("hinzugefügt von …" under the artist).
// The QR card is light (phones need contrast), so it hides itself after 3 min (OLED); the corner list stays, dim and drifting.
const jam = { link: null, busy: false, shown: false, timer: null, on: false, host: '', members: [], now: null, from: '', pics: {},
  poll: null, inflight: false, n: 0 };
const JAM_PPL_MAX = 6;
function jamPanel(state) {
  const el = $('np-jam');
  clearTimeout(jam.timer);
  if (!state) { jam.shown = false; el.hidden = true; $('np').classList.remove('jam'); jamRender(); return; }
  jam.shown = true; el.hidden = false; $('np').classList.add('jam');
  $('nj-t').textContent = tx('jamTitle'); $('nj-near').textContent = tx('jamNear'); $('nj-close').innerHTML = tx('jamClose');
  if (state === 'busy') { $('nj-qr').hidden = true; $('nj-sub').textContent = tx('jamStarting'); el.classList.add('busy'); jamRender(); return; }
  el.classList.remove('busy'); $('nj-sub').textContent = tx('jamSub');
  jamDraw(jam.link); $('nj-qr').hidden = false;
  jam.timer = setTimeout(() => jamPanel(null), 3 * 60 * 1000);
  jamRender();
}
function jamDraw(link) {
  const q = qrcode(0, 'M'); q.addData(link); q.make();
  const n = q.getModuleCount(), quiet = 2, cv = $('nj-qr'), s = Math.floor(cv.width / (n + quiet * 2)), x = cv.getContext('2d');
  const o = Math.floor((cv.width - s * (n + quiet * 2)) / 2) + quiet * s;
  x.fillStyle = '#d9d3c7'; x.fillRect(0, 0, cv.width, cv.height);   // warm light grey, not white (OLED)
  x.fillStyle = '#141210';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) x.fillRect(o + c * s, o + r * s, s, s);
}
function jamErr(r) {
  const E = tx('jamErr');
  if (r && r.error === 'elsewhere') return E.elsewhere(r.device || '?');
  return (r && E[r.error]) || E.other;
}
// people: a picture when Spotify's public profile gave one (known from "added by"), else the first letter
const jamAva = n => jam.pics[n] ? `<img class="nj-a" src="${esc(jam.pics[n])}" alt="">` : `<i class="nj-a">${esc((String(n).trim()[0] || '?').toUpperCase())}</i>`;
const jamRole = r => /^host$/i.test(r) ? tx('jamHost') : r;
function jamPeople(max) {
  const L = jam.members;
  return L.slice(0, max).map(m => `<div class="nj-p">${jamAva(m.name)}<span>${esc(m.name)}</span>${m.role ? `<em>${esc(jamRole(m.role))}</em>` : ''}</div>`).join('')
    + (L.length > max ? `<div class="nj-p more">+${L.length - max}</div>` : '');
}
function jamRender() {
  if (!np) return;
  const head = `<div class="nj-h2"><b></b>${esc(tx('jamOn'))} · ${esc(tx('jamIn', jam.members.length))}</div>`;
  $('nj-ppl').innerHTML = jam.on && jam.members.length ? head + jamPeople(JAM_PPL_MAX) : '';
  const chip = $('np-jamchip');
  chip.hidden = !jam.on || jam.shown;
  if (!chip.hidden) chip.innerHTML = head + jamPeople(JAM_PPL_MAX);
  jamBy();
}
// "hinzugefügt von …": only for the song on screen (the Jam data can be a few seconds behind a track change)
function jamBy() {
  const el = $('np-by'), w = jam.now, u = w && w.user;
  const same = w && np && np.track && np.track.title && String(w.title || '').trim().toLowerCase() === String(np.track.title).trim().toLowerCase();
  // a song someone queued carries a profile link (w.by); a song from the host's own playlist/album has none, so
  // Spotify's "Next from: …" context names where it comes from (2026-12-04: the user wants a name on every song)
  const by = !!(w && w.by && u && u.name), ctx = !by && jam.from;
  const show = !!(jam.on && same && (by || ctx));
  el.hidden = !show;
  if (!show) { el.dataset.k = ''; return; }
  const who = by ? u.name : jam.host;
  const k = (by ? 'u:' + w.by : 'c:' + jam.from + '|' + jam.host) + '|' + w.title + '|' + (jam.pics[who] ? 1 : 0);
  if (el.dataset.k === k) return;
  el.dataset.k = k;
  el.classList.toggle('ctx', !by);
  el.innerHTML = by ? `${jamAva(u.name)}<span>${esc(tx('jamBy'))}<b>${esc(u.name)}</b></span>`
    : `${who ? jamAva(who) : ''}<span>${tx('jamFrom', esc(jam.from), who ? esc(who) : '')}</span>`;
}
function jamApply(r) {
  const was = jam.on;
  jam.on = !!r.active;
  if (!jam.on) {
    jam.members = []; jam.now = null; jam.from = ''; jam.link = null;
    if (was && jam.shown && !jam.busy) { jamPanel(null); toast(tx('jamStopped'), 3000); }
    jamRender(); return;
  }
  jam.host = r.host || '';
  let ms = (r.members || []).filter(m => m && m.name);
  if (!r.full) {
    // the quick read sees only the avatars on Spotify's "In this Jam" button (no roles, maybe not everyone)
    const old = Object.fromEntries(jam.members.map(m => [m.name, m.role]));
    ms = ms.map(m => ({ name: m.name, role: m.role || old[m.name] || '' }));
    if (jam.members.length > ms.length && ms.every(m => m.name in old)) ms = jam.members;
  }
  if (!ms.length && jam.host) ms = [{ name: jam.host, role: 'Host' }];
  jam.members = ms;
  jam.now = r.now || null; jam.from = r.from || '';
  const u = jam.now && jam.now.user;
  if (u && u.name && u.img) jam.pics[u.name] = u.img;
  jamRender();
}
async function jamPoll() {
  clearTimeout(jam.poll);
  if (!np) return;
  if (!jam.busy && !jam.inflight) {
    jam.inflight = true;
    const full = jam.on && (jam.shown || jam.n % 4 === 0);   // full member list (with roles) every 4th read and while the card is open
    let r = null; try { r = await invoke('jam', { a: 'state', m: full }); } catch (e) {}
    jam.inflight = false; jam.n++;
    if (np && r && r.ok && !jam.busy) jamApply(r);
  }
  if (np) jam.poll = setTimeout(jamPoll, jam.on ? 6000 : 30000);
}
async function jamKey() {
  if (jam.shown) { buzz('select'); jamPanel(null); return; }   // X toggles the QR code
  if (jam.busy) return;
  if (jam.on && jam.link) { buzz('select'); jamPanel('qr'); return; }
  jam.busy = true; buzz('select'); jamPanel('busy');
  let r = null; try { r = await invoke('jam', { a: 'start' }); } catch (e) { r = { ok: false, error: 'other', detail: String(e) }; }
  jam.busy = false;
  if (r && r.ok && r.link) {
    jam.link = r.link; jam.on = true; jam.n = 0;
    if (np && jam.shown) jamPanel('qr');
    if (np) { clearTimeout(jam.poll); jam.poll = setTimeout(jamPoll, 1500); }
  } else if (np && jam.shown) { jamPanel(null); toast(jamErr(r), 5000); }
}
async function jamEnd() {
  toast('…', 1500);
  jam.busy = true;
  let r = null; try { r = await invoke('jam', { a: 'end' }); } catch (e) { r = { ok: false, error: 'other' }; }
  jam.busy = false;
  if (r && r.ok) { jam.on = false; jam.members = []; jam.now = null; }
  jam.link = null; jamPanel(null);
  toast(r && r.ok ? tx('jamEnded') : jamErr(r), 4000);
}
function npHide() {
  if (!np) return;
  clearInterval(np.timer); clearTimeout(jam.poll); jamPanel(null); np = null; $('np-jamchip').hidden = true; $('np-by').hidden = true;
  FX.viz.show(false); invoke('audio_watch', { on: false }).catch(() => {});
  $('np').hidden = true; document.body.classList.remove('np-on'); wpDirty = true; update();
}
// B: the view fades out as it stands. A view transition blends two pictures of the whole screen while both sides keep drawing
let npBye = null;
function npLeave() {
  np.closing = true;
  if (RM.matches || !licht()) { vt(() => npHide()); return; }
  const el = $('np'); npHide(); el.hidden = false;
  npBye = el.animate({ opacity: [1, 0] }, { duration: 280, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
  npBye.onfinish = () => { el.hidden = true; npStay(); };
}
const npStay = () => { if (npBye) { npBye.onfinish = null; npBye.cancel(); npBye = null; } };
async function npTick() {
  let d; try { d = await invoke('np_state'); } catch (e) { if (np) $('np-state').textContent = tx('serviceDown'); return; }
  if (!np) return;
  const s = d && d.state;
  if (!d || !d.authed || !s || !s.attributes) { $('np-artist').textContent = ''; $('np-state').textContent = d && !d.authed ? tx('haNotSigned') :
    npStartAt && (Date.now() - npStartAt) / 1000 < NP_STARTING ? tx('npStarting') : tx('nothingLoaded'); return; }
  const a = s.attributes, playing = s.state === 'playing' && a.source === d.device;
  if (playing) np.lastPlay = Date.now();
  if (a.entity_picture && a.entity_picture !== np.pic) {
    // same track, sharper picture (the local session's 300 px cover -> HA's 640 px one): swap without a fade
    const upgrade = np.pic && np.picTitle === (a.media_title || '');
    np.pic = a.entity_picture; np.picTitle = a.media_title || '';
    const key = np.pic;
    invoke('np_cover', { key }).then(url => {
      if (!np || np.pic !== key) return;
      const im = new Image();
      im.onload = () => {
        if (!np || np.pic !== key) return;
        if (!upgrade) albumFrom(url, np.picTitle);
        if (upgrade && !$('np-cover').hidden) { $('np-cover').src = url; FX.viz.back(url); return; }
        $('np-cover').style.opacity = 0; FX.viz.back(null);
        setTimeout(() => { $('np-cover').hidden = false; $('np-cover').src = url; FX.viz.back(url); $('np-cover').style.opacity = 1; }, 400); };
      im.src = url;
    }).catch(() => {});
  }
  $('np-title').textContent = a.media_title || '';
  $('np-artist').textContent = a.media_artist || '';
  $('np-album').textContent = a.media_album_name || '';
  if (playing) npStartAt = 0;
  const starting = !playing && npStartAt && (Date.now() - npStartAt) / 1000 < NP_STARTING;
  $('np-state').textContent = playing ? '' : starting ? tx('npStarting') : !a.media_title ? tx('nothingPlaying') : s.state === 'playing' ? tx('playingOn', a.source) : tx('paused');
  $('np').classList.toggle('starting', !!starting);
  const skew = Math.abs(d.skew || 0) > 2000 ? d.skew : 0, title = a.media_title || '';
  if (title !== np.track.title) { np.shown = 0; if (title) lyricsFor(a.media_artist || '', title, a.media_album_name || '', Number(a.media_duration) || 0); }
  np.track = { title, pos: Number(a.media_position) || 0, at: a.at_ms || (a.media_position_updated_at ? Date.parse(a.media_position_updated_at) - skew : Date.now()),
               dur: Number(a.media_duration) || 0, playing };
  np.playing = playing; $('np').classList.toggle('playing', playing);
  jamBy();   // "hinzugefügt von …" follows the track on screen at once (hidden until the Jam data matches the new song)
  // music playing counts as activity (no dim while a song runs); 10 min without music or input -> home
  if (!playing && (Date.now() - Math.max(np.lastPlay, lastInput)) / 1000 > NP_CLOSE_AFTER) npHide();
  idle();
}
// ---- album colours: the visualizer's palette and (Menu → Akzent folgt Album) the launcher's accent while music plays
const album = { cols: null, title: '', applied: false, lastPlay: 0 };
function albumFrom(url, title) {
  FX.colors(url).then(c => { if (!c) return; album.cols = c; album.title = title; FX.viz.colors(c); albumAccent(); });
}
function albumAccent() {
  const m = status.spotify, playing = !!(m && m.state === 'playing');
  if (playing) album.lastPlay = Date.now();
  const want = prefs.albumAcc !== false && album.cols && (playing || Date.now() - album.lastPlay < 120000);
  if (want) { document.documentElement.style.setProperty('--acc', FX.accentOf(album.cols[0])); album.applied = true; }
  else if (album.applied) { album.applied = false; applyAccent(); }
}
// ---- synced lyrics (Y in Now Playing): current line glows, the past drifts up and blurs
const lyr = { key: '', lines: null, idx: -2 };
async function lyricsFor(artist, title, albumName, dur) {
  const key = artist + '|' + title; if (key === lyr.key) return;
  lyr.key = key; lyr.lines = null; lyr.idx = -2; $('np-lyr-in').innerHTML = ''; lyrLayout();
  let r = null; try { r = await invoke('lyrics', { artist, title, album: albumName, dur }); } catch (e) { r = null; }
  if (lyr.key !== key) return;
  lyr.lines = r && FX.parseLrc(r.synced);
  if (lyr.lines) $('np-lyr-in').innerHTML = lyr.lines.map(l => `<div class="ly">${esc(l.s) || '♪'}</div>`).join('');
  lyrLayout();
}
function lyrLayout(anim) {
  const on = !!(np && lyr.lines && prefs.lyrics !== false);
  if (on === $('np').classList.contains('lyr')) return;
  const go = () => { $('np').classList.toggle('lyr', on); lyr.idx = -2; };
  if (anim) { $('np-cover').style.viewTransitionName = 'npc'; vt(go); setTimeout(() => { $('np-cover').style.viewTransitionName = ''; }, 900); } else go();
}
function npPos() {
  const t = np.track; let p = t.pos + (t.playing ? (Date.now() - t.at) / 1000 : 0);
  return Math.max(0, t.dur ? Math.min(p, t.dur) : p);
}
setInterval(() => {
  if (!np || !lyr.lines || !$('np').classList.contains('lyr')) return;
  const p = npPos() + .25;
  let i = -1; for (let k = 0; k < lyr.lines.length && lyr.lines[k].t <= p; k++) i = k;
  if (i === lyr.idx) return;
  lyr.idx = i;
  const box = $('np-lyr-in'), els = box.children;
  for (let k = 0; k < els.length; k++) els[k].className = 'ly' + (k === i ? ' cur' : k < i ? ' past' : k === i + 1 ? ' next' : '');
  const cur = els[Math.max(0, i)];
  if (cur) box.style.transform = `translateY(${(box.parentElement.clientHeight * .42 - cur.offsetTop - cur.offsetHeight / 2).toFixed(1)}px)`;
}, 100);
listen('audio', e => FX.viz.audio(e.payload));
const fmt = s => { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
setInterval(() => {
  if (!np) return;
  const t = np.track;
  $('np-prog').style.visibility = t.dur ? 'visible' : 'hidden';
  if (!t.dur) return;
  let p = t.pos + (t.playing ? (Date.now() - t.at) / 1000 : 0);
  p = Math.max(0, Math.min(p, t.dur));
  if (p < np.shown && np.shown - p < 1.5) p = np.shown;   // no twitching on small corrections
  np.shown = p;
  $('np-fill').style.width = (100 * p / t.dur) + '%';
  $('np-pos').textContent = fmt(p); $('np-dur').textContent = '-' + fmt(t.dur - p);
}, 250);
// OLED (2026-12-04): the Jam corner list must not sit in one place for the whole evening. Every 4 minutes it fades
// out and comes back in another free spot (style.css #np-jamchip[data-spot]: the four corners; with lyrics the top
// or bottom of the song's side), on top of its slow drift.
const JAM_HOP = 4 * 60 * 1000;
let jamSpot = 0;
setInterval(() => {
  const el = $('np-jamchip');
  if (!np || el.hidden) return;
  el.classList.add('hop');
  setTimeout(() => { jamSpot = (jamSpot + 1 + Math.floor(Math.random() * 3)) % 4; el.dataset.spot = jamSpot; el.classList.remove('hop'); }, 1600);
}, JAM_HOP);
// OLED: cover and text swap sides every 15 minutes (soft fade)
setInterval(() => {
  if (!np) return;
  $('np').classList.add('fading');
  setTimeout(() => { $('np').classList.toggle('swap'); $('np').classList.remove('fading'); }, 2200);
}, 15 * 60 * 1000);
const NP_LABEL = { playpause: '⏯', next: '⏭', prev: '⏮', volup: 'louder', voldown: 'quieter' };
let npBusy = false;
async function npCmd(a) {
  if (npBusy && a !== 'volup' && a !== 'voldown') return;
  toast(NP_LABEL[a].length > 2 ? tx(NP_LABEL[a]) : NP_LABEL[a], 1200);
  if (a === 'playpause' && np) np.track.playing = !np.track.playing;
  npBusy = true;
  try { await invoke('np_cmd', { a }); } catch (e) { toast('Spotify: ' + e, 3500); }
  npBusy = false; npTick();
}
function npKey(b) {
  if (np.closing) return;   // the view is on its way out: a quick press after B must not skip a song
  const a = { a: 'playpause', left: 'prev', lb: 'prev', right: 'next', rb: 'next', up: 'volup', down: 'voldown' }[b];
  if (a) npCmd(a);
  else if (b === 'y') { prefs.lyrics = prefs.lyrics === false; savePrefs(); lyrLayout(true);
    toast(!lyr.lines && prefs.lyrics ? tx('noLyrics') : tx(prefs.lyrics ? 'lyrOn' : 'lyrOff'), 1800); }
  else if (b === 'x') jamKey();
  else if (b === 'b') { if (jam.shown) jamPanel(null); else npLeave(); }
  else if (b === 'view') {   // next look (skips "off"; the menu row can switch it off)
    const L = VIZ_MODES.slice(1), i = L.indexOf(vizMode()); vizSet(L[(i + 1) % L.length]); toast(tx('vizModes')[vizMode()], 1200); }
  else if (b === 'menu') {   // opens on the visualizer rows (look + the two sliders), the view stays behind
    openMenu(); const i = ROWS.findIndex(r => r.n === 'vizRow'); if (i >= 0) { menu = i; sheet(); } }
}

// ---------- mini player on the home screen (Spotify on this PC, full view not open) ----------
// Shown while playing, or dimmed for 2 min after a pause. Hidden under the Now Playing view, menu, editor, keyboard,
// "Kacheln anordnen" and the launch overlay. np_state is polled only while it is shown. Y opens the full view.
const MINI_PAUSE_KEEP = 120;   // seconds a paused song stays (dimmed)
const mini = { shown: false, lastPlay: 0, frontAt: 0, stopAt: 0, pic: null, timer: null, track: { title: null, pos: 0, at: 0, dur: 0, playing: false } };
function miniWanted() {
  const m = status.service && status.spotify, here = m && m.source === SETUP.device;
  if (here && m.state === 'playing') mini.lastPlay = Date.now();
  // "Musik beenden" in the overlay: gone until music plays again (the status may still say playing for a few s)
  if (mini.stopAt) { if (here && m.state === 'playing' && Date.now() - mini.stopAt > 6000) mini.stopAt = 0; else return false; }
  const recent = here && m.state === 'paused' && mini.lastPlay && (Date.now() - mini.lastPlay) / 1000 < MINI_PAUSE_KEEP;
  return !!(here && (m.state === 'playing' || recent)) && !np && menu < 0 && !ed && !osk && !arrange && !launching;
}
function miniUpdate() {
  const want = miniWanted(), el = $('mini');
  if (want && !mini.shown) {
    mini.shown = true; el.hidden = false; el.classList.add('out'); document.body.classList.add('mini-on');
    const m = status.spotify; $('mini-title').textContent = m.title || ''; $('mini-artist').textContent = m.artist || '';
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('out')));
    miniTick(); mini.timer = setInterval(miniTick, 2000);
  } else if (!want && mini.shown) {
    mini.shown = false; clearInterval(mini.timer); el.hidden = true; document.body.classList.remove('mini-on');
  }
  if (mini.shown) el.classList.toggle('paused', !(status.spotify && status.spotify.state === 'playing'));
  // card on screen, paused, launcher in front (the "playing" status arrives up to one 4 s cycle before the request)
  if (mini.shown && focused && !(status.spotify && status.spotify.state === 'playing')) mini.frontAt = Date.now();
}
// A "now playing" request (playback started) right after the paused card was on screen = a resume after a short
// pause: stay on the home screen with the card instead of jumping to the full view. Y still opens it.
const miniKeepsHome = () => mini.shown && Date.now() - mini.frontAt < 12000;
// Y while the mini player shows: its cover grows into the full Now Playing view. Y belongs to the mini player on the
// whole home screen (also on the Anime tile and inside the shelf); the library is then reached via the shelf column.
function miniOpen() {
  const mc = $('mini-cover'); mc.style.viewTransitionName = 'npc';
  vt(() => { mc.style.viewTransitionName = ''; mini.shown = false; clearInterval(mini.timer); $('mini').hidden = true;
    document.body.classList.remove('mini-on'); npShow(); $('np-cover').style.viewTransitionName = 'npc'; });
  setTimeout(() => { $('np-cover').style.viewTransitionName = ''; }, 900);
}
async function miniTick() {
  let d; try { d = await invoke('np_state'); } catch (e) { return; }
  if (!mini.shown) return;
  const s = d && d.state, a = s && s.attributes;
  if (!a) return;
  const playing = s.state === 'playing' && a.source === d.device;
  if (playing) mini.lastPlay = Date.now();
  $('mini').classList.toggle('paused', !playing);
  $('mini-title').textContent = a.media_title || ''; $('mini-artist').textContent = a.media_artist || '';
  if (a.entity_picture && a.entity_picture !== mini.pic) {
    const upgrade = mini.pic && mini.picTitle === (a.media_title || '');
    mini.pic = a.entity_picture; mini.picTitle = a.media_title || ''; if (!upgrade) $('mini-cover').style.opacity = 0;
    invoke('np_cover', { key: mini.pic }).then(url => {
      if (mini.pic !== a.entity_picture) return;
      const im = new Image();
      im.onload = () => { $('mini-cover').src = url; $('mini-cover').style.opacity = 1; if (!upgrade) albumFrom(url, mini.picTitle); };
      im.src = url;
    }).catch(() => {});
  }
  const skew = Math.abs(d.skew || 0) > 2000 ? d.skew : 0;
  mini.track = { title: a.media_title || '', pos: Number(a.media_position) || 0, dur: Number(a.media_duration) || 0, playing,
                 at: a.at_ms || (a.media_position_updated_at ? Date.parse(a.media_position_updated_at) - skew : Date.now()) };
}
setInterval(() => {
  if (!mini.shown) return;
  const t = mini.track;
  $('mini-bar').style.visibility = t.dur ? 'visible' : 'hidden';
  if (!t.dur) return;
  const p = Math.max(0, Math.min(t.pos + (t.playing ? (Date.now() - t.at) / 1000 : 0), t.dur));
  $('mini-fill').style.width = (100 * p / t.dur) + '%';
}, 1000);
setInterval(miniUpdate, 1000);   // cheap: follows menu/editor/view changes and the 4 s status event

// ---------- Anime shelf (home screen, while the Anime tile is focused) ----------
// Up to 3 cards "ready to continue": episode still, small cover, show, episode; "Neu" for files < 48 h, "+n" for more
// unwatched episodes of that show. Behind the hero the banner of the first show fades in over the sky.
// Data: anime_feed every 60 s and whenever the launcher comes back to the front (e.g. after watching).
// Seanime down or nothing ready -> no shelf, the tile shows its normal texts. A still opens Seanime as before.
async function animeFetch() {
  if (!tiles.some(t => t.id === 'anime')) return;
  let items = [];
  let airing = [], later = [];
  let notes = [], library = null, coming = [];
  try { const f = (await invoke('anime_feed')) || {}; items = f.items || []; airing = f.airing || []; later = f.later || []; notes = f.notes || []; library = f.library || null; coming = f.coming || []; }
  catch (e) { items = []; }
  anime.coming = coming;   // aired, not on disk yet (loading / no release yet): hub Weiterschauen, 2026-12-06
  anime.items = items; anime.airing = airing; anime.later = later; anime.notes = notes; anime.library = library;
  update();
  if (lib) libRender();
}
function shelfWanted() {
  const t = tiles[focus];
  const any = animeHome().length || anime.notes.length || (anime.library && anime.library.files);
  return !licht() && !!(t && t.id === 'anime' && any) && !np && !lib && menu < 0 && !ed && !osk && !arrange && !launching && !ov
    && !(prefs.layout === 'grid' && mini.shown);   // grid: the mini player sits in the same corner
}
// list layout: the mini player moves below the cards (style.css body.mini-on), so the shelf keeps all 3 cards
function shelfCards() { return 3; }
function shelfRender() {
  const list = animeHome().slice(0, shelfCards());
  if (anime.sel >= list.length) anime.sel = list.length - 1;
  $('as-row').innerHTML = list.map((it, k) => {
    const ep = it.ep != null ? tx('asEp', it.ep) : '', et = it.epTitle && !/^episode \d+$/i.test(it.epTitle) ? ' · ' + it.epTitle : '';
    const more = (it.unwatched || 0) > 1 ? `<b class="ac-more">${esc(tx('asMore', it.unwatched - 1))}</b>` : '';
    return `<div class="ac${k === anime.sel ? ' sel' : ''}" data-k="${k}" style="--i:${k};--c:${esc(it.color || '#8d8a84')}">
      <div class="ac-img">${it.still ? `<img class="ac-still" src="${esc(it.still)}" alt="">` : ''}
        ${it.cover ? `<img class="ac-cover" src="${esc(it.cover)}" alt="">` : ''}
        ${animeNew(it) ? `<b class="ac-new">${esc(tx('asNew'))}</b>` : ''}${more}</div>
      <div class="ac-t">${esc(it.title)}</div><div class="ac-e">${esc(ep + et)}</div></div>`;
  }).join('') + shelfExtra(list.length);
  $('as-kick').textContent = tx(list.length ? 'asKick' : 'libKick');
  // images fade in once loaded; a broken image is dropped (the card keeps its tinted background)
  shelfHint();
  // airing this week: small chips (cover, show, episode, day + time)
  const air = anime.airing.slice(0, shelfCards() === 2 ? 2 : 3);
  $('as-air').hidden = !air.length;
  $('as-air').innerHTML = air.length ? `<div class="aa-k">${esc(tx('airKick'))}</div>` + air.map(a =>
    `<div class="aa" style="--c:${esc(a.color || '#8d8a84')}">${a.cover ? `<img src="${esc(a.cover)}" alt="">` : '<i></i>'}<div><b>${esc(a.title)}</b>` +
    `<span>${esc(tx('airEp', a.ep))} · ${esc(airWhen(a.at))}</span></div></div>`).join('') : '';
  $('ashelf').querySelectorAll('img').forEach(im => {
    im.onload = () => im.classList.add('ld'); im.onerror = () => im.remove();
    if (im.complete && im.naturalWidth) im.classList.add('ld');
  });
}
// ---- picking a card (2026-11-17): X (or ↑ in the dock/grid layouts) enters the shelf, ←→ choose, A plays that
// episode straight away (Seanime opens on the show's page behind MPV, so the next episode is one press away), B back
const shelfUp = () => prefs.layout === 'dock' || (prefs.layout === 'grid' && focus < GRID_COLS);
const shelfN = () => Math.min(animeHome().length, shelfCards());   // cards; then k = n: Bibliothek, n + 1: Mitteilungen
function shelfHint() { $('as-hint').innerHTML = anime.sel >= 0 ? tx(anime.sel >= shelfN() ? 'asNavOpen' : 'asNav') : tx('asPickLib', shelfUp(), !mini.shown); }
// 2026-11-20: library + notifications next to the cards (library.js opens the full view)
function shelfExtra(n) {
  const L = anime.library || { shows: 0, files: 0 }, nn = anime.notes.length, sel = k => k === anime.sel ? ' sel' : '';
  return `<div class="acx" style="--i:${n}"><div class="ax${sel(n)}" data-k="${n}">${IC_LIB}<div><b>${esc(tx('libTab'))}</b>` +
    `<span>${esc(tx('libShort', L.shows))}</span></div></div>` +
    `<div class="ax${nn ? ' hot' : ''}${sel(n + 1)}" data-k="${n + 1}">${IC_BELL}<div><b>${esc(tx('notesTab'))}</b><span>${esc(tx('notesCount', nn))}</span></div>` +
    `${nn ? `<em>${nn > 9 ? '9+' : nn}</em>` : ''}</div></div>`;
}
function shelfSel(k) {
  anime.sel = k;
  document.body.classList.toggle('shelf-nav', k >= 0);
  $('as-row').querySelectorAll('[data-k]').forEach(e => e.classList.toggle('sel', +e.dataset.k === k));
  shelfHint();
}
function shelfKey(b) {
  const n = shelfN(), L = n, N = n + 1, s = anime.sel;
  if (b === 'left' || b === 'lb') { const k = s === N ? n - 1 : s - 1; if (k < 0) { buzz('edge'); return; } buzz('tick'); shelfSel(k); }
  else if (b === 'right' || b === 'rb') { if (s >= L) { buzz('edge'); return; } buzz('tick'); shelfSel(s + 1); }
  else if (b === 'down' && s === L) { buzz('tick'); shelfSel(N); }
  else if (b === 'up' && s === N) { buzz('tick'); shelfSel(L); }
  else if (b === 'a') { if (s === L) libOpen('lib'); else if (s === N) libOpen('notes'); else animePlay(animeHome()[s]); }
  else if (b === 'y') { if (mini.shown) { shelfSel(-1); miniOpen(); } else libOpen('lib'); }
  else if (b === 'b' || b === 'x' || (b === 'down' && prefs.layout !== 'list')) shelfSel(-1);
  else if (b === 'menu' || b === 'view') { shelfSel(-1); openMenu(); }
}
// hub = true: MPV through Seanime's server without the Seanime window; the hub (if open) stays behind it
async function animePlay(it, hub) {
  if (!it || !it.path || busyId) return;
  const t = tiles.find(x => x.id === 'anime');
  buzz('launch');
  const card = document.querySelector('#as-row .ac.sel .ac-img');
  if (card) card.style.viewTransitionName = 'lhero';
  (licht() ? f => { f(); LI.grow(); } : vt)(() => {
    if (card) card.style.viewTransitionName = '';
    busyId = 'anime'; shelfSel(-1); update();
    launching = t || { id: 'anime' };
    const pic = it.still || it.banner || it.cover;
    $('launch').innerHTML = (pic ? `<div class="l-hero"><img src="${esc(pic)}" alt=""></div>` : '') +
      `<div class="l-box l-over"><div class="l-t">${esc(tx('asStart', it.title, it.ep))}</div>` +
      `<div class="l-s">${esc(tx('asStarting'))}</div><div class="l-bar"></div></div>`;
    const h = document.querySelector('#launch .l-hero'); if (h) h.style.viewTransitionName = 'lhero';
    $('launch').hidden = false; clearTimeout(launchTimer); launchTimer = setTimeout(hideLaunch, 15000);
  });
  try { await invoke('anime_play', { path: it.path, mediaId: it.id, hub: true }); }
  catch (e) { hideLaunch(); toast(rmsg(e), 4500); }
  setTimeout(() => { busyId = null; update(); }, 2500);
}
function airWhen(at) {
  const d = new Date(at * 1000), now = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(now)) / 86400000), hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  if (diff > 6) return d.getDate() + (isEn() ? ' ' : '. ') + tx('months')[d.getMonth()] + ' ' + hm;   // a weekday alone would mean this week
  return (diff === 0 ? tx('airToday') : diff === 1 ? tx('airTomorrow') : tx('airDays')[d.getDay()]) + ' ' + hm;
}
function shelfBackdrop(on) {
  // first ready show that has a wide banner; otherwise the first cover, blurred
  const it = animeHome().slice(0, 3).find(x => x.banner) || animeHome()[0], src = on && it ? (it.banner || it.cover || '') : '';
  const box = $('abd'), img = $('abd-img');
  if (!src) { box.classList.remove('on'); return; }
  if (src !== anime.bd) {
    anime.bd = src; box.classList.remove('on');
    const im = new Image();
    im.onload = () => { if (anime.bd !== src) return; img.src = src; box.classList.toggle('poster', !it.banner); if (anime.shown) box.classList.add('on'); };
    im.src = src;
  } else if (img.getAttribute('src') === src) box.classList.add('on');
}
function shelfUpdate() {
  const want = shelfWanted(), el = $('ashelf');
  const key = prefs.layout + '|' + prefs.lang + '|' + shelfCards() + '|' + JSON.stringify(animeHome().slice(0, 3)) + JSON.stringify(anime.airing.slice(0, 4)) + JSON.stringify(anime.later) + JSON.stringify(anime.library) + anime.notes.length + '|' + mini.shown;
  if (want && (!anime.shown || key !== anime.key)) {
    const fresh = !anime.shown;
    anime.shown = true; anime.key = key; shelfRender(); el.hidden = false;
    document.body.classList.add('ashelf-on');
    if (fresh && !RM.matches) { el.classList.remove('rise'); void el.offsetWidth; el.classList.add('rise'); }
  } else if (!want && anime.shown) {
    anime.shown = false; el.hidden = true; document.body.classList.remove('ashelf-on');
  }
  if (!anime.shown && anime.sel >= 0) shelfSel(-1);
  shelfBackdrop(anime.shown);
  shelfFit();
}
// 2026-11-23: nothing on the home screen may sit under the mini player. "Diese Woche" chips that would reach it are
// left out (from the last one), recomputed every second, so drift, a longer title or another font never overlap.
function shelfFit() {
  const air = $('as-air'), chips = [...air.querySelectorAll('.aa')];
  chips.forEach(c => { c.style.display = ''; }); air.style.visibility = '';
  if (!anime.shown || !mini.shown || air.hidden) return;
  const m = $('mini').getBoundingClientRect(), pad = innerWidth * 0.015;
  const hit = e => { const r = e.getBoundingClientRect();
    return r.width > 0 && r.left < m.right + pad && m.left < r.right + pad && r.top < m.bottom + pad && m.top < r.bottom + pad; };
  for (let i = chips.length - 1; i >= 0 && hit(chips[i]); i--) chips[i].style.display = 'none';
  if (!chips.some(c => c.style.display !== 'none')) air.style.visibility = 'hidden';
}
setInterval(shelfUpdate, 1000);   // follows menu/overlay/mini-player changes like miniUpdate
setInterval(animeFetch, 60000);

// ---------- overlay = the Couch OS quick menu (Xbox button) ----------
// Over a running app / game stream (opened by Rust): Rust takes a snapshot of the screen just before the launcher comes
// to the front; it is shown sharp first, then blurs and darkens while the panel slides in. Resume reverses that, so the
// switch back looks seamless.
// Since 2026-12-04 the Xbox button opens it everywhere: also over the launcher itself (home screen, anime
// hub, library, Now Playing; `local`: the live UI blurs behind the panel) and from a TV app (`tvapp`: Rust switched
// back to HDMI 4, the first rows reopen the app). Rows: back, volume (TV/soundbar; ←→ on every row except music and
// apps, A = mute), Spotify on this PC (A play/pause, ←→ tracks) + "Musik beenden" (pause + mini player away),
// switch to another tile, Couch home, quit, turn off.
let ov = null;   // { t, stream, local, tvapp, run, sel, at, app, vol: {level, muted, err}, vq, vm, vbusy, m }
const ovMusic = () => { const m = status.service && status.spotify; return m && m.source === SETUP.device && !mini.stopAt ? m : null; };
function ovName() { return ov.t ? tl(ov.t, 'name') : ov.stream ? tx('ovStream') : tx('ovApp'); }
function ovItems() {
  const game = ov.stream || (ov.t && ov.t.id === 'gaming'), L = [];
  if (ov.local) {
    L.push({ k: 'close', n: tx('ovClose') });
    if (ov.tvapp && ov.t) L.push({ k: 'tvapp', n: tx('ovBackTo', ovName()), s: tx('ovTvAppSub') });
    else if (ov.run) L.push({ k: 'resume', n: game ? tx('ovResume') : tx('ovBackTo', ovName()) });
  } else L.push({ k: 'resume', n: game ? tx('ovResume') : tx('ovResumeApp') });
  L.push({ k: 'vol' });
  if (ovMusic()) L.push({ k: 'music' }, { k: 'mstop', n: tx('ovMusicStop'), ic: 'stop' });
  if (tiles.length > 1) L.push({ k: 'apps' });
  L.push({ k: 'pads', n: padsTitle(), s: padsBats() || tx('padsAdd'), ic: 'gaming' });   // opens ui/pads.js
  if (!ov.local) L.push({ k: 'home', n: tx('ovHome'), s: tx('ovHomeSub'), ic: 'home' });
  else if (lib || np) L.push({ k: 'home', n: tx('ovHome'), ic: 'home' });
  if (ov.run && !ov.tvapp) L.push({ k: 'quit', n: ov.stream ? tx('ovQuitStream') : tx('ovQuit', ovName()), s: ov.stream ? tx('ovQuitSub') : '' });
  if (licht() && ov.local) L.push({ k: 'settings', n: tx('liSet'), ic: 'gear' });
  if (ov.local && status.update) L.push({ k: 'update', n: tx('updRow'), s: tx('updSub'), ic: 'load' });
  L.push({ k: 'off', n: tx('off'), s: tx('offSub'), power: true });
  return L;
}
function ovRow(r, i) {
  const on = i === ov.sel ? ' on' : '';
  if (r.k === 'vol') {
    const v = ov.vol, lv = v && v.level >= 0 ? v.level : null;
    const val = !v ? '…' : v.err ? '–' : v.muted ? tx('ovMuted') : lv === null ? '–' : String(lv);
    const sub = v && v.err ? v.err : tx(SETUP.ha ? 'ovVolSub' : 'ovVolPc');
    return `<div class="sh-row ico ov-vol${on}${v && v.muted ? ' muted' : ''}" style="--i:${i}"><span>${svg(v && v.muted ? 'mute' : 'vol')}${esc(tx('ovVol'))}` +
      `<small>${esc(sub)}</small></span><b class="ov-meter"><i style="width:${lv === null || (v && v.muted) ? 0 : lv}%"></i></b><b class="ov-num">${esc(val)}</b></div>`;
  }
  if (r.k === 'music') {
    const m = ov.m || {}, s = status.spotify || {}, playing = ov.m ? m.playing : s.state === 'playing';
    return `<div class="sh-row ov-music${on}${playing ? '' : ' paused'}" style="--i:${i}"><img class="ov-cover" alt=""${m.src ? ` src="${m.src}"` : ''}>` +
      `<span>${esc(m.title || s.title || '')}<small>${esc(m.artist || s.artist || '')}</small></span><b class="ov-pp">${playing ? '❚❚' : '▶'}</b></div>`;
  }
  if (r.k === 'apps') {
    const t = tiles[ov.app] || tiles[0];
    return `<div class="sh-row ov-apps${on}" style="--i:${i}"><span>${esc(tx('ovSwitch'))}<small>${esc(t ? tl(t, 'name') : '')}${t && status.active === t.id ? ' · ' + esc(tx('running')) : ''}</small></span>` +
      `<div class="ov-strip">${tiles.map((x, j) => `<b class="${j === ov.app ? 'on' : ''}">${icon(x)}</b>`).join('')}</div></div>`;
  }
  return `<div class="sh-row${on}${r.power ? ' power' : r.ic ? ' ico' : ''}" style="--i:${i}"><span>` +
    `${r.power ? svg('power') : r.ic ? svg(r.ic) : ''}${esc(r.n)}${r.s ? `<small>${esc(r.s)}</small>` : ''}</span></div>`;
}
function renderOv() {
  if (!ov) return;
  const t = ov.t, items = ovItems();
  ov.sel = Math.min(ov.sel, items.length - 1);
  $('ov-icon').innerHTML = t ? icon(t) : ov.stream ? svg('gaming') : svg('home');
  $('ov-kick').textContent = ov.stream ? tx('ovStreaming') : ov.tvapp ? tx('ovTvApp') : ov.local ? (ov.run ? tx('ovBackground') : 'Couch OS') : tx('ovRunning');
  $('ov-name').textContent = ov.local && !ov.run && !ov.tvapp ? tx('ovMenu') : ovName();
  $('ov-list').classList.toggle('many', items.length > 8);   // game + music + controllers: the explanations only on the lit row
  $('ov-list').innerHTML = items.map(ovRow).join('');
  const k = items[ov.sel].k, game = ov.stream || (t && t.id === 'gaming');
  const lr = k === 'music' ? tx('ovLrMusic') : k === 'apps' ? tx('ovLrApps') : tx('ovLrVol');
  const back = ov.local ? tx('ovBClose') : game ? tx('ovBGame') : tx('ovBApp');
  $('ov-foot').innerHTML = `<i>A</i>${tx('ovA')} · ←→ ${lr} · <i>B</i>${back}`;
  const d = new Date();
  $('ov-clock').innerHTML = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}<small>${esc(tx('date', d, tx('days'), tx('months')))}</small>`;
}
function ovOpen(p) {
  const local = !!p.local;
  menu = -1; sheet(); hideLaunch(); ask = null; askRender();
  if (!local) { if (osk) { osk = null; renderOsk(); } if (ed) { ed = null; sheet(); } if (np) npHide(); }
  lastInput = Date.now(); idle();
  const all = allTiles.length ? allTiles : tiles, gaming = all.find(x => x.id === 'gaming');
  let t = all.find(x => x.id === p.id) || (p.stream ? gaming : null), stream = !!p.stream;
  // over the launcher itself: an app or stream may still run in the background (left via "Couch-Startseite")
  if (local && !p.tvapp) { stream = !!status.stream; t = (status.active && all.find(x => x.id === status.active)) || (stream ? gaming : null); }
  const run = local ? !!(p.tvapp || status.active || status.stream) : true;
  const ti = t ? tiles.findIndex(x => x.id === t.id) : -1;
  ov = { t, stream, local, tvapp: !!p.tvapp, run, sel: 0, at: Date.now(), app: ti >= 0 ? ti : Math.max(0, Math.min(focus, tiles.length - 1)), vol: null, vq: 0 };
  const el = $('ov'), bg = $('ov-bg');
  el.classList.remove('in', 'gone', 'noshot', 'local'); $('ov-list').classList.remove('still'); bg.removeAttribute('src');
  el.classList.toggle('local', local);
  el.hidden = false; document.body.classList.add('ov-on'); document.body.classList.remove('away');
  renderOv(); ovVolLoad(); ovMusicLoad();
  // rows animate in once; later redraws (volume, music) must not replay that
  setTimeout(() => { if (ov) $('ov-list').classList.add('still'); }, 1100);
  // over the launcher: snapshot it (already in front), shown sharp under the hidden panel, then blur + panel come in
  if (local) {
    // hidden until the snapshot is taken, or it would photograph itself
    buzz('select'); el.hidden = true;
    if (p.off) { ov.sel = ovItems().length - 1; renderOv(); }   // the menu button opens on "Turn off"
    if (licht()) { el.hidden = false; void el.offsetWidth; el.classList.add('in'); return; }   // the live picture stays visible behind it
    const mine = ov, go = shot => {
      if (ov !== mine) return;
      el.classList.toggle('noshot', !shot); el.hidden = false;
      requestAnimationFrame(() => requestAnimationFrame(() => { if (ov === mine) el.classList.add('in'); }));
    };
    invoke('overlay_snap').then(src => {
      if (ov !== mine) return;
      if (!src) return go(false);
      bg.src = src; (bg.decode ? bg.decode() : Promise.resolve()).then(() => go(true), () => go(false));
    }).catch(() => go(false));
    return;
  }
  // build everything while the launcher is still behind the app; only then ask Rust to bring it to the front,
  // so the first visible frame is the sharp snapshot (not the home screen); then blur + panel animate in
  const go = () => requestAnimationFrame(() => requestAnimationFrame(() => {
    invoke('overlay_ready').catch(() => {});
    setTimeout(() => { if (ov) el.classList.add('in'); }, 90);
  }));
  invoke('overlay_shot').then(src => {
    if (!ov) return;
    if (src) { bg.src = src; (bg.decode ? bg.decode() : Promise.resolve()).then(go, go); } else { el.classList.add('noshot'); go(); }
  }).catch(() => { el.classList.add('noshot'); go(); });
}
function ovHide() { ov = null; $('ov').hidden = true; $('ov').classList.remove('in', 'gone', 'local'); document.body.classList.remove('ov-on'); }
// back to the game: blur clears (frame matches the game again), then the game window comes to the front
function ovResume() {
  if (!ov || ov.leaving) return;   // once: a burst of B/Esc must not queue one resume per key (2026-11-21)
  ov.leaving = true;
  $('ov').classList.remove('in');
  setTimeout(async () => {
    try { await invoke('overlay_resume'); setTimeout(ovHide, 400); }
    catch (e) { toast(rmsg(e), 3500); ovToHome(); }
  }, ov.local ? 120 : 480);
}
// close the quick menu over the launcher: whatever was on screen (home, hub, Now Playing) stays
function ovClose() {
  if (!ov || ov.leaving) return;
  ov.leaving = true;
  const el = $('ov'); el.classList.remove('in'); el.classList.add('gone');
  setTimeout(ovHide, licht() ? 200 : 520);
}
// to the Couch home screen (the app keeps running; its tile says so)
function ovToHome() {
  if (!ov) return;
  const local = ov.local;
  const el = $('ov'); el.classList.remove('in'); el.classList.add('gone');
  if (local) { libHide(); if (np) npHide(); }
  playReturn();
  setTimeout(ovHide, 520);
}
// open a tile from the overlay (app switch, or back into a TV app): exactly like A on that tile on the home screen
function ovLaunch(i) {
  const t = tiles[i];
  if (!t) return;
  ovHide(); libHide(); if (np) npHide();
  focus = i; update(); open();
}
async function ovAct() {
  const r = ovItems()[ov.sel], k = r.k;
  if (k === 'resume') return ovResume();
  if (k === 'close') return ovClose();
  if (k === 'home') return ovToHome();
  if (k === 'tvapp') return ovLaunch(tiles.findIndex(x => ov.t && x.id === ov.t.id));
  if (k === 'settings') { ovHide(); openMenu(); return; }
  if (k === 'update') { ovHide(); libHide(); if (np) npHide(); return updateNow(); }
  if (k === 'apps') return ovLaunch(ov.app);
  if (k === 'pads') return PD.open();
  if (k === 'vol') return ovVol(0, !(ov.vol && ov.vol.muted));
  if (k === 'music') return ovMusicCmd('playpause');
  if (k === 'mstop') return ovMusicStop();
  if (k === 'quit') { try { toast(rmsg(await invoke('overlay_quit')), 3000); } catch (e) { toast(rmsg(e), 3500); } return ovToHome(); }
  if (k === 'off') { try { const m = await invoke('action', { name: 'feierabend' }); if (m) toast(rmsg(m)); } catch (e) { toast(rmsg(e), 4500); } return ovToHome(); }
}
function ovKey(b) {
  const items = ovItems(), n = items.length, r = items[Math.min(ov.sel, n - 1)];
  if (b === 'up') { ov.sel = (ov.sel + n - 1) % n; buzz('tick'); }
  else if (b === 'down') { ov.sel = (ov.sel + 1) % n; buzz('tick'); }
  else if (b === 'left' || b === 'right' || b === 'lb' || b === 'rb') {
    const d = b === 'left' || b === 'lb' ? -1 : 1;
    if (r.k === 'music') return ovMusicCmd(d < 0 ? 'prev' : 'next');
    if (r.k === 'apps') { ov.app = (ov.app + d + tiles.length) % tiles.length; buzz('tick'); }
    else return ovVol(d);   // ←→ = volume on every other row: Xbox, ←←, B
  }
  else if (b === 'a') return ovAct();
  else if (b === 'b' || b === 'guide') {
    // the key that opened the overlay (Esc / Xbox button still held) must not close it right away (2026-11-21:
    // holding Esc in Seanime opened the overlay and key repeats closed it again within a second)
    if (Date.now() - ov.at < 700) return;
    return ov.local ? ovClose() : ovResume();
  }
  renderOv();
}
// ---- volume: TV/soundbar through Home Assistant (Rust ov_volume). Shown at once, sent in order; presses that come
// while a call runs are added up and go out with the next one.
function ovVolLoad() {
  invoke('ov_volume', { d: 0, mute: null })
    .then(v => { if (ov && !ov.vbusy && !ov.vq) { ov.vol = v; renderOv(); } })
    .catch(e => { if (ov) { ov.vol = { level: -1, muted: false, err: rmsg(e) }; renderOv(); } });
}
function ovVol(d, mute) {
  const v = ov.vol || (ov.vol = { level: -1, muted: false });
  v.err = null;
  if (d && v.level >= 0) v.level = Math.max(0, Math.min(100, v.level + d));
  if (mute !== undefined) { v.muted = mute; ov.vm = mute; }
  ov.vq += d; buzz('tick');
  renderOv(); ovVolSend();
}
async function ovVolSend() {
  if (!ov || ov.vbusy || (!ov.vq && ov.vm === undefined)) return;
  const d = ov.vq, m = ov.vm, mine = ov;
  ov.vq = 0; ov.vm = undefined; ov.vbusy = true;
  try { const v = await invoke('ov_volume', { d, mute: m === undefined ? null : m }); if (ov === mine && !ov.vq && ov.vm === undefined) ov.vol = v; }
  catch (e) { if (ov === mine) ov.vol = { ...(ov.vol || { level: -1 }), err: rmsg(e) }; }
  if (ov !== mine) return;
  ov.vbusy = false; renderOv(); ovVolSend();
}
// ---- music: Spotify on this PC (same commands as Now Playing / the mini player)
async function ovMusicLoad() {
  if (!ovMusic()) return;
  let d; try { d = await invoke('np_state'); } catch (e) { return; }
  const s = d && d.state, a = s && s.attributes;
  if (!ov || !a) return;
  const m = ov.m = { ...(ov.m || {}), title: a.media_title || '', artist: a.media_artist || '', playing: s.state === 'playing' && a.source === d.device };
  renderOv();
  if (a.entity_picture && a.entity_picture !== m.pic) {
    m.pic = a.entity_picture;
    invoke('np_cover', { key: m.pic }).then(url => { if (ov && ov.m === m) { m.src = url; renderOv(); } }).catch(() => {});
  }
}
async function ovMusicCmd(a) {
  buzz('tick');
  if (a === 'playpause' && ov.m) { ov.m.playing = !ov.m.playing; renderOv(); }
  try { await invoke('np_cmd', { a }); } catch (e) { toast('Spotify: ' + e, 3500); }
  setTimeout(() => { if (ov) ovMusicLoad(); }, a === 'playpause' ? 400 : 900);
}
// "Musik beenden": a real pause, and the mini player leaves the home screen at once (not 2 min dimmed); it comes
// back when music plays again
async function ovMusicStop() {
  buzz('select');
  mini.stopAt = Date.now(); miniUpdate();
  try { await invoke('np_cmd', { a: 'pause' }); }
  catch (e) { mini.stopAt = 0; toast('Spotify: ' + rmsg(e), 3500); }
  if (!ov) return;
  ov.m = null;
  ov.sel = Math.max(0, ovItems().findIndex(r => r.k === 'vol'));
  renderOv();
}
listen('overlay', e => ovOpen(e.payload || {}));
setInterval(() => { if (ov) { renderOv(); ovMusicLoad(); } }, 15000);   // keep the clock and the song current

// ---------- transitions: coming back home, and the intro when the TV switches to the Couch UI ----------
function playReturn() {
  if (licht()) { update(); LI.fold(); return; }
  if (RM.matches) return;
  const u = $('ui'); u.classList.remove('ret'); void u.offsetWidth; u.classList.add('ret');
  clearTimeout(playReturn.t); playReturn.t = setTimeout(() => u.classList.remove('ret'), 1100);
  dockFresh(); $('h-name').dataset.txt = ''; update();
}
function playIntro(quiet) {
  const c = $('cover'); if (c) c.remove();   // black since the page opened: no glimpse of the home screen before the start-up
  if (quiet) { if (licht()) { LI.wake(); LI.first(); } return; }   // the PC restarted itself in the night: no animation, no sound
  if (licht()) { if (!ov) LI.boot(); return; }
  if (RM.matches || ov) return;
  const el = $('intro');
  el.classList.remove('run');
  $('intro-mark').innerHTML = [...'Couch OS'].map((c, i) => `<span style="--i:${i}">${c === ' ' ? '&nbsp;' : c}</span>`).join('');
  el.hidden = false; document.body.classList.add('intro-on');
  clearTimeout(playIntro.t1); clearTimeout(playIntro.t2); clearTimeout(playIntro.t3);
  // the TV needs a moment to show the HDMI picture after switching: hold black, then play
  playIntro.t1 = setTimeout(() => { void el.offsetWidth; el.classList.add('run'); }, 1100);
  playIntro.t2 = setTimeout(() => { document.body.classList.remove('intro-on'); playReturn(); }, 1100 + 2500);
  playIntro.t3 = setTimeout(() => { el.hidden = true; el.classList.remove('run'); }, 1100 + 2500 + 1100);
}

// ---------- keyboard or controller (2026-11-18) ----------
// The launcher's keyboard hook and controller loop report the device used last ("inputmode"), also while another
// app is in front; a key pressed here counts at once. Every button glyph in a hint (<i>A</i>, <i>B</i>, <i>≡</i>)
// is relabelled to the key that does the same on the keyboard (see the keydown map below); X, Y and arrows stay.
let kbdMode = false;
const KEYCAP = { A: 'Enter', B: 'Esc', '≡': 'M', LB: 'Q', RB: 'E', '⧉': 'V' };   // LB/RB hints appear only in the Anime library
function relabel(i) {
  if (i.className || i.children.length) return;
  if (!i.dataset.pad) { const t = i.textContent.trim(); if (!(t in KEYCAP)) return; i.dataset.pad = t; }
  const want = kbdMode ? KEYCAP[i.dataset.pad] : i.dataset.pad;
  if (i.textContent !== want) i.textContent = want;
}
function relabelIn(root) {
  if (root.nodeType !== 1) return;
  if (root.tagName === 'I') relabel(root); else root.querySelectorAll('i').forEach(relabel);
}
new MutationObserver(ms => { for (const m of ms) m.addedNodes.forEach(relabelIn); })
  .observe(document.body, { childList: true, subtree: true });
function setInput(kbd) {
  if (kbd === kbdMode && document.documentElement.dataset.input) return;
  kbdMode = kbd;
  document.documentElement.dataset.input = kbd ? 'kbd' : 'pad';
  document.querySelectorAll('i').forEach(relabel);
  if (osk) renderOsk();
}
setInput(false);
listen('inputmode', e => setInput(e.payload === 'kbd'));

// ---------- input ----------
function input(b) {
  const wasIdle = idleLevel > 0;
  lastInput = Date.now(); idle();
  if (licht() && LI.booting()) { LI.booting()(); return; }   // any button skips the start-up
  const rested = licht() && LI.wake();
  if ((rested || wasIdle) && b !== 'guide') return;   // rest view, dimmed screen: the first press only wakes it. The Xbox button opens its menu at once
  if (PD.on()) { PD.key(b); return; }
  if (ov) { ovKey(b); return; }
  // Xbox button / F1 in the launcher itself (home, hub, library, Now Playing): the quick menu (2026-12-04)
  if (licht() && LI.opt()) { LI.optKey(b); return; }
  if (b === 'guide') { if (!launching && !osk && !ed && !arrange) { if (licht() && menu >= 0) { menu = -1; sheet(); } ovOpen({ local: true }); } return; }
  // style Lichtspiel: the menu button opens the same panel, on "Turn off" (the settings are a row in it)
  if (licht() && b === 'menu' && !launching && !ask && !osk && !ed && !arrange && menu < 0) { ovOpen({ local: true, off: true }); return; }
  if (launching) { if (b === 'b') hideLaunch(); return; }
  if (ask) { askKey(b); return; }
  if (osk) { oskKey(b); return; }
  if (ed) { editorKey(b); return; }
  if (menu >= 0) { if (licht()) LI.setKey(b); else menuKey(b); return; }
  if (arrange) { arrangeKey(b); return; }
  if (np) { npKey(b); return; }
  if (lib) { libKey(b); return; }
  if (licht()) { if (b === 'view') animeFetch(); else LI.key(b); return; }
  if (anime.sel >= 0) { shelfKey(b); return; }
  if (anime.shown && b === 'y' && !mini.shown) { libOpen('lib'); return; }
  if (anime.shown && (b === 'x' || (b === 'up' && shelfUp()))) { buzz('select'); shelfSel(0); return; }
  if (b === 'left' || b === 'lb') move(-1);
  else if (b === 'right' || b === 'rb') move(1);
  else if (b === 'up' || b === 'down') moveV(b === 'up' ? -1 : 1);
  else if (b === 'a') open();
  else if (b === 'y' && mini.shown) miniOpen();
  else if (b === 'menu' || b === 'view') openMenu();
}
listen('pad', e => input(e.payload));

// ---------- "turn off?" (Esc held 2 s on the home screen, 2026-11-21) ----------
// The launcher sends "eschold" only when it is in front and the TV shows HDMI 4; anywhere else the hold acts like the
// Xbox button (TV on / overlay). Over the overlay it resumes like the Xbox button; a second hold confirms.
let ask = null;   // { sel: 0 = turn off, 1 = cancel }
function askRender() {
  const el = $('sheet');
  if (!ask) { if (menu < 0 && !ed) { el.hidden = true; document.body.classList.remove('sheet-on'); } return; }
  el.hidden = false; document.body.classList.add('sheet-on');
  el.innerHTML = `<div class="sh-t">${tx('askTitle')}</div><div class="sh-s">${tx('askSub')}</div><div class="sh-list">` +
    `<div class="sh-row power${ask.sel === 0 ? ' on' : ''}"><span>${svg('power')}${tx('off')}<small>${esc(tx('offSub'))}</small></span></div>` +
    `<div class="sh-row btn${ask.sel === 1 ? ' on' : ''}"><span>${tx('askCancel')}</span></div>` +
    `</div><div class="sh-f">${tx('askFoot')}</div>`;
}
async function askOff() {
  ask = null; askRender();
  try { const m = await invoke('action', { name: 'feierabend' }); if (m) toast(rmsg(m)); } catch (e) { toast(rmsg(e), 4500); }
}
function askKey(b) {
  if (b === 'up' || b === 'down') { ask.sel = 1 - ask.sel; buzz('tick'); }
  else if (b === 'a') { if (ask.sel === 0) return askOff(); ask = null; }
  else if (b === 'b' || b === 'menu' || b === 'view' || b === 'guide') ask = null;
  askRender();
}
// a TV app (Netflix, Prime Video) could not be opened: the launcher is still on screen, say why
listen('tvfail', e => { hideLaunch(); busyId = null; update(); toast(rmsg(e.payload), 4500); });
listen('eschold', () => {
  lastInput = Date.now(); idle(); PD.close();
  if (ov) { ovKey('guide'); return; }
  if (launching || osk || ed || arrange) return;
  if (ask) return askOff();                      // held again while asking = yes
  menu = -1; sheet(); libHide(); if (np && np.shown) npHide();
  ask = { sel: 0 }; buzz('select'); askRender();
});
document.addEventListener('keydown', e => {
  setInput(true);
  if (osk && idleLevel === 0) { lastInput = Date.now(); oskKeyboard(e); return; }
  const map = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Enter: 'a', ' ': 'a',
                Escape: 'b', Backspace: 'b', PageUp: 'lb', PageDown: 'rb', m: 'menu', M: 'menu', ContextMenu: 'menu', y: 'y', Y: 'y', Delete: 'y', x: 'x', X: 'x', v: 'view', V: 'view', F1: 'guide' };   // F1 only arrives here injected (keys.ps1 tests): the hook takes real F1 presses
  let b = map[e.key];
  // Anime library: Q / E switch Bibliothek / Mitteilungen (2026-11-21, user request; PgUp/PgDn still work)
  if (!b && lib && !ov && !ask && menu < 0 && 'qQeE'.includes(e.key) && e.key.length === 1) b = 'qQ'.includes(e.key) ? 'lb' : 'rb';
  // and R / F5 refresh it (= View, 2026-11-26)
  if (!b && lib && !ov && !ask && menu < 0 && (e.key === 'F5' || e.key === 'r' || e.key === 'R')) b = 'view';
  // a held Esc / Enter / M acts once (key repeat is for moving with the arrows only)
  if (b && e.repeat && (b === 'b' || b === 'a' || b === 'menu')) { e.preventDefault(); return; }
  if (b) { e.preventDefault(); input(b); }
  if (e.key === 'F5' || (e.ctrlKey && 'rRwWpPfF+-0'.includes(e.key))) e.preventDefault();
});
document.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
// "now playing" (music started) must not throw away an edit in progress
const editing = () => !!(ed || osk || arrange || PD.on());
// home reasons that mean "came back from an app" get the return animation (not startup / now playing / desktop)
const RETURN_FROM = /Guide button|View\+Menu|B in web app| ended$/;
listen('home', e => {
  lastInput = Date.now(); busyId = null; hideLaunch();
  if (e.payload === 'now playing' && editing()) { idle(); return; }
  PD.close(); if (ov) ovHide();
  // back from an episode started in the hub: the hub is still there, with fresh progress
  if (lib && lib.keep && e.payload === 'anime-player ended') { lib.keep = false; animeFetch(); hubRefreshMine(); }
  else libHide();
  ask = null; askRender();
  menu = -1; osk = null; renderOsk(); ed = null; sheet(); if (arrange) { arrange = null; buildDock(); }
  if (e.payload !== 'now playing') npHide();
  idle(); update();
  if (RETURN_FROM.test(String(e.payload || ''))) playReturn();
});
listen('nowplaying', () => {
  if (editing()) toast(tx('musicPlaying'), 3500);
  else if (miniKeepsHome()) { /* resume while the mini player was showing: stay home */ }
  else { menu = -1; sheet(); libHide(); npStartAt = Date.now(); npShow(); }
});
listen('config', () => loadConfig());
// another app in front: stop drawing the wallpaper (saves the GPU during streams)
// while an app is in front, the launcher keeps a black cover over itself: when it comes back, Windows briefly shows
// the last frame it drew, which is then black instead of an old home screen
window.addEventListener('blur', () => {
  focused = false;
  // only when an app/stream really took over (not for a notification or anything that leaves the launcher visible)
  const appUp = () => !!(launching || status.active || status.stream);
  if (!ov) setTimeout(() => { if (!focused && !ov && appUp()) document.body.classList.add('away'); }, 400);
});
window.addEventListener('focus', () => { focused = true; wpDirty = true; document.body.classList.remove('away'); animeFetch(); });

// ---------- idle / OLED ----------
function idle() {
  // in the Now Playing view a playing song counts as activity (dims 2 min after pause, like the old kiosk)
  const s = (Date.now() - Math.max(lastInput, np && np.playing ? Date.now() : np ? np.lastPlay : 0)) / 1000;
  const lvl = s >= BLACK_AFTER ? 2 : s >= DIM_AFTER ? 1 : 0;
  if (lvl !== idleLevel) {
    const woke = lvl === 0 && idleLevel > 0;
    idleLevel = lvl; document.body.dataset.idle = lvl; wpDirty = true; clock();
    if (woke && licht()) LI.first();
    if (woke && !np) { dockFresh(); $('h-name').dataset.txt = ''; update(); }   // home comes back with the entry motion
  }
}
setInterval(idle, 5000);

// ---------- clock + status ----------
let icPrev = '';
function clock() {
  const d = new Date(), hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const date = tx('date', d, tx('days'), tx('months'));
  if ($('time').textContent !== hm) $('time').textContent = hm;
  if ($('date').textContent !== date) $('date').textContent = date;
  if (idleLevel !== 1) { icPrev = ''; return; }   // the rest is the screensaver's: a bar that glides all the time kept the whole screen drawing, even unseen
  // ambient idle clock: digits that change roll in; colon breathes (CSS); a hairline fills over the minute
  if (hm !== icPrev) {
    const roll = icPrev.length === hm.length;
    $('ic-time').innerHTML = [...hm].map((c, i) => c === ':' ? '<b class="col">:</b>'
      : `<span class="dg${roll && icPrev[i] !== c ? ' roll' : ''}"><span>${c}</span></span>`).join('');
    icPrev = hm;
  }
  $('ic-bar').style.setProperty('--p', ((d.getSeconds() + 1) / 60).toFixed(3));
  $('ic-date').textContent = date;
  const m = status.service && status.spotify, wxs = tx('wx');
  $('ic-line').textContent = m && m.state === 'playing' && m.title ? '♪  ' + m.title + (m.artist ? ' – ' + m.artist : '')
    : status.weather && wxs[status.weather] ? wxs[status.weather] : '';
}
setInterval(clock, 1000); clock();

function renderStatus() {
  const s = status, parts = [];
  if (!s.service) parts.push(`<span>${svg('home')}${tx('serviceDown')}</span>`);
  else {
    if (SETUP.ha) parts.push(`<span class="${s.ha ? 'ok' : ''}">${svg('home')}${s.ha ? tx('haOk') : tx('haOff')}</span>`);
    if (SETUP.ha) parts.push(`<span class="${s.tv === 'on' ? 'ok' : ''}">${svg('hdmi')}${s.tv === 'on' ? esc(tx('tvOn', s.source || '')) : tx('tvOff')}</span>`);
    if (SETUP.pc) parts.push(`<span class="${s.gamepc ? 'ok' : ''}">${svg('pc')}${s.stream ? tx('pcStream') : s.gamepc ? tx('pcOnline') : tx('pcOffline')}</span>`);
    const m = s.spotify;
    if (m && m.state === 'playing' && m.title) parts.push(`<span class="np">${svg('musik')}${esc(m.title)}${m.artist ? ' – ' + esc(m.artist) : ''}</span>`);
  }
  $('status').innerHTML = parts.join('');
}
// TV just came on / switched to HDMI 4 (a scene by voice or from HA): count it as input, so the home screen
// is visible at once instead of the idle-black OLED mode that waits for the first button press.
// soundbar restart after a cold TV start (service: "soundbar"): say so before the TV goes dark
let sbarOn = false;
function soundbar(s) {
  const on = !!(s.soundbar && !s.stream && !s.active), el = $('sbar');
  if (on) { el.firstElementChild.textContent = tx('sbar'); el.lastElementChild.textContent = tx('sbarSub'); }
  if (on === sbarOn) return;
  sbarOn = on; el.classList.toggle('show', on);
  invoke('ui_log', { msg: 'soundbar restart message ' + (on ? 'on' : 'off') + ` (TV ${s.tv})` }).catch(() => {});
}
// the night restart (tools/night-restart.ps1) did not bring everything back: say so once, when somebody sees it
let nightSaid = false;
function nightNotice(s, seen) {
  if (!s.night) { nightSaid = false; return; }
  if (nightSaid || !seen || np || ov || s.active || s.stream || (licht() && LI.booting())) return;
  nightSaid = true; toast(tx('nightBad', (s.night.missing || []).join(', ')), 15000);
  invoke('action', { name: 'night_seen' }).catch(() => {});
}
let wasOnHdmi4 = null;
function onStatus(s) {
  if (!s) return;
  soundbar(s);
  const onHdmi4 = s.tv === 'on' && s.source === SETUP.input;
  if (onHdmi4 && wasOnHdmi4 === false) { lastInput = Date.now(); idle(); if (!np) playIntro(); }   // TV just switched to the Couch UI
  if (s.service) wasOnHdmi4 = onHdmi4;
  if (s.active && s.active !== status.active) opened(s.active);   // also what a voice command or another device started
  status = s; renderStatus(); update(); miniUpdate(); albumAccent(); nightNotice(s, onHdmi4);
  const w = weatherKind(s.weather);
  if (w !== wx) { wx = w; wpDirty = true; }
  const tint = !!(s.spotify && s.spotify.state === 'playing');
  if (tint !== albumTint) { albumTint = tint; wpDirty = true; }
}
listen('status', e => onStatus(e.payload));

// ---------- toast ----------
let toastTimer;
function toast(t, ms = 2000) {
  $('toast').textContent = t; $('toast').classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), ms);
}

// ---------- live wallpaper: sky by time of day + weather (Canvas 640x360, scaled up soft) ----------
let wx = 'clear', albumTint = false, wpDirty = true;
function weatherKind(c) {
  c = String(c || '');
  if (/lightning/.test(c)) return 'storm';
  if (/snow|hail/.test(c)) return 'snow';
  if (/rain|pouring/.test(c)) return 'rain';
  if (/cloud|fog|windy/.test(c)) return 'clouds';
  return 'clear';
}
const N = [[26,44,110],[62,40,128],[14,84,104]], DA = [[150,64,84],[168,104,50],[70,64,140]],
      DY = [[30,104,140],[40,128,120],[84,98,156]], DU = [[160,58,74],[134,70,138],[172,98,38]];
const PK = [[0,N],[5,N],[7,DA],[10,DY],[16,DY],[19,DU],[22,N],[24,N]];
const mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
function palette(tod) {
  let i = 0; while (i < PK.length - 2 && tod >= PK[i + 1][0]) i++;
  const f = (tod - PK[i][0]) / (PK[i + 1][0] - PK[i][0]);
  let P = PK[i][1].map((c, j) => mix(c, PK[i + 1][1][j], f));
  const g = { clouds: [[70,78,92],.5], rain: [[50,66,96],.55], storm: [[40,44,64],.7], snow: [[120,134,156],.45] }[wx];
  if (g) P = P.map(c => mix(c, g[0], g[1]));
  const mood = curWp.startsWith('live:') && MOODS[curWp.slice(5)];
  if (mood) P = P.map((c, j) => mix(c, mood, j === 1 ? .42 : .3));
  if (albumTint) { const a = ACC[prefs.acc % ACC.length][1].split(',').map(Number); P = P.map((c, j) => mix(c, a, j === 1 ? .35 : .15)); }
  return P.map(c => c.map(Math.round).join(','));
}
const nightAmt = h => h < 5 ? 1 : h < 7 ? (7 - h) / 2 : h < 19.5 ? 0 : h < 21.5 ? (h - 19.5) / 2 : 1;
const cv = $('wp'), cx = cv.getContext('2d');
const parts = Array.from({ length: 110 }, (_, i) => ({ x: (i * .6180339) % 1, y: (i * .3819660 + .13) % 1, s: (i * .7548777) % 1 }));
function glow(x, y, r, col, a, sy) {
  cx.save(); cx.translate(x, y); cx.scale(1, sy || 1);
  const g = cx.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`);
  cx.fillStyle = g; cx.fillRect(-r, -r, 2 * r, 2 * r); cx.restore();
}
function draw(t) {
  const W = 640, H = 360;
  cx.globalCompositeOperation = 'source-over'; cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H);
  if (curWp === 'black' || idleLevel === 2) return;
  const d = new Date(), tod = d.getHours() + d.getMinutes() / 60, P = palette(tod);
  // (own pictures moved to the scene renderer in 2026-11; this canvas only draws the Horizont sky now)
  // horizon light band
  cx.globalCompositeOperation = 'lighter';
  const hy = H * (.6 + .014 * Math.sin(t / 41));
  for (let i = 0; i < 3; i++) glow(W * (.2 + .3 * i + .13 * Math.sin(t / (50 + i * 13) + i * 2)), hy, W * .5, P[i], .6, .44);
  // sun by day, moon by night, travelling an arc
  const day = tod >= 6 && tod <= 20, f = day ? (tod - 6) / 14 : ((tod + 4) % 24) / 10;
  glow(W * (.12 + .76 * f), hy - Math.sin(f * Math.PI) * H * .44, W * (day ? .1 : .05), day ? '150,118,70' : '110,122,160', .55);
  cx.globalCompositeOperation = 'source-over';
  const g = cx.createLinearGradient(0, hy - H * .03, 0, hy + H * .13); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000');
  cx.fillStyle = g; cx.fillRect(0, hy - H * .03, W, H);
  weatherLayer(t, W, H, tod);
}
function weatherLayer(t, W, H, tod) {
  cx.globalCompositeOperation = 'lighter';
  if (wx === 'clear') {
    const n = nightAmt(tod);
    if (n > 0) for (let k = 0; k < 60; k++) { const q = parts[k]; cx.fillStyle = `rgba(170,182,205,${n * (.3 + .22 * Math.sin(t * .4 + q.s * 40))})`; cx.fillRect(((q.x + t * .0015) % 1) * W, q.y * H * .56, 1.4, 1.4); }
  } else {
    for (let k = 0; k < 5; k++) { const q = parts[k]; glow(((q.x + t * .004 * (.5 + q.s)) % 1.4 - .2) * W, H * (.1 + q.y * .3), W * .24, '70,78,94', wx === 'storm' ? .42 : .3, .45); }
    if (wx === 'rain' || wx === 'storm') {
      const n = wx === 'storm' ? 110 : 70; cx.strokeStyle = 'rgba(130,152,190,.34)'; cx.lineWidth = 1; cx.beginPath();
      for (let k = 0; k < n; k++) { const q = parts[k], sp = .6 + q.s, y = ((q.y + t * sp * .9) % 1) * H, x = ((q.x + 1 - y / H * .1) % 1) * W; cx.moveTo(x, y); cx.lineTo(x - 3, y + 11 * sp); }
      cx.stroke();
    }
    if (wx === 'snow') for (let k = 0; k < 90; k++) { const q = parts[k], y = ((q.y + t * .04 * (.5 + q.s)) % 1) * H, x = ((q.x + .02 * Math.sin(t * .5 + q.s * 20) + 1) % 1) * W; cx.fillStyle = 'rgba(190,202,220,.42)'; cx.beginPath(); cx.arc(x, y, .8 + q.s * 1.5, 0, 6.3); cx.fill(); }
    if (wx === 'storm' && !RM.matches) { const ph = t % 9; if (ph < .5) { cx.fillStyle = `rgba(110,122,165,${.16 * Math.sin(ph / .5 * Math.PI)})`; cx.fillRect(0, 0, W, H * .62); } }
  }
  cx.globalCompositeOperation = 'source-over';
}
// ---- scenes and own files (Saga, 2026-11-16): ui/scenes.js renders on #scene; the Horizont sky stays on #wp ----
// HA weather state -> scene weather
function sceneWx(c) {
  c = String(c || '');
  if (/lightning/.test(c)) return 'storm';
  if (/snow|hail/.test(c)) return 'snow';
  if (/rain|pouring/.test(c)) return 'rain';
  if (/fog/.test(c)) return 'fog';
  if (/partly/.test(c)) return 'partly';
  if (/cloud|windy|exceptional/.test(c)) return 'clouds';
  return 'clear';
}
// menu preview of time/weather: only to look at, falls back to live after 10 minutes
const PREV_TOD = ['', 'dawn', 'day', 'dusk', 'night'], PREV_WX = ['', 'clear', 'partly', 'clouds', 'fog', 'rain', 'snow', 'storm'];
const preview = { tod: '', wx: '', until: 0 };
function previewCycle(k, list, d) {
  const i = Math.max(0, list.indexOf(preview[k]));
  preview[k] = list[(i + d + list.length) % list.length]; preview.until = Date.now() + 10 * 60 * 1000;
  wpDirty = true; applyWallpaper();
}
setInterval(() => { if (preview.until && Date.now() > preview.until) { preview.tod = preview.wx = ''; preview.until = 0; wpDirty = true; applyWallpaper(); } }, 15000);
function sceneEnv() {
  return { date: new Date(), tod: preview.tod || null, wx: preview.wx || sceneWx(status.weather) };
}
// "Szenen: passend zur Tageszeit": each scene at the moment it looks best
function autoScene(env) {
  const ph = Scenes.phase(env);
  if (ph === 'dawn') return 'ruins';                    // mist over the plain
  if (ph === 'day') return 'meadow';
  if (ph === 'dusk') return 'town';                     // windows lighting up
  return env.wx === 'clear' || env.wx === 'partly' ? 'ruins' : 'town';   // aurora on clear nights
}
const sceneMode = () => isScene(curWp);

// own files: pick the variant that fits the light and weather, load it (pictures as data URL, videos streamed)
let wpWant = '';   // the wallpaper asked for last (it may still be loading)
let wpMedia = null, wpMediaName = null, rotateIdx = 0;
function pickVariant(group, env) {
  const ph = Scenes.phase(env), wx = env.wx, TIMES = ['dawn', 'day', 'dusk', 'night'], WXS = ['clear', 'partly', 'clouds', 'fog', 'rain', 'snow', 'storm'];
  const wxOk = t => t === wx || (t === 'clouds' && wx === 'partly') || (t === 'clear' && wx === 'partly');
  let best = null, bestS = -1;
  for (const f of ownImages.filter(n => fileBase(n) === group)) {
    const tg = fileTags(f), tt = tg.filter(t => TIMES.includes(t)), tw = tg.filter(t => WXS.includes(t));
    if (tt.length && !tt.includes(ph)) continue;
    if (tw.length && !tw.some(wxOk)) continue;
    const s = (tt.length ? 2 : 0) + (tw.length ? 3 : 0);
    if (s > bestS) { best = f; bestS = s; }
  }
  return best || ownImages.find(n => fileBase(n) === group) || null;
}
// file name for a wallpaper mode (own pictures/videos), null for scenes and the sky
function mediaName(m) {
  let group = null;
  if (m.startsWith('img:')) group = m.slice(4);
  else if (m === 'rotate') { const g = fileGroups(); if (g.length) group = g[rotateIdx % g.length]; }
  return group ? pickVariant(group, sceneEnv()) : null;
}
// loaded pictures/videos, most recently used last; a few stay ready so switching tiles never waits or stutters
const mediaCache = new Map(), MEDIA_KEEP = 4;
function getMedia(name) {
  let c = mediaCache.get(name);
  if (c) { mediaCache.delete(name); mediaCache.set(name, c); return c; }
  c = new Promise(res => {
    if (VIDEO_RE.test(name)) {
      const v = document.createElement('video');
      v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
      v.oncanplay = () => { v.oncanplay = null; res(v); };
      v.onerror = () => { toast(tx('imgBad', name), 4000); mediaCache.delete(name); res(null); };
      v.src = T.core.convertFileSrc(WP_DIR + name); v.load();
    } else {
      invoke('wallpaper', { name }).then(url => { const im = new Image(); im.onload = () => res(im); im.onerror = () => { mediaCache.delete(name); res(null); }; im.src = url; })
        .catch(() => { toast(tx('imgBad', name), 4000); mediaCache.delete(name); res(null); });
    }
  });
  mediaCache.set(name, c);
  for (const [k, p] of [...mediaCache]) {   // drop the oldest, never the one on screen
    if (mediaCache.size <= MEDIA_KEEP) break;
    if (k === wpMediaName || k === name) continue;
    mediaCache.delete(k);
    p.then(el => { if (el && el.pause && el !== wpMedia) { el.pause(); el.removeAttribute('src'); el.load(); } });
  }
  return c;
}
// crossfade: the old picture is frozen on #wpfade (above both wallpaper canvases) and fades out over the new one
const FADE_MS = 700, WP_DEBOUNCE = 220;
const fadeCv = $('wpfade'), fadeCx = fadeCv.getContext('2d', { alpha: false });
let fadeOn = false, fadeT = 0;
function fadeFrom() {
  const src = document.body.dataset.wp === 'scene' ? $('scene') : cv;
  const op = fadeOn ? parseFloat(getComputedStyle(fadeCv).opacity) || 0 : 0;
  fadeCx.globalAlpha = 1 - op;   // a fade still running: keep exactly what is on screen now
  fadeCx.drawImage(src, 0, 0, fadeCv.width, fadeCv.height); fadeCx.globalAlpha = 1;
  fadeCv.style.transition = 'none'; fadeCv.style.opacity = '1'; fadeCv.style.display = 'block'; fadeOn = true;
}
function fadeOut() {
  void fadeCv.offsetWidth;
  fadeCv.style.transition = `opacity ${FADE_MS}ms cubic-bezier(.45,0,.25,1)`; fadeCv.style.opacity = '0';
  clearTimeout(fadeT); fadeT = setTimeout(() => { fadeCv.style.display = 'none'; fadeOn = false; }, FADE_MS + 80);
}
const canFade = () => !RM.matches && focused && idleLevel < 2 && !np && document.visibilityState === 'visible';
function sceneEnvFor(m) {
  const env = sceneEnv();
  if (m.startsWith('scene:')) { const s = m.slice(6); env.scene = s === 'auto' ? autoScene(env) : s; }
  return env;
}
let wpGen = 0, wpPending = null, wpFocusT = 0;
async function setWp(m, fade = true) {
  if (licht()) { wpGen++; LI.show(m, fade && canFade()); return; }
  const gen = ++wpGen, name = mediaName(m); wpWant = m;
  const el = name ? await getMedia(name) : null;
  if (gen !== wpGen) return;   // a newer switch came in while the file was loading
  if (m === curWp && (el ? name : null) === wpMediaName) return;
  const show = fade && canFade();
  if (m.startsWith('scene:')) Scenes.warm(sceneEnvFor(m));   // build the static layers before the old frame is frozen
  if (show) fadeFrom();
  if (wpMedia && wpMedia !== el && wpMedia.pause) wpMedia.pause();
  curWp = m; wpMedia = el; wpMediaName = el ? name : null;
  if (el && 'playbackRate' in el) el.playbackRate = wpSpeed();
  document.body.dataset.wp = isScene(m) ? 'scene' : 'sky';
  wpDirty = true; drawWp();
  if (show) fadeOut();
  preloadNear();
}
// focus moved: switch once the focus rested WP_DEBOUNCE ms (reset = a real move; update() only re-checks)
function wpFocus(reset) {
  if (!tiles.length) return;
  const m = wpFor(LI.tile());
  if (!wpFocus.done) { wpFocus.done = true; setWp(m, false); return; }   // first start: no fade
  if (licht()) { clearTimeout(wpFocusT); wpPending = null; LI.show(m, canFade()); return; }   // no waiting: the still is ready
  if (m === wpPending && !reset) return;
  clearTimeout(wpFocusT); wpPending = null;
  if (m === curWp) { if (wpWant !== m) { wpGen++; wpWant = m; } return; }   // (2026-12-18: a load of this same wallpaper goes on)   // back on the tile that is still shown: cancel what was pending
  wpPending = m;
  wpFocusT = setTimeout(() => { wpPending = null; setWp(m); }, WP_DEBOUNCE);
}
// warm the neighbours' wallpapers (files loaded, scene layers built) while nothing else happens
let nearT = 0;
function preloadNear() {
  clearTimeout(nearT);
  nearT = setTimeout(() => {
    const step = prefs.layout === 'grid' ? [1, -1, GRID_COLS, -GRID_COLS] : [1, -1];
    const todo = [...new Set(step.map(d => tiles[focus + d]).filter(Boolean).map(wpFor))].filter(m => m !== curWp);
    const later = window.requestIdleCallback ? f => requestIdleCallback(f, { timeout: 800 }) : f => setTimeout(f, 60);
    const next = () => {
      const m = todo.shift(); if (!m) return;
      const n = mediaName(m); if (n) getMedia(n); else if (m.startsWith('scene:')) Scenes.warm(sceneEnvFor(m));
      later(next);
    };
    later(next);
  }, 450);
}
async function refreshImages() {
  await loadLoops();   // before anything is checked against the list of wallpapers
  try { ownImages = await invoke('wallpapers'); } catch (e) { ownImages = []; }
  // older settings named one file ("img:field.jpg"): map them to that file's group
  if (prefs.wpMode.startsWith('img:') && !wpModes().includes(prefs.wpMode)) prefs.wpMode = 'img:' + fileBase(prefs.wpMode.slice(4));
  if (!wpModes().includes(prefs.wpMode)) prefs.wpMode = prefs.style === 'saga' ? 'scene:auto' : 'live';
  applyWallpaper();
}
// the menu, a preset, the style or new files changed the wallpaper: switch now (with a crossfade)
function applyWallpaper(fade = true) { clearTimeout(wpFocusT); wpPending = null; setWp(wpFor(LI.tile()), fade); if (licht()) LI.stills(); }
setInterval(() => { if (curWp === 'rotate') { rotateIdx++; setWp(curWp); } }, 15 * 60 * 1000);
setInterval(refreshImages, 60 * 1000);   // new files in the folder show up within a minute
setInterval(() => { if (sceneMode() && !wpPending) setWp(curWp); }, 60 * 1000);   // dawn/day/dusk/night or weather changed -> other variant
Scenes.init($('scene'));
FX.viz.init($('np-viz'), $('np-cover')); vizLevels();
FX.rain.init($('rainglass'));
invoke('ui_lang', { lang: prefs.lang }).catch(() => {});
function drawScene(t) {
  const env = sceneEnv();
  if (idleLevel === 2) return;
  if (curWp.startsWith('scene:')) { const s = curWp.slice(6); env.scene = s === 'auto' ? autoScene(env) : s; }
  else env.file = wpMedia;
  Scenes.render(t, env);
}
let lastFrame = 0, wpClock = 0, wpClockAt = 0;
const rainMode = () => ['auto', 'always', 'off'].includes(prefs.rain) ? prefs.rain : 'auto';
function rainAmt() {
  const m = rainMode(); if (m === 'off') return 0;
  const w = sceneEnv().wx; if (w === 'storm') return 1; if (w === 'rain') return .78;
  return m === 'always' ? .7 : 0;
}
// nothing to see (black screen, or an app in front): looks around seven times a second instead of 120
const unseen = () => idleLevel === 2 || document.body.classList.contains('away');
function loop(now) {
  const dark = unseen();
  if (dark) setTimeout(() => requestAnimationFrame(loop), 140); else requestAnimationFrame(loop);
  if ((np || FX.viz.on) && !dark) FX.viz.frame(now, now / 1000, !!np);
  {
    const amt = rainAmt(), hide = RM.matches || idleLevel === 2 || !focused || !!np || curWp === 'black' || !amt;
    if (hide) FX.rain.hide(); else FX.rain.frame(now, wpClock, LI.direct() ? LI.rainOn : sceneMode() ? $('scene') : $('wp'), amt);
  }
  const scene = sceneMode();
  const still = (RM.matches && !licht()) || idleLevel === 2 || curWp === 'black' || !focused || !!np || (licht() && (!!lib || !!launching || !!(ov && !ov.local)));
  // a video wallpaper only plays while the home screen is really visible
  if (wpMedia && wpMedia.play) { if (still && !wpMedia.paused) wpMedia.pause(); else if (!still && wpMedia.paused) wpMedia.play().catch(() => {}); }
  // the wallpaper's own clock runs at the chosen speed; it only advances while something is drawn, so changing the
  // speed (or coming back from an app) never makes the scene jump
  LI.hold(still);
  if (LI.direct()) return;   // style Lichtspiel: the video element shows itself, nothing to draw
  const dt = wpClockAt ? Math.min(now - wpClockAt, 250) : 0; wpClockAt = now;
  if (still) { if (wpDirty) { scene ? drawScene(wpClock) : draw(wpClock); wpDirty = false; } return; }
  wpClock += dt / 1000 * wpSpeed();
  if (now - lastFrame < (scene ? 33 : 50)) return;   // scenes ~30 fps (flowers, particles), the soft Horizont sky ~20
  lastFrame = now; scene ? drawScene(wpClock) : draw(wpClock); wpDirty = false;
}
requestAnimationFrame(loop);

applyLangStatic();
function drawWp() { sceneMode() ? drawScene(wpClock) : draw(wpClock); wpDirty = false; }

applyStyle.ready = true; LI.init();
loadConfig();
LI.loadCopies().then(refreshImages);
invoke('get_status').then(onStatus).catch(() => {});
invoke('ui_ready').catch(() => {});
renderStatus();
