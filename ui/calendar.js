// Couch OS · Anime hub, tab Kalender (2026-12-09): when do the shows I'm watching release which episode.
//  - Top band: the focused release (show, episode, finale/premiere, day + time, state: gesehen / bereit / lädt / fehlt /
//    lädt nach Erscheinen von selbst) with a live countdown, and the week in numbers (episodes, finales, ready to watch).
//  - Week: 7 day columns starting today (local time of this PC), each release as a chip at its time; today glows,
//    a "jetzt" line splits what already aired from what is still to come. ←→ past the edge turns the week.
//  - Deine Staffeln: every Watching / Rewatch show with a segment bar (one segment per episode: watched, on this PC,
//    aired but missing, still to come, finale marked), the next episode and the finale date.
//  A = show page, X = list status, Y = search, B = back (shows -> week -> this week -> close), View = refresh.
// Data: Rust hub::anime_hub_calendar (Seanime /library/schedule = AniList airingSchedule of the list, 15 min cache).

const IC_CAL = '<svg class="ic" viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/></svg>';
const DAY = 86400;

Object.assign(STR.de, {
  tabCal: 'Kalender',
  calKickNext: 'Als Nächstes', calKickSoon: 'Erscheint', calKickPast: 'Erschienen', calKickDay: 'Kalender',
  calEp: n => 'Folge ' + n, calEpOf: (n, t) => 'Folge ' + n + (t ? ' von ' + t : ''), calFin: 'Staffelfinale', calFinS: 'Finale', calPrem: 'Premiere', calMovie: 'Film',
  calDays: ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'], calDaysS: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'],
  calToday: 'Heute', calTomorrow: 'Morgen', calYesterday: 'Gestern', calNow: 'jetzt', calFree: 'nichts',
  calAt: (d, t) => d + ' · ' + t + ' Uhr',
  calIn: s => 'in ' + s, calAgo: s => 'vor ' + s,
  calDur: (d, h, m) => d ? d + (d === 1 ? ' Tag' : ' Tagen') + (h ? ' ' + h + ' Std' : '') : h ? h + ' Std' + (m ? ' ' + m + ' Min' : '') : Math.max(1, m) + ' Min',
  calU: ['Tage', 'Std', 'Min'],
  calSt: { seen: 'Gesehen', ready: 'Bereit auf diesem PC', missing: 'Noch nicht geladen', soon: 'Lädt nach Erscheinen von selbst', soonOff: 'Erscheint' },
  calBadge: { seen: 'gesehen', ready: 'bereit', way: 'lädt', missing: 'fehlt' },
  calEmptyDay: 'An diesem Tag erscheint nichts von deinen Serien',
  calStatWeek: 'Folgen diese Woche', calStatFin: 'Staffelfinale', calStatReady: 'bereit zum Schauen',
  calWeek: (a, b) => a + ' – ' + b, calThisWeek: 'Diese Woche', calNextWeek: 'Nächste Woche', calLastWeek: 'Letzte Woche',
  calShows: 'Deine Staffeln', calSeen: (p, t) => p + ' / ' + (t || '?') + ' gesehen', calLeft: n => n === 1 ? 'noch 1 Folge' : 'noch ' + n + ' Folgen',
  calNext: (e, w) => 'Folge ' + e + ' · ' + w, calFinOn: d => 'Finale ' + d, calDone: 'Komplett erschienen', calNoDate: 'Termin noch offen',
  calNone: 'Keine laufenden Serien', calNoneSub: 'Setz eine Serie auf „Schaue ich gerade" (X), dann steht sie hier mit ihren Terminen',
  calFoot: '<i>A</i>Serie · <i>X</i>Liste · <i>←</i><i>→</i>Tage · <i>⧉</i>aktualisieren · <i>LB</i><i>RB</i>Tabs · <i>B</i>zurück',
  calFootS: '<i>A</i>Serie · <i>X</i>Liste · <i>LB</i><i>RB</i>Tabs · <i>B</i>zur Woche',
});
Object.assign(STR.en, {
  tabCal: 'Calendar',
  calKickNext: 'Up next', calKickSoon: 'Airs', calKickPast: 'Aired', calKickDay: 'Calendar',
  calEp: n => 'Episode ' + n, calEpOf: (n, t) => 'Episode ' + n + (t ? ' of ' + t : ''), calFin: 'Season finale', calFinS: 'Finale', calPrem: 'Premiere', calMovie: 'Movie',
  calDays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], calDaysS: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  calToday: 'Today', calTomorrow: 'Tomorrow', calYesterday: 'Yesterday', calNow: 'now', calFree: 'nothing',
  calAt: (d, t) => d + ' · ' + t,
  calIn: s => 'in ' + s, calAgo: s => s + ' ago',
  calDur: (d, h, m) => d ? d + (d === 1 ? ' day' : ' days') + (h ? ' ' + h + ' h' : '') : h ? h + ' h' + (m ? ' ' + m + ' min' : '') : Math.max(1, m) + ' min',
  calU: ['days', 'hrs', 'min'],
  calSt: { seen: 'Watched', ready: 'Ready on this PC', missing: 'Not downloaded yet', soon: 'Downloads by itself once it is out', soonOff: 'Airs' },
  calBadge: { seen: 'watched', ready: 'ready', way: 'loading', missing: 'missing' },
  calEmptyDay: 'None of your shows air on this day',
  calStatWeek: 'episodes this week', calStatFin: 'season finales', calStatReady: 'ready to watch',
  calWeek: (a, b) => a + ' – ' + b, calThisWeek: 'This week', calNextWeek: 'Next week', calLastWeek: 'Last week',
  calShows: 'Your seasons', calSeen: (p, t) => p + ' / ' + (t || '?') + ' watched', calLeft: n => n === 1 ? '1 episode left' : n + ' episodes left',
  calNext: (e, w) => 'Episode ' + e + ' · ' + w, calFinOn: d => 'Finale ' + d, calDone: 'Fully aired', calNoDate: 'No date yet',
  calNone: 'No shows being watched', calNoneSub: 'Set a show to "Watching" (X) and it shows up here with its air dates',
  calFoot: '<i>A</i>show · <i>X</i>list · <i>←</i><i>→</i>days · <i>⧉</i>refresh · <i>LB</i><i>RB</i>tabs · <i>B</i>back',
  calFootS: '<i>A</i>show · <i>X</i>list · <i>LB</i><i>RB</i>tabs · <i>B</i>to the week',
});

