// Couch OS · Anime library + notifications (2026-11-20)
// Full-screen view over the home screen, opened from the Anime shelf ("Bibliothek" / "Mitteilungen" next to the
// cards) or with Y while the Anime tile is focused. Two tabs (LB/RB; keyboard Q/E or PgUp/PgDn):
//  - Bibliothek: every show with episodes in the library folder as posters on shelves; A opens the show's episode list, A plays
//    (same path as the shelf: Seanime plays the file in MPV, progress goes to AniList).
//  - Mitteilungen: newly downloaded episodes (unwatched, < 14 days) and release times this week. X marks one seen,
//    Y all; seen ones also leave the home screen ("Neu" badge, "Diese Woche" chip). Stored on this PC
//    (%LOCALAPPDATA%\CouchOS\anime-seen.json, Rust anime_seen).
// Data: Rust anime_library (Seanime collection + local files), anime_show (episode titles/stills), anime_feed (notes).

Object.assign(STR.de, {
  libTab: 'Bibliothek', notesTab: 'Mitteilungen', libKick: 'Anime-Bibliothek',
  libCount: (s, f) => (s === 1 ? '1 Serie' : s + ' Serien') + ' · ' + (f === 1 ? '1 Folge' : f + ' Folgen'),
  notesCount: n => n ? (n === 1 ? '1 neu' : n + ' neu') : 'alles gesehen',
  libLoading: 'Bibliothek wird geladen …', libDown: 'Seanime nicht erreichbar', libEmpty: 'Noch keine Folgen in {anime}',
  libShowEps: (n, w) => (n === 1 ? '1 Folge' : n + ' Folgen') + ' auf diesem PC' + (w ? ' · ' + w + ' gesehen' : ''),
  libOf: (p, t) => 'Fortschritt ' + p + (t ? ' / ' + t : ''), libNext: (e, w) => 'Folge ' + e + ' erscheint ' + w,
  libDone: 'abgeschlossen', libNewN: n => n + ' neu',
  libEpLoading: 'Folgen werden geladen …', libWatched: 'Gesehen', libUpNext: 'Als Nächstes', libSpecial: 'Special',
  libMin: m => m + ' Min', libFoot: '<i>A</i>öffnen · <i>⧉</i>aktualisieren · <i>LB</i><i>RB</i>Tabs · <i>B</i>zurück',
  libEpFoot: '<i>A</i>abspielen · ↑↓ Folge · <i>B</i>zur Bibliothek',
  notesFoot: '<i>A</i>öffnen · <i>X</i>gesehen · <i>Y</i>alle gesehen · <i>⧉</i>aktualisieren · <i>LB</i><i>RB</i>Tabs · <i>B</i>zurück',
  notesNew: 'Neu geladen', notesAir: 'Erscheint bald', notesEmpty: 'Keine neuen Mitteilungen', notesEmptySub: 'Neue Folgen und Sendetermine erscheinen hier',
  noteNew: e => 'Folge ' + e + ' ist da', noteAir: e => 'Folge ' + e + ' erscheint', ago: h => h < 1 ? 'gerade eben' : h < 24 ? 'vor ' + h + ' Std.' : h < 48 ? 'gestern' : 'vor ' + Math.floor(h / 24) + ' Tagen',
  inT: s => s < 3600 ? 'in ' + Math.max(1, Math.round(s / 60)) + ' Min' : s < 86400 ? 'in ' + Math.round(s / 3600) + ' Std.' : 'in ' + Math.round(s / 86400) + (Math.round(s / 86400) === 1 ? ' Tag' : ' Tagen'),
  markedSeen: 'Als gesehen markiert', allSeen: 'Alle Mitteilungen gesehen', notInLib: 'Noch keine Folge dieser Serie auf diesem PC',
  // Y opens the library only while no mini player shows (then Y = Vollbild, see app.js miniOpen)
  refreshing: 'Wird aktualisiert … (AniList + Bibliothek)', refreshed: n => 'Aktualisiert · ' + (n === 1 ? '1 Datei' : n + ' Dateien') + ' in {anime}',
  dlFinished: n => n === 1 ? 'Download fertig · Bibliothek aktualisiert' : n + ' Downloads fertig · Bibliothek aktualisiert',
  asPickLib: (up, y = true) => (up ? '<i>↑</i><i>X</i>' : '<i>X</i>') + ' wählen' + (y ? ' · <i>Y</i> Bibliothek' : ''),
});
Object.assign(STR.en, {
  libTab: 'Library', notesTab: 'Notifications', libKick: 'Anime library',
  libCount: (s, f) => (s === 1 ? '1 show' : s + ' shows') + ' · ' + (f === 1 ? '1 episode' : f + ' episodes'),
  notesCount: n => n ? n + ' new' : 'all seen',
  libLoading: 'Loading the library …', libDown: 'Seanime not reachable', libEmpty: 'No episodes in {anime} yet',
  libShowEps: (n, w) => (n === 1 ? '1 episode' : n + ' episodes') + ' on this PC' + (w ? ' · ' + w + ' watched' : ''),
  libOf: (p, t) => 'Progress ' + p + (t ? ' / ' + t : ''), libNext: (e, w) => 'Episode ' + e + ' airs ' + w,
  libDone: 'finished', libNewN: n => n + ' new',
  libEpLoading: 'Loading episodes …', libWatched: 'Watched', libUpNext: 'Up next', libSpecial: 'Special',
  libMin: m => m + ' min', libFoot: '<i>A</i>open · <i>⧉</i>refresh · <i>LB</i><i>RB</i>tabs · <i>B</i>back',
  libEpFoot: '<i>A</i>play · ↑↓ episode · <i>B</i>to the library',
  notesFoot: '<i>A</i>open · <i>X</i>seen · <i>Y</i>all seen · <i>⧉</i>refresh · <i>LB</i><i>RB</i>tabs · <i>B</i>back',
  notesNew: 'Just downloaded', notesAir: 'Airing soon', notesEmpty: 'No new notifications', notesEmptySub: 'New episodes and air times show up here',
  noteNew: e => 'Episode ' + e + ' is here', noteAir: e => 'Episode ' + e + ' airs', ago: h => h < 1 ? 'just now' : h < 24 ? h + ' h ago' : h < 48 ? 'yesterday' : Math.floor(h / 24) + ' days ago',
  inT: s => s < 3600 ? 'in ' + Math.max(1, Math.round(s / 60)) + ' min' : s < 86400 ? 'in ' + Math.round(s / 3600) + ' h' : 'in ' + Math.round(s / 86400) + (Math.round(s / 86400) === 1 ? ' day' : ' days'),
  markedSeen: 'Marked as seen', allSeen: 'All notifications seen', notInLib: 'No episode of this show on this PC yet',
  refreshing: 'Refreshing … (AniList + library)', refreshed: n => 'Refreshed · ' + (n === 1 ? '1 file' : n + ' files') + ' in {anime}',
  dlFinished: n => n === 1 ? 'Download finished · library refreshed' : n + ' downloads finished · library refreshed',
  asPickLib: (up, y = true) => (up ? '<i>↑</i><i>X</i>' : '<i>X</i>') + ' pick' + (y ? ' · <i>Y</i> library' : ''),
});
Object.assign(KEYCAP, { LB: 'Q', RB: 'E' });   // keyboard: Q / E switch the tabs (PgUp / PgDn still work)

