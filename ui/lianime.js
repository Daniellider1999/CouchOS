// Style "Lichtspiel": the anime section (2026-12-18). Five tabs: Home, Discover, My shows, Calendar,
// Downloads, plus the show page. Only drawing and keys live here; data and actions are the hub's own (hub.js, library.js,
// calendar.js, download.js). With the other styles libRender/libKey go to the old hub as before.
//
// Why it is quick: a focus move only moves a class and two transforms. Rows are kept and redrawn one by one when their
// content changed, pictures load only around the focus, and nothing uses the page-wide view transition.
// Buttons: A do, B one step back, X options in words, Y search, LB/RB tabs.
'use strict';
const LA = (() => {
const E = id => document.getElementById(id);
const DE = {
  laTabs: ['Start', 'Entdecken', 'Meine Serien', 'Kalender', 'Downloads'], laSearch: 'Suchen', laOpen: 'Öffnen', laPick: 'Auswählen', laReset: 'Filter löschen', laGet: 'Alle holen',
  laOnPc: 'Auf diesem PC', laWant: 'Will ich sehen', laLeft: n => n === 1 ? '1 Folge offen' : n + ' Folgen offen', laAllSeen: 'alles gesehen', laOf: (p, n) => n ? p + ' von ' + n : 'Folge ' + p,
  laSeenOf: (p, n) => (n ? p + ' von ' + n : p) + ' Folgen gesehen', laNewSeasons: 'Neue Staffeln deiner Serien', laStatus: 'Mein Status', laUpTo: 'Gesehen bis',
  laUpToV: p => p ? 'Folge ' + p : 'noch nichts', laSaveS: 'Status wählen speichert beides auf AniList', laNotOn: 'Nicht auf meiner Liste', laGetMiss: 'Fehlende Folgen holen', laPage: 'Seite der Serie', laSea: 'In Seanime öffnen', laSeaS: 'die volle Seanime-Oberfläche',
  laSeen1: 'Als gesehen markieren', laSeenAll: 'Alle als gesehen markieren', laSeenS: 'verschwindet vom Startbildschirm, die Datei bleibt', laArrived: 'Neu angekommen', laLoading: 'Lädt gerade', laMissing: 'Fehlt noch', laNothing: 'Alles da, nichts lädt',
  laHand: 'Von Hand suchen in Seanime', laHandS: 'Torrents selbst aussuchen', laFind: 'Serie zum Laden suchen', laFindS: 'Serie öffnen, dann Folgen holen', laNextUp: 'Als Nächstes', laReadyHere: 'Liegt auf diesem PC', laAuto: 'lädt nach der Ausstrahlung von selbst',
  laWeeks: 'Links und rechts weiter zu anderen Wochen', laSeasons: 'Deine Staffeln', laDay0: 'Nichts', laRate: n => 'Bewertung ' + n, laIn: t => 'In ' + t, laQ: q => 'Suche: ' + q, laEmptyList: 'Hier ist noch nichts', laRetry: 'Nochmal versuchen',
  laOut: 'Seanime ist bei AniList abgemeldet. Dein Fortschritt bleibt auf diesem PC und geht nach dem Anmelden von selbst zu AniList', laSignIn: 'In Seanime anmelden',
};
const EN = {
  laTabs: ['Home', 'Discover', 'My shows', 'Calendar', 'Downloads'], laSearch: 'Search', laOpen: 'Open', laPick: 'Choose', laReset: 'Clear filters', laGet: 'Get all',
  laOnPc: 'On this PC', laWant: 'Want to watch', laLeft: n => n === 1 ? '1 episode left' : n + ' episodes left', laAllSeen: 'all watched', laOf: (p, n) => n ? p + ' of ' + n : 'Episode ' + p,
  laSeenOf: (p, n) => (n ? p + ' of ' + n : p) + ' episodes watched', laNewSeasons: 'New seasons of your shows', laStatus: 'My status', laUpTo: 'Watched up to',
  laUpToV: p => p ? 'Episode ' + p : 'nothing yet', laSaveS: 'Choosing a status saves both to AniList', laNotOn: 'Not on my list', laGetMiss: 'Get missing episodes', laPage: 'Show page', laSea: 'Open in Seanime', laSeaS: 'the full Seanime interface',
  laSeen1: 'Mark as seen', laSeenAll: 'Mark all as seen', laSeenS: 'leaves the home screen, the file stays', laArrived: 'Just arrived', laLoading: 'Loading now', laMissing: 'Still missing', laNothing: 'Everything is here, nothing is loading',
  laHand: 'Search by hand in Seanime', laHandS: 'Pick torrents yourself', laFind: 'Find a show to download', laFindS: 'Open the show, then get episodes', laNextUp: 'Next up', laReadyHere: 'Ready on this PC', laAuto: 'downloads by itself after release',
  laWeeks: 'Keep going left or right for other weeks', laSeasons: 'Your seasons', laDay0: 'Nothing', laRate: n => 'Score ' + n, laIn: t => 'In ' + t, laQ: q => 'Search: ' + q, laEmptyList: 'Nothing here yet', laRetry: 'Try again',
  laOut: 'Seanime is signed out of AniList. Your progress stays on this PC and goes to AniList by itself once you sign in', laSignIn: 'Sign in in Seanime',
};
const TABS = ['home', 'browse', 'list', 'cal', ...(SETUP.downloads ? ['dl'] : [])], COLS = 7;
let S = null, box = null, key0 = '', cache = [], bgT = 0, bgU = null;    // S: the screen as drawn last
const M = {};                                                            // where the light was on every screen: { r, c: {row id: column}, gc: grid column }
const mem = k => M[k] || (M[k] = { r: 0, c: {} });
const calm = () => RM.matches;
const det = () => lib && lib.hub && lib.hub.det.length ? lib.hub.det[lib.hub.det.length - 1] : null;
const name = () => det() ? 'det' + det().id + '.' + lib.hub.det.length : lib.tab;
const pic = (src, c) => `<div class="pic" style="background:${esc(c || '')}">${src ? `<img data-src="${esc(src)}" alt="" decoding="async">` : ''}`;
const real = t => t && !/^(episode|folge) \d+$/i.test(t) ? t : '';
const epName = (e, t) => tx('asEp', e) + (real(t) ? ', ' + t : '');
const dots = h => h.replace(/ · /g, ', ');                               // the shared texts use middle dots, this style commas
const sect = (id, t, kind, items, o) => ({ id, t, kind, items, ...o });

// ---------- one thing in a row ----------
const prog = (p, n) => n && p ? `<i class="pg"><i style="width:${Math.min(100, Math.round(p / n * 100))}%"></i></i>` : '';
const mark = c => c.list && c.list !== 'COMPLETED' ? `<em>${esc(tx('onList')[c.list] || '')}</em> ` : '';
function cell(row, x) {
  const k = row.kind;
  if (k === 'chip') return ['chip' + (x.on ? ' on' : ''), `${x.ic || ''}<b>${esc(x.n)}</b>${x.v !== undefined ? `<span>${esc(x.v)}</span>` : ''}`];
  if (k === 'btn') return ['btn', `${x.ic || ''}<b>${esc(x.n)}</b>`];
  if (k === 'char') return ['po ch', pic(x.img) + `</div><b>${esc(x.name || '')}</b><span>${esc((tx('roleN') || {})[x.role] || '')}</span>`];
  if (k === 'line') return ['li', pic(x.img, x.color) + `</div><div class="g"><b>${esc(x.n)}</b><span>${esc(x.s)}</span>${x.pct !== undefined ? `<i class="pg"><i style="width:${x.pct}%"></i></i>` : ''}</div>${x.a ? `<span class="a">${esc(x.a)}</span>` : ''}`];
  if (k === 'cont') {
    const d = x.dl || {}, busy = d.status === 'downloading' || d.status === 'stalled' || d.status === 'checking';
    return ['wide' + (x.coming ? ' wait' : ''), pic(x.still || x.banner || x.cover, x.color) + `${busy ? `<i class="pg"><i style="width:${Math.round((d.progress || 0) * 100)}%"></i></i>` : ''}</div><b>${esc(x.title)}</b><span>${x.coming ? esc(tx('asEp', x.ep) + ', ' + LI.wait(x)) : (animeNew(x) ? `<em>${esc(tx('liNew'))}</em> ` : '') + esc(epName(x.ep, x.epTitle))}</span>`];
  }
  if (k === 'ep') return ['wide' + (x.watched ? ' seen' : ''), pic(x.still || row.img, row.color) + `</div><b>${esc(x.type && x.type !== 'main' ? tx('libSpecial') + ' ' + x.ep : tx('asEp', x.ep))}</b><span>${x.next ? `<em>${esc(tx('laNextUp'))}</em> ` : ''}${esc([x.watched ? tx('libWatched') : '', real(x.title), x.len ? tx('hbMin', x.len) : ''].filter(Boolean).join(', '))}</span>`];
  // a show
  const sub = row.sub ? row.sub(x) : x.rel ? esc(tx('relN')[x.rel] || x.rel) : mark(x) + esc([tx('fmtN')[x.format] || '', x.year || ''].filter(Boolean).join(' '));
  return ['po', pic(x.cover, x.color) + `${row.bar ? prog(x.progress, x.eps || x.total) : ''}</div><b>${esc(x.title)}</b><span>${sub}</span>`];
}
const rowHtml = (row, r) => dots(`<section class="row ${row.kind}${row.grid ? ' grid' : ''}">${row.t ? `<h2>${esc(row.t)}</h2>` : ''}<div class="strip">${row.items.map((x, c) => { const [cls, h] = cell(row, x); return `<div class="fx ${cls}" data-f="${r}-${c}">${h}</div>`; }).join('')}</div></section>`);
const grid = (id, items, o) => Array.from({ length: Math.ceil(items.length / COLS) }, (_, i) => sect(id + i, '', 'media', items.slice(i * COLS, i * COLS + COLS), { grid: true, ...o }));
const meta = c => metaLine(c).concat(c.score ? tx('laRate', c.score) : []).join(', ');
const genres = c => (c.genres || []).slice(0, 4).map(genreName).join(', ');

// ---------- the screens: what they show ----------
const arrived = () => notesNow().filter(n => n.kind === 'new');
const stateNote = (st, no) => tx(st === 'loading' || st === 'idle' ? 'hbLoading' : st === 'down' ? 'hbDown' : no);
const SC = {
  home() {
    const H = hub(), d = H.home.data || {}, rows = [], add = (id, t, kind, items, o) => { if (items && items.length) rows.push(sect(id, t, kind, items, o)); };
    if (!H.home.data && H.home.state !== 'down') hubLoadHome();
    if (d.signedOut) rows.push(sect('out', tx('laOut'), 'btn', [{ n: tx('laSignIn'), go: () => hubSeanime() }]));
    add('cont', tx('rowCont'), 'cont', anime.items.concat(anime.coming || []));
    add('watch', tx('rowWatching'), 'media', d.watching, { bar: 1, sub: c => esc(tx('laOf', c.progress || 0, c.eps)) });
    add('seq', tx('laNewSeasons'), 'media', lib.dl && lib.dl.data && lib.dl.data.sequels);
    if (d.seasonName) add('season', tx('rowSeason', ...d.seasonName), 'media', d.season);
    add('trend', tx('rowTrending'), 'media', d.trending);
    if (d.upcomingName) add('next', tx('rowUpcoming', ...d.upcomingName), 'media', d.upcoming);
    add('pop', tx('rowPopular'), 'media', d.popular); add('top', tx('rowTop'), 'media', d.top); add('mov', tx('rowMovies'), 'media', d.movies);
    if (H.home.state === 'down') rows.push(sect('again', rows.length ? tx('hbDown') : '', 'btn', [{ n: tx('laRetry'), go: () => { H.home.state = 'loading'; hubLoadHome(true); } }]));
    return { rows, top: 46, note: rows.length > 1 || (rows[0] && rows[0].kind !== 'btn') ? '' : stateNote(H.home.state, 'laEmptyList') };
  },
  browse() {
    const B = hub().browse; if (B.state === 'idle') hubBrowse(true);
    const chips = filters().map(f => ({ n: f.k === 'search' ? (f.v ? tx('laQ', f.v) : f.ph) : f.v === tx('fAll') ? f.n : f.v, ic: f.ic, on: f.on || (f.k === 'search' && !!f.v), f }));
    return { rows: [sect('chips', '', 'chip', chips), ...grid('g', B.items)], top: 12, dim: 1, note: B.items.length ? '' : stateNote(B.state, 'hbNone') };
  },
  list() {
    const H = hub(), d = H.list.data || {}; if (!H.list.data && H.list.state !== 'down' && !H.list.busy) hubLoadLists();
    const on = tx('onList'), L = [['CURRENT', tx('rowWatching')], ['PC', tx('laOnPc')], ['PLANNING', tx('laWant')], ['REPEATING', on.REPEATING], ['PAUSED', on.PAUSED], ['COMPLETED', on.COMPLETED], ['DROPPED', on.DROPPED]]
      .map(([k, n]) => ({ k, n, items: k === 'PC' ? lib.shows : d[k] || [] })).filter(x => x.items.length || x.k === 'CURRENT' || x.k === 'PC' || x.k === M.chip);
    if (!L.some(x => x.k === M.chip)) M.chip = 'CURRENT';
    const cur = L.find(x => x.k === M.chip), pc = M.chip === 'PC', st = pc ? lib.state : H.list.state;
    const sub = pc ? c => { const n = c.files.filter(f => f.type === 'main' && !f.watched).length; return (c.files.some(f => f.new) ? `<em>${esc(tx('liNew'))}</em> ` : '') + esc(n ? tx('laLeft', n) : tx('laAllSeen')); } : c => esc(tx('laOf', c.progress || 0, c.eps));
    return { rows: [sect('chips', '', 'chip', L.map(x => ({ n: x.n, v: x.items.length, on: x.k === M.chip, k: x.k })), { start: L.indexOf(cur) }), ...grid(M.chip, cur.items, { bar: 1, sub })], top: 12, dim: 1, note: cur.items.length ? '' : stateNote(st, 'laEmptyList') };
  },
  dl() {
    const d = lib.dl && lib.dl.data, rows = [], pics = id => { const x = lib.shows.find(s => s.id === id); return x ? x.banner || x.cover : ''; };
    const line = (id, t, L) => L.forEach((x, i) => rows.push(sect(id + i, i ? '' : t, 'line', [x])));
    line('new', tx('laArrived'), arrived().map(n => ({ note: n, id: n.id, n: n.title, s: tx('asEp', n.ep) + ', ' + tx('ago', n.ageH), img: n.cover, color: n.color, bg: pics(n.id), a: tx('liPlay') })));
    if (d) {
      const run = d.jobs.filter(j => j.state === 'running' || Date.now() / 1000 - j.at < 90).map(j => ({ id: j.id, n: j.title, s: j.state === 'running' ? tx('dlRun', j.done, j.total) : j.state === 'error' ? tx('dlErr') : tx('dlDone', j.done, j.batch) }));
      const tor = d.active.map(r => { const pct = Math.round((r.progress || 0) * 100); return { id: r.id, n: r.show ? r.show + (r.ep ? ', ' + tx('dlEpN', r.ep) : '') : r.folder || r.name, s: [pct + ' %', dlTorState(r)].filter(Boolean).join(', '), pct }; });
      line('run', tx('laLoading'), run.concat(tor));
      line('miss', tx('laMissing'), d.missing.map(r => ({ miss: r, id: r.id, n: r.title, s: [tx('dlMissing', r.eps), r.way ? tx('dlWay', r.way) : '', r.retry && r.retry * 1000 > Date.now() ? tx('dlRetry', airWhen(r.retry)) : ''].filter(Boolean).join(', '), img: r.cover, color: r.color, bg: r.banner, a: tx('laGet') })));
    }
    const none = !rows.length, st = !lib.dl ? 'loading' : lib.dl.state;
    line('tool', none ? tx(st === 'loading' ? 'dlLoading' : st === 'down' ? 'dlDown' : 'laNothing') : '', [{ go: browseSearch, n: tx('laFind'), s: tx('laFindS') }, { go: () => hubSeanime(null), n: tx('laHand'), s: tx('laHandS') }]);
    return { rows, top: 13, dim: 1 };
  },
  det() {
    const p = det(), d = p.d || p.card, nx = detNextEp(p), any = nx || detAnyEp(p), acts = [], rows = [], r = p.d || {};
    if (any) acts.push({ n: tx(nx && d.progress ? 'actResume' : 'actPlay', any.ep), ic: IC_PLAY, go: () => hubPlay(d, any) });
    acts.push({ n: d.list ? tx('actList', d.list, d.progress, d.eps) : tx('actAdd'), ic: d.list ? IC_CHECK : IC_PLUS, go: () => status(d) });
    if ((d.aired || 0) > 0 && (d.local || 0) < d.aired) acts.push({ n: tx('actDl'), ic: IC_DL, go: () => get(d) });
    rows.push(sect('acts', '', 'btn', acts));
    if (p.eps && p.eps.length) rows.push(sect('eps', tx('laOnPc'), 'ep', p.eps.map(e => nx && e.path === nx.path ? { ...e, next: 1 } : e), { img: d.banner || d.cover, color: d.color, start: nx ? Math.max(0, p.eps.findIndex(e => e.path === nx.path)) : 0 }));
    if (r.relations && r.relations.length) rows.push(sect('rel', tx('rowRel'), 'media', r.relations));
    if (r.recs && r.recs.length) rows.push(sect('rec', tx('rowRecs'), 'media', r.recs));
    if (r.chars && r.chars.length) rows.push(sect('chr', tx('rowChars'), 'char', r.chars));
    return { rows, top: 46, page: 1, d, note: p.d ? '' : ' ' };
  },
};
function hero(row, x) {                                // title, one line, one quiet line, the story
  if (S.page) {
    const d = S.d, q = [genres(d), (d.studios || []).join(', '), ...(d.ranks || []).slice(0, 1).map(r => tx('hbRank', r))].filter(Boolean).join(', ');
    return [d.title, meta(d), q, d.desc || ''];
  }
  if (!row || !x) return ['', '', ''];
  if (row.kind === 'cont') return [x.title, epName(x.ep, x.epTitle), x.coming ? comingText(x) : animeNew(x) ? tx('liNew') : (x.unwatched || 0) > 1 ? tx('hbMore', x.unwatched - 1) : ''];
  if (row.kind === 'media') return [x.title, meta(x), [genres(x), x.list ? tx('actList', x.list, x.progress, x.eps) : '', x.next && x.next.airingAt ? tx('hbNextAir', x.next.episode, airWhen(x.next.airingAt)) : ''].filter(Boolean).join(', '), x.desc || ''];
  return ['', '', ''];
}

// ---------- drawing ----------
function setup() {
  if (box) return;
  document.body.insertAdjacentHTML('beforeend', '<div id="la" hidden><div id="la-bg"></div><div id="la-in"><div id="la-tabs"></div><div id="la-hero"></div><div id="la-view"><div id="la-rows"></div></div><div id="la-cal" hidden></div><p id="la-note"></p><div class="li-foot"></div></div></div>');
  box = E('la');
}
function tabsHtml() {
  const n = arrived().length + dlBusy();
  return `<i>LB</i>${tx('laTabs').slice(0, TABS.length).map((x, i) => `<span class="${!det() && TABS[i] === lib.tab ? 'on' : ''}">${esc(x)}${i === 4 && n ? `<em>${n}</em>` : ''}</span>`).join('')}<i>RB</i>`;
}
const put = (id, h) => { h = dots(h); const e = typeof id === 'string' ? E(id) : id; if (e.h !== h) { e.h = h; e.innerHTML = h; } };
function render() {
  setup(); if (!lib) return hide();
  if (lib.tab === 'lib') { lib.tab = 'list'; M.chip = 'PC'; mem('list').r = 1; delete mem('list').c.chips; }   // the old tab names still work (options, voice, home screen)
  if (lib.tab === 'notes' || lib.tab === 'seanime') lib.tab = 'dl';
  hub(); if (!lib.dl) dlLoad().then(() => { if (lib && lib.tab !== 'dl') render(); });   // the badge, new seasons
  const k = name(), fresh = box.hidden || k !== key0; if (box.hidden) LI.still(true); box.hidden = false;
  if (fresh) { key0 = k; cache = []; E('la-rows').replaceChildren(); if (!calm()) E('la-in').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 80, easing: 'ease-out' }); }
  const c0 = !det() && lib.tab === 'cal';
  E('la-cal').hidden = !c0; E('la-view').hidden = c0; put('la-tabs', tabsHtml());
  if (c0) { S = { cal: 1, rows: [] }; box.className = 'dim'; E('la-note').textContent = ''; return calendarView(); }
  const c1 = E('la-cal').querySelector('.fx.f'); if (c1) c1.classList.remove('f');
  S = SC[det() ? 'det' : lib.tab](); box.className = (S.dim ? 'dim' : '') + (S.page ? ' page' : '');
  E('la-view').style.top = S.top + 'rem'; E('la-note').textContent = S.note || '';
  const R = E('la-rows');
  S.rows.forEach((row, r) => {                          // only rows whose content changed are drawn again, with the pictures they had
    const h = rowHtml(row, r); if (cache[r] === h) return; cache[r] = h;
    const t = document.createElement('template'); t.innerHTML = h; const e = t.content.firstElementChild, old = R.children[r];
    if (!old) return R.append(e);
    const had = new Map([...old.querySelectorAll('img[src]')].map(i => [i.dataset.src, i]));
    e.querySelectorAll('img').forEach(i => { const o = had.get(i.dataset.src); if (o) { had.delete(i.dataset.src); i.replaceWith(o); } });
    old.replaceWith(e);
  });
  while (R.children.length > S.rows.length) R.lastElementChild.remove();
  cache.length = S.rows.length;
  place(fresh);
}
function at() {                                         // the lit thing: row, column
  const m = mem(name()); if (!S || !S.rows.length) return { m, row: null, x: null, r: 0, c: 0 };
  const r = Math.max(0, Math.min(m.r, S.rows.length - 1)), row = S.rows[r];
  const want = row.grid ? m.gc || 0 : m.c[row.id] === undefined ? row.start || 0 : m.c[row.id], c = Math.max(0, Math.min(want, row.items.length - 1));
  return { m, row, r, c, x: row.items[c] };
}
function place(fresh) {
  const { row, r, c, x } = at(), R = E('la-rows'), view = E('la-view').clientHeight, old = R.querySelector('.fx.f');
  const e = row && R.querySelector(`[data-f="${r}-${c}"]`);
  if (old !== e) { if (old) old.classList.remove('f'); if (e) { e.classList.add('f'); if (!fresh) LI.flow(e, old); } }
  LI.s.dir = '';
  if (e) {
    // the lit row stands at the top of the view; the filters stay in view above the first line of posters
    const sec = R.children[r], line = row.kind === 'line', chips = S.rows[0].kind === 'chip';
    let y = (chips || S.page) && r < 2 ? 0 : sec.offsetTop;
    if (line) y = Math.max(0, Math.min(sec.offsetTop - view * .4, R.scrollHeight - view + 130 * innerWidth / 1920));
    R.style.transform = `translateY(${-y}px)`;
    for (let i = 0; i < R.children.length; i++) R.children[i].classList.toggle('out', !line && R.children[i].offsetTop < y - 2);
    box.classList.toggle('low', !!S.page && r > 1);
    if (!row.grid && !line) {
      const st = e.parentElement, max = Math.max(0, st.scrollWidth - st.clientWidth), keep = row.kind === 'chip' ? st.clientWidth * .5 : (e.offsetWidth + 16) * (e.classList.contains('po') ? 2 : 1);
      st.style.transform = `translateX(${-Math.max(0, Math.min(max, e.offsetLeft - keep))}px)`;
    }
    pics(r, c);
  }
  const [h, p, q, txt] = hero(row, x);
  put('la-hero', S.dim || !h ? '' : `<h1 class="${h.length > 36 ? 's' : h.length > 22 ? 'm' : 'l'}">${esc(h)}</h1><p class="p1">${esc(p)}</p><p>${esc(q)}</p>${txt ? `<p class="txt">${esc(txt)}</p>` : ''}`);
  back(S.page ? S.d.banner || S.d.cover : x ? x.bg || x.still || x.banner || x.cover || '' : '');
  foot(row, x);
  if (lib.tab === 'browse' && !det() && lib.hub.browse.more && !lib.hub.browse.loading && lib.hub.browse.items.length && r >= S.rows.length - 3) hubBrowse(false);
}
function pics(r, c) {                                   // pictures only around the light
  const R = E('la-rows').children, m = mem(name());
  for (let i = Math.max(0, r - 1); i < Math.min(R.length, r + (S.rows[r].kind === 'line' ? 9 : 4)); i++) {
    const row = S.rows[i], k = i === r ? c : row.grid ? 3 : m.c[row.id] === undefined ? row.start || 0 : m.c[row.id], L = R[i].querySelectorAll('.fx');
    for (let j = Math.max(0, k - 4); j < Math.min(L.length, k + 10); j++) { const im = L[j].querySelector('img[data-src]'); if (im && !im.getAttribute('src')) { im.onerror = () => im.remove(); im.src = im.dataset.src; } }
  }
}
// the picture behind it: once the light rested for a moment, decoded first, then a short fade
function back(u) {
  if (u === bgU) return; bgU = u; clearTimeout(bgT);
  bgT = setTimeout(async () => {
    const b = E('la-bg'), clear = e => [...b.children].forEach(o => { if (o !== e) o.remove(); });
    if (!u) return clear(null);
    const im = new Image(); im.alt = ''; im.src = u; try { await im.decode(); } catch (e) { return; }
    if (bgU !== u) return; b.append(im); if (calm()) return clear(im);
    im.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180 }).onfinish = () => clear(im);
  }, 160);
}
const hint = h => h.filter(Boolean).map(([k, t]) => `<span><i>${k}</i><b>${esc(t)}</b></span>`).join('');
function foot(row, x, l) {
  const k = row && row.kind;
  const A = !row ? '' : k === 'chip' ? lib.tab === 'list' ? '' : tx('laPick') : k === 'btn' ? tx('laPick') : k === 'cont' ? tx(x.coming ? comingWay(x) ? 'laOpen' : 'liFetch' : 'liPlay') : k === 'ep' ? tx('liPlay') : k === 'line' ? x.a || (x.go || x.id ? tx('laOpen') : '') : k === 'char' ? '' : tx('laOpen');
  const X = !row ? '' : k === 'chip' ? lib.tab === 'browse' ? tx('laReset') : '' : k === 'char' || (k === 'line' && !x.id) || (k === 'btn' && !S.page) ? '' : tx('liOptions');
  if (l === undefined) l = S.dim && k === 'media' ? x.title + (metaLine(x).length ? ', ' + meta(x) : '') : '';
  put(box.querySelector('.li-foot'), (l ? `<span class="l"><b>${esc(l)}</b></span>` : '') + hint([A && ['A', A], X && ['X', X], ['Y', tx('laSearch')], ['B', tx('liBack')]]));
}