const CAL_COLS = 2;   // "Deine Staffeln" grid columns
function cal() {
  const H = hub();
  if (!H.cal) H.cal = { data: null, state: 'loading', wk: 0, zone: 'week', d: 0, i: 0, s: 0, init: false, busy: false };
  return H.cal;
}
async function calLoad(force) {
  const C = cal();
  if (C.busy) return;
  C.busy = true;
  try { C.data = await invoke('anime_hub_calendar', { force: !!force }); C.state = 'ok'; } catch (e) { if (!C.data) C.state = 'down'; }
  C.busy = false;
  if (lib && lib.hub) { lib.hub.built = ''; libRender(); }
}

// ---------- time helpers (local time of this PC) ----------
const nowS = () => Date.now() / 1000;
const midnight = (t, add = 0) => { const d = new Date(t * 1000); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add).getTime() / 1000; };
const hm = t => { const d = new Date(t * 1000); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const dmy = t => { const d = new Date(t * 1000); return String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.'; };
function dayName(t, short) {
  const diff = Math.round((midnight(t) - midnight(nowS())) / DAY);
  if (diff === 0) return tx('calToday');
  if (diff === 1) return tx('calTomorrow');
  if (diff === -1) return tx('calYesterday');
  return tx(short ? 'calDaysS' : 'calDays')[new Date(t * 1000).getDay()] + (diff > 6 || diff < -6 ? ' ' + dmy(t) : '');
}
function durParts(s) {
  s = Math.max(0, Math.round(s / 60));
  return [Math.floor(s / 1440), Math.floor(s % 1440 / 60), s % 60];
}
const durText = s => tx('calDur', ...durParts(s));
const calWhen = t => tx('calAt', dayName(t, true), hm(t));

// ---------- model ----------
function calModel() {
  const C = cal(), D = C.data || { shows: [], items: [] };
  const shows = new Map(D.shows.map(s => [s.id, s]));
  const items = D.items.filter(it => shows.has(it.id)).sort((a, b) => a.at - b.at || a.id - b.id);
  const now = nowS(), t0 = midnight(now, C.wk * 7);
  const days = [];
  for (let k = 0; k < 7; k++) {
    const a = midnight(now, C.wk * 7 + k), b = midnight(now, C.wk * 7 + k + 1);
    days.push({ t: a, items: items.filter(it => it.at >= a && it.at < b) });
  }
  const last = items.length ? items[items.length - 1].at : now;
  const maxWk = Math.max(0, Math.floor(Math.round((midnight(last) - midnight(now)) / DAY) / 7));
  return { C, shows, items, days, now, t0, minWk: -3, maxWk: Math.min(maxWk, 12) };
}
const calNext = items => items.find(it => it.at > nowS()) || null;
function calState(it, s) {
  if (it.at > nowS()) return 'soon';
  if ((s.progress || 0) >= it.ep) return 'seen';
  if ((s.disk || []).includes(it.ep)) return 'ready';
  const c = (anime.coming || []).find(x => x.id === it.id && x.ep === it.ep);
  if (c && comingWay(c)) return 'way';
  return 'missing';
}
function calStateText(it, s, st) {
  if (st === 'way') return comingText((anime.coming || []).find(x => x.id === it.id && x.ep === it.ep));
  if (st === 'soon') return tx('calSt')[s.list === 'CURRENT' || s.list === 'REPEATING' ? 'soon' : 'soonOff'];
  return tx('calSt')[st] || '';
}
function calTotal(s, items) {
  const mx = items.reduce((m, it) => it.id === s.id ? Math.max(m, it.ep) : m, 0);
  return s.eps || mx || s.aired || 0;
}
function calFinale(s, items) {
  const own = items.filter(it => it.id === s.id);
  return own.find(it => it.finale) || (s.eps ? own.find(it => it.ep === s.eps) : null) || null;
}

// ---------- render ----------
function calChip(it, s, d, i, next) {
  const st = calState(it, s), tags = [];
  if (it.finale || (s.eps && it.ep === s.eps)) tags.push(`<em class="fin">${esc(tx('calFinS'))}</em>`);
  else if (it.ep === 1) tags.push(`<em class="prem">${esc(tx('calPrem'))}</em>`);
  const badge = st === 'soon' ? '' : `<b class="cc-b">${st === 'seen' ? IC_CHECK : ''}${esc(tx('calBadge')[st] || '')}</b>`;
  return `<div class="cc st-${st}${next ? ' nx' : ''}" data-d="${d}" data-i="${i}" style="--c:${esc(s.color || '#8d8a84')}">
    <div class="cc-img">${s.cover ? `<img src="${esc(s.cover)}" alt="" loading="lazy">` : ''}</div>
    <div class="cc-tx"><div class="cc-h"><span class="cc-time">${hm(it.at)}</span>${badge}</div>
      <div class="cc-n">${esc(s.title)}</div><div class="cc-e">${esc(tx('calEp', it.ep))}${tags.join('')}</div></div></div>`;
}
function calSegs(s, items, now) {
  const N = calTotal(s, items), p = s.progress || 0, disk = new Set(s.disk || []);
  const fin = calFinale(s, items), nx = items.find(it => it.id === s.id && it.at > now);
  const aired = Math.max(s.aired || 0, items.reduce((m, it) => it.id === s.id && it.at <= now ? Math.max(m, it.ep) : m, 0));
  if (!N) return `<div class="cs-bar flow"><i style="width:${p ? 100 : 0}%"></i></div>`;
  if (N > 52) {   // long runners: one bar in layers
    const pc = x => Math.min(100, x / N * 100).toFixed(2) + '%';
    return `<div class="cs-bar flow"><u style="width:${pc(aired)}"></u><i style="width:${pc(p)}"></i></div>`;
  }
  let h = '';
  for (let e = 1; e <= N; e++) {
    const c = e <= p ? 'w' : disk.has(e) ? 'r' : e <= aired ? 'm' : 'f';
    h += `<i class="${c}${fin && fin.ep === e ? ' fin' : ''}${nx && nx.ep === e ? ' nx' : ''}"></i>`;
  }
  return `<div class="cs-bar">${h}</div>`;
}
function calShowRow(s, k, M) {
  const own = M.items.filter(it => it.id === s.id), N = calTotal(s, M.items), p = s.progress || 0;
  const nx = own.find(it => it.at > M.now), fin = calFinale(s, M.items);
  const right = nx ? tx('calNext', nx.ep, calWhen(nx.at)) : s.status === 'FINISHED' ? tx('calDone') : tx('calNoDate');
  const sub = [tx('calSeen', p, N), N && N > p ? tx('calLeft', N - p) : '', fin && fin.at > M.now ? tx('calFinOn', dmy(fin.at)) : ''].filter(Boolean).join(' · ');
  return `<div class="cs" data-s="${k}" style="--c:${esc(s.color || '#8d8a84')}">
    <div class="cs-img">${s.cover ? `<img src="${esc(s.cover)}" alt="" loading="lazy">` : ''}</div>
    <div class="cs-tx"><div class="cs-h"><b>${esc(s.title)}</b><span class="${nx && nx.at - M.now < DAY ? 'hot' : ''}">${esc(right)}</span></div>
      ${calSegs(s, M.items, M.now)}<small>${esc(sub)}</small></div></div>`;
}
function calShowList(M) {
  // airing soonest first, then shows with no date, finished ones last
  const key = s => { const nx = M.items.find(it => it.id === s.id && it.at > M.now); return nx ? nx.at : s.status === 'FINISHED' ? 9e12 : 8e12; };
  return [...M.shows.values()].sort((a, b) => key(a) - key(b));
}
function calFocus(M) {
  const C = M.C;
  if (!C.init) {   // first look: the next release (today or later in this week)
    C.init = true; C.wk = 0;
    const m = calModel(), nx = calNext(m.items);
    C.d = 0; C.i = 0;
    if (nx) m.days.forEach((dy, d) => { const i = dy.items.indexOf(nx); if (i >= 0) { C.d = d; C.i = i; } });
    return calModel();
  }
  return M;
}
function calBand(M, list) {
  const C = M.C;
  let it = null, s = null;
  if (C.zone === 'shows') {
    s = list[C.s];
    it = s && (M.items.find(x => x.id === s.id && x.at > M.now) || [...M.items].reverse().find(x => x.id === s.id)) || null;
  } else {
    const dy = M.days[C.d];
    it = dy && dy.items[C.i] || null; s = it && M.shows.get(it.id);
    if (!it) {
      const d = dy ? dy.t : M.now;
      return { bg: '', html: `<div class="cb-l"><div class="al-kick">${esc(tx('calKickDay'))}</div>
        <div class="cb-t">${esc(tx('calDays')[new Date(d * 1000).getDay()])}, ${esc(dmy(d))}</div>
        <div class="cb-m">${esc(tx('calEmptyDay'))}</div></div>` };
    }
  }
  if (!s) return { bg: '', html: '' };
  const poster = !s.banner;
  if (!it) {
    return { bg: s.banner || s.cover || '', poster, html: `<div class="cb-l"><div class="al-kick">${esc(tx(s.status === 'FINISHED' ? 'calDone' : 'calNoDate'))}</div><div class="cb-t">${esc(s.title)}</div>
      <div class="cb-m">${esc(tx('calSeen', s.progress || 0, calTotal(s, M.items)))}</div></div>` };
  }
  const st = calState(it, s), next = calNext(M.items) === it, fut = it.at > M.now;
  const tags = [];
  if (it.finale || (s.eps && it.ep === s.eps)) tags.push(`<span class="hp fin">${esc(tx('calFin'))}</span>`);
  else if (it.ep === 1) tags.push(`<span class="hp prem">${esc(tx('calPrem'))}</span>`);
  tags.push(`<span class="hp cst st-${st}">${st === 'seen' ? IC_CHECK : st === 'ready' ? IC_DL : ''}${esc(calStateText(it, s, st))}</span>`);
  const [dd, hh, mm] = durParts(Math.abs(it.at - M.now));
  const clock = fut
    ? `<div class="cb-cd">${[[dd, 0], [hh, 1], [mm, 2]].filter(([v, u], k) => u > 0 || v > 0).map(([v, u]) => `<span><b>${String(v).padStart(2, '0')}</b><small>${esc(tx('calU')[u])}</small></span>`).join('<i>:</i>')}</div>`
    : `<div class="cb-ago">${esc(tx('calAgo', durText(M.now - it.at)))}</div>`;
  return { bg: s.banner || s.cover || '', poster, html: `<div class="cb-l"><div class="al-kick">${esc(tx(next ? 'calKickNext' : fut ? 'calKickSoon' : 'calKickPast'))}</div>
      <div class="cb-t">${esc(s.title)}</div>
      <div class="cb-m"><b>${esc(tx('calEpOf', it.ep, s.eps))}</b> <i>·</i> ${esc(tx('calDays')[new Date(it.at * 1000).getDay()])}, ${esc(dmy(it.at))} <i>·</i> ${esc(hm(it.at))}</div>
      <div class="hh-pills">${tags.join('')}</div></div>
    <div class="cb-r">${clock}</div>` };
}
function calStats(M) {
  const wk = M.days.flatMap(d => d.items);
  const fins = wk.filter(it => { const s = M.shows.get(it.id); return it.finale || (s && s.eps && it.ep === s.eps); }).length;
  // every unwatched episode on this PC, also of shows that finished airing
  const ready = [...M.shows.values()].reduce((n, s) => n + (s.disk || []).filter(e => e > (s.progress || 0)).length, 0);
  return `<div class="cw-st"><span><b>${wk.length}</b><small>${esc(tx('calStatWeek'))}</small></span>
    <span class="${fins ? 'f' : ''}"><b>${fins}</b><small>${esc(tx('calStatFin'))}</small></span>
    <span class="${ready ? 'r' : ''}"><b>${ready}</b><small>${esc(tx('calStatReady'))}</small></span></div>`;
}
function calWeekLabel(M) {
  const a = M.days[0].t, b = M.days[6].t;
  const n = M.C.wk === 0 ? tx('calThisWeek') : M.C.wk === 1 ? tx('calNextWeek') : M.C.wk === -1 ? tx('calLastWeek') : '';
  return (n ? n + ' · ' : '') + tx('calWeek', dmy(a), dmy(b));
}
function renderCal() {
  const H = lib.hub, C = cal(), body = $('al-body');
  if (!C.data && C.state !== 'down' && !C.busy) calLoad();
  let M = calModel();
  if (!M.shows.size) {
    $('al-foot').innerHTML = tx('hbFoot');
    body.innerHTML = `<div class="al-empty">${IC_CAL}<b>${esc(tx(C.state === 'loading' ? 'hbLoading' : C.state === 'down' ? 'hbDown' : 'calNone'))}</b>${C.state === 'down' ? `<span>${esc(tx('hbDownSub'))}</span>` : C.state === 'ok' ? `<span>${esc(tx('calNoneSub'))}</span>` : ''}</div>`;
    H.built = ''; libBg(''); return;
  }
  M = calFocus(M);
  const list = calShowList(M), next = calNext(M.items);
  C.s = Math.max(0, Math.min(C.s, list.length - 1));
  const airedN = M.items.filter(it => it.at <= M.now).length;
  const sig = 'cal|' + prefs.lang + '|' + C.wk + '|' + M.items.length + '|' + airedN + '|' + list.map(s => s.id + ':' + s.progress + ':' + (s.disk || []).length + s.list).join(',')
    + '|' + (anime.coming || []).map(c => c.id + '.' + c.ep + (c.dl && c.dl.status)).join(',') + '|' + midnight(M.now);
  if (H.built !== sig) {
    const cols = M.days.map((dy, d) => {
      const today = midnight(M.now) === dy.t, past = dy.t < midnight(M.now);
      const parts = dy.items.map((it, i) => calChip(it, M.shows.get(it.id), d, i, it === next));
      if (today) {   // "jetzt": between what aired today and what is still to come
        const k = dy.items.findIndex(it => it.at > M.now), now = `<div class="cw-now"><span>${esc(tx('calNow'))}</span></div>`;
        if (k < 0) parts.push(now); else parts.splice(k, 0, now);
      }
      const chips = dy.items.length ? parts.join('') : '';
      const dt = new Date(dy.t * 1000);
      return `<div class="cw-d${today ? ' today' : ''}${past ? ' past' : ''}${dy.items.length ? '' : ' free'}" data-d="${d}">
        <div class="cw-h"><b>${esc(tx('calDaysS')[dt.getDay()])}</b><span>${esc(dmy(dy.t))}</span>${today ? `<em>${esc(tx('calToday'))}</em>` : ''}</div>
        <div class="cw-l">${chips || `<div class="cw-free">${esc(tx('calFree'))}</div>`}</div></div>`;
    }).join('');
    body.innerHTML = `<div class="hcal"><section class="cb" id="cal-band"></section>
      <div class="cw-t"><span>${esc(calWeekLabel(M))}</span><small class="${M.C.wk > M.minWk ? '' : 'off'}">‹</small><small class="${M.C.wk < M.maxWk ? '' : 'off'}">›</small>${calStats(M)}</div>
      <section class="cw" id="cal-week">${cols}</section>
      <div class="cs-t">${esc(tx('calShows'))}<span>${list.length}</span>
        <em><i class="w"></i>${esc(tx('calBadge').seen)}<i class="r"></i>${esc(tx('calBadge').ready)}<i class="m"></i>${esc(tx('calBadge').missing)}<i class="f"></i>${esc(tx('calKickSoon'))}<i class="fin"></i>${esc(tx('calFin'))}</em></div>
      <section class="csl" id="cal-shows">${list.map((s, k) => calShowRow(s, k, M)).join('')}</section></div>`;
    H.built = sig; imgFade(body);
  }
  calFocusDom(M, list);
}
function calFocusDom(M, list) {
  const C = M.C, body = $('al-body');
  body.querySelectorAll('.cc.sel, .cs.sel, .cw-d.on').forEach(e => e.classList.remove('sel', 'on'));
  $('alib').classList.toggle('cal-shows', C.zone === 'shows');
  if (C.zone === 'week') {
    const dy = M.days[C.d];
    C.i = dy.items.length ? Math.max(0, Math.min(C.i, dy.items.length - 1)) : 0;
    const col = body.querySelector(`.cw-d[data-d="${C.d}"]`); if (col) col.classList.add('on');
    const el = body.querySelector(`.cc[data-d="${C.d}"][data-i="${C.i}"]`);
    if (el) { el.classList.add('sel'); const l = el.parentElement; l.scrollTop = Math.max(0, el.offsetTop - l.offsetTop - l.clientHeight * .3); }
    $('al-foot').innerHTML = tx('calFoot');
  } else {
    const el = body.querySelector(`.cs[data-s="${C.s}"]`), box = $('cal-shows');
    // whole rows: the row above the focused one stays in view
    const first = box && box.querySelector('.cs'), prev = box && box.querySelector(`.cs[data-s="${Math.max(0, C.s - CAL_COLS)}"]`);
    if (el) { el.classList.add('sel'); if (first && prev) box.scrollTop = Math.max(0, prev.offsetTop - first.offsetTop); }
    $('al-foot').innerHTML = tx('calFootS');
  }
  const b = calBand(M, list), band = $('cal-band');
  if (band) { band.innerHTML = b.html; }
  libBg(b.bg);
  $('alib').classList.toggle('poster', !!b.poster);
}
function calKey(b) {
  const C = cal();
  let M = calModel();
  if (!M.shows.size) { if (b === 'b') vt(libHide); else if (b === 'y') browseSearch(); return; }
  const list = calShowList(M);
  if (b === 'y') { browseSearch(); return; }
  if (b === 'b') {
    if (C.zone === 'shows') { buzz('tick'); C.zone = 'week'; libRender(); return; }
    if (C.wk !== 0) { buzz('tick'); C.init = false; libRender(); return; }
    vt(libHide); return;
  }
  const cur = () => C.zone === 'shows' ? list[C.s] : (M.days[C.d].items[C.i] && M.shows.get(M.days[C.d].items[C.i].id));
  if (b === 'a' || b === 'x') {
    const s = cur();
    if (!s) { buzz('edge'); return; }
    if (b === 'a') hubOpen(s); else pickStatus(s);
    return;
  }
  if (C.zone === 'week') {
    const dy = M.days[C.d];
    if (b === 'up') { if (C.i <= 0) { buzz('edge'); return; } buzz('tick'); C.i--; libRender(); return; }
    if (b === 'down') {
      if (C.i < dy.items.length - 1) { buzz('tick'); C.i++; libRender(); return; }
      if (!list.length) { buzz('edge'); return; }
      buzz('tick'); C.zone = 'shows';
      const s = dy.items[C.i] && dy.items[C.i].id, k = list.findIndex(x => x.id === s);
      if (k >= 0) C.s = k;
      libRender(); return;
    }
    if (b === 'left' || b === 'right') {
      const dd = b === 'left' ? -1 : 1;
      let d = C.d + dd;
      if (d < 0 || d > 6) {
        const w = C.wk + dd;
        if (w < M.minWk || w > M.maxWk) { buzz('edge'); return; }
        C.wk = w; d = dd > 0 ? 0 : 6; H_built();
      }
      buzz('tick'); C.d = d; libRender(); return;
    }
    return;
  }
  // shows grid
  const n = list.length, step = { left: -1, right: 1, up: -CAL_COLS, down: CAL_COLS }[b];
  if (!step) return;
  const k = C.s + step;
  if (b === 'up' && k < 0) { buzz('tick'); C.zone = 'week'; libRender(); return; }
  if (k < 0 || k >= n || (Math.abs(step) === 1 && Math.floor(k / CAL_COLS) !== Math.floor(C.s / CAL_COLS))) { buzz('edge'); return; }
  buzz('tick'); C.s = k; libRender();
}
function H_built() { if (lib && lib.hub) lib.hub.built = ''; }
// the countdown and "jetzt" stay current while the tab is open
setInterval(() => { if (lib && lib.tab === 'cal' && lib.hub && !lib.hub.det.length && !lib.hub.pick) { if (licht()) LA.render(); else renderCal(); } }, 20000);
// a new day or a schedule change: reload now and then while the tab is open (the Rust side caches 15 min)
setInterval(() => { if (lib && lib.tab === 'cal') calLoad(); }, 600000);