const LIB_COLS = 7;
// lib: { tab, shows, si, show (episode view: {s, eps, desc, ei} | null), ni, state: 'loading'|'down'|'ok' }
const notesNow = () => anime.notes || [];
const imgFade = root => root.querySelectorAll('img').forEach(im => {
  im.onload = () => im.classList.add('ld'); im.onerror = () => im.remove();
  if (im.complete && im.naturalWidth) im.classList.add('ld');
});

function libOpen(tab) {
  if (lib) { lib.tab = tab; libRender(); return; }
  buzz('select'); opened((tiles.find(t => t.view === 'anime') || {}).id);
  lib = { tab, shows: [], si: 0, show: null, ni: 0, state: 'loading', bg: '', hub: null, keep: false };
  if (licht()) LA.opened();
  shelfSel(-1);
  vt(() => { $('alib').hidden = false; document.body.classList.add('alib-on'); libRender(); });
  libLoad();
  animeFetch();
}
function libHide() {
  if (!lib) return;
  clearTimeout(dlTimer);
  lib = null; if ($('hb-pick')) $('hb-pick').remove(); $('alib').hidden = true; LA.hide(); document.body.classList.remove('alib-on'); wpDirty = true; update();
}
async function libLoad() {
  let d;
  try { d = await invoke('anime_library'); } catch (e) { if (lib) { lib.state = 'down'; libRender(); } return; }
  if (!lib) return;
  const cur = lib.shows[lib.si] && lib.shows[lib.si].id;
  lib.shows = (d && d.shows) || []; lib.state = 'ok';
  const k = lib.shows.findIndex(s => s.id === cur); lib.si = k >= 0 ? k : Math.min(lib.si, Math.max(0, lib.shows.length - 1));
  libRender();
}
async function libOpenShow(s) {
  if (!s) return;
  buzz('select');
  const card = document.querySelector('#al-body .lp.sel .lp-img');
  if (card) card.style.viewTransitionName = 'alcov';
  lib.show = { s, eps: null, ei: 0, desc: '' };
  vt(() => { if (card) card.style.viewTransitionName = ''; libRender(); const c = $('al-cover'); if (c) c.style.viewTransitionName = 'alcov'; });
  setTimeout(() => { const c = $('al-cover'); if (c) c.style.viewTransitionName = ''; }, 900);
  let d;
  try { d = await invoke('anime_show', { id: s.id }); } catch (e) { d = null; }
  if (!lib || !lib.show || lib.show.s !== s) return;
  // Seanime's entry failed: fall back to the plain file list
  const eps = d && d.episodes && d.episodes.length ? d.episodes : s.files.map(f => ({ ...f, title: '', still: null }));
  lib.show.eps = eps; lib.show.desc = (d && d.desc) || ''; lib.show.genres = (d && d.genres) || [];
  const up = eps.findIndex(e => !e.watched && e.type === 'main');
  lib.show.ei = up >= 0 ? up : Math.max(0, eps.length - 1);
  libRender();
}

