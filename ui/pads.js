// Controller screen (2026-12-19): who is connected, kind, battery; connect a new one; pair again.
// Opened from the quick menu and Settings -> System, lies above both (and above a paused game). Rust: pads_view (every
// 2 s: paired ones that are off; also keeps the TV on while a controller is being paired again), pads_search, pads_forget,
// events "pads" (list), "padwho" (number that pressed), "padpair" (search results).
'use strict';
const PD = (() => {
Object.assign(STR.de, {
  pd: 'Controller', pdSub: 'Drück eine Taste, dann leuchtet deiner auf', pdFree: 'Frei', pdAdd: 'Controller verbinden', pdOff: 'Gekoppelt, gerade aus',
  pdVia: { bt: 'Bluetooth', usb: 'Kabel', radio: 'Xbox-Adapter' }, pdChg: 'lädt', pdNoBat: 'Akku unbekannt',
  pdVib: 'Vibrieren lassen', pdAgain: 'Neu koppeln', pdCancel: 'Abbrechen',
  pdAsk: n => `${n} neu koppeln?`, pdAskS: 'Er wird getrennt und muss danach mit der Koppeltaste neu verbunden werden.', pdAskLast: 'Es ist der einzige Controller: Bis er wieder verbunden ist, geht nur die Tastatur.',
  pdTwo: 'Zwei gleiche Controller sind an. Schalte den anderen kurz aus, dann nochmal.', pdUsb: 'Zieh zuerst das Kabel ab.', pdBad: 'Trennen hat nicht geklappt. Versuch es nochmal.',
  pdSearch: 'Suche läuft', pdFound: k => `${k} gefunden, wird verbunden`, pdOk: k => `${k} ist verbunden`, pdFail: k => `${k} ließ sich nicht verbinden. Halte die Koppeltaste nochmal.`, pdErr: 'Die Suche startet nicht. Ist Bluetooth an?',
  pdFam: { xbox: 'Xbox', ps: 'PlayStation', switch: 'Switch' },
  pdHow: { xbox: 'Halte die kleine Taste oben am Rand, bis das Xbox-Logo schnell blinkt.', ps: 'Halte PS und Create zusammen, bis das Licht schnell blinkt. Bei der PS4 heißt Create Share.', switch: 'Halte die kleine runde Taste oben, bis die Lichter laufen. Beim Joy-Con sitzt sie an der Schiene.' },
  pdTip: { xbox: 'Über den Xbox-Adapter: zuerst die Taste am Adapter drücken. Gut bei mehreren Xbox-Controllern.', ps: 'In den Menüs: Kreuz ist A, Kreis ist B.', switch: 'In den Menüs gelten die Buchstaben auf den Tasten.' },
  pdChoose: 'Auswählen', pdBack: 'Zurück', pdStop: 'Suche beenden',
});
Object.assign(STR.en, {
  pd: 'Controllers', pdSub: 'Press any button and yours lights up', pdFree: 'Free', pdAdd: 'Connect a controller', pdOff: 'Paired, switched off',
  pdVia: { bt: 'Bluetooth', usb: 'Cable', radio: 'Xbox adapter' }, pdChg: 'charging', pdNoBat: 'Battery unknown',
  pdVib: 'Make it vibrate', pdAgain: 'Pair again', pdCancel: 'Cancel',
  pdAsk: n => `Pair ${n} again?`, pdAskS: 'It gets disconnected and then has to be connected again with its pair button.', pdAskLast: 'It is the only controller: until it is back, only the keyboard works.',
  pdTwo: 'Two controllers of the same kind are on. Switch the other one off for a moment, then try again.', pdUsb: 'Unplug the cable first.', pdBad: 'Disconnecting did not work. Try again.',
  pdSearch: 'Searching', pdFound: k => `${k} found, connecting`, pdOk: k => `${k} is connected`, pdFail: k => `${k} did not connect. Hold the pair button again.`, pdErr: 'The search does not start. Is Bluetooth on?',
  pdFam: { xbox: 'Xbox', ps: 'PlayStation', switch: 'Switch' },
  pdHow: { xbox: 'Hold the small button on the top edge until the Xbox logo blinks fast.', ps: 'Hold PS and Create together until the light blinks fast. On PS4, Create is called Share.', switch: 'Hold the small round button on top until the lights run. On a Joy-Con it is on the rail.' },
  pdTip: { xbox: 'With the Xbox adapter: press the button on the adapter first. Good with several Xbox controllers.', ps: 'In the menus: cross is A, circle is B.', switch: 'In the menus, the letters on the buttons count.' },
  pdChoose: 'Select', pdBack: 'Back', pdStop: 'End the search',
});
const NAME = { xbox: 'Xbox', ps5: 'PlayStation 5', ps4: 'PlayStation 4', switch: 'Switch Pro', joyl: 'Joy-Con (L)', joyr: 'Joy-Con (R)' };
const fam = k => k === 'ps4' || k === 'ps5' ? 'ps' : k === 'xbox' ? 'xbox' : 'switch';

// ---------- drawings: own line art, no logos. class "p" = the buttons to hold for pairing ----------
const dot = (x, y, r, c = '') => `<circle cx="${x}" cy="${y}" r="${r}"${c && ` class="${c}"`}/>`;
const face = (x, y, d, r) => dot(x, y - d, r) + dot(x, y + d, r) + dot(x - d, y, r) + dot(x + d, y, r);
const cross = (x, y, s) => { const a = s / 3; return `<path d="M${x - a} ${y - s}h${2 * a}v${s - a}h${s - a}v${2 * a}h${a - s}v${s - a}h${-2 * a}v${a - s}h${a - s}v${-2 * a}h${s - a}z"/>`; };
const joy = (x, left) => { const e = left ? x + 46 : x, o = left ? x : x + 46, k = left ? 1 : -1;   // e = rail side, o = round side
  return `<path d="M${e} 8H${o + k * 22}Q${o} 8 ${o} 32V108Q${o} 132 ${o + k * 22} 132H${e}z"/>` + dot(x + 23, left ? 40 : 84, 9) + face(x + 23, left ? 84 : 40, 9, 4)
    + `<path d="M${e} 24V116"/>` + `<circle cx="${e}" cy="70" r="5" class="p"/>`; };
const ART = {
  xbox: `<path d="M62 22H138Q160 22 170 48L186 96Q192 122 174 124Q162 124 148 104Q142 96 132 96H68Q58 96 52 104Q38 124 26 124Q8 122 14 96L30 48Q40 22 62 22z"/><path d="M48 24Q60 12 78 16M152 24Q140 12 122 16"/>`
    + dot(62, 50, 12) + dot(122, 78, 12) + cross(80, 78, 12) + face(142, 50, 11, 5) + dot(100, 36, 7) + dot(90, 54, 3) + dot(110, 54, 3) + `<rect x="104" y="13" width="12" height="7" rx="3.5" class="p"/>`,
  ps: `<path d="M52 26H148Q166 26 173 48L186 98Q190 122 174 124Q162 124 150 102Q144 94 134 94H66Q56 94 50 102Q38 124 26 124Q10 122 14 98L27 48Q34 26 52 26z"/><rect x="72" y="26" width="56" height="30" rx="5"/>`
    + cross(46, 54, 11) + face(154, 54, 11, 5) + dot(74, 78, 12) + dot(126, 78, 12) + `<rect x="61" y="30" width="5" height="12" rx="2.5" class="p"/><rect x="134" y="30" width="5" height="12" rx="2.5"/>` + dot(100, 80, 6, 'p'),
  switch: `<path d="M46 24H154Q172 24 176 48L186 100Q188 122 172 124Q160 124 148 106Q142 98 132 98H68Q58 98 52 106Q40 124 28 124Q12 122 14 100L24 48Q28 24 46 24z"/><path d="M40 25Q52 14 72 18M160 25Q148 14 128 18"/>`
    + dot(56, 52, 12) + dot(124, 78, 12) + cross(78, 78, 12) + face(146, 52, 11, 5) + `<path d="M76 42h8M116 42h8M120 38v8"/>` + dot(112, 56, 3) + `<rect x="85" y="55" width="5" height="5" rx="1"/><circle cx="100" cy="17" r="5" class="p"/>`,
  joyl: joy(77, true), joyr: joy(77, false),
};
ART.ps4 = ART.ps5 = ART.ps;
const art = k => `<svg class="pa" viewBox="0 0 200 140" aria-hidden="true">${ART[k] || ART.xbox}</svg>`;

// ---------- state ----------
let s = null;   // { row, col, off: [], mode: 'main' | 'act' | 'ask' | 'add', pad, sel, fam, msg, ok, t0, known }
const main = () => [padList(), [{ add: 1 }, ...s.off]];
const label = p => p.n ? `${NAME[p.kind] || p.kind} (${p.n})` : NAME[p.kind] || p.name;
const clampSel = () => { const R = main(); if (!R[s.row].length) s.row = 1; s.col = Math.max(0, Math.min(s.col, R[s.row].length - 1)); };
async function look() {
  if (!s) return;
  const off = await invoke('pads_view').catch(() => null);
  if (!s || !Array.isArray(off)) return;
  if (JSON.stringify(off) !== JSON.stringify(s.off)) { s.off = off; if (s.mode === 'main') render(); }
}
setInterval(() => {
  if (!s) return;
  look();
  if (s.mode !== 'add') return;
  lastInput = Date.now();   // both hands are on the controller: the screen stays bright
  if (Date.now() - s.t0 > 180000 && padList().length) search(false);   // nobody there any more; without a controller it goes on
}, 2000);

function open() {
  if (s) return;
  s = { row: padList().length ? 0 : 1, col: 0, off: [], mode: 'main', msg: '' };
  $('pads').hidden = false; document.body.classList.add('pd-on'); render(true); look();
}
function close() {
  if (!s) return;
  if (s.mode === 'add') invoke('pads_search', { on: false }).catch(() => {});
  s = null; $('pads').hidden = true; document.body.classList.remove('pd-on');
}
function search(on, f) {
  if (on) { s.mode = 'add'; s.fam = f || ''; s.msg = ''; s.ok = false; s.t0 = Date.now(); s.known = padList().map(p => p.n); }
  else { s.mode = 'main'; clearTimeout(s.back); clampSel(); }
  invoke('pads_search', { on }).catch(() => {}); render(true);
}
// a new controller is there (over Bluetooth or the Xbox adapter): show it, then back to the overview
function joined(k, n) {
  s.msg = tx('pdOk', NAME[k] || 'Xbox'); s.ok = true; render(); clearTimeout(s.back);
  s.back = setTimeout(() => { if (!s || s.mode !== 'add') return; const i = padList().findIndex(p => n ? p.n === n : p.kind === k); s.row = 0; s.col = Math.max(0, i); search(false); }, 1600);
}
async function again() {
  const p = s.pad; s.mode = 'wait'; s.msg = ''; render();
  try { await invoke('pads_forget', { addr: p.addr }); } catch (e) { if (s) { s.mode = 'main'; s.msg = tx('pdBad'); clampSel(); render(); } return; }
  if (s) search(true, fam(p.kind));
}
// "pair again" on a connected one or one that is off
function ask(p) {
  s.pad = p;
  if (p.n && p.via === 'usb') { s.mode = 'main'; s.msg = tx('pdUsb'); return render(); }
  if (p.n && p.via === 'radio') return search(true, 'xbox');   // the adapter keeps its own list: a new pairing replaces the old one
  if (!p.addr) { s.mode = 'main'; s.msg = tx('pdTwo'); return render(); }
  s.mode = 'ask'; s.sel = 1; render();
}
const acts = p => [...(p.kind === 'xbox' && p.n ? [['vib', tx('pdVib')]] : []), ['again', tx('pdAgain')]];
const opts = () => s.mode === 'ask' ? [['yes', tx('pdAgain')], ['no', tx('pdCancel')]] : acts(s.pad);

function key(b) {
  if (b === 'guide' || b === 'menu') { buzz('select'); return close(); }
  if (s.mode === 'wait') return;
  if (s.mode === 'add') { if (b === 'b') search(false); return; }
  const list = s.mode === 'main' ? null : opts();
  if (b === 'b') { if (list) { s.mode = 'main'; clampSel(); return render(); } return close(); }
  if (b === 'left' || b === 'right') {
    const d = b === 'left' ? -1 : 1, n = list ? list.length : main()[s.row].length, v = (list ? s.sel : s.col) + d;
    if (v < 0 || v >= n) return buzz('edge');
    if (list) s.sel = v; else s.col = v; s.msg = ''; buzz('tick'); return render();
  }
  if (!list && (b === 'up' || b === 'down')) {
    const r = b === 'up' ? 0 : 1; if (r === s.row || !main()[r].length) return buzz('edge');
    s.row = r; s.col = 0; s.msg = ''; buzz('tick'); return render();
  }
  if (b !== 'a') return;
  s.msg = '';
  if (list) {
    const k = list[s.sel][0];
    if (k === 'vib') return invoke('rumble', { kind: 'identify' + s.pad.n }).catch(() => {});
    buzz('select');
    if (k === 'again') return ask(s.pad);
    if (k === 'yes') return again();
    s.mode = 'main'; clampSel(); return render();
  }
  buzz('select');
  const p = main()[s.row][s.col];
  if (p.add) return search(true);
  if (!p.n) return ask(p);
  s.mode = 'act'; s.pad = p; s.sel = 0; render();
}

// ---------- picture ----------
const FILL = { full: 100, medium: 60, low: 25, empty: 8 };
function bat(p) {
  if (p.bat === 'wired') return `<span class="pb">${esc(tx('pdVia').usb)}</span>`;
  const v = p.pct ?? FILL[p.bat];
  if (v === undefined) return `<span class="pb">${esc(tx('pdNoBat'))}</span>`;
  const t = p.pct === null || p.pct === undefined ? tx('padsBat')[p.bat] : p.pct + ' %';
  return `<span class="pb${v <= 30 && !p.chg ? ' low' : ''}"><em><u style="width:${v}%"></u></em>${esc(t)}${p.chg ? ' · ' + esc(tx('pdChg')) : ''}</span>`;
}
const lamps = n => `<span class="pl">${[1, 2, 3, 4].map(i => `<u class="${i <= n ? 'on' : ''}"></u>`).join('')}</span>`;
function card(p, i) {
  const f = s.mode === 'main' ? s.row === 0 && s.col === i : s.pad && s.pad.n === p.n;
  return `<div class="pc${f ? ' f' : ''}" data-n="${p.n}"><div class="pn"><b>${p.n}</b>${lamps(p.n)}</div>${art(p.kind)}<h3>${esc(NAME[p.kind] || p.kind)}</h3><p>${esc(tx('pdVia')[p.via] || '')}</p>${bat(p)}</div>`;
}
const button = (t, f, sub, pic) => `<div class="pbtn${f ? ' f' : ''}">${pic ? art(pic) : ''}<div>${esc(t)}${sub ? `<small>${esc(sub)}</small>` : ''}</div></div>`;
const foot = h => `<div class="pf">${h.map(([k, t]) => `<span><i>${k}</i><b>${esc(t)}</b></span>`).join('')}</div>`;
function addView() {
  const F = s.fam ? [s.fam] : ['xbox', 'ps', 'switch'];
  return `<h1>${esc(tx('pdAdd'))}</h1><p class="ps ${s.ok ? 'ok' : s.msg ? '' : 'run'}">${esc(s.msg || tx('pdSearch'))}</p>
    <div class="pw${F.length === 1 ? ' one' : ''}">${F.map(f => `<div class="ph">${art(f)}<h3>${esc(tx('pdFam')[f])}</h3><p>${esc(tx('pdHow')[f])}</p><small>${esc(tx('pdTip')[f])}</small></div>`).join('')}</div>${foot([['B', tx('pdStop')]])}`;
}
function render(fresh) {
  const el = $('pads'); if (!s) return;
  let h;
  if (s.mode === 'add') h = addView();
  else {
    if (s.mode === 'main') clampSel();
    const L = padList(), n = Math.max(4, L.length), list = s.mode === 'main' ? null : s.mode === 'wait' ? [] : opts();
    const free = Array.from({ length: n - L.length }, () => `<div class="pc free"><div class="pn"></div>${art('xbox')}<h3>${esc(tx('pdFree'))}</h3></div>`).join('');
    const low = list ? `${s.mode === 'ask' ? `<div class="pq"><b>${esc(tx('pdAsk', label(s.pad)))}</b><span>${esc(tx('pdAskS') + (s.pad.n && L.length === 1 ? ' ' + tx('pdAskLast') : ''))}</span></div>` : ''}<div class="pr0">${list.map((o, i) => button(o[1], i === s.sel)).join('')}</div>`
      : `<div class="pr0">${main()[1].map((p, i) => p.add ? button(tx('pdAdd'), s.row === 1 && i === s.col) : button(NAME[p.kind] || p.name, s.row === 1 && i === s.col, tx('pdOff'), p.kind)).join('')}</div>`;
    h = `<h1>${esc(tx('pd'))}</h1><p class="ps${s.msg ? ' warn' : ''}">${esc(s.msg || tx('pdSub'))}</p><div class="pg" style="--n:${n}">${L.map(card).join('')}${free}</div><div class="pk">${low}</div>${foot([['A', tx('pdChoose')], ['B', tx('pdBack')]])}`;
  }
  el.innerHTML = `<div class="shift${fresh ? ' fresh' : ''}">${h}</div>`;
}

// ---------- events (app.js registers "pads" itself and calls changed()) ----------
function changed(now) {
  if (!s) return;
  if (s.mode === 'add') { const p = now.find(p => !s.known.includes(p.n)); s.known = now.map(p => p.n); if (p) return joined(p.kind, p.n); return; }
  if (s.mode === 'act' || s.mode === 'ask') { if (s.pad.n && !now.some(p => p.n === s.pad.n)) s.mode = 'main'; }
  render();
}
listen('padwho', e => {
  if (!s || s.mode === 'add') return;
  requestAnimationFrame(() => { const c = document.querySelector(`#pads .pc[data-n="${e.payload}"]`); if (c && c.animate) c.animate([{ boxShadow: '0 0 0 .3vw rgb(var(--acc))' }, { boxShadow: '0 0 0 .3vw rgb(var(--acc))', offset: .5 }, { boxShadow: '0 0 0 .3vw rgba(var(--acc), 0)' }], 700); });
});
listen('padpair', e => {
  if (!s || s.mode !== 'add' || s.ok) return;
  const { state, kind } = e.payload || {}, k = NAME[kind] || '';
  if (state === 'paired') return joined(kind);
  s.msg = state === 'found' ? tx('pdFound', k) : state === 'failed' ? tx('pdFail', k) : tx('pdErr'); render();
});
return { open, close, key, changed, on: () => !!s, state: () => s };
})();
