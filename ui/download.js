// Couch OS · Anime library, tab "Laden" (2026-11-23): download episodes from the couch.
// Sections: Suche (Y, on-screen keyboard) · Wird geladen (torrents + running searches) · Fehlt noch (aired episodes of
// Watching shows that are not on disk) · Neue Staffeln (sequels of finished shows) · Beliebt diese Saison.
// A on a missing row loads all missing episodes, X only the next one. A on any other show asks once:
// "Anfangen" (all aired episodes, the show goes to Watching so new ones come by themselves) or "Reinschauen" (episode 1).
// Torrents load one after another (qBittorrent queue, max 1 active download, 2026-11-26): rows show "als Nächstes dran" /
// "wartet · Platz n". View (keyboard V / R / F5) refreshes like Seanime's buttons (AniList + library scan, library.js).
// The release is picked by the launcher (Rust dl.rs: 1080p, most seeders, no raws/dub-only); files land in the library folder.

const IC_DL = '<svg class="ic" viewBox="0 0 24 24"><path d="M12 4v11"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19.5h14"/></svg>';
Object.assign(STR.de, {
  dlTab: 'Laden', dlKick: 'Folgen laden', dlLoading: 'Wird geladen …', dlDown: 'Seanime nicht erreichbar',
  dlSecSearch: q => 'Suche · ' + q, dlSecActive: 'Wird geladen', dlSecMissing: 'Fehlt noch', dlSecSeq: 'Neue Staffeln', dlSecPop: (s, y) => 'Beliebt · ' + ({ WINTER: 'Winter', SPRING: 'Frühling', SUMMER: 'Sommer', FALL: 'Herbst' }[s] || s) + ' ' + y,
  dlNone: 'Nichts fehlt – alle erschienenen Folgen sind da', dlNoneSub: '<i>Y</i> sucht eine neue Serie',
  dlSearchNone: 'Nichts gefunden', dlSearchT: 'Anime suchen',
  dlMissing: e => e.length === 1 ? 'Folge ' + e[0] + ' fehlt' : 'Folgen ' + e[0] + '–' + e[e.length - 1] + ' fehlen (' + e.length + ')',
  dlBusyRow: 'wird schon geladen …', dlWay: n => n === 1 ? '1 weitere unterwegs' : n + ' weitere unterwegs',
  dlRetry: t => 'noch kein Release · sucht wieder ' + t, dlAuto: 'automatisch', dlEpN: e => 'Folge ' + e,
  dlRun: (d, n) => n ? 'Sucht Releases … ' + d + ' von ' + n : 'Wird eingerichtet …', dlDone: (d, b) => b ? 'Ganze Staffel als Paket in der Warteschlange' : (d === 1 ? '1 Folge' : d + ' Folgen') + ' in der Warteschlange',
  dlFail: f => (f.length === 1 ? 'Folge ' + f[0] : 'Folgen ' + f.join(', ')) + ' nicht gefunden',
  dlErr: 'Kein passender Release gefunden', dlStarted: t => t + ': Suche läuft', dlListed: t => t + ' steht jetzt auf Watching',
  stRel: a => 'Läuft · ' + (a ? 'Folge ' + a + ' erschienen' : 'noch keine Folge'), stFin: n => 'Abgeschlossen' + (n ? ' · ' + n + ' Folgen' : ''), stSoon: 'Erscheint bald',
  onList: { CURRENT: 'Watching', PLANNING: 'Geplant', COMPLETED: 'Gesehen', PAUSED: 'Pausiert', DROPPED: 'Abgebrochen', REPEATING: 'Rewatch' },
  dlLocal: n => n + ' auf diesem PC', dlA: 'laden',
  tQueued: n => n === 1 ? 'als Nächstes dran' : 'wartet · Platz ' + n, tStalled: 'sucht Quellen …', tChecking: 'wird geprüft', tPaused: 'pausiert', tError: 'Fehler',
  dlFoot: '<i>A</i>laden · <i>X</i>nur nächste Folge · <i>Y</i>suchen · <i>⧉</i>aktualisieren · <i>LB</i><i>RB</i>Tabs · <i>B</i>zurück',
  dlFootShow: '<i>A</i>laden · <i>Y</i>suchen · <i>⧉</i>aktualisieren · <i>LB</i><i>RB</i>Tabs · <i>B</i>zurück',
  dlFootIdle: '<i>Y</i>suchen · <i>⧉</i>aktualisieren · <i>LB</i><i>RB</i>Tabs · <i>B</i>zurück',
  askStart: n => n ? 'Anfangen · ' + (n === 1 ? '1 Folge' : 'alle ' + n + ' Folgen') + ' laden' : 'Auf Watching setzen',
  askStartSub: 'Kommt auf deine Watching-Liste, neue Folgen laden dann von selbst',
  askTry: 'Reinschauen · nur Folge 1', askTrySub: 'Lädt nur Folge 1, die Serie kommt auf Geplant (lädt nichts von selbst)', askNo: 'Abbrechen',
  dlAskFoot: '<i>A</i>wählen · <i>B</i>abbrechen',
});
Object.assign(STR.en, {
  dlTab: 'Download', dlKick: 'Download episodes', dlLoading: 'Loading …', dlDown: 'Seanime not reachable',
  dlSecSearch: q => 'Search · ' + q, dlSecActive: 'Downloading', dlSecMissing: 'Missing', dlSecSeq: 'New seasons', dlSecPop: (s, y) => 'Popular · ' + s[0] + s.slice(1).toLowerCase() + ' ' + y,
  dlNone: 'Nothing missing – every aired episode is here', dlNoneSub: '<i>Y</i> searches for a new show',
  dlSearchNone: 'Nothing found', dlSearchT: 'Search anime',
  dlMissing: e => e.length === 1 ? 'Episode ' + e[0] + ' missing' : 'Episodes ' + e[0] + '–' + e[e.length - 1] + ' missing (' + e.length + ')',
  dlBusyRow: 'already downloading …', dlWay: n => n + ' more on the way',
  dlRetry: t => 'no release yet · looks again ' + t, dlAuto: 'automatic', dlEpN: e => 'Episode ' + e,
  dlRun: (d, n) => n ? 'Finding releases … ' + d + ' of ' + n : 'Setting up …', dlDone: (d, b) => b ? 'Whole season queued as one pack' : (d === 1 ? '1 episode' : d + ' episodes') + ' queued',
  dlFail: f => (f.length === 1 ? 'Episode ' + f[0] : 'Episodes ' + f.join(', ')) + ' not found',
  dlErr: 'No matching release found', dlStarted: t => t + ': searching', dlListed: t => t + ' is now on Watching',
  stRel: a => 'Airing · ' + (a ? 'episode ' + a + ' out' : 'no episode yet'), stFin: n => 'Finished' + (n ? ' · ' + n + ' episodes' : ''), stSoon: 'Coming soon',
  onList: { CURRENT: 'Watching', PLANNING: 'Planning', COMPLETED: 'Completed', PAUSED: 'Paused', DROPPED: 'Dropped', REPEATING: 'Rewatching' },
  dlLocal: n => n + ' on this PC', dlA: 'download',
  tQueued: n => n === 1 ? 'up next' : 'waiting · #' + n, tStalled: 'looking for peers …', tChecking: 'checking', tPaused: 'paused', tError: 'error',
  dlFoot: '<i>A</i>download · <i>X</i>next episode only · <i>Y</i>search · <i>⧉</i>refresh · <i>LB</i><i>RB</i>tabs · <i>B</i>back',
  dlFootShow: '<i>A</i>download · <i>Y</i>search · <i>⧉</i>refresh · <i>LB</i><i>RB</i>tabs · <i>B</i>back',
  dlFootIdle: '<i>Y</i>search · <i>⧉</i>refresh · <i>LB</i><i>RB</i>tabs · <i>B</i>back',
  askStart: n => n ? 'Start · download ' + (n === 1 ? '1 episode' : 'all ' + n + ' episodes') : 'Put on Watching',
  askStartSub: 'Goes on your Watching list, new episodes then download by themselves',
  askTry: 'Try it · episode 1 only', askTrySub: 'Downloads episode 1 only; the show goes on Planning (nothing downloads by itself)', askNo: 'Cancel',
  dlAskFoot: '<i>A</i>choose · <i>B</i>cancel',
});

