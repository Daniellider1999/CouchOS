// Style "Lichtspiel" (2026-12-18): home screen, options (X), settings, start-up, live wallpapers played
// directly, rest view. Loaded before app.js and uses its functions at run time only; LI.init() is called at its end.
// The other styles (Saga, Horizont) do not pass through here: every hook in app.js asks licht() first.
//
// Rules of the look: one lit thing on the screen (.fx.f), the accent only for progress and "new", no text under
// 2.4rem (1rem = 10 px of a 1080p picture, style licht.css). OLED: nothing bright stays put - the interface shifts a
// few pixels every 40 s, the rest view hides it after 45 s, the picture dims at 2 min and everything is black at 5 min.
'use strict';
const LI = (() => {
const E = id => document.getElementById(id);
const calm = () => RM.matches;
const EASE = 'cubic-bezier(.23,1,.32,1)';
const G = {
  play: '<path d="M8 5.5v13l10.5-6.5z"/>', pause: '<path d="M8.5 6v12M15.5 6v12"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  move: '<path d="M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4"/>', pen: '<path d="M5 19l1-4L16 5l3 3L9 18z"/>',
  eye: '<path d="M4 4l16 16M9.5 6.3A9.6 9.6 0 0 1 12 6c5 0 8 6 8 6a14 14 0 0 1-2.4 3.1M14.5 17.4A8 8 0 0 1 12 18c-5 0-8-6-8-6a14 14 0 0 1 3.3-3.9"/>',
  pic: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M4 16l5-5 4 4 2.5-2.5L20 17"/>', down: '<path d="M6 9l6 6 6-6"/>', up: '<path d="M6 15l6-6 6 6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', list: '<path d="M5 7h14M5 12h14M5 17h9"/>', load: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>', people: '<circle cx="9" cy="9" r="3"/><path d="M3.5 19c.5-3.5 2.7-5 5.500-5s5 1.500 5.500 5M16 7a3 3 0 0 1 0 5.500M17.500 14.500c1.800.6 2.800 2.200 3 4.500"/>',
};
const g = k => k === 'none' ? '<svg class="ic"></svg>' : G[k] ? `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${G[k]}</svg>` : svg(k);

// ---------- words ----------
const DE = {
  liContinue: 'Weiter', liBackTo: 'Zurück zu', liNew: 'Neu', liLast: 'Zuletzt benutzt', liReady: 'Auch bereit', liReadyAll: 'Bereit zum Ansehen',
  liSoon: 'Demnächst', liPeekEp: n => n === 1 ? '1 Folge, nächste Termine' : n + ' Folgen, nächste Termine', liPeekSoon: 'Nächste Termine',
  liPeekGame: 'Stream-Optionen', liPeekMusic: 'Player und Jam', liOpen: 'Öffnen', liPlay: 'Abspielen', liOptions: 'Optionen', liNp: 'Läuft gerade', liMenu: 'Menü',
  liBack: 'Zurück', liChoose: 'Auswählen', liChange: 'Ändern', liClose: 'Schließen', liDo: 'Ausführen', liDrop: 'Ablegen', liGrab: 'Greifen', liShow: 'Ein/aus', liSave: 'Speichern',
  liNextRel: (t, w) => 'Als Nächstes ' + t + ', ' + w, liSteam: 'Steam Big Picture', liSteamS: 'Spiele von {pc}', liOther: 'Andere Apps', liOtherS: 'In Moonlight auswählen',
  liPauseM: 'Pause', liNpS: 'Cover, Liedtext, Visualizer', liJam: 'Jam starten', liJamS: 'Freunde scannen einen QR-Code',
  liLib: 'Alles auf diesem PC', liNotes: 'Neu angekommen', liDl: 'Downloads', liPage: 'Seite der Serie', liPageS: 'Status, Fortschritt, weitere Folgen', liMove: 'Verschieben', liEdit: 'Name, Symbol, Alexa-Satz', liPic: 'Hintergrund', liHide: 'Ausblenden',
  liHidden: n => n + ' ist ausgeblendet. Einstellungen, Apps holt es zurück', liStopM: 'Musik beenden', liMoveHelp: 'Links und rechts verschieben, A legt ab',
  liSet: 'Einstellungen', liCats: ['Aussehen', 'Hintergrund', 'Musik', 'Apps', 'System'],
  liTrans: 'Kachelwechsel', liTransV: { glide: 'Gleiten', lift: 'Anheben', curtain: 'Vorhang', direct: 'Direkt' },
  liTransS: { glide: 'ein Licht wandert von Kachel zu Kachel', lift: 'die gewählte Kachel hebt sich, das Bild kommt näher', curtain: 'das neue Bild zieht in Drückrichtung auf', direct: 'ohne Übergang, am schnellsten' },
  liMotion: 'Bewegung', liMotionS: 'Ruhig schaltet alle Animationen aus', liMotionV: ['Voll', 'Ruhig'],
  liGrade: 'Eigene Videos nach Tageszeit färben', liGradeS: 'abends wärmer, nachts kühler und dunkler',
  liRest: 'Ruheansicht', liRestS: 'nur noch dein Hintergrund und die Uhr, jede Taste holt alles zurück', liRestV: s => s ? 'Nach ' + s + ' Sekunden' : 'Aus',
  liBoot: 'Startanimation', liPrev: 'Vorschau', liPrevS: 'spielt die gewählte Startanimation mit Ton, danach geht es hier weiter', liSound: 'Startton', liSoundS: 'leise, und still, wenn schon Musik läuft',
  liBootV: { random: 'Zufällig', light: 'Erstes Licht', corona: 'Korona', flaps: 'Klapptafel', window: 'Dein Fenster', drops: 'Tropfen', strings: 'Saiten', classic: 'Klassisch', off: 'Aus' },
  liBootT: { random: 'jedes Mal eine andere, nie zweimal dieselbe', light: 'ein Fernseher im dunklen Wohnzimmer, dann hinein', corona: 'eine Sonnenfinsternis wird zum Rahmen der Karte', flaps: 'eine Anzeigetafel klappt zum Namen um', window: 'Regen, Neonlicht und ein Fenster, das deins ist', drops: 'ein Tropfen teilt sich in deine Kacheln', strings: 'gezupfte Linien aus Licht', classic: 'eine Lichtlinie und der Name, am kürzesten', off: 'der Startbildschirm ist sofort da' },
  liSoundV: { match: 'Passend zur Animation', projector: 'Projektor', felt: 'Filz', glass: 'Glas', off: 'Aus' }, liStyleS: 'Saga und Horizont sind die bisherigen Looks', liOffline: 'Home Assistant nicht erreichbar', liUpd: () => `Couch OS ${status.update} ist da: ≡ Menü`, liSvc: 'Couch-OS-Dienst nicht erreichbar',
  liSpeedS: 'Szenen, Himmel und Videos, 1× ist am flüssigsten',
  liMore: 'Mehr', liUp: 'Neue Folgen', liGoOn: 'Angefangene Serien', liFetch: 'Jetzt suchen',
  liNewEps: n => n === 1 ? '1 neue Folge' : n + ' neue Folgen', liNoNew: 'Keine neue Folge', liAllWeek: 'Ganze Woche',
};
const EN = {
  liContinue: 'Continue', liBackTo: 'Back to', liNew: 'New', liLast: 'Used last', liReady: 'Also ready', liReadyAll: 'Ready to watch',
  liSoon: 'Coming up', liPeekEp: n => n === 1 ? '1 episode, next releases' : n + ' episodes, next releases', liPeekSoon: 'Next releases',
  liPeekGame: 'Stream options', liPeekMusic: 'Player and Jam', liOpen: 'Open', liPlay: 'Play', liOptions: 'Options', liNp: 'Now playing', liMenu: 'Menu',
  liBack: 'Back', liChoose: 'Choose', liChange: 'Change', liClose: 'Close', liDo: 'Do it', liDrop: 'Drop', liGrab: 'Grab', liShow: 'Show/hide', liSave: 'Save',
  liNextRel: (t, w) => 'Next: ' + t + ', ' + w, liSteam: 'Steam Big Picture', liSteamS: 'Games from {pc}', liOther: 'Other apps', liOtherS: 'Pick one in Moonlight',
  liPauseM: 'Pause', liNpS: 'Cover, lyrics, visualizer', liJam: 'Start a Jam', liJamS: 'Friends scan a QR code',
  liLib: 'Everything on this PC', liNotes: 'New arrivals', liDl: 'Downloads', liPage: 'Show page', liPageS: 'status, progress, more episodes', liMove: 'Move', liEdit: 'Name, symbol, Alexa phrase', liPic: 'Wallpaper', liHide: 'Hide',
  liHidden: n => n + ' is hidden. Settings, Apps brings it back', liStopM: 'Stop the music', liMoveHelp: 'Left and right move it, A drops it',
  liSet: 'Settings', liCats: ['Look', 'Background', 'Music', 'Apps', 'System'],
  liTrans: 'Tile transition', liTransV: { glide: 'Glide', lift: 'Lift', curtain: 'Curtain', direct: 'Direct' },
  liTransS: { glide: 'one light travels from tile to tile', lift: 'the chosen tile rises, the picture comes closer', curtain: 'the new picture is drawn across in the direction you press', direct: 'no transition, the fastest' },
  liMotion: 'Motion', liMotionS: 'Calm turns all animations off', liMotionV: ['Full', 'Calm'],
  liGrade: 'Colour my videos by time of day', liGradeS: 'warmer in the evening, cooler and darker at night',
  liRest: 'Rest view', liRestS: 'just your wallpaper and the clock, any button brings everything back', liRestV: s => s ? 'After ' + s + ' seconds' : 'Off',
  liBoot: 'Start-up animation', liPrev: 'Preview', liPrevS: 'plays the chosen start-up animation with sound, then comes back here', liSound: 'Start-up sound', liSoundS: 'soft, and silent while music is playing',
  liBootV: { random: 'Random', light: 'First light', corona: 'Corona', flaps: 'Flip board', window: 'Your window', drops: 'Drops', strings: 'Strings', classic: 'Classic', off: 'Off' },
  liBootT: { random: 'a different one each time, never the same twice in a row', light: 'a TV in a dark living room, then into it', corona: 'an eclipse becomes the frame of the card', flaps: 'a departure board turns over to the name', window: 'rain, neon and one window that is yours', drops: 'a drop splits into your tiles', strings: 'plucked lines of light', classic: 'a line of light and the name, the shortest', off: 'the home screen is there at once' },
  liSoundV: { match: 'Matches the animation', projector: 'Projector', felt: 'Felt', glass: 'Glass', off: 'Off' }, liStyleS: 'Saga and Horizont are the previous looks', liOffline: 'Home Assistant is not reachable', liUpd: () => `Couch OS ${status.update} is here: ≡ Menu`, liSvc: 'The Couch OS service is not reachable',
  liSpeedS: 'scenes, sky and videos, 1× is the smoothest',
  liMore: 'More', liUp: 'New episodes', liGoOn: 'Started shows', liFetch: 'Look for it now',
  liNewEps: n => n === 1 ? '1 new episode' : n + ' new episodes', liNoNew: 'No new episode', liAllWeek: 'Whole week',
};

// ---------- state ----------
const s = { c: 0, r: 0, col: 0, lastId: null, k: {}, dir: '', rest: false, boot: null, opt: null, set: null };
const tile = () => s.c > 0 ? tiles[focus] : null;        // the app the focus is on; null = the Continue card
const strip = n => Math.min(n, 3);

// ---------- tile transitions (2026-12-19): Settings -> Look -> Tile transition ----------
// Every one starts on the next frame, can be interrupted (it goes on from where it is) and gets shorter the faster the
// presses come, so holding a direction never piles up animations. 'direct' = the 50 ms switch of 2026-12-18.
const TRANS = { glide: 240, lift: 220, curtain: 300, direct: 28 };
const trans = () => calm() ? 'direct' : TRANS[prefs.trans] ? prefs.trans : 'glide';
let moveAt = 0;
function tempo(dir) {                                // called on every left/right press in the row
  const now = performance.now(), full = TRANS[trans()], gap = now - moveAt; moveAt = now;
  s.ms = Math.round(gap < full * 1.6 ? Math.max(Math.min(60, full), Math.min(full, gap * .7)) : full); s.way = dir;
}
function mode() {                                    // what the style sheet needs to know
  const m = trans(), el = E('li'); if (!s.ms || m !== el.dataset.tr) s.ms = TRANS[m];
  el.dataset.tr = m; E('ui').style.setProperty('--mv', s.ms + 'ms'); return m;
}

// ---------- what "Continue" means right now ----------
function cont() {
  const all = allTiles.length ? allTiles : tiles;
  const act = all.find(t => t.id === status.active) || (status.stream && all.find(t => t.id === 'gaming'));
  if (act) return { k: 'app' + act.id, t: act, lab: tx('liBackTo') + ' ' + tl(act, 'name'), title: tl(act, 'name'), line: tx('running').split(' · ')[0] };
  const it = animeHome()[0];
  if (it) return { k: 'ep' + it.id + '-' + it.ep + animeNew(it), it, lab: tx('liContinue'), title: it.title, line: epLine(it), neu: animeNew(it), img: it.still || it.banner || it.cover };
  const last = tiles.find(t => t.id === prefs.lastOpen), t = last || tiles[0];   // what was opened last, never what the focus passed
  return t ? { k: 'last' + t.id, t, lab: last ? tx('liLast') : tx('liOpen'), title: tl(t, 'name'), line: tl(t, 'line') } : { k: 'none', lab: '', title: tx('noTiles'), line: tx('checkTiles') };
}
const epLine = it => (it.ep != null ? tx('asEp', it.ep) : '') + (it.epTitle && !/^(episode|folge) \d+$/i.test(it.epTitle) ? ', ' + it.epTitle : '');

// ---------- the Anime tile: new episodes of the shows being watched, right above the row (2026-12-18) ----------
// Ready ones first (A plays), then those that aired but are not here yet (what they wait for), and the next releases as
// a list. The block stays hidden until Up is pressed on the tile (s.r = 'n'); Down or B puts it away again (2026-12-25).
const STRIP = 3;
const shelfNow = () => [...animeHome(), ...anime.coming].slice(0, STRIP);
const soon = () => [...anime.airing, ...anime.later].slice(0, 4);   // this week first, then the next ones after it
const stripHas = () => { const t = tile(); return !!t && t.id === 'anime' && (shelfNow().length > 0 || soon().length > 0); };
const stripOn = () => s.r === 'n' && stripHas();
const wait = it => { const t = comingText(it).split(' · '); return comingWay(it) ? t.join(', ') : t[0]; };   // on a card: without the time of the next try
function drawStrip() {
  const L = shelfNow(), air = soon(), more = animeHome().length + anime.coming.length - L.length;
  put('li-new', JSON.stringify([L, air, prefs.lang, L.map(x => x.coming ? wait(x) : 0), new Date().toDateString()]), L.map((x, i) => fx('n', i, 'card' + (x.coming ? ' wait' : ''),
    `<div class="pic">${x.still || x.banner || x.cover ? `<img src="${esc(x.still || x.banner || x.cover)}" alt="" decoding="async">` : ''}</div><b>${esc(x.title)}</b><span>${x.coming ? esc(tx('asEp', x.ep) + ', ' + wait(x)) : `${animeNew(x) ? `<em>${esc(tx('liNew'))}</em>` : ''}${esc(epLine(x))}`}</span>`)).join('') +
    (air.length ? `<div class="rel"><h3>${esc(tx('liSoon'))}</h3>${air.slice(0, more > 0 ? 3 : 4).map(a => `<p><b>${esc(a.title)}</b><span>${esc(airWhen(a.at))}</span></p>`).join('')}</div>` : ''));
  E('li').classList.toggle('strip', stripOn());
}

// ---------- what lies below the focused thing (Down) ----------
function more(t = tile()) {
  const id = t ? t.id : 'cont', air = anime.airing.slice(0, 3);
  if (id === 'cont' || id === 'anime') {
    if (!tiles.some(x => x.id === 'anime')) return null;
    // Anime: the new episodes stand above the row already, so below come the other started shows and the ways into the hub
    const items = id === 'cont' ? animeHome().slice(cont().it ? 1 : 0).slice(0, 3) : anime.items.filter(x => !x.fresh).slice(0, 3);
    if (id === 'anime') return items.length ? { h: tx('liGoOn'), peek: tx('liGoOn'), items, air: [] } : { h: tl(t, 'name'), peek: tx('liLib'), btn: [['list', tx('liSoon'), tx('liAllWeek'), () => libOpen('cal')], ['anime', tx('liLib'), anime.library ? tx('libShort', anime.library.shows) : '', () => libOpen('lib')]] };
    if (!items.length) return !air.length ? null : { h: tx('liSoon'), peek: tx('liPeekSoon'), btn: [['list', tx('liSoon'), air[0].title + ', ' + airWhen(air[0].at), () => libOpen('cal')], ['anime', tx('liLib'), anime.library ? tx('libShort', anime.library.shows) : '', () => libOpen('lib')]] };
    return { h: tx('liReady'), peek: air.length ? tx('liPeekEp', items.length) : tx('asEp', items.length), items, air };
  }
  if (id === 'gaming') {
    const ml = tiles.findIndex(x => x.id === 'moonlight');
    return { h: tl(t, 'name'), peek: tx('liPeekGame'), btn: [['gaming', tx('liSteam'), tx('liSteamS'), () => open()],
      ...(ml >= 0 ? [['moonlight', tx('liOther'), tx('liOtherS'), () => openAt(ml)]] : [])] };
  }
  if (id === 'musik') {
    const m = music(), on = m && m.state === 'playing';
    return { h: tl(t, 'name'), peek: tx('liPeekMusic'), btn: [[on ? 'pause' : 'play', on ? tx('liPauseM') : tx('liPlay'), m && m.title ? m.title + (m.artist ? ', ' + m.artist : '') : 'Spotify', playPause],
      ['musik', tx('liNp'), tx('liNpS'), np0], ['people', tx('liJam'), tx('liJamS'), () => { np0(); setTimeout(() => { if (np) jamKey(); }, 500); }]] };
  }
  return null;
}
const music = () => { const m = status.service && status.spotify; return m && m.source === SETUP.device && m.title ? m : null; };
async function playPause() {
  if (!music()) return open();                      // nothing loaded: like pressing the Music tile
  buzz('select');
  try { await invoke('np_cmd', { a: 'playpause' }); } catch (e) { toast('Spotify: ' + rmsg(e), 3500); }
}
const np0 = () => { buzz('select'); if (mini.shown) miniOpen(); else npShow(); };
function openAt(i) { s.c = i + 1; focus = i; s.lastId = tiles[i].id; open(); }

// ---------- home screen ----------
const fx = (r, c, cls, html) => `<div class="fx ${cls}" data-f="${r}-${c}">${html}</div>`;
const hint = h => h.map(([k, t]) => `<span><i>${k}</i><b>${esc(t)}</b></span>`).join('');
const DOWN = `<s>${g('down')}</s>`;                  // the small arrow on every tile that has more below (Down)
const put = (id, key, html) => { if (s.k[id] === key) return false; s.k[id] = key; E(id).innerHTML = html; return true; };
function update() {
  const t0 = tiles[focus], id0 = t0 ? t0.id : null;
  if (s.lastId !== null && id0 !== s.lastId) { s.c = focus + 1; s.r = 0; }   // another tile was chosen elsewhere (quick menu, preset)
  s.lastId = id0;
  if (s.c > tiles.length) s.c = tiles.length;
  const c = cont(), n = animeEpisodes(), hot = animeHome().some(animeNew);
  const list = tiles.map((t, i) => fx(0, i + 1, 'app' + (t.id === busyId ? ' busy' : ''), icon(t) + `<b>${esc(tl(t, 'name'))}</b>` + (more(t) ? DOWN : '') + (t.id === 'anime' && n ? `<em class="${hot ? 'new' : ''}">${n > 9 ? '9+' : n}</em>` : ''))).join('');
  const art = c.img ? `<img src="${esc(c.img)}" alt="">` : `<div class="big">${c.t ? icon(c.t) : ''}</div>`;
  put('li-apps', c.k + c.lab + !!more(null) + prefs.lang + list, fx(0, 0, 'cont', `<div class="pic">${art}<div class="lab">${c.neu ? `<em>${esc(tx('liNew'))}</em>` : ''}${esc(c.lab)}</div>${more(null) ? DOWN : ''}</div>`) + list);
  put('li-lit', s.k['li-apps'], E('li-apps').innerHTML.replace(/ data-f="[^"]*"/g, '').replace(/class="fx ([^"]*?) f"/g, 'class="fx $1"'));   // the same row in dark on light: Glide shows a moving window of it
  for (const id of ['li-apps', 'li-lit']) E(id).style.setProperty('--n', Math.max(1, tiles.length));
  place();
}
function heroNow() {
  const t = tile(); let h, p, q = '';
  if (t) {
    h = tl(t, 'name'); p = tl(t, 'line'); q = live(t);
    if (t.id === 'anime' && stripHas()) { const n = animeHome().length; p = n ? tx('liNewEps', n) : tx('liNoNew'); q = ''; }
    if (t.id === 'musik' && music()) { p = music().title + (music().artist ? ', ' + music().artist : ''); q = music().state === 'playing' ? tx('liNp') : tx('paused'); }
  } else { const c = cont(); h = c.title; p = c.line; q = c.neu ? tx('liNew') : ''; }
  const size = h.length > 44 ? 's' : h.length > 18 ? 'm' : 'l';
  return put('li-hero', [h, p, q, s.c].join('|'), `<div class="glide"><h1 class="${size}">${esc(h)}</h1><p class="p1">${esc(p)}</p><p class="p2">${esc(q)}</p></div>`);
}
// the old title leaves while the new one arrives: a copy that fades out in its old place
function heroOut() {
  const h = E('li-hero'), g0 = h.querySelector('.glide'); if (!g0) return null;
  const o = document.createElement('div'), h1 = g0.querySelector('h1'); o.className = 'hero0'; o.style.bottom = getComputedStyle(h).bottom;
  o.append(g0.cloneNode(true)); o.querySelector('h1').style.fontSize = getComputedStyle(h1).fontSize; o.querySelector('.p2').style.display = getComputedStyle(g0.querySelector('.p2')).display;
  return () => {
    document.querySelectorAll('.hero0').forEach(x => x.remove()); h.after(o);
    const dx = s.way === 'left' ? 1.6 : -1.6;
    o.animate([{ opacity: 1 }, { opacity: 0, transform: trans() === 'lift' ? 'none' : `translateX(${dx}rem)` }], { duration: s.ms * .3, easing: 'ease-out', fill: 'both' }).onfinish = () => o.remove();
  };
}
const below = m => m.btn ? m.btn.map(b => b[1]).join(', ') : m.peek;   // what Down leads to, by name
function place() {                                   // everything that depends on the focus
  if (!s.k['li-apps'] && !arrange) return update();   // just after arranging: the row must be drawn again first
  const m = more(), t = tile(), tr = mode(), gone = tr !== 'direct' && s.ms > 100 && (s.dir === 'left' || s.dir === 'right') && !s.r ? heroOut() : null;
  if (s.r === 'n') { if (!stripHas()) s.r = 0; else s.col = Math.max(0, Math.min(s.col, shelfNow().length - 1)); }
  drawStrip();
  if (s.r === 1 && !m) s.r = 0;
  if (m && s.r === 1) s.col = Math.min(s.col, (m.items || m.btn).length - 1);
  E('li').style.setProperty('--dx', s.dir === 'left' ? '-3.2rem' : s.dir === 'right' ? '3.2rem' : '0');
  E('li').dataset.way = s.way || 'right';
  if (heroNow() && gone) gone();
  put('li-more', m ? JSON.stringify([m.h, m.items, m.air, m.btn, prefs.lang]) : '', !m ? '' : `<h2>${esc(m.h)}</h2><div>` + (m.items
    ? m.items.map((x, i) => fx(1, i, 'card', `<div class="pic">${x.still || x.banner || x.cover ? `<img src="${esc(x.still || x.banner || x.cover)}" alt="">` : ''}</div><b>${esc(x.title)}</b><span>${animeNew(x) ? `<em>${esc(tx('liNew'))}</em> ` : ''}${esc(epLine(x))}</span>`)).join('') +
      (m.air.length ? `<div class="rel"><h3>${esc(tx('liSoon'))}</h3>${m.air.map(a => `<p><b>${esc(a.title)}</b><span>${esc(tx('airEp', a.ep))}, ${esc(airWhen(a.at))}</span></p>`).join('')}</div>` : '')
    : m.btn.map((b, i) => fx(1, i, 'bigb', g(b[0]) + `<div><b>${esc(b[1])}</b><span>${esc(b[2])}</span></div>`)).join('')) + '</div>');
  E('li').classList.toggle('down', s.r === 1);
  const up = !s.r && stripHas() ? tx(shelfNow().length ? 'liUp' : 'liSoon') : '', x = shelfNow()[s.col];
  const a = s.r === 'n' ? !x ? '' : tx(x.coming ? comingWay(x) ? 'liPage' : 'liFetch' : 'liPlay') : s.r ? (m.items ? tx('liPlay') : tx('liChoose')) : s.c ? tx('liOpen') : cont().it ? tx('liPlay') : tx('liOpen');
  put('li-foot', [a, s.r, up, m && below(m), prefs.lang, kbdMode].join('|'), (!s.r && (m || up) ? `<span class="l">${up ? `<span class="dn"><i>${g('up')}</i><b>${esc(up)}</b></span>` : ''}${m ? `<span class="dn"><i>${g('down')}</i><b>${esc(tx('liMore'))}: ${esc(below(m))}</b></span>` : ''}</span>` : '') + hint([...(a ? [['A', a]] : []), ['X', tx('liOptions')], ['Y', tx('liNp')], ...(s.r ? [['B', tx('liBack')]] : []), ['≡', tx('liMenu')]]));
  const bad = !status.service ? (status.ts || s.seen ? tx('liSvc') : '') : SETUP.ha && !status.ha ? tx('liOffline') : status.update ? tx('liUpd') : ''; if (status.service) s.seen = true;
  put('li-warn', bad, esc(bad));
  light(`${s.r}-${s.r ? s.col : s.c}`);
  const row = E('li-apps'), e = row.querySelector(`[data-f="0-${s.c}"]`);
  if (e) {
    const lit = E('li-lit'), W = row.clientWidth, x = e.offsetLeft, w = e.offsetWidth, st = lit.style;
    st.transform = row.style.transform = `translateX(${-Math.max(0, Math.min(Math.max(0, row.scrollWidth - W), x - W * .6))}px)`;
    if (tr === 'glide' || tr === 'curtain') {                            // the edge in front runs ahead, the one behind follows: the light stretches a little
      st.setProperty('--ll', x + 'px'); st.setProperty('--rr', W - x - w + 'px'); st.transformOrigin = x + w / 2 + 'px 50%';
      lit.dataset.way = s.way || 'right'; lit.classList.toggle('off', !!s.r);
    }
  }
  row.querySelectorAll('.fx').forEach((x, i) => x.classList.toggle('of', !!s.r && i === s.c));
}
function light(key) {
  const box = E('li'), old = box.querySelector('.fx.f'), e = box.querySelector(`[data-f="${key}"]`);
  if (old === e) return;
  if (old) old.classList.remove('f'); if (!e) return;
  e.classList.add('f'); if (key[0] !== '0' || (old && !old.dataset.f.startsWith('0')) || trans() === 'direct') flow(e, old); s.dir = '';
}
// the light flows from one thing to the next, in the direction that was pressed
const EDGE = { right: ['0 100% 0 0', '0 0 0 100%'], left: ['0 0 0 100%', '0 100% 0 0'], down: ['0 0 100% 0', '100% 0 0 0'], up: ['100% 0 0 0', '0 0 100% 0'] };
function flow(e, old) {
  const d = EDGE[s.dir]; if (!d || calm()) return;
  const r = parseFloat(getComputedStyle(e).borderRadius) || 0, ms = trans() === 'direct' ? 28 : e.dataset.f && e.dataset.f[0] === '0' && old && old.dataset.f && old.dataset.f[0] === '0' ? s.ms * .6 : 110;
  const run = (x, a, b, ms) => x.animate([{ opacity: 1, clipPath: `inset(${a} round ${r}px)` }, { opacity: 1, clipPath: `inset(${b} round ${r}px)` }], { duration: ms, easing: ms > 28 ? EASE : 'ease-out', pseudoElement: '::before' });
  run(e, d[0], '0 0 0 0', ms); if (old && old !== e && old.isConnected) run(old, '0 0 0 0', d[1], ms);
}
function key(b) {
  const m = more();
  if (b === 'lb') b = 'left'; if (b === 'rb') b = 'right';
  if (b === 'y') return np0();
  if (b === 'x') return options();
  if (s.r === 'n') {                                  // the new episodes above the row
    const L = shelfNow(), it = L[s.col];
    if (b === 'down' || b === 'b') { s.dir = 'down'; s.r = 0; buzz('tick'); return place(); }
    if (b === 'left' || b === 'right') {
      const k = s.col + (b === 'left' ? -1 : 1); if (k < 0 || k >= L.length) return buzz('edge');
      s.dir = b; s.col = k; buzz('tick'); return place();
    }
    if (b === 'a' && it) { press(); if (!it.coming) return animePlay(it); if (comingWay(it)) return showPage(it); fetchEp(it); }
    return b === 'up' ? buzz('edge') : undefined;
  }
  if (b === 'up' && !s.r && stripHas()) { s.dir = 'up'; s.r = 'n'; s.col = 0; buzz('tick'); return place(); }
  if (s.r) {
    const L = m ? m.items || m.btn : [];
    if (b === 'up' || b === 'b') { s.dir = 'up'; s.r = 0; buzz('tick'); return place(); }
    if (b === 'left' || b === 'right') {
      const k = s.col + (b === 'left' ? -1 : 1); if (k < 0 || k >= L.length) return buzz('edge');
      s.dir = b; s.col = k; buzz('tick'); return place();
    }
    if (b === 'a' && L[s.col]) { press(); return m.items ? animePlay(L[s.col]) : L[s.col][3](); }
    return;
  }
  if (b === 'left' || b === 'right') {
    const k = s.c + (b === 'left' ? -1 : 1);
    if (k < 0 || k > tiles.length) return buzz('edge');
    tempo(b); s.dir = b; s.c = k; buzz('tick');
    if (k) { focus = k - 1; s.lastId = prefs.focus = tiles[focus].id; savePrefs(); }
    place(); wpFocus(true); return;
  }
  if (b === 'down') { if (!m) return buzz('edge'); s.dir = 'down'; s.r = 1; s.col = 0; buzz('tick'); return place(); }
  if (b === 'a') {
    press();
    if (s.c) return open();
    const c = cont();
    if (c.it) return animePlay(c.it);
    const i = c.t ? tiles.findIndex(t => t.id === c.t.id) : -1;
    if (i >= 0) openAt(i);
  }
}
// aired, but no file yet: look for a release now instead of at the next automatic try
async function fetchEp(it) {
  buzz('select');
  try { await invoke('anime_dl', { id: it.id, mode: 'missing' }); toast(tx('cmStarted', it.ep), 2500); it.dl = { status: 'searching' }; place(); } catch (e) { buzz('edge'); toast(rmsg(e), 3500); }
  setTimeout(animeFetch, 4000); setTimeout(animeFetch, 15000);
}
function press() { const e = E('li').querySelector('.f'); if (e && !calm()) for (const x of [e, E('li-lit')]) { x.classList.add('press'); setTimeout(() => x.classList.remove('press'), 130); } }
// fresh start, TV switched on, woken from black: Continue is lit
function first() { s.c = 0; s.r = 0; s.dir = ''; if (tiles.length && !E('li').hidden) { place(); wpFocus(true); } }

// ---------- arranging apps (Options -> Move, Settings -> Apps) ----------
function arrangeRender() {
  E('li').dataset.tr = 'direct';   // arranging moves the tiles themselves, without the travelling light
  const a = arrange, t = a.list[a.idx]; s.k = {}; s.r = 0; E('li').classList.remove('down');
  E('li-apps').style.setProperty('--n', a.list.length);
  E('li-apps').innerHTML = a.list.map((x, i) => `<div class="fx app${i === a.idx ? ' f' : ''}${a.hidden.has(x.id) ? ' off' : ''}${i === a.idx && a.grab ? ' grab' : ''}">${icon(x)}<b>${esc(tl(x, 'name'))}</b></div>`).join('');
  E('li-apps').style.transform = '';
  E('li-hero').innerHTML = `<h1 class="l">${esc(t ? tl(t, 'name') : '')}</h1><p class="p1">${esc(a.grab ? tx('liMoveHelp') : tx('arrange'))}</p><p class="p2">${t && a.hidden.has(t.id) ? esc(tx('hidden')) : '&nbsp;'}</p>`;
  E('li-more').innerHTML = '';
  E('li-foot').innerHTML = hint(a.grab ? [['←→', tx('liMove')], ['A', tx('liDrop')]] : [['A', tx('liGrab')], ['Y', tx('liShow')], ['B', tx('liSave')]]);
}

// ---------- options (X): everything else the lit thing can do, in words ----------
function options() {
  const m = more(), t = tile(); buzz('select');
  if (s.r === 'n' && shelfNow()[s.col]) return openOpt(epOpts(shelfNow()[s.col]));
  if (s.r && m && m.items) return openOpt(epOpts(m.items[s.col]));
  if (!t) { const c = cont(); if (c.it) return openOpt(epOpts(c.it)); if (c.t) return openOpt(appOpts(c.t)); return; }
  openOpt(appOpts(t));
}
const showPage = it => { libOpen('home'); hubOpen({ id: it.id, title: it.title, cover: it.cover, banner: it.banner, color: it.color }); };
const epOpts = it => ({ t: it.title, sub: epLine(it), rows: [
  it.coming ? { ic: 'load', n: tx('liFetch'), sub: comingText(it).replace(/ · /g, ', '), act: () => fetchEp(it) } : { ic: 'play', n: tx('liPlay'), act: () => animePlay(it) },
  { ic: 'list', n: tx('liPage'), sub: tx('liPageS'), act: () => showPage(it) },
  { ic: 'load', n: tx('liNotes'), v0: anime.notes.length || '', act: () => libOpen('notes') },
  { ic: 'anime', n: tx('liLib'), act: () => libOpen('lib') }] });
function appOpts(t) {
  const i = tiles.findIndex(x => x.id === t.id), bg = ROWS.find(r => r.n === 'tileWpRow');
  const rows = [];
  if (t.id === 'anime') rows.push({ ic: 'anime', n: tx('liLib'), act: () => libOpen('lib') }, { ic: 'load', n: tx('liNotes'), v0: anime.notes.length || '', act: () => libOpen('notes') }, ...(SETUP.downloads ? [{ ic: 'down', n: tx('liDl'), act: () => { libOpen('dl'); dlLoad(); } }] : []));
  if (t.id === 'musik' && music() && music().state === 'playing') rows.push({ ic: 'stop', n: tx('liStopM'), act: () => ovMusicStop() });
  if (i >= 0) rows.push(
    { ic: 'move', n: tx('liMove'), act: () => { startArrange(); arrange.idx = arrange.list.findIndex(x => x.id === t.id); arrange.grab = arrange.quick = true; renderArrange(); } },
    { ic: 'pic', n: tx('liPic'), v: () => { const f = focus; focus = i; const v = bg.v(); focus = f; return v; }, cyc: d => { const f = focus; focus = i; bg.cyc(d); focus = f; savePrefs(); } },
    { ic: 'pen', n: tx('liEdit'), act: () => editTile(t) },
    { ic: 'eye', n: tx('liHide'), act: () => hide(t) });
  return { t: tl(t, 'name'), sub: t.voice ? tx('voiceHint', t.voice) : tl(t, 'line'), rows };
}
async function hide(t) {
  if (tiles.length < 2) { toast(tx('oneVisible'), 3000); return; }
  try { await invoke('save_tiles', { order: allTiles.map(x => x.id), hidden: [...hiddenNow(), t.id] }); toast(tx('liHidden', tl(t, 'name')), 4000); } catch (e) { toast(rmsg(e), 4500); return; }
  await loadConfig();
}
function openOpt(p) { s.opt = { i: 0, ...p }; optRender(); }
function optRender(still) {
  const el = E('li-opt'), p = s.opt;
  if (!p) {
    if (el.hidden) return;
    const done = () => { if (!s.opt) el.hidden = true; };
    if (calm()) return done();
    el.lastElementChild.animate([{}, { transform: 'translateX(6rem)', opacity: 0 }], { duration: 160, easing: 'ease-out', fill: 'forwards' });
    el.animate([{}, { opacity: 0 }], { duration: 160, fill: 'both' }).onfinish = function () { done(); this.cancel(); };
    return;
  }
  el.hidden = false; el.classList.toggle('still', !!still);
  const r0 = p.rows[p.i];
  el.innerHTML = `<div class="veil"></div><div class="pan"><div class="shift"><h2>${esc(p.t)}</h2><p class="sub">${esc(p.sub || '')}</p><div class="rc"><div class="rl">${p.rows.map((r, i) =>
    `<div class="fx pr${i === p.i ? ' f' : ''}">${g(r.ic)}<div>${esc(r.n)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</div>${r.cyc ? `<b>‹ ${esc(r.v())} ›</b>` : r.v0 ? `<b class="cnt">${esc(r.v0)}</b>` : ''}</div>`).join('')}</div></div></div>
    <div class="li-foot">${hint([r0.cyc ? ['←→', tx('liChange')] : ['A', tx('liChoose')], ['B', tx('liClose')]])}</div></div>`;
  const rc = el.querySelector('.rc'), rl = rc.firstElementChild, f = rl.querySelector('.f'), room = innerHeight * .9 - rc.offsetTop;   // long lists scroll with the light
  if (rl.offsetHeight > room) { rc.style.height = room + 'px'; rc.classList.add('cut'); rl.style.transform = `translateY(${-Math.max(0, Math.min(rl.offsetHeight - room, f.offsetTop - room * .42))}px)`; }
  if (still && (s.dir === 'up' || s.dir === 'down')) { flow(el.querySelector('.f')); s.dir = ''; }
}
function optKey(b) {
  const p = s.opt, r = p.rows[p.i], n = p.rows.length;
  if (b === 'b' || b === 'x' || b === 'menu' || b === 'view' || b === 'guide') { s.opt = null; return optRender(); }
  if (b === 'up' || b === 'down') { s.dir = b; p.i = (p.i + (b === 'up' ? n - 1 : 1)) % n; buzz('tick'); return optRender(1); }
  if ((b === 'left' || b === 'right' || b === 'a') && r.cyc) { r.cyc(b === 'left' ? -1 : 1); buzz('tick'); return optRender(1); }
  if (b === 'a') { s.opt = null; E('li-opt').hidden = true; buzz('select'); r.act(); }
}

// ---------- settings: five groups instead of one list of 28 rows ----------
const TR = Object.keys(TRANS);
const own = {
  liTrans: { n: 'liTrans', sub: () => tx('liTransS')[TR.includes(prefs.trans) ? prefs.trans : 'glide'], v: () => tx('liTransV')[TR.includes(prefs.trans) ? prefs.trans : 'glide'], cyc: d => { prefs.trans = TR[(TR.indexOf(TR.includes(prefs.trans) ? prefs.trans : 'glide') + d + TR.length) % TR.length]; s.ms = 0; } },
  liMotion: { n: 'liMotion', s: 'liMotionS', v: () => tx('liMotionV')[prefs.motion === 'calm' ? 1 : 0], cyc: () => { prefs.motion = prefs.motion === 'calm' ? 'full' : 'calm'; document.body.classList.toggle('li-calm', calm()); } },
  liGrade: { n: 'liGrade', s: 'liGradeS', v: () => tx('onOff')[prefs.grade ? 1 : 0], cyc: () => { prefs.grade = !prefs.grade; grade(); } },
  liRest: { n: 'liRest', s: 'liRestS', v: () => tx('liRestV', restAfter()), cyc: d => { const L = [0, 45, 90]; prefs.rest = L[(L.indexOf(restAfter()) + d + 3) % 3]; } },
  pads: { n: () => padsTitle(), s: 'padsAdd', act: () => PD.open() },
  updRow: { n: 'updRow', s: 'updSub', act: () => updateNow(), when: () => !!status.update },
  liBoot: { n: 'liBoot', sub: () => tx('liBootT')[prefs.bootStyle], v: () => tx('liBootV')[prefs.bootStyle], cyc: d => { prefs.bootStyle = BOOTS[(BOOTS.indexOf(prefs.bootStyle) + d + BOOTS.length) % BOOTS.length]; delete prefs.bootAnim; savePrefs(); }, act: () => bootShow(), does: 'liPlay' },
  liPrev: { n: 'liPrev', sub: () => tx('liPrevS'), act: () => bootShow(), does: 'liPlay', when: () => prefs.bootStyle !== 'off' },
  liSound: { n: 'liSound', s: 'liSoundS', v: () => tx('liSoundV')[sound()], cyc: d => { prefs.bootSound = SOUNDS[(SOUNDS.indexOf(sound()) + d + SOUNDS.length) % SOUNDS.length]; playSound(); } },
};
const restAfter = () => [0, 45, 90].includes(prefs.rest) ? prefs.rest : 45;
const CATS = [['styleRow', 'accent', 'liTrans', 'liMotion', 'lang'], ['background', 'tileWpOnRow', 'liGrade', 'liRest', 'wpSpeedRow', 'rainRow', 'prevTod', 'prevWx'],
  ['albumAccRow', 'vizRow', 'vizBgRow', 'vizFxRow', 'jamEnd'], ['preset', 'saveLook', 'newPreset', 'arrange', 'newTile'], ['liBoot', 'liPrev', 'liSound', 'pads', 'rumbleRow', 'screenOff', 'reload', 'restart', 'updRow', 'setupRow']];
const rowsOf = c => CATS[c].map(n => own[n] || ROWS.find(r => r.n === n)).filter(r => r && (!r.when || r.when()));
function openSet(cat = 0, r = -1) { menu = 0; s.set = { cat, r }; presetSel = Math.max(0, presets.findIndex(p => p.name === prefs.preset)); sheetRender(); }
function sheetRender() {
  const el = E('li-set'), fresh = el.hidden, q = s.set;
  if (menu < 0 || !q) { el.hidden = true; document.body.classList.remove('li-set-on'); return; }
  el.hidden = false; document.body.classList.add('li-set-on');
  const rows = rowsOf(q.cat), cur = rows[q.r];
  el.innerHTML = `<div class="shift${fresh ? ' fresh' : ''}"><h1>${esc(tx('liSet'))}</h1><div class="cats">${tx('liCats').map((t, i) => `<div class="fx${i === q.cat ? ' on' : ''}${i === q.cat && q.r < 0 ? ' f' : ''}">${esc(t)}</div>`).join('')}</div>
    <div class="rows">${rows.map((r, i) => `<div class="fx pr${i === q.r ? ' f' : ''}"><div>${esc(txt(r.n))}</div>${r.slider ? `<i class="bar"><i style="width:${(r.slider() * 100).toFixed(1)}%"></i></i>` : ''}${r.v ? `<b>‹ ${esc(r.v())} ›</b>` : ''}</div>`).join('')}</div></div>
    <div class="li-foot"><span class="l"><b>${esc(cur ? (cur.sub ? cur.sub() : cur.n === 'styleRow' ? tx('liStyleS') : cur.n === 'wpSpeedRow' ? tx('liSpeedS') : txt(cur.s)) : '')}</b></span>${hint([...(cur ? [cur.cyc ? ['←→', tx('liChange')] : null, cur.act || cur.a || !cur.cyc ? ['A', tx(cur.does || 'liDo')] : null].filter(Boolean) : [['A', tx('liOpen')]]), ['B', tx('liBack')]])}</div>`;
  if (s.dir) { const f = el.querySelector('.f'); if (f) flow(f); s.dir = ''; }
}
async function setKey(b) {
  const q = s.set, rows = rowsOf(q.cat), n = q.r < 0 ? CATS.length : rows.length;
  if (b === 'menu' || b === 'view') { menu = -1; return sheetRender(); }
  if (b === 'up' || b === 'down') {
    const d = b === 'up' ? n - 1 : 1; s.dir = b; buzz('tick');
    if (q.r < 0) q.cat = (q.cat + d) % n; else q.r = (q.r + d) % n;
    return sheetRender();
  }
  if (q.r < 0) {
    if (b === 'a' || b === 'right') { s.dir = 'right'; q.r = 0; buzz('tick'); } else if (b === 'b') menu = -1;
    return sheetRender();
  }
  const r = rows[q.r];
  if (b === 'b' || (b === 'left' && !r.cyc)) { s.dir = 'left'; q.r = -1; buzz('tick'); return sheetRender(); }
  if ((b === 'left' || b === 'right') && r.cyc) buzz('tick');
  await menuDo(r, b);
  if (!licht() && menu >= 0) { E('li-set').hidden = true; document.body.classList.remove('li-set-on'); s.set = null; menu = ROWS.findIndex(x => x.n === 'styleRow'); sheet(); return; }
  if (licht()) sheetRender();
}

// ---------- apps open out of the lit tile and fold back into it ----------
function rect() {
  const e = np ? null : lib ? document.querySelector('#la .fx.f') : !E('li').hidden && E('li').querySelector('.fx.f'); if (!e) return null;
  const q = e.getBoundingClientRect();
  return q.width ? `inset(${q.top}px ${innerWidth - q.right}px ${innerHeight - q.bottom}px ${q.left}px round 1.6rem)` : null;
}
function grow() {
  const el = E('launch'), r = rect(); if (calm()) return;
  if (!r) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 }); return; }
  el.animate([{ clipPath: r, background: getComputedStyle(document.body).getPropertyValue('--lit') || '#d2cec6' }, { background: '#0a0908', offset: .6 }, { clipPath: 'inset(0px 0px 0px 0px round 0px)', background: '#000' }], { duration: 440, easing: 'cubic-bezier(.3,.9,.25,1)' });
  const b = el.querySelector('.l-box'); if (b) b.animate([{ opacity: 0 }, { opacity: 0, offset: .4 }, { opacity: 1 }], { duration: 440 });
}
function fold() {
  const r = rect(); if (!r || calm()) return;
  const d = document.createElement('div'); d.className = 'li-fold'; document.body.append(d);
  d.animate([{ clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 }, { opacity: 1, offset: .7 }, { clipPath: r, opacity: 0 }], { duration: 420, easing: EASE, fill: 'both' }).onfinish = () => d.remove();
}

// ---------- start-up: seven animations (ui/liboot.js, ui/liboots.js; "classic" is the one below), each ends on the lit card ----------
const HOLD = 1100;   // the TV needs about a second to show the HDMI picture
const BOOT = ['light', 'corona', 'flaps', 'window', 'drops', 'strings', 'classic'], BOOTS = ['random', ...BOOT, 'off'], SOUNDS = ['match', 'projector', 'felt', 'glass', 'off'];
function bootInit() { if (BOOTS.includes(prefs.bootStyle)) return; prefs.bootStyle = prefs.bootAnim === false ? 'off' : 'random'; if (prefs.bootStyle !== 'off' && prefs.bootSound !== 'off') prefs.bootSound = 'match'; savePrefs(); }   // settings from before there was a choice
const sound = () => SOUNDS.includes(prefs.bootSound) ? prefs.bootSound : 'match';
// random: any of them, but never the same one twice in a row
function bootPick() { if (prefs.bootStyle !== 'random') return prefs.bootStyle; const L = BOOT.filter(x => x !== prefs.bootLast); prefs.bootLast = L[Math.floor(Math.random() * L.length)]; savePrefs(); return prefs.bootLast; }
let au = null;
// a gentle touch, not a fanfare: the sounds made for one animation are mastered to -28 LUFS, the three older ones are turned down to the same level
function playSound(style = prefs.bootStyle) {
  if (au) au.pause(); if (sound() === 'off') return null;
  const own = sound() === 'match', f = !own ? sound() : style === 'classic' ? 'projector' : BOOT.includes(style) ? style : 'light';
  au = new Audio(`sounds/${f}.mp3`); au.volume = ['projector', 'felt', 'glass'].includes(f) ? .38 : 1; au.play().catch(e => invoke('ui_log', { msg: 'start-up sound: ' + e }).catch(() => {})); return au;
}
// a line of light, the name, the picture opens, the line becomes the lit card
function bootClassic(el, an, card) {
  el.innerHTML = '<div class="h t"><div><b>Couch OS</b></div></div><div class="h d"></div><i></i>';
  const [top, low, line] = el.children, name = top.querySelector('b'), C = 'cubic-bezier(.7,0,.2,1)', U = innerWidth / 1920, r = card.getBoundingClientRect(), px = v => v * U + 'px';
  an(line, [{ transform: 'scaleX(0)', opacity: 0 }, { opacity: 1, offset: .25 }, { transform: 'scaleX(1)', opacity: 1 }], 120, 900);
  an(name, [{ transform: 'translateY(112%)' }, { transform: 'none' }], 420, 700);
  an(top, [{ transform: 'none' }, { transform: 'translateY(-101%)' }], 1400, 800, C);
  an(low, [{ transform: 'none' }, { transform: 'translateY(101%)' }], 1400, 800, C);
  an(name, [{ opacity: 1 }, { opacity: 0 }], 1500, 380, 'ease-in');
  an(line, [{ left: px(510), top: px(538), width: px(900), height: px(4), borderRadius: px(2) }, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: px(16) }], 1400, 700, C);
  an(line, [{ opacity: 1 }, { opacity: 0 }], 2060, 260, 'ease-out');
}
// most pictures late twice in a row (single hiccups do not count): fewer lines from the next start on (kept per animation)
function bootPace(style, h, d) {
  if (d.length < 60) return; d.sort((a, b) => a - b); const mid = d[d.length >> 1], p95 = d[Math.floor(d.length * .95)], low = [1080, 810].find(x => x < h);
  const late = mid > 19 && low, n = prefs.bootLate = prefs.bootLate || {}, slow = late && n[style]; if (late || n[style]) { n[style] = late && !slow ? 1 : 0; if (slow) (prefs.bootH = prefs.bootH || {})[style] = low; savePrefs(); }
  invoke('ui_log', { msg: `start-up ${style} ${h} lines: ${mid.toFixed(1)} ms a picture, 95 % within ${p95.toFixed(1)} ms${slow ? `, ${low} lines from now on` : ''}` }).catch(() => {});
}
// preview from the settings: plays the choice right away and returns to the same row; any button ends it early
function bootShow() { if (prefs.bootStyle === 'off') return; const { cat, r } = s.set; menu = -1; sheetRender(); boot(true); s.back = { cat, r }; }
// test = started from the settings: no waiting for the TV, and the sound comes even while music plays
function boot(test) {
  test = test === true; if (s.boot) s.boot(); wake(); first();
  const style = bootPick(), anim = style !== 'off' && !calm(), hold = test ? 250 : HOLD; if (style === 'off' && (test || ['off', 'match'].includes(sound()))) return;
  const el = document.createElement('div'), all = [], T = [], t0 = performance.now(), px = v => v * innerWidth / 1920 + 'px', card = E('li').querySelector('.cont'), bar = E('sbar');
  el.id = 'li-boot'; el.innerHTML = '<div class="h t"></div><div class="h d"></div>'; document.documentElement.append(el);
  let music0 = false, snd = null, raf = 0, room = null, len = anim ? 2450 : 600;
  const end = s.boot = () => { if (s.boot !== end) return; s.boot = null; T.forEach(clearTimeout); cancelAnimationFrame(raf); all.forEach(x => x.cancel()); if (room) room.end(); el.remove();
    const q = s.back; s.back = null; if (q && menu < 0 && !np && !lib && !launching && !ov) openSet(q.cat, q.r);
    if (bar.parentNode !== document.body) { bar.removeAttribute('style'); document.body.append(bar); }
    if (snd && !snd.ended && performance.now() - t0 < hold + len - 700) { const v = snd.volume / 8, h = setInterval(() => { if (snd.volume > v) snd.volume -= v; else { snd.pause(); clearInterval(h); } }, 25); } };
  // times count from the moment the TV shows the picture, however long the preparation took
  const an = (e, kf, delay, duration, easing = EASE) => { if (e) all.push(e.animate(kf, { delay: t0 + hold + delay - performance.now(), duration, easing, fill: 'both' })); };
  const home = (L, still) => {   // the rest of the home screen comes in around the card, which is lit at L
    an(card, [{ opacity: 0 }, { opacity: 1 }], L, 1, 'linear'); an(E('li-lit'), [{ opacity: 0 }, { opacity: 1 }], L, 1, 'linear');
    E('li').querySelectorAll('.app').forEach((e, i) => still ? an(e, [{ opacity: 0 }, { opacity: 1 }], 3765 + i * 45, 330, 'ease-in-out') : an(e, [{ opacity: 0, transform: `translateY(${px(80)})` }, { opacity: 1, transform: 'none' }], L - 420 + i * 40, 600));
    [[E('li-hero'), L - 160], [E('clock'), L - 80], [E('li-foot'), L]].forEach(([e, t]) => an(e, [{ opacity: 0 }, { opacity: 1 }], t, 460, 'ease-out'));
  };
  const plain = () => { bootClassic(el, an, card); home(2060); };
  if (!anim) an(el, [{ opacity: 1 }, { opacity: 0 }], 0, 500, 'linear');
  else if (style === 'classic') plain();
  else {
    const go = () => {
      if (s.boot !== end) return;
      const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), d = document.createElement('i'), h = (prefs.bootH || {})[style] || 1080, ms = [];
      d.style.background = 'var(--lit)'; document.body.append(d); g.fillStyle = getComputedStyle(d).backgroundColor; d.remove(); g.fillRect(0, 0, 1, 1); const lit = [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
      try { room = LiBoots[style]({ card: card.getBoundingClientRect(), tiles: [...E('li').querySelectorAll('#li-apps .app')].map(e => e.getBoundingClientRect()), radius: 16 * innerWidth / 1920, lit, height: h }); if (room) room.frame(0); }
      catch (e) { invoke('ui_log', { msg: 'start-up ' + e }).catch(() => {}); if (room) room.end(); room = null; document.querySelectorAll('#lb-room, #lb-field, #lb-dark').forEach(x => x.remove()); document.body.style.transform = ''; }
      if (!room) return plain();   // no WebGL2: the classic one needs none
      if (document.body.style.transform) { const c = getComputedStyle(bar); bar.style.fontFamily = c.fontFamily; document.documentElement.append(bar); }   // the page itself is scaled: "Soundbar is restarting" stays readable above it
      home(room.land * 1000, room.ui === 'still'); len = room.dur * 1000; let last = 0;
      const step = () => { const now = performance.now(), t = (now - t0 - hold) / 1000; if (t >= 0) { if (el.isConnected) el.remove(); room.frame(t); if (last) ms.push(now - last); last = now; } if (t < room.dur) raf = requestAnimationFrame(step); else { bootPace(style, h, ms); end(); } };
      raf = requestAnimationFrame(step); T.push(setTimeout(end, t0 + hold + len + 1500 - performance.now()));   // even if no picture is drawn (screen off)
    };
    Promise.race([document.fonts.load('700 300px "Mona Sans"', 'Couch OS'), new Promise(r => setTimeout(r, 600))]).then(go, go);
  }
  // an app, the hub or the music view came first (voice scene): no start-up over it. Silent when music plays or the TV is off.
  if (!test) invoke('get_status').then(x => { music0 = !!(x && x.spotify && x.spotify.state === 'playing') || !(x && x.tv && x.tv !== 'off'); }).catch(() => {});
  const over = () => np || lib || launching || ov;
  T.push(setTimeout(() => { if (over()) return end(); if (test || !music0 && !(status.spotify && status.spotify.state === 'playing')) snd = playSound(style); }, hold));
  for (let t = 450; t < 6000; t += 450) T.push(setTimeout(() => { if (over()) end(); }, hold + t));
  if (!anim || style === 'classic') T.push(setTimeout(end, hold + len));
}