function libBg(src) {
  if (!lib || src === lib.bg) return;
  lib.bg = src || '';
  const img = $('al-bg');
  img.classList.remove('ld');
  if (!src) return;
  const im = new Image();
  im.onload = () => { if (lib && lib.bg === src) { img.src = src; img.classList.add('ld'); } };
  im.src = src;
}

function libRender() {
  if (!lib) return;
  if (licht()) { LA.render(); return; }
  const notes = notesNow(), on = t => lib.tab === t ? 'on' : '';
  // 2026-11-26: the anime hub's tabs (hub.js) come first, Seanime last (opens the Seanime web app)
  $('al-tabs').innerHTML = `<i>LB</i><span class="${on('home')}">${IC_HOME}${esc(tx('tabHome'))}</span>` +
    `<span class="${on('browse')}">${IC_COMPASS}${esc(tx('tabBrowse'))}</span>` +
    `<span class="${on('list')}">${IC_LIST}${esc(tx('tabList'))}</span>` +
    `<span class="${on('cal')}">${IC_CAL}${esc(tx('tabCal'))}</span>` +
    `<span class="${on('lib')}">${IC_LIB}${esc(tx('libTab'))}</span>` +
    `<span class="${on('notes')}">${IC_BELL}${esc(tx('notesTab'))}${notes.length ? `<em>${notes.length}</em>` : ''}</span>` +
    (SETUP.downloads ? `<span class="${on('dl')}">${IC_DL}${esc(tx('dlTab'))}${dlBusy() ? `<em>${dlBusy()}</em>` : ''}</span>` : '') +
    `<span class="ext ${on('seanime')}">${IC_EXT}${esc(tx('tabSeanime'))}</span><i>RB</i>`;
  $('alib').dataset.tab = lib.show && lib.tab === 'lib' ? 'show' : lib.tab;
  if (isHubTab(lib.tab) || (lib.hub && lib.hub.det.length)) { hubRender(); return; }
  if (lib.hub && lib.hub.pick) pickRender();
  if (lib.tab === 'notes') libRenderNotes();
  else if (lib.tab === 'dl') dlRender();
  else if (lib.show) libRenderShow();
  else libRenderGrid();
  imgFade($('al-body'));
}