// lib.dl: { data, state, di, search: { q, rows } | null, ask: { row, sel, opts } | null }
var dlTimer = 0;
const dlBusy = () => {
  const d = lib && lib.dl && lib.dl.data;
  return d ? d.active.filter(a => a.status !== 'paused').length + d.jobs.filter(j => j.state === 'running').length : 0;
};
async function dlLoad() {
  if (!lib) return;
  if (!lib.dl) lib.dl = { data: null, state: 'loading', di: 0, search: null, ask: null };
  clearTimeout(dlTimer);
  try { lib.dl.data = await invoke('anime_dl_list'); lib.dl.state = 'ok'; }
  catch (e) { if (!lib || !lib.dl) return; if (!lib.dl.data) lib.dl.state = 'down'; }
  if (!lib || !lib.dl) return;
  if (lib.tab === 'dl') libRender();
  // refresh while the tab is open: faster while something runs
  if (lib.tab === 'dl') dlTimer = setTimeout(dlLoad, dlBusy() ? 3000 : 15000);
}

// flat list of rows, each { kind: 'job'|'tor'|'miss'|'show', sec, ... }; section titles in between
function dlRows() {
  const L = lib.dl, d = L.data, out = [];
  if (!d) return out;
  const add = (sec, kind, xs) => xs.forEach(x => out.push({ ...x, kind, sec }));
  if (L.search) add(tx('dlSecSearch', L.search.q), 'show', L.search.rows);
  const jobs = d.jobs.filter(j => j.state === 'running' || Date.now() / 1000 - j.at < 90);
  add(tx('dlSecActive'), 'job', jobs);
  add(tx('dlSecActive'), 'tor', d.active);
  add(tx('dlSecMissing'), 'miss', d.missing);
  add(tx('dlSecSeq'), 'show', d.sequels);
  add(tx('dlSecPop', d.season, d.year), 'show', d.popular);
  return out;
}
const dlSelectable = r => r.kind === 'miss' || r.kind === 'show';
function dlFix(rows) {   // keep the cursor on a row that does something
  const L = lib.dl;
  if (!rows.length) { L.di = 0; return; }
  L.di = Math.min(L.di, rows.length - 1);
  if (!dlSelectable(rows[L.di])) { const k = rows.findIndex(dlSelectable); if (k >= 0) L.di = k; }
}