// ---------- OLED: rest view, shifting pixels, dimming ----------
const homeShown = () => licht() && !PD.on() && !np && !lib && menu < 0 && !ed && !osk && !arrange && !launching && !ov && !s.opt && !ask && !s.boot && focused;
function wake() { if (!s.rest) return false; s.rest = false; document.body.classList.remove('li-rest'); delete document.body.dataset.spot; return true; }
let spot = 0;
setInterval(() => {
  if (!licht()) { if (s.rest) wake(); return; }
  const idleS = (Date.now() - lastInput) / 1000, want = restAfter() > 0 && idleS >= restAfter() && homeShown();
  if (want && !s.rest) { s.rest = true; spot = 0; s.restAt = Date.now(); document.body.classList.add('li-rest'); document.body.dataset.spot = 0; }
  else if (!want && s.rest) wake();
}, 1000);
// rest view: the clock moves to another corner every minute
setInterval(() => {
  if (!s.rest) return;
  E('clock').classList.add('hop');
  setTimeout(() => { if (s.rest) { spot = (spot + 1 + Math.floor(Math.random() * 3)) % 4; document.body.dataset.spot = spot; } E('clock').classList.remove('hop'); }, 1300);
}, 60000);
// the whole interface and the picture move a few pixels every 40 s (a step, not an endless animation: no GPU load)
let orbit = 0, wpOrbit = 0;
function shift() {
  orbit = (orbit + 1) % 12; const a = orbit * Math.PI / 6, R = orbit % 2 ? .7 : .4, st = document.documentElement.style;
  wpOrbit = (wpOrbit + 1) % 48; st.setProperty('--wx', Math.round(Math.cos(wpOrbit * Math.PI / 24) * 7)); st.setProperty('--wy', Math.round(Math.sin(wpOrbit * Math.PI / 24) * 4));   // the wallpaper: one pixel at a time
  st.setProperty('--ox', (Math.cos(a) * R).toFixed(2) + 'rem'); st.setProperty('--oy', (Math.sin(a) * R).toFixed(2) + 'rem');
}
setInterval(() => { if (licht()) shift(); }, 40000);