function libRenderGrid() {
  const body = $('al-body');
  $('al-foot').innerHTML = tx('libFoot');
  if (lib.state !== 'ok' || !lib.shows.length) {
    body.innerHTML = `<div class="al-empty"><b>${esc(tx(lib.state === 'loading' ? 'libLoading' : lib.state === 'down' ? 'libDown' : 'libEmpty'))}</b></div>`;
    libBg(''); return;
  }
  const s = lib.shows[lib.si];
  const nf = lib.shows.reduce((n, x) => n + x.files.length, 0);
  const main = s.files.filter(f => f.type === 'main'), w = main.filter(f => f.watched).length, nNew = s.files.filter(f => f.new).length;
  const nx = s.next && s.next.airingAt ? tx('libNext', s.next.episode, airWhen(s.next.airingAt)) : s.status === 'COMPLETED' ? tx('libDone') : '';
  const pct = s.total ? Math.min(100, Math.round((s.progress || 0) / s.total * 100)) : 0;
  const rows = [];
  for (let r = 0; r < lib.shows.length; r += LIB_COLS) rows.push(lib.shows.slice(r, r + LIB_COLS).map((x, k) => [x, r + k]));
  body.innerHTML = `<section class="al-info"><div class="al-kick">${esc(tx('libKick'))} · ${esc(tx('libCount', lib.shows.length, nf))}</div>
      <div class="al-title">${esc(s.title)}</div>
      <div class="al-meta">${esc(tx('libShowEps', s.files.length, w))}${nNew ? ` · <b>${esc(tx('libNewN', nNew))}</b>` : ''}</div>
      <div class="al-prog"><div class="al-bar"><i style="width:${pct}%"></i></div><span>${esc(tx('libOf', s.progress || 0, s.total))}</span>${nx ? `<span class="al-nx">${esc(nx)}</span>` : ''}</div></section>
    <section class="al-shelves">${rows.map(row => `<div class="al-row">${row.map(([x, i]) => {
      const m = x.files.filter(f => f.type === 'main'), ww = m.filter(f => f.watched).length, nn = x.files.filter(f => f.new).length;
      const un = m.length - ww;
      return `<div class="lp${i === lib.si ? ' sel' : ''}" data-i="${i}" style="--c:${esc(x.color || '#8d8a84')}"><div class="lp-img">
        ${x.cover ? `<img src="${esc(x.cover)}" alt="">` : `<span class="lp-t">${esc(x.title)}</span>`}
        ${nn ? `<b class="lp-new">${esc(tx('libNewN', nn))}</b>` : un > 0 ? `<b class="lp-un">${un}</b>` : `<b class="lp-ok">${IC_CHECK}</b>`}
        <div class="lp-bar"><i style="width:${m.length ? Math.round(ww / m.length * 100) : 0}%"></i></div></div>
        <div class="lp-n">${esc(x.title)}</div></div>`;
    }).join('')}</div>`).join('')}</section>`;
  const sel = body.querySelector('.lp.sel');
  if (sel) sel.closest('.al-row').scrollIntoView({ block: 'nearest' });
  libBg(s.banner || s.cover || '');
  $('alib').classList.toggle('poster', !s.banner);
}