// right-hand text of a torrent row: speed + time left while it runs, else where it stands in the queue
function dlTorState(r) {
  if (r.status === 'downloading') return [r.speed, r.eta && r.eta !== 'N/A' ? r.eta : '', r.size].filter(Boolean).join(' · ');
  if (r.status === 'queued') return [r.queue ? tx('tQueued', r.queue) : tx('tQueued', 2), r.size].filter(Boolean).join(' · ');
  const m = { stalled: 'tStalled', checking: 'tChecking', paused: 'tPaused', error: 'tError' }[r.status];
  return m ? tx(m) : r.status || '';
}
function showState(r) {
  if (r.status === 'NOT_YET_RELEASED') return tx('stSoon');
  if (r.status === 'RELEASING') return tx('stRel', r.aired);
  return tx('stFin', r.total || r.aired);
}
function dlRender() {
  if (!lib.dl) dlLoad();
  const L = lib.dl, body = $('al-body');
  if (!L || L.state !== 'ok') {
    $('al-foot').innerHTML = tx('dlFootIdle');
    body.innerHTML = `<div class="al-empty">${IC_DL}<b>${esc(tx(!L || L.state === 'loading' ? 'dlLoading' : 'dlDown'))}</b></div>`;
    libBg(''); return;
  }
  const rows = dlRows(); dlFix(rows);
  const cur = rows[L.di];
  $('al-foot').innerHTML = !cur || !dlSelectable(cur) ? tx('dlFootIdle') : cur.kind === 'miss' ? tx('dlFoot') : tx('dlFootShow');
  let h = '<section class="al-notes al-dl">', sec = '';
  if (!rows.some(r => r.kind === 'miss' || r.kind === 'job' || r.kind === 'tor') && !L.search)
    h += `<div class="dl-ok">${IC_CHECK}<span><b>${esc(tx('dlNone'))}</b><small>${tx('dlNoneSub')}</small></span></div>`;
  if (L.search && !L.search.rows.length) h += `<div class="ln-k">${esc(tx('dlSecSearch', L.search.q))}</div><div class="dl-ok"><span><b>${esc(tx('dlSearchNone'))}</b></span></div>`;
  rows.forEach((r, k) => {
    if (r.sec !== sec) { sec = r.sec; h += `<div class="ln-k">${esc(sec)}</div>`; }
    const sel = k === L.di ? ' sel' : '';
    if (r.kind === 'tor') {
      const pct = Math.round((r.progress || 0) * 100);
      const head = r.show ? r.show + (r.ep ? ' · ' + tx('dlEpN', r.ep) : '') : (r.folder || r.name);
      h += `<div class="ln dl-t ${esc(r.status || '')}${sel}"><i class="dl-ic">${IC_DL}</i><div class="ln-tx"><div class="ln-t sm">${esc(head)}</div>
        <div class="ln-s">${esc(r.show || r.folder ? r.name : '')}</div><div class="dl-bar"><i style="width:${pct}%"></i></div></div>
        <div class="ln-w"><b>${pct} %</b><span>${esc(dlTorState(r))}</span></div></div>`;
    } else if (r.kind === 'job') {
      const run = r.state === 'running';
      const sub = run ? tx('dlRun', r.done, r.total) : r.state === 'error' ? tx('dlErr') : tx('dlDone', r.done, r.batch);
      h += `<div class="ln dl-j ${r.state}${sel}"><i class="dl-ic">${run ? '<span class="dl-spin"></span>' : r.state === 'error' ? '!' : IC_CHECK}</i>
        <div class="ln-tx"><div class="ln-t sm">${esc(r.title)}${r.auto ? ` <small class="dl-auto">${esc(tx('dlAuto'))}</small>` : ''}</div><div class="ln-s">${esc(sub)}${r.failed && r.failed.length && r.state !== 'error' ? ' · ' + esc(tx('dlFail', r.failed)) : ''}</div>
        ${r.pick ? `<div class="dl-pick">${esc(r.pick)}</div>` : ''}</div></div>`;
    } else {
      const sub = r.kind === 'miss' ? [tx('dlMissing', r.eps), r.way ? tx('dlWay', r.way) : '', r.retry && r.retry * 1000 > Date.now() ? tx('dlRetry', airWhen(r.retry)) : ''].filter(Boolean).join(' · ') : [showState(r), r.format && r.format !== 'TV' ? r.format.replace('_', ' ') : '', r.year].filter(Boolean).join(' · ');
      const right = r.kind === 'miss' ? `<b class="dl-a"><i>A</i>${esc(tx('dlA'))}</b>`
        : [r.list ? `<b class="dl-l">${esc((tx('onList') || {})[r.list] || r.list)}</b>` : '', r.local ? `<span>${esc(tx('dlLocal', r.local))}</span>` : ''].join('');
      h += `<div class="ln ${r.kind === 'miss' ? 'new' : 'show'}${sel}" style="--c:${esc(r.color || '#8d8a84')}">
        ${r.cover ? `<img src="${esc(r.cover)}" alt="">` : '<i></i>'}
        <div class="ln-tx"><div class="ln-t">${esc(r.title)}</div><div class="ln-s">${esc(sub)}</div></div><div class="ln-w">${right}</div></div>`;
    }
  });
  body.innerHTML = h + '</section>' + (L.ask ? dlAskHtml() : '');
  const s = body.querySelector('.ln.sel');
  if (s) s.scrollIntoView({ block: 'nearest' });
  libBg(cur && dlSelectable(cur) ? (cur.banner || cur.cover || '') : '');
  $('alib').classList.toggle('poster', !(cur && cur.banner));
}