// ---------- live wallpapers: a still at once, the film when the focus rests ----------
// Every wallpaper's first picture waits in memory, ready to draw (2560 wide). Moving the focus shows that still within
// 50 ms (the stage, ui/stage.js, fades from one to the other); only when the focus rested LIVE_MS the film is loaded into the one <video> that
// exists, starts at that same first picture and the still fades away over it. So no press ever waits for a film, and
// nothing that is still being opened can be thrown away under it (that was the "Picture not readable" message, 2026-12-18).
// The whole film is read first (about 1 s per 100 MB), then played from memory: streaming it through Tauri's asset
// protocol starved 4K films (4-30 of 60 pictures a second). More than one <video> made the decoder hang.
const SWAP_MS = 28, LIVE_MS = 450, PIC_H = STAGE_H, BLOBS = 10;
let copies = {}, lite = new Set(), direct = false, gen = 0, liveT = 0, vid = null, vfile = '', vgen = 0, cv = null, stage = null, stageT = 0;
const pics = new Map(), blobs = new Map();
async function loadCopies() { try { copies = (await invoke('wallpaper_play')) || {}; } catch (e) { return; } if (licht()) stills(); }
const path = f => T.core.convertFileSrc(f, 'wall');   // walls.rs: whole files or any part of them
function file(name) { const c = copies[name]; return c ? 'play\\' + (lite.has(name) && c.lite ? c.lite : c.play) : name; }
const grab = f => fetch(path(f)).then(r => { if (!r.ok) throw r.status; return r.blob(); });
// a film in pieces: one read of 100 MB and more stopped the whole picture for about 110 ms (measured 2026-12-19)
const PIECE = 4 << 20;
async function grabFilm(f) {
  const parts = []; let at = 0, all = 1;
  while (at < all) {
    const r = await fetch(path(f), { headers: { range: `bytes=${at}-${at + PIECE - 1}` } });
    if (!r.ok) throw r.status; const b = await r.blob(); if (r.status !== 206) return b;
    all = +(r.headers.get('content-range') || '').split('/')[1]; if (!all || !b.size) throw 'range'; parts.push(b); at += b.size;
    await new Promise(z => setTimeout(z, 4));
  }
  return new Blob(parts, { type: 'video/mp4' });
}
// the films of all tiles are read ahead, one by one, while nobody presses anything (usually long before the TV is on)
let ahead = false;
setInterval(async () => {
  if (ahead || !licht() || np || lib || launching || status.stream || Date.now() - lastInput < 8000) return;
  const n = [...new Set([null, ...tiles].map(t => mediaName(wpFor(t))))].find(x => x && VIDEO_RE.test(x) && copies[x] && !blobs.has(file(x)));
  if (!n) return; ahead = true; try { await warm(n); } catch (e) { } ahead = false;
}, 3000);
// the still of a wallpaper on the stage: prepared file (first picture of the film), the picture itself, or the one a drawn
// wallpaper came with (later: its last picture)
const stillKey = m => { if (m.startsWith('draw:')) return m; const n = mediaName(m), c = copies[n]; return !n ? null : VIDEO_RE.test(n) ? c && c.pic ? 'play\\' + c.pic : null : n; };
const stillUrl = k => !k.startsWith('draw:') ? path(k) : isLoop(k.slice(5)) ? loopFile(k.slice(10) + '\\still.jpg') : 'wanderer.jpg';
function pic(k) {                                    // {ok} when it is there; .p = promise of true (there) or false (not readable)
  if (!k) return { ok: false, p: Promise.resolve(false) };
  let e = pics.get(k); if (e) return e;
  const st = stage; e = { ok: false }; pics.set(k, e);
  e.p = st.load(k, stillUrl(k)).then(() => (e.ok = true)).catch(() => { if (pics.get(k) === e) pics.delete(k); return false; });
  return e;
}
// all stills of the row, one after the other while nothing else happens; stills nobody needs any more are freed
let stillsT = 0;
function stills() {
  clearTimeout(stillsT);
  stillsT = setTimeout(async () => {
    const st = stage, keep = new Set([stillKey(curWp), 'video']);
    for (const m of new Set([null, ...tiles].map(t => wpFor(t)))) {
      const k = stillKey(m); if (!k || !licht() || !st || st !== stage) continue; keep.add(k); if (pics.has(k)) continue;
      while (Date.now() - lastInput < 400) await new Promise(z => setTimeout(z, 100));   // never while somebody presses
      if (st !== stage) return; await pic(k).p;
    }
    if (st && st === stage) for (const k of st.keys()) if (!keep.has(k) && k !== stillKey(curWp)) { pics.delete(k); st.drop(k); }
  }, 120);
}
function warm(name) {                                // the film as data in memory
  const f = file(name); let b = blobs.get(f);
  if (!b) { b = grabFilm(f).catch(() => grab(f)).then(x => URL.createObjectURL(x)); b.catch(() => blobs.delete(f)); }
  blobs.delete(f); blobs.set(f, b);
  for (const [k, p] of [...blobs]) { if (blobs.size <= BLOBS) break; if (k === f || k === vfile) continue; blobs.delete(k); p.then(u => URL.revokeObjectURL(u), () => {}); }
  return b;
}
const el0 = (tag, box) => { const e = document.createElement(tag); box.append(e); return e; };
function setup() {
  if (stage) return; const box = E('wv'); box.replaceChildren(); if (!E('li-shade').querySelector('canvas')) shadeInto(E('li-shade').children);
  vid = el0('video', box); vid.muted = vid.loop = vid.playsInline = true; vid.preload = 'auto';
  const c = cv = el0('canvas', box); c.className = 'st'; pics.clear(); wallTried.clear();
  c.addEventListener('webglcontextlost', () => {
    if (c !== cv) return; wallLog('stage: graphics reset, starting again'); const m = curWp; dropStage(); curWp = ''; wpMediaName = null;
    setTimeout(() => { if (licht() && !curWp) { show(m, false); stills(); } }, 2000);
  });
  delete prefs.loopsH; delete prefs.loopsFps; delete prefs.picFps; delete prefs.picH;   // measured with the engine before ui/stage.js
  const opt = { busy, height: PIC_H, fps: 120, moving: () => Date.now() - lastInput < 1500, onslow: (f, m) => wallLog(`${f} pictures a second for ${m} min, then another try`), onsize: h => wallLog(`pictures came late, ${h} lines for some minutes`) };
  stage = Stage(c, opt); wallLog(stage.plain ? 'stage: no WebGL 2, plain pictures' : 'stage: ready');
}
function dropStage() { const st = stage; stage = cv = null; stageOn = false; clearTimeout(stageT); document.body.classList.remove('wv-lit'); pics.clear(); if (st) st.destroy(); }
function alpha(e, to, ms) {                          // fade an element; a running fade goes on from where it is
  const from = e.op === undefined ? 0 : +getComputedStyle(e).opacity; if (e.an) e.an.cancel(); e.an = null; e.op = to; e.style.visibility = 'visible'; e.style.opacity = to;
  const end = () => { if (e.op === 0) e.style.visibility = 'hidden'; };
  if (!ms || from === to) return end();
  e.an = e.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing: ms > 28 && to ? 'cubic-bezier(.33,1,.68,1)' : 'linear' }); e.an.onfinish = end;
}
// The stage covers everything (stageOn) or it is away and a film, Wanderer or a drawn scene shows itself. Only while it covers
// everything does it draw the shade; on its way in and out the layers in #li-shade do.
let stageOn = false;
function light0(on) { if (stage.plain) return; stage.light(on); document.body.classList.toggle('wv-lit', on); }
function paint(key, ms, how) {
  const d = s.way === 'left' ? -1 : 1, move = ms > 100 ? how : ''; clearTimeout(stageT); wpMedia = cv; shades();
  if (stageOn && cv.op === 1) return stage.go(key, ms, move, d);
  stageOn = true; const seen = cv.op !== undefined && cv.style.visibility === 'visible'; stage.go(key, seen ? ms : 0, seen ? move : '', d);
  if (!seen && move === 'curtain') { alpha(cv, 1, 0); cv.an = cv.animate([{ clipPath: d > 0 ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }], { duration: ms, easing: 'cubic-bezier(.3,.7,.1,1)' }); }
  else alpha(cv, 1, ms);
  stageT = setTimeout(() => { if (!stageOn || !stage) return; light0(true); vid.style.visibility = 'hidden'; }, ms + 40);
}
function stageAway(ms) { if (!cv) return; clearTimeout(stageT); stageOn = false; light0(false); if (cv.op !== 0) alpha(cv, 0, ms); }
// which shade is wanted right now (licht.css says the same for the layers)
function shades() {
  const li = E('li').classList, b = document.body.classList, set = b.contains('li-set-on');
  stage.shade(li.contains('down') ? 2 : li.contains('strip') ? 1 : 0, calm() ? 1 : s.ms || 28, set || s.rest || idleLevel > 0 ? 0 : 1, set ? 200 : 900);
}
const showVideo = ms => { stageAway(ms); wpMedia = vid; vid.playbackRate = wpSpeed(); watch.el = hang.el = null; };
function show(m, fade) {
  setup();
  const name = mediaName(m); if (m === curWp && name === wpMediaName) return;
  const was = direct, how = trans(), ms = !fade || calm() ? 0 : how === 'direct' ? SWAP_MS : s.ms || TRANS[how], g = ++gen; clearTimeout(liveT); wpWant = m;
  curWp = m; wpMediaName = name; E('wv').hidden = false;
  clearTimeout(wallT); if (wallOn || wallT) { wallOn = false; wallT = setTimeout(wallAway, 420); }   // stays underneath until the next picture covers it
  if (m.startsWith('draw:')) return drawn(m, g, ms, how);
  if (!name) {                                       // a drawn scene or the sky: the canvas under #wv shows it
    if (isScene(m)) Scenes.warm(sceneEnvFor(m));
    direct = false; wpMedia = null; vid.pause(); document.body.dataset.wp = isScene(m) ? 'scene' : 'sky'; wpDirty = true; drawWp();
    if (wallT) alpha(wallC, 0, ms); stageAway(ms); vid.style.visibility = 'hidden'; return grade();
  }
  direct = true; document.body.dataset.wp = 'direct';
  const film = VIDEO_RE.test(name);
  if (film && vfile === file(name) && vid.readyState > 2) { if (wallT) alpha(wallC, 0, ms); vid.style.visibility = 'visible'; showVideo(ms); vid.play().catch(() => {}); return grade(); }   // still loaded: straight on
  const k = stillKey(m), e = pic(k);
  if (e.ok) paint(k, ms, how);
  else {
    if (was && wpMedia === vid && vid.readyState > 1) { stage.put('video', vid); paint('video', 0); }   // no still yet: keep the last picture
    e.p.then(ok => { if (g === gen && ok && wpMedia !== vid) paint(k, ms, how); });
  }
  vid.pause(); grade();
  if (film) liveT = setTimeout(() => film0(name, g), LIVE_MS);
  else e.p.then(ok => { if (!ok && g === gen) toast(tx('imgBad', name), 4000); });
}
// ---------- drawn wallpapers (2026-12-22): the same rule as for films. A still at once, the living scene when the focus
// rests. The animated paintings run on the stage itself. Wanderer (ui/wanderer.js, 3D) has a canvas of its own: it is prepared
// in the background and only draws while it can be seen. When either is left, its last picture becomes its still, so coming
// back goes on exactly there.
const isLoop = n => n.startsWith('loop-'), WAN = {}, wallTried = new Set();
let wall = null, wallC = null, wallOn = false, wallT = 0;      // Wanderer, when it is on screen (or on its way out)
// late pictures count only at rest: not after a press, while the launcher starts, or while Wanderer is being built
const busy = () => Date.now() - lastInput < 5000 || performance.now() < 45000 || !!(WAN.p && !WAN.w);
const wallLog = msg => invoke('ui_log', { msg: 'wallpaper ' + msg }).catch(() => {});
function makeWall() {
  const e = WAN; if (e.p) return e.p;
  setup(); const c = e.c = document.createElement('canvas'); c.style.visibility = 'hidden'; vid.after(c);
  c.addEventListener('webglcontextlost', () => { if (c !== e.c) return; wallLog('wanderer: graphics reset, starting again'); dropWall(); if (curWp === 'draw:wanderer') { curWp = ''; setTimeout(() => { if (!curWp) show('draw:wanderer', false); }, 2000); } });
  const opt = { busy, height: prefs.wallH || 1440, quality: .5, speed: wpSpeed(), fps: 60, onsize: h => { prefs.wallH = h; savePrefs(); wallLog(`wanderer: pictures came late, ${h} lines from now on`); } };
  const p = e.p = new Promise((ok, no) => {
    let w = null, up = false; const go = () => { if (w && up) { w.stop(); if (c !== e.c) { w.destroy(); return no('gone'); } e.w = w; wallLog('wanderer: ready'); ok(w); } };
    opt.onready = () => { up = true; setTimeout(go); };
    Wanderer(c, opt).then(x => { if (!x) throw 'no WebGL2'; w = x; w.start(); go(); }).catch(no);
  });
  p.catch(x => { if (x !== 'gone') wallLog(`wanderer: ${x.message || x}`); });
  return p;
}
function dropWall() {
  const { w, c } = WAN; WAN.p = WAN.w = WAN.c = null;
  if (c && c === wallC) { clearTimeout(wallT); wallT = 0; wall = wallC = null; wallOn = false; }
  if (w) w.destroy(); if (c) c.remove();
}
function wallAway() {                                // out of sight: keep its last picture as the still
  clearTimeout(wallT); wallT = 0; if (!wall || wallOn) return; wall.stop(); wall.draw();
  if (stage && !stage.plain) stage.put('draw:wanderer', wallC); wallC.style.visibility = 'hidden';
}
function drawn(m, g, ms, how) {
  const n = m.slice(5), e = pic(m); direct = true; document.body.dataset.wp = 'direct';
  if (wallT && n === 'wanderer') wallAway();         // back within the moment it was still on its way out
  if (e.ok) paint(m, ms, how); else e.p.then(ok => { if (g === gen && ok && !wallOn && !stage.playing) paint(m, ms, how); });
  vid.pause(); grade(); liveT = setTimeout(() => wallLive(n, g), LIVE_MS);
}
async function wallLive(n, g) {
  if (np || lib || !focused || !stage) { liveT = setTimeout(() => { if (g === gen) wallLive(n, g); }, 400); return; }
  if (isLoop(n)) {
    try { await stage.prepare(n); } catch (x) { if (x !== 'gone' && !stage.plain) wallLog(`${n}: ${x.message || x}`); return; }   // the still stays
    if (g !== gen || !stage) return; if (wallT) wallAway();
    if (!stageOn) paint('draw:' + n, 0); stage.speed = wpSpeed(); stage.play(n); return;
  }
  let w; try { w = await makeWall(); } catch (e) { return; }
  if (g !== gen) return; if (wallT) wallAway();
  const c = WAN.c; wall = w; wallC = c;
  w.speed = wpSpeed(); w.draw(); if (c.an) c.an.cancel(); c.an = null; c.op = 1; c.style.visibility = 'visible'; c.style.opacity = 1; wallOn = true; w.reset(); w.start();
  requestAnimationFrame(() => requestAnimationFrame(() => { if (g !== gen) return; stageAway(calm() ? 0 : 260); vid.style.visibility = 'hidden'; }));
}
// asked on every screen refresh: draws only while the wallpaper can be seen
function hold(still) {
  if (!licht()) return;
  if (s.boot) still = true;   // the start-up animation has the graphics chip to itself; the picture moves on when it is through
  if (stage && !stage.plain) { shades(); stage.speed = wpSpeed(); stage.hold(still || !stageOn); }
  if (wall && wallOn) { wall.speed = wpSpeed(); if (still) { if (wall.running) wall.stop(); } else if (!wall.running) wall.start(); }
}
// Wanderer takes seconds to build: prepared while nothing else happens
setInterval(() => {
  if (!licht() || np || lib || launching || status.stream || Date.now() - lastInput < 8000) return;
  if (!wallTried.has('wanderer') && [null, ...tiles].some(t => wpFor(t) === 'draw:wanderer')) { wallTried.add('wanderer'); makeWall().catch(() => {}); }
}, 3000);
let wallN = 0; setInterval(() => {
  const w = wallOn ? wall : stage && stage.playing ? stage : null; if (!w || !w.running || wallN++ % 30 !== 1) return;
  const s = w.stats(); if (s) wallLog(`${curWp.slice(5)} ${w.height} lines: ${s.fps} fps, 99 % within ${s.p99} ms, worst ${s.max} ms, late ${s.late}${w === stage && stage.paintings ? `, painting waited ${stage.paintings.waited}` : ''}`); w.reset();
}, 10000);