function libRenderShow() {
  const { s, eps, ei, desc } = lib.show, body = $('al-body');
  $('al-foot').innerHTML = tx('libEpFoot');
  const up = eps ? eps.findIndex(e => !e.watched && e.type === 'main') : -1;
  const list = !eps ? `<div class="al-empty sm"><b>${esc(tx('libEpLoading'))}</b></div>` : eps.map((e, k) => {
    const name = e.title && !/^episode \d+$/i.test(e.title) ? e.title : (e.type === 'main' ? tx('asEp', e.ep) : tx('libSpecial') + ' ' + e.ep);
    const st = e.watched ? `<b class="le-st ok">${IC_CHECK}${esc(tx('libWatched'))}</b>`
      : s.files.some(f => f.path === e.path && f.new) ? `<b class="le-st new">${esc(tx('asNew'))}</b>`
      : k === up ? `<b class="le-st up">${esc(tx('libUpNext'))}</b>` : '';
    const sub = [e.len ? tx('libMin', e.len) : '', e.ageH != null ? tx('ago', e.ageH) : ''].filter(Boolean).join(' · ');
    return `<div class="le${k === ei ? ' sel' : ''}${e.watched ? ' seen' : ''}" data-i="${k}"><div class="le-img" style="--c:${esc(s.color || '#8d8a84')}">
      ${e.still ? `<img src="${esc(e.still)}" alt="">` : ''}<span class="le-no">${e.type === 'main' ? String(e.ep).padStart(2, '0') : 'SP'}</span></div>
      <div class="le-tx"><div class="le-t">${esc(name)}</div><div class="le-s">${esc(sub)}</div></div>${st}</div>`;
  }).join('');
  body.innerHTML = `<section class="al-side"><div class="al-cov" id="al-cover" style="--c:${esc(s.color || '#8d8a84')}">${s.cover ? `<img src="${esc(s.cover)}" alt="">` : ''}</div>
      <div class="al-title sm">${esc(s.title)}</div>
      <div class="al-meta">${esc(tx('libOf', s.progress || 0, s.total))}${s.next && s.next.airingAt ? ' · ' + esc(tx('libNext', s.next.episode, airWhen(s.next.airingAt))) : ''}</div>
      ${lib.show.genres && lib.show.genres.length ? `<div class="al-gen">${lib.show.genres.slice(0, 4).map(g => `<span>${esc(g)}</span>`).join('')}</div>` : ''}
      ${desc ? `<p class="al-desc">${esc(desc)}</p>` : ''}</section>
    <section class="al-eps">${list}</section>`;
  const sel = body.querySelector('.le.sel');
  if (sel) sel.scrollIntoView({ block: 'center' });
  libBg(s.banner || s.cover || '');
  $('alib').classList.toggle('poster', !s.banner);
}

