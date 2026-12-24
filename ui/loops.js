// Animated paintings (2026-12-23): own wallpapers whose pictures were drawn one by one. Every picture lies compressed for the
// graphics chip on the disk (BC4 brightness, BC5 colour at half size), and for each screen refresh the picture between two
// of them is calculated along the motion. So it moves at the screen's own rate, without a video or a decoder.
// Only the pictures of the calm part and the next moment are in graphics memory (2026-12-24): a second thread reads ahead, one
// picture per refresh goes over (2 ms). Before, a whole painting was loaded first: 450 MB, and up to 0.6 s of standstill.
// Made with dev/painting.py. Files: wallpapers\loops\index.json = [{"id","en","de"}] and wallpapers\loops\<id>\ meta.json,
// frames.bin (brightness, colour of picture 0, 1, ...), flow.bin (their motion), still.jpg.
// A painting can rest: meta.clips = [{from, n, t, len}, ...], the first one is the calm idle part, the second the big moment.
// Both start and end on the same picture; t = second of each picture, so that the movement never brakes to a stop there.
// meta.first = idle rounds before the first big moment, meta.pause = rounds between. The stage (stage.js) draws them.
let LOOP_LIST = [];
const loopFile = f => window.__TAURI__.core.convertFileSrc('loops\\' + f, 'wall');
const loopText = (m, lang) => { const l = LOOP_LIST.find(x => 'draw:loop-' + x.id === m); return l ? l[lang] || l.en || l.id : ''; };
async function loadLoops() {
  try { const r = await fetch(loopFile('index.json'), { cache: 'no-store' }); LOOP_LIST = r.ok ? (await r.json()).filter(l => /^[\w-]+$/.test(l.id)) : []; } catch (e) { /* none, or busy: keep what is known */ }
}
const loopPace = [1, .9, 1.06, .95];                 // idle rounds differ a little in length, so nothing ticks like a clock
// second t of a painting -> [picture, the next picture, how far between them, big moment?]
function loopAt(m, t) {
  if (!m.clips) { const x = ((t * m.fps) % m.n + m.n) % m.n, i = Math.floor(x); return [i, (i + 1) % m.n, x - i, true]; }
  const [I, A] = m.clips, one = I.len, big = A.len, len = k => one / loopPace[k % loopPace.length];
  const rounds = n => { let s = 0; for (let k = 0; k < n; k++) s += len(k); return s; };
  const at = (c, x) => { let i = 0, j = c.n - 1; while (i < j) { const m = (i + j + 1) >> 1; if (c.t[m] <= x) i = m; else j = m - 1; } const e = i + 1 < c.n ? c.t[i + 1] : c.len; return [c.from + i, i + 1 < c.n ? c.from + i + 1 : 0, Math.max(0, Math.min(1, (x - c.t[i]) / (e - c.t[i]))), c === A]; };
  const head = rounds(m.first) + big; t = Math.max(0, t); let n = m.first;
  if (t >= head) { n = m.pause; t = (t - head) % (rounds(n) + big); }
  for (let k = 0; k < n; k++) { const l = len(k); if (t < l) return at(I, t / l * one); t -= l; }
  return at(A, t);
}
const loopTime = {};                                 // where each one was left
// reads pictures in its own thread: [number, folder, first picture, how many, bytes per picture, bytes of its motion]
const LOOP_READ = `const part = async (f, a, n) => { const r = await fetch(f, { headers: { range: 'bytes=' + a + '-' + (a + n - 1) } }); if (r.status !== 206) throw new Error(r.status + ' ' + f); const b = await r.arrayBuffer(); if (b.byteLength !== n) throw new Error('file too short'); return b; };
onmessage = async e => { const [k, frames, flow, at, n, size, fs] = e.data; try { const [a, b] = await Promise.all([part(frames, at * size, n * size), part(flow, at * fs, n * fs)]); postMessage([k, a, b], [a, b]); } catch (x) { postMessage([k, null, String(x)]); } };`;
function Loops(gl) {
  const X = gl.getExtension('EXT_texture_compression_rgtc'); if (!X) return null;
  const wait = () => new Promise(r => (document.hidden ? setTimeout(r, 16) : requestAnimationFrame(r)));
  let cur = null, next = null, dead = false, clock = 0, asked = 0, waited = 0;
  const gone = () => dead || gl.isContextLost();
  // ---------- places in graphics memory: one picture each, used again and again ----------
  const FMT = [X.COMPRESSED_RED_RGTC1_EXT, X.COMPRESSED_RED_GREEN_RGTC2_EXT, gl.RGBA8_SNORM], free = [];
  function place(m) {
    const k = free.findIndex(p => p.w === m.w && p.h === m.h && p.fw === m.fw && p.fh === m.fh); if (k >= 0) return free.splice(k, 1)[0];
    while (free.length) wipe(free.pop());
    const p = { w: m.w, h: m.h, fw: m.fw, fh: m.fh };
    p.tex = [[m.w, m.h], [m.w / 2, m.h / 2], [m.fw, m.fh]].map(([w, h], i) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, FMT[i], w, h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    });
    return p;
  }
  const wipe = p => { for (const t of p.tex) gl.deleteTexture(t); };
  function empty(s) { if (!s) return; s.out = true; for (const p of s.have.values()) free.push(p); s.have.clear(); for (const b of s.box) s.asked.delete(b[0]); s.box.length = 0; }
  // ---------- reading ahead ----------
  const reader = new Worker(URL.createObjectURL(new Blob([LOOP_READ], { type: 'text/javascript' }))), jobs = new Map();
  reader.onmessage = e => {
    const [k, a, b] = e.data, j = jobs.get(k); jobs.delete(k); if (!j) return; const s = j.s; s.busy--;
    if (!a) { for (let i = 0; i < j.n; i++) s.asked.delete(j.at + i); s.bad = (s.bad || 0) + 1; s.error = b; s.retry = performance.now() + 1000 * s.bad; return; }
    s.bad = 0; if (s.out) return;
    for (let i = 0; i < j.n; i++) s.box.push([j.at + i, new Uint8Array(a, i * s.size, s.size), new Int8Array(b, i * s.fs, s.fs)]);
  };
  const AHEAD = 2.5;                                 // seconds that are always ready: a read takes 150 ms on a mini-PC, and a quick moment needs 60 pictures in one second
  // every picture of the next second, in order. The steps are finer than the smallest gap between two pictures (6 ms in a
  // quick moment): with 1/30 s a picture could be left out, was never asked for, and the painting stood still on it for good
  function soon(s) {
    if (s.list && s.listT <= s.t && s.t - s.listT < .02 && s.listV === me.speed) return s.list;
    const l = new Set(), v = Math.max(1, me.speed);
    for (let x = 0; x < AHEAD; x += s.step) { const [i, n] = loopAt(s.m, s.t + x * v); l.add(i); l.add(n); }
    s.listT = s.t; s.listV = me.speed; return s.list = [...l];
  }
  function feed(s, most) {                           // ask for what is missing, take over what has arrived
    const l = soon(s); clock++; for (const i of l) { const p = s.have.get(i); if (p) p.used = clock; }
    if (s.busy < 2 && !(s.retry > performance.now())) for (const i of l) {
      if (s.have.has(i) || s.asked.has(i)) continue;
      let n = 1; while (n < 4 && l.includes(i + n) && !s.have.has(i + n) && !s.asked.has(i + n)) n++;
      for (let k = 0; k < n; k++) s.asked.add(i + k); s.busy++; const k = ++asked; jobs.set(k, { s, at: i, n });
      reader.postMessage([k, new URL(loopFile(s.id + '\\frames.bin'), location.href).href, new URL(loopFile(s.id + '\\flow.bin'), location.href).href, i, n, s.size, s.fs]);
      if (s.busy > 1) break;
    }
    for (; most > 0 && s.box.length; most--) {
      const [i, d, f] = s.box.shift(), m = s.m; let p; s.asked.delete(i);
      if (s.have.has(i)) { most++; continue; }
      if (s.have.size < s.keep) p = place(m); else { let old = -1, u = Infinity; for (const [k, v] of s.have) if (v.used < u) { u = v.used; old = k; } p = s.have.get(old); s.have.delete(old); }
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); const y = m.w * m.h / 2;
      gl.bindTexture(gl.TEXTURE_2D, p.tex[0]); gl.compressedTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, m.w, m.h, FMT[0], d.subarray(0, y));
      gl.bindTexture(gl.TEXTURE_2D, p.tex[1]); gl.compressedTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, m.w / 2, m.h / 2, FMT[1], d.subarray(y));
      gl.bindTexture(gl.TEXTURE_2D, p.tex[2]); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, m.fw, m.fh, gl.RGBA, gl.BYTE, f);
      p.used = clock; s.have.set(i, p);
    }
  }
  const ready = (s, t) => { const [i, n] = loopAt(s.m, t); return s.have.has(i) && s.have.has(n); };
  // get a painting ready in the background; the promise is done as soon as it can start
  function prepare(name) {
    if (cur && cur.name === name) return Promise.resolve();
    if (!next || next.name !== name) {
      empty(next); const s = next = { name, id: name.slice(5), t: loopTime[name] || 0, have: new Map(), asked: new Set(), box: [], busy: 0 };
      s.w = (async () => {
        const r = await fetch(loopFile(s.id + '\\meta.json')); if (!r.ok) throw new Error(s.id + ' ' + r.status); const m = s.m = await r.json();
        s.size = m.w * m.h * 3 / 4; s.fs = m.fw * m.fh * 4;
        s.keep = Math.min(m.n, (m.clips ? m.clips[0].n : 0) + 80);
        s.step = 1 / 60; for (const c of m.clips || []) c.t.forEach((t, i) => { s.step = Math.min(s.step, Math.max(.001, ((i + 1 < c.n ? c.t[i + 1] : c.len) - t) * .8)); });
        const lead = m.clips && loopAt(m, s.t)[3] ? 1 : .25;   // started in the middle of a big moment: a longer run-up
        const can = () => { for (let x = 0; x <= lead; x += s.step) if (!ready(s, s.t + x)) return false; return true; };
        while (!can()) {
          if (gone() || s.out) throw 'gone'; if (s.bad > 3) throw new Error(s.error);
          feed(s, 1); await wait();
        }
        if (gl.getError() === gl.OUT_OF_MEMORY) throw new Error('not enough graphics memory');
      })();
      s.w.catch(() => { empty(s); if (next === s) next = null; });
    }
    return next.w;
  }
  const me = {
    speed: 1, prepare,
    show(name) { if (cur && cur.name === name) return ready(cur, cur.t); if (!next || next.name !== name || !next.m || !ready(next, next.t)) return false; empty(cur); cur = next; next = null; return true; },
    // dt seconds on; when the next picture is not there yet, the one on screen simply stays
    go(dt) { const t = cur.t + dt * me.speed; if (ready(cur, t)) loopTime[cur.name] = cur.t = t; else waited++; feed(cur, 1); },
    // the two pictures to mix: [textures, how far between them, scale of the motion]
    now() { if (!cur || !ready(cur, cur.t)) return null; const [i, n, part] = loopAt(cur.m, cur.t), a = cur.have.get(i).tex, b = cur.have.get(n).tex; return [[a[0], a[1], a[2], b[0], b[1]], part, cur.m.s[i]]; },
    get name() { return cur ? cur.name : ''; }, get loading() { return !!next; }, get waited() { return waited; }, get held() { return (cur ? cur.have.size : 0) + (next ? next.have.size : 0) + free.length; },
    get T() { return cur ? cur.t : 0; }, set T(v) { if (cur) cur.t = v; },
    leave() { empty(cur); cur = null; }, sleep() { if (cur) { empty(cur); cur.out = false; } },   // asleep: reads its pictures again when it goes on
    trim() { while (free.length) wipe(free.pop()); },
    destroy() { dead = true; reader.terminate(); }
  };
  return me;
}