// the focus rests: load the film and let it take over from its still
async function film0(name, g, again) {
  if (np || lib || !focused) { liveT = setTimeout(() => { if (g === gen) film0(name, g); }, 400); return; }
  const f = file(name); let u;
  try { u = await warm(name); } catch (e) { if (g === gen && !again) { invoke('ui_log', { msg: `wallpaper ${f}: could not be read (${e})` }).catch(() => {}); liveT = setTimeout(() => film0(name, g, true), 3000); } else if (g === gen) toast(tx('imgBad', name), 4000); return; }
  if (g !== gen) return;
  const my = ++vgen; vfile = f; vid.style.visibility = 'visible'; vid.style.opacity = 1;
  vid.onerror = () => { if (my !== vgen) return; blobs.delete(f); vfile = ''; invoke('ui_log', { msg: `wallpaper ${f}: not playable (${vid.error && vid.error.message})` }).catch(() => {}); };
  vid.requestVideoFrameCallback(() => { if (my === vgen && g === gen) showVideo(calm() ? 0 : 260); });
  vid.src = u; vid.playbackRate = wpSpeed(); vid.play().catch(() => {});
}
function reload(why) {                               // same film again: smaller copy or a hung decoder
  const n = wpMediaName; invoke('ui_log', { msg: `wallpaper ${n}: ${why}` }).catch(() => {});
  if (vid.readyState > 1) { stage.put('video', vid); paint('video', 0); }
  vfile = ''; film0(n, ++gen);
}
function leave() {                                   // another style takes over
  gen++; vgen++; dropWall(); clearTimeout(liveT); clearTimeout(stillsT);
  for (const p of blobs.values()) p.then(u => URL.revokeObjectURL(u), () => {}); blobs.clear();
  if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); } dropStage(); E('wv').replaceChildren(); vid = null; vfile = '';
  if (direct) { direct = false; curWp = ''; wpMedia = null; wpMediaName = null; }
}
function grade() {   // own files: only a little calmer (OLED), coloured by the time of day if wanted
  const L = { day: 'rgba(0,0,0,.1)', dawn: 'rgba(52,24,6,.22)', dusk: 'rgba(52,20,4,.26)', night: 'rgba(5,9,30,.42)' };
  const g = E('wv-grade').style, c = direct && prefs.grade ? L[Scenes.phase(sceneEnv())] : ''; g.background = c; g.display = c ? '' : 'none';   // a full-screen tint costs GPU time: only if wanted
}
setInterval(() => { if (licht()) grade(); }, 60000);
// smoothness: counts dropped frames; a film that keeps dropping them switches to its 1440p copy
const watch = { el: null, bad: 0, n: 0, total: 0, drop: 0 }, hang = { el: null, t: -1, n: 0 };
const playing = () => direct && vid && wpMedia === vid && !vid.paused && !document.hidden;
setInterval(() => {
  if (!playing()) { watch.el = null; return; }
  const q = vid.getVideoPlaybackQuality(), now = performance.now();
  if (watch.el !== vfile) { Object.assign(watch, { el: vfile, bad: 0, n: 0, total: 0, drop: 0, q, at: now }); return; }
  const tot = q.totalVideoFrames - watch.q.totalVideoFrames, dr = q.droppedVideoFrames - watch.q.droppedVideoFrames, sec = (now - watch.at) / 1000;
  watch.q = q; watch.at = now; watch.n++; watch.total += tot; watch.drop += dr;
  if (watch.n === 2 || watch.n % 30 === 0) invoke('ui_log', { msg: `wallpaper ${vfile} ${vid.videoWidth}x${vid.videoHeight}: ${((tot - dr) / sec).toFixed(1)} fps shown, dropped ${watch.drop} of ${watch.total}` }).catch(() => {});
  watch.bad = tot > 60 && dr / tot > .05 ? watch.bad + 1 : 0;
  const c = copies[wpMediaName];
  if (watch.bad >= 2 && c && c.lite && !lite.has(wpMediaName)) { lite.add(wpMediaName); reload('dropping frames, 1440p copy from now on'); }
}, 10000);
// a film that stands still although it should play (seen: the decoder hung) is loaded again
setInterval(() => {
  const on = playing();
  if (!on || hang.el !== vfile || vid.currentTime !== hang.t) { hang.el = vfile; hang.t = on ? vid.currentTime : -1; hang.n = 0; return; }
  if (++hang.n < 3) return;
  hang.n = 0; reload(`stood still at ${hang.t.toFixed(1)} s, loaded again`);
}, 1500);