function libRenderNotes() {
  const notes = notesNow(), body = $('al-body');
  $('al-foot').innerHTML = tx('notesFoot');
  if (lib.ni >= notes.length) lib.ni = Math.max(0, notes.length - 1);
  if (!notes.length) {
    body.innerHTML = `<div class="al-empty">${IC_BELL}<b>${esc(tx('notesEmpty'))}</b><span>${esc(tx('notesEmptySub'))}</span></div>`;
    libBg(''); return;
  }
  const now = Date.now() / 1000;
  const row = (n, k) => `<div class="ln${k === lib.ni ? ' sel' : ''} ${n.kind}" data-k="${esc(n.key)}" style="--c:${esc(n.color || '#8d8a84')}">
      ${n.cover ? `<img src="${esc(n.cover)}" alt="">` : '<i></i>'}
      <div class="ln-tx"><div class="ln-t">${esc(n.title)}</div><div class="ln-s">${esc(tx(n.kind === 'new' ? 'noteNew' : 'noteAir', n.ep))}</div></div>
      <div class="ln-w">${n.kind === 'new' ? esc(tx('ago', n.ageH)) : `<b>${esc(airWhen(n.at))}</b><span>${esc(tx('inT', n.at - now))}</span>`}</div></div>`;
  const nNew = notes.filter(n => n.kind === 'new').length;
  let h = '<section class="al-notes">';
  notes.forEach((n, k) => {
    if (k === 0 && n.kind === 'new') h += `<div class="ln-k">${esc(tx('notesNew'))}</div>`;
    if (k === nNew && n.kind === 'air') h += `<div class="ln-k">${esc(tx('notesAir'))}</div>`;
    h += row(n, k);
  });
  body.innerHTML = h + '</section>';
  const sel = body.querySelector('.ln.sel');
  if (sel) sel.scrollIntoView({ block: 'nearest' });
  const n = notes[lib.ni], s = n && lib.shows.find(x => x.id === n.id);
  libBg((s && (s.banner || s.cover)) || (n && n.cover) || '');
  $('alib').classList.toggle('poster', !(s && s.banner));
}

// mark notifications seen: they leave this list and the home screen at once; the file on this PC keeps it
async function libSeen(keys, msg) {
  if (!keys.length) return;
  buzz('select');
  const gone = new Set(keys);
  anime.notes = notesNow().filter(n => !gone.has(n.key));
  anime.airing = anime.airing.filter(a => !gone.has(a.key));
  anime.items.forEach(it => { if (gone.has('new:' + it.id + ':' + it.ep)) it.seen = true; });
  lib.shows.forEach(s => s.files.forEach(f => { if (gone.has('new:' + s.id + ':' + f.ep)) f.new = false; }));
  libRender(); update(); toast(tx(msg), 1600);
  try { await invoke('anime_seen', { keys }); } catch (e) { toast(rmsg(e), 4000); }
  animeFetch();
}

function libPlay(s, e) {
  if (!e || !e.path) return;
  const it = { id: s.id, path: e.path, title: s.title, ep: e.ep, still: e.still, banner: s.banner, cover: s.cover };
  lib.keep = true;   // hub (2026-11-26): the library stays open behind MPV
  animePlay(it, true);
}