function dlAskHtml() {
  const a = lib.dl.ask;
  $('al-foot').innerHTML = tx('dlAskFoot');
  return `<div class="dl-ask"><div class="dl-ask-p" style="--c:${esc(a.row.color || '#8d8a84')}">
    ${a.row.cover ? `<img src="${esc(a.row.cover)}" alt="">` : ''}<div class="dl-ask-tx"><div class="al-title sm">${esc(a.row.title)}</div>
    <div class="al-meta">${esc(showState(a.row))}</div>
    ${a.opts.map((o, i) => `<div class="dl-opt${i === a.sel ? ' on' : ''}"><b>${esc(o.n)}</b>${o.s ? `<small>${esc(o.s)}</small>` : ''}</div>`).join('')}</div></div></div>`;
}
function dlAskOpen(r) {
  // episodes that would load: aired, after the progress, not on disk (the backend decides exactly)
  const n = Math.max(0, (r.aired || 0) - (r.list === 'COMPLETED' ? 0 : r.progress || 0) - (r.local || 0));
  const opts = [{ n: tx('askStart', n), s: tx('askStartSub'), mode: 'start' }];
  if (r.aired > 0 && n > 1) opts.push({ n: tx('askTry'), s: tx('askTrySub'), mode: 'one' });
  opts.push({ n: tx('askNo'), mode: '' });
  buzz('select');
  lib.dl.ask = { row: r, sel: 0, opts };
  libRender();
}
function dlAskKey(b) {
  const a = lib.dl.ask;
  if (b === 'up' || b === 'down') {
    const k = a.sel + (b === 'up' ? -1 : 1);
    if (k < 0 || k >= a.opts.length) { buzz('edge'); return; }
    buzz('tick'); a.sel = k;
  } else if (b === 'a') { lib.dl.ask = null; const o = a.opts[a.sel]; if (o.mode) dlGo(a.row, o.mode); }
  else if (b === 'b' || b === 'x' || b === 'y' || b === 'menu' || b === 'view') lib.dl.ask = null;
  else return;
  libRender();
}