// the anime section covers the wallpaper: its film waits meanwhile
function still(on) { if (!vid || !direct || wpMedia !== vid) return; if (on) vid.pause(); else vid.play().catch(() => {}); }

// ---------- style on/off ----------
function enter() {
  const on = licht();
  document.documentElement.classList.toggle('licht', on); document.body.classList.toggle('li-calm', on && calm());
  E('li').hidden = !on; E('wv').hidden = !on;
  if (!on) { s.opt = null; E('li-opt').hidden = true; E('li-set').hidden = true; document.body.classList.remove('li-set-on'); wake(); leave(); }
  else { s.k = {}; shift(); if (menu >= 0 && !s.set) openSet(0, 0); }
}
function init() { bootInit();
  Object.assign(STR.de, DE); Object.assign(STR.en, EN);
  STR.de.styles.licht = STR.en.styles.licht = 'Lichtspiel';
  if (!prefs.lichtInit) {   // first start with this version: take the own wallpapers along, the old look stays selectable
    const was = prefs.style; prefs.lichtInit = 1;
    prefs.styleWp = { [was]: prefs.wpMode, licht: prefs.wpMode };
    prefs.tileWp = prefs.tileWp || {}; prefs.tileWp.licht = { ...(prefs.tileWp[was] || {}) };
    prefs.style = 'licht'; savePrefs();
  }
  document.body.insertAdjacentHTML('beforeend', '<div id="li-opt" hidden></div><div id="li-set" hidden></div>');
  E('li-apps').insertAdjacentHTML('afterend', '<div id="li-lit" aria-hidden="true"></div>');
  loadCopies(); setInterval(loadCopies, 60000);
  applyStyle();
}
return { playing: () => stage && stage.playing, stage: () => stage, rainOn: () => { if (stageOn && stage && !stage.plain) stage.draw(); return wpMedia; }, init, enter, update, key, first, boot, wake, options, optKey, openSet, sheetRender, setKey, arrangeRender, grow, fold, show, stills, file, warm, loadCopies, openOpt, flow, wait, still, hold,
  tile: () => licht() && !s.c ? null : tiles[focus], booting: () => s.boot, opt: () => s.opt, direct: () => direct, resting: () => s.rest, s };
})();