const LIB_TABS = ['home', 'browse', 'list', 'cal', 'lib', 'notes', 'dl', 'seanime'].filter(t => t !== 'dl' || SETUP.downloads);
function libKey(b) {
  if (licht()) { LA.key(b); return; }
  if (lib.tab === 'dl' && lib.dl && lib.dl.ask) { dlAskKey(b); return; }
  if (hubKey(b)) return;
  if (b === 'menu') { libHide(); openMenu(); return; }
  if (b === 'view') { animeRefresh(); return; }
  if (b === 'lb' || b === 'rb') {
    buzz('tick'); const T = LIB_TABS, n = T.length;
    lib.tab = T[(Math.max(0, T.indexOf(lib.tab)) + (b === 'rb' ? 1 : n - 1)) % n];
    if (lib.tab === 'dl') dlLoad();
    if (lib.hub) lib.hub.built = '';
    vt(libRender); return;
  }
  if (lib.tab === 'dl') { dlKey(b); return; }
  if (lib.tab === 'notes') {
    const notes = notesNow(), n = notes[lib.ni];
    if (b === 'up' || b === 'down') {
      const k = lib.ni + (b === 'up' ? -1 : 1);
      if (k < 0 || k >= notes.length) { buzz('edge'); return; }
      buzz('tick'); lib.ni = k; libRender();
    }
    else if (b === 'x' && n) libSeen([n.key], 'markedSeen');
    else if (b === 'y' && notes.length) libSeen(notes.map(x => x.key), 'allSeen');
    else if (b === 'a' && n) {
      const s = lib.shows.find(x => x.id === n.id);
      if (n.kind === 'new' && n.path) {
        invoke('anime_seen', { keys: [n.key] }).catch(() => {});
        libPlay(s || { id: n.id, title: n.title, cover: n.cover }, { path: n.path, ep: n.ep });
      } else if (s) { lib.tab = 'lib'; lib.si = lib.shows.indexOf(s); libOpenShow(s); }
      else toast(tx('notInLib'), 2500);
    }
    else if (b === 'b') vt(libHide);
    return;
  }
  if (lib.show) {
    const { s, eps } = lib.show;
    if (b === 'b') { buzz('tick'); lib.show = null; vt(libRender); return; }
    if (!eps) return;
    if (b === 'up' || b === 'down') {
      const k = lib.show.ei + (b === 'up' ? -1 : 1);
      if (k < 0 || k >= eps.length) { buzz('edge'); return; }
      buzz('tick'); lib.show.ei = k; libRender();
    }
    else if (b === 'a') libPlay(s, eps[lib.show.ei]);
    return;
  }
  if (b === 'b') { vt(libHide); return; }
  const n = lib.shows.length;
  if (!n) return;
  const d = { left: -1, right: 1, up: -LIB_COLS, down: LIB_COLS }[b];
  if (d) {
    let k = lib.si + d;
    if (b === 'down' && k >= n && Math.floor(lib.si / LIB_COLS) < Math.floor((n - 1) / LIB_COLS)) k = n - 1;   // short last row
    if (k < 0 || k >= n || (Math.abs(d) === 1 && Math.floor(k / LIB_COLS) !== Math.floor(lib.si / LIB_COLS))) { buzz('edge'); return; }
    buzz('tick'); lib.si = k; libRender();
  }
  else if (b === 'a') libOpenShow(lib.shows[lib.si]);
}
setInterval(() => { if (lib && lib.tab === 'notes') libRender(); }, 60000);   // "in 3 h" stays current

// ---------- refresh (2026-11-26) ----------
// View (keyboard V / R / F5) in the library: like Seanime's refresh, re-read AniList and scan the library folder (Rust
// anime_refresh), then reload shelf, library, notifications and the Laden tab. The launcher does the same by itself
// when a download finishes (Rust dl::watch_loop -> event "anime-refresh").
let refreshing = false;
async function libReload() {
  animeFetch();
  if (!lib) return;
  libLoad();
  if (lib.dl) dlLoad();
  hubReload();
  const sh = lib.show;
  if (sh && sh.eps) {   // the open episode list gets the new files too, the cursor stays on the same episode
    let d; try { d = await invoke('anime_show', { id: sh.s.id }); } catch (e) { return; }
    if (!lib || lib.show !== sh || !d || !d.episodes || !d.episodes.length) return;
    const cur = sh.eps[sh.ei] && sh.eps[sh.ei].path;
    sh.eps = d.episodes;
    const k = sh.eps.findIndex(e => e.path === cur); sh.ei = k >= 0 ? k : Math.min(sh.ei, sh.eps.length - 1);
    libRender();
  }
}
async function animeRefresh() {
  if (refreshing) { buzz('edge'); return; }
  refreshing = true; buzz('select'); toast(tx('refreshing'), 2500);
  try { const r = await invoke('anime_refresh'); toast(tx('refreshed', (r && r.files) || 0), 2500); }
  catch (e) { buzz('edge'); toast(rmsg(e), 3500); }
  refreshing = false;
  libReload();
}
listen('anime-refresh', e => { if (lib) toast(tx('dlFinished', e.payload || 1), 3000); libReload(); });
Object.assign(STR.de, { libShort: s => s === 1 ? '1 Serie' : s + ' Serien', asNavOpen: '<i>A</i> öffnen <i>B</i> zurück' });
Object.assign(STR.en, { libShort: s => s === 1 ? '1 show' : s + ' shows', asNavOpen: '<i>A</i> open <i>B</i> back' });
// a shelf drawn before the strings above existed showed raw keys ("asPickLib", "libShort"): draw it again now
if (anime.shown) shelfRender();