// ---------- calendar: a week in columns, the season bars below (data and keys: calendar.js) ----------
function calendarView() {
  const C = cal(), el = E('la-cal'); if (!C.data && C.state !== 'down' && !C.busy) calLoad();
  let m = calModel();
  if (!m.shows.size) { put(el, ''); put('la-hero', ''); E('la-note').textContent = stateNote(C.state, 'calNone'); back(''); return foot(null, null, ''); }
  m = calFocus(m);
  const list = calShowList(m), down = C.zone === 'shows', day = m.days[C.d];
  C.s = Math.max(0, Math.min(C.s, list.length - 1)); C.i = day.items.length ? Math.max(0, Math.min(C.i, day.items.length - 1)) : 0;
  const ep = (it, d, i) => {
    const w = m.shows.get(it.id), fin = it.finale || (w.eps && it.ep === w.eps), st = calState(it, w);
    return `<div class="fx ep st-${st}" data-f="${d}-${i}"><div class="pic" style="background:${esc(w.color || '')}">${w.banner || w.cover ? `<img src="${esc(w.banner || w.cover)}" alt="" decoding="async">` : ''}</div><b>${esc(w.title)}</b><span>${hm(it.at)}${fin ? ` <em>${esc(tx('calFinS'))}</em>` : ', ' + esc(tx('calEp', it.ep))}</span></div>`;
  };
  put(el, `<div class="week">${m.days.map((dy, d) => {
    const D = new Date(dy.t * 1000), now = midnight(m.now) === dy.t;
    return `<div class="day${now ? ' now' : ''}" data-d="${d}"><h2>${esc(now ? tx('calToday') : tx('calDaysS')[D.getDay()] + ' ' + dmy(dy.t))}</h2><div class="clip"><div class="col">${dy.items.map((it, i) => ep(it, d, i)).join('') || `<p>${esc(tx('laDay0'))}</p>`}</div></div></div>`;
  }).join('')}</div><div class="seas"><h2>${esc(tx('laSeasons'))}</h2><div class="clip"><div class="sg">${list.map((w, k) => {
    const nx = m.items.find(it => it.id === w.id && it.at > m.now), N = calTotal(w, m.items);
    return `<div class="fx sn" data-s="${k}"><div class="pic" style="background:${esc(w.color || '')}">${w.cover ? `<img src="${esc(w.cover)}" alt="" decoding="async">` : ''}</div><div class="g"><b>${esc(w.title)}</b>${calSegs(w, m.items, m.now)}<span>${esc(tx('laSeenOf', w.progress || 0, N))}${nx ? ', ' + esc(tx('calNext', nx.ep, calWhen(nx.at))) : w.status === 'FINISHED' ? ', ' + esc(tx('calDone')) : ''}</span></div></div>`;
  }).join('')}</div></div></div>`);
  el.classList.toggle('down', down);
  const old = el.querySelector('.fx.f'), e = el.querySelector(down ? `[data-s="${C.s}"]` : `.ep[data-f="${C.d}-${C.i}"]`);
  el.querySelectorAll('.day').forEach(q => q.classList.toggle('at', !down && +q.dataset.d === C.d));
  if (old !== e) { if (old) old.classList.remove('f'); if (e) { e.classList.add('f'); LI.flow(e, old); } }
  LI.s.dir = '';
  el.querySelectorAll('.col').forEach((q, d) => { q.style.transform = !down && d === C.d && C.i > 1 && e ? `translateY(${-(e.offsetTop - e.offsetHeight)}px)` : ''; });
  const sg = el.querySelector('.sg'); sg.style.transform = down && e ? `translateY(${-Math.max(0, e.offsetTop - e.offsetHeight * 3.2)}px)` : '';
  const cur = day.items[C.i], w = down ? list[C.s] : cur && m.shows.get(cur.id), it = down ? w && (m.items.find(x => x.id === w.id && x.at > m.now) || [...m.items].reverse().find(x => x.id === w.id)) : cur;
  let h, p = '', q = '';
  if (w && it) {
    const st = calState(it, w), fut = it.at > m.now; h = w.title;
    p = `${tx('calEpOf', it.ep, w.eps)}, ${dayName(it.at)} ${hm(it.at)}`;
    q = fut ? tx('laIn', durText(it.at - m.now)) + ', ' + (w.list === 'CURRENT' || w.list === 'REPEATING' ? tx('laAuto') : tx('calSt').soonOff) : st === 'ready' ? tx('laReadyHere') : calStateText(it, w, st);
  } else if (w) { h = w.title; p = tx('laSeenOf', w.progress || 0, calTotal(w, m.items)); } else { h = tx('calDays')[new Date(day.t * 1000).getDay()] + ', ' + dmy(day.t); p = tx('calEmptyDay'); }
  put('la-hero', down ? '' : `<h1 class="${h.length > 40 ? 's' : 'm'}">${esc(h)}</h1><p class="p1">${esc(p)}</p><p>${esc(q)}</p>`);
  back(w ? w.banner || w.cover || '' : '');
  foot(w ? { kind: 'media' } : null, w, down ? '' : calWeekLabel(m) + (C.wk ? '' : ' ' + tx('laWeeks')));
}