async function dlGo(r, mode) {
  buzz('select');
  try {
    const res = await invoke('anime_dl', { id: r.id, mode });
    toast(tx(res && res.eps ? 'dlStarted' : 'dlListed', r.title), 2500);
  } catch (e) { buzz('edge'); toast(rmsg(e), 3500); }
  if (lib && lib.dl) { lib.dl.di = 0; dlLoad(); }
}
async function dlSearch(q) {
  q = (q || '').trim();
  if (!q || !lib || !lib.dl) return;
  lib.dl.search = { q, rows: [] }; lib.dl.di = 0;
  libRender();
  try { lib.dl.search.rows = (await invoke('anime_dl_search', { q })) || []; } catch (e) { toast(rmsg(e), 3500); }
  if (lib && lib.dl) { lib.dl.di = 0; libRender(); }
}

function dlKey(b) {
  const L = lib.dl;
  if (b === 'b') {
    if (L && L.search) { buzz('tick'); L.search = null; L.di = 0; libRender(); return; }
    clearTimeout(dlTimer); vt(libHide); return;
  }
  if (b === 'y') { oskOpen(tx('dlSearchT'), (L && L.search && L.search.q) || '', { max: 60 }, dlSearch); return; }
  if (!L || L.state !== 'ok') return;
  const rows = dlRows();
  if (b === 'up' || b === 'down') {
    let k = L.di;
    do k += b === 'up' ? -1 : 1; while (k >= 0 && k < rows.length && !dlSelectable(rows[k]));
    if (k < 0 || k >= rows.length) { buzz('edge'); return; }
    buzz('tick'); L.di = k; libRender(); return;
  }
  const r = rows[L.di];
  if (!r || !dlSelectable(r)) return;
  if (r.kind === 'miss') {
    if (b === 'a') dlGo(r, 'missing');
    else if (b === 'x') dlGo(r, 'one');
    return;
  }
  if (b === 'a') {
    if (r.list === 'CURRENT' || r.list === 'REPEATING') dlGo(r, 'missing');
    else dlAskOpen(r);
  }
}