// ---------- options (X): the same panel as on the home screen ----------
const opt = p => { buzz('select'); LI.openOpt(p); };
// status and progress are saved together, and only when a status is chosen
function status(c) {
  if (!c || !c.id) return; if (c.manga) return toast(tx('hbMangaN'), 2500);
  let p = c.progress || 0; const max = c.eps || Math.max(c.aired || 0, p) || 2000, L = ['CURRENT', 'PLANNING', 'PAUSED', 'COMPLETED', ...(c.list === 'COMPLETED' || c.list === 'REPEATING' ? ['REPEATING'] : []), 'DROPPED'];
  const T = { CURRENT: ['stCur', () => tx('stCurSub', p, c.aired || 0)], PLANNING: ['stPlan', () => tx('stPlanSub')], PAUSED: ['stPause', () => tx('stPauseSub')], COMPLETED: ['stDone', () => tx('stDoneSub')], REPEATING: ['stRe', () => tx('stReSub')], DROPPED: ['stDrop', () => tx('stDropSub')], REMOVE: ['stDel', () => tx('stDelSub')] };
  const rows = [{ ic: 'list', n: tx('laUpTo'), v: () => tx('laUpToV', p), cyc: d => { p = Math.max(0, Math.min(max, p + d)); } },
    ...L.concat(c.list ? ['REMOVE'] : []).map(v => ({ ic: v === c.list ? 'check' : 'none', n: tx(T[v][0]), get sub() { return T[v][1](); }, act: () => hubSet(c, v, v === 'COMPLETED' ? c.eps || Math.max(p, c.aired || 0) : p) }))];
  opt({ t: c.title, sub: tx('laSaveS'), rows, i: 1 + Math.max(0, L.indexOf(c.list || 'PLANNING')) });
}
function get(c) {                                      // missing episodes: straight away for a watched show, else ask how many
  if (c.list === 'CURRENT' || c.list === 'REPEATING') return dlGo(c, 'missing');
  const n = Math.max(0, (c.aired || 0) - (c.list === 'COMPLETED' ? 0 : c.progress || 0) - (c.local || 0)), go = k => () => { dlGo(c, k); setTimeout(() => hubRefreshMine(c.id), 2500); };
  opt({ t: c.title, sub: tx('actDl'), rows: [{ ic: 'load', n: tx('askStart', n), sub: tx('askStartSub'), act: go('start') }, ...(n > 1 ? [{ ic: 'play', n: tx('askTry'), sub: tx('askTrySub'), act: go('one') }] : [])] });
}
function full(x) {                                      // the show with everything known about it
  const H = lib.hub, all = [].concat(...Object.values(H.list.data || {}), ...Object.values(H.home.data || {}).filter(Array.isArray), H.browse.items, (H.cal && H.cal.data && H.cal.data.shows) || []);
  return all.find(c => c && c.id === x.id) || x;
}
function showOpts(x, o = {}) {
  if (!x || !x.id) return buzz('edge'); if (x.manga) return toast(tx('hbMangaN'), 2500);
  const c = full(x), ready = o.ep || anime.items.find(i => i.id === x.id), rows = [];
  if (o.coming) rows.push({ ic: 'load', n: tx('liFetch'), sub: dots(comingText(o.coming)), act: () => comingLoad(o.coming) });
  else if (ready && ready.path) rows.push({ ic: 'play', n: tx('actPlay', ready.ep), act: () => hubPlay(x, ready) });
  if (o.note) rows.push({ ic: 'eye', n: tx('laSeen1'), sub: tx('laSeenS'), act: () => libSeen([o.note.key], 'markedSeen') }, { ic: 'eye', n: tx('laSeenAll'), act: () => libSeen(arrived().map(n => n.key), 'allSeen') });
  if (!det() || det().id !== x.id) rows.push({ ic: 'anime', n: tx('laPage'), act: () => hubOpen(c) });
  rows.push({ ic: 'list', n: tx('laStatus'), sub: c.list ? dots(tx('actList', c.list, c.progress, c.eps)) : c === x && !c.format ? '' : tx('laNotOn'), act: () => status(c) });
  if ((c.aired || 0) > 0 && (c.local || 0) < c.aired) rows.push({ ic: 'load', n: tx('laGetMiss'), act: () => get(c) });
  rows.push({ ic: 'web', n: tx('laSea'), sub: tx('laSeaS'), act: () => hubSeanime(x.id) });
  opt({ t: x.title || c.title, sub: o.sub || '', rows });
}
function filterPick(f) {
  const B = lib.hub.browse;
  if (f.k === 'search') return browseSearch();
  opt({ t: f.n, sub: '', i: Math.max(0, f.opts.findIndex(o => JSON.stringify(o.v) === JSON.stringify(f.cur))), rows: f.opts.map(o => ({ ic: JSON.stringify(o.v) === JSON.stringify(f.cur) ? 'check' : 'none', n: o.n, act: () => {
    const q = { ...B.q };
    if (f.k === 'season') { delete q.season; delete q.year; if (o.v) Object.assign(q, o.v); } else if (o.v == null) delete q[f.k]; else q[f.k] = o.v;
    B.q = q; hubBrowse(true);
  } })) });
}

// ---------- keys ----------
function tab(d) {
  buzz('tick'); const i = TABS.indexOf(lib.tab); lib.hub.det = [];
  lib.tab = TABS[(i + d + TABS.length) % TABS.length]; if (lib.tab === 'dl') dlLoad(); render();
}
function key(b) {
  if (!S) render();
  if (b === 'lb' || b === 'rb') return tab(b === 'rb' ? 1 : -1);
  if (b === 'view') return animeRefresh();
  if (b === 'y') return browseSearch();
  if (['up', 'down', 'left', 'right'].includes(b)) LI.s.dir = b;
  if (S.cal) {
    if (b !== 'x') return calKey(b);
    const C = cal(), m = calModel(), it = m.days[C.d].items[C.i], w = C.zone === 'shows' ? calShowList(m)[C.s] : it && m.shows.get(it.id);
    return w ? showOpts(w) : buzz('edge');
  }
  const { m, row, r, c, x } = at();
  if (b === 'b') {
    if (det()) { buzz('tick'); delete M[name()]; lib.hub.det.pop(); return render(); }
    const B = lib.hub.browse;
    if (lib.tab === 'browse' && B.q.search) { buzz('tick'); B.q = { ...B.q, search: undefined, sort: 'POPULARITY_DESC' }; return hubBrowse(true); }
    if (r > (S.dim && S.rows[0].kind === 'chip' ? 1 : 0)) { buzz('tick'); m.r = S.rows[0].kind === 'chip' ? 1 : 0; return place(); }   // far down: back to the top first
    return libHide();
  }
  if (!row) return;
  if (b === 'up' || b === 'down') {
    const k = r + (b === 'up' ? -1 : 1); if (k < 0 || k >= S.rows.length) return buzz('edge');
    buzz('tick'); m.r = k; return place();
  }
  if (b === 'left' || b === 'right') {
    const k = c + (b === 'left' ? -1 : 1); if (k < 0 || k >= row.items.length) return buzz('edge');
    buzz('tick'); if (row.grid) m.gc = k; else m.c[row.id] = k;
    if (row.kind === 'chip' && lib.tab === 'list') { M.chip = row.items[k].k; m.gc = 0; return render(); }   // My shows: the list follows the light
    return place();
  }
  if (b === 'x') {
    if (row.kind === 'chip') { if (lib.tab !== 'browse') return; buzz('select'); lib.hub.browse.q = { sort: 'POPULARITY_DESC' }; return hubBrowse(true); }
    if (row.kind === 'char') return;
    if (row.kind === 'line') { if (x.id) showOpts({ id: x.id, title: (x.note || x.miss || {}).title || x.n, cover: x.img, banner: x.bg }, { sub: x.s, note: x.note, ep: x.note && x.note.path ? x.note : null }); return; }
    if (S.page && row.kind === 'btn') return showOpts(S.d, { ep: detNextEp(det()) || detAnyEp(det()) });
    if (S.page && row.kind === 'ep') return showOpts(S.d, { ep: x, sub: epName(x.ep, x.title) });
    if (row.kind === 'btn') return;
    return showOpts(x, row.kind !== 'cont' ? {} : x.coming ? { coming: x, sub: tx('asEp', x.ep) } : { ep: x, sub: epName(x.ep, x.epTitle) });
  }
  if (b !== 'a') return;
  if (row.kind === 'chip') { if (lib.tab === 'browse') filterPick(x.f); else if (S.rows.length > 1) { LI.s.dir = 'down'; buzz('tick'); m.r = 1; place(); } return; }
  if (x.go) { buzz('select'); return x.go(); }
  if (row.kind === 'cont') return !x.coming ? hubPlay(x, x) : comingWay(x) ? hubOpen(full(x)) : comingLoad(x);
  if (row.kind === 'ep') return hubPlay(S.d, x);
  if (row.kind === 'media') return hubOpen(full(x));
  if (row.kind === 'line') {
    if (x.note && x.note.path) { invoke('anime_seen', { keys: [x.note.key] }).catch(() => {}); return hubPlay(lib.shows.find(q => q.id === x.id) || { id: x.id, title: x.n, cover: x.img }, { path: x.note.path, ep: x.note.ep }); }
    if (x.miss) return dlGo(x.miss, 'missing');
    if (x.id) return hubOpen(full({ id: x.id, title: x.n, cover: x.img }));
  }
}
function hide() { clearTimeout(bgT); bgU = null; S = null; key0 = ''; if (box && !box.hidden) { LI.still(false); box.hidden = true; E('la-bg').replaceChildren(); E('la-rows').replaceChildren(); cache = []; } }
// opened new (not coming back from an episode): Home from the top, My shows and Discover on their first poster
function opened() { for (const k of Object.keys(M)) delete M[k]; M.chip = 'CURRENT'; mem('browse').r = mem('list').r = 1; }
function init() { Object.assign(STR.de, DE); Object.assign(STR.en, EN); }
init();
return { render, key, hide, opened, at, M, state: () => S };
})();
