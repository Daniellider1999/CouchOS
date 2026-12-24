// Animated paintings (2026-12-23): own wallpapers whose pictures were drawn one by one. Every picture lies compressed for the
// graphics chip on the disk (BC4 brightness, BC5 colour at half size), and for each screen refresh the picture between two
// of them is calculated along the motion. So it moves at the screen's own rate, without a video or a decoder.
// Only the pictures of the calm part and the next moment are in graphics memory (2026-12-24): a second thread reads ahead, one
// picture per refresh goes over (2 ms). Before, a whole painting was loaded first: 450 MB, and up to 0.6 s of standstill.
// Made with dev/painting.py. Files: wallpapers\loops\index.json = [{"id","en","de"}] and wallpapers\loops\<id>\ meta.json,
// frames.bin (brightness, colour of picture 0, 1, ...), flow.bin (their motion), still.jpg.
// A painting can rest: meta.clips = [{from, n, t, len}, ...], the first one is the calm idle part, the second the big moment.
// Both start and end on the same picture; t = second of each picture, so that the movement never brakes to a stop there.
// meta.first = idle rounds before the first big moment, meta.pause = rounds between. Same handle as Wanderer().
let LOOP_LIST = [];
const loopFile = f => window.__TAURI__.core.convertFileSrc(WP_DIR + 'loops\\' + f);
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
// (the app hands out at most 1000 KB per request: three pieces at a time)
const LOOP_READ = `const MAX = 1024000;
const part = async (f, a, n) => {
  const out = new Uint8Array(n); let at = 0;
  const one = async () => { while (at < n) { const o = at, k = Math.min(MAX, n - o); at += k; const r = await fetch(f, { headers: { range: 'bytes=' + (a + o) + '-' + (a + o + k - 1) } }); if (r.status !== 206) throw new Error(r.status + ' ' + f); const b = await r.arrayBuffer(); if (b.byteLength !== k) throw new Error('file too short'); out.set(new Uint8Array(b), o); } };
  await Promise.all([one(), one(), one()]); return out.buffer;
};
onmessage = async e => { const [k, frames, flow, at, n, size, fs] = e.data; try { const [a, b] = await Promise.all([part(frames, at * size, n * size), part(flow, at * fs, n * fs)]); postMessage([k, a, b], [a, b]); } catch (x) { postMessage([k, null, String(x)]); } };`;
async function Loops(canvas, opt = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const X = gl.getExtension('EXT_texture_compression_rgtc'); if (!X) throw new Error('no compressed textures');
  let H = opt.height || 1440, W = Math.round(H * 16 / 9); canvas.width = W; canvas.height = H;
  const P = gl.createProgram();
  for (const [k, src] of [[gl.VERTEX_SHADER, 'void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}'], [gl.FRAGMENT_SHADER, `
precision highp float;precision highp sampler2D;
uniform sampler2D Y0,C0,F,Y1,C1;uniform vec2 R;uniform float u,s;out vec4 o;
void main(){vec2 p=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y)/R;vec4 f=textureLod(F,p,0.)*s;
 vec2 A=textureLod(F,p-f.xy*u,0.).xy*s,B=textureLod(F,p-f.zw*(1.-u),0.).zw*s,q=p-A*u,r=p-B*(1.-u);
 vec3 c0=vec3(textureLod(Y0,q,0.).r,textureLod(C0,q,0.).rg-128./255.),c1=vec3(textureLod(Y1,r,0.).r,textureLod(C1,r,0.).rg-128./255.);
 // where the two motions disagree: switch over quicker instead of showing both
 float e=length(A+B)*R.x,d=abs(c0.x-c1.x),w=mix(u,smoothstep(.3,.7,u),smoothstep(2.,10.,e)*smoothstep(.05,.2,d));
 vec3 c=mix(c0,c1,w),x=vec3(c.x+1.5748*c.z,c.x-.1873*c.y-.4681*c.z,c.x+1.8556*c.y);
 float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));o=vec4(x+(n-.5)/255.,1);}`]]) {
    const h = gl.createShader(k); gl.shaderSource(h, '#version 300 es\n' + src); gl.compileShader(h); gl.attachShader(P, h);
  }
  gl.linkProgram(P); if (!gl.getProgramParameter(P, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('shader: ' + gl.getProgramInfoLog(P));
  const u = {}; for (const k of ['Y0', 'C0', 'F', 'Y1', 'C1', 'R', 'u', 's']) u[k] = gl.getUniformLocation(P, k);
  const wait = () => new Promise(r => (document.hidden ? setTimeout(r, 16) : requestAnimationFrame(r)));
  let cur = null, next = null, dead = false, clock = 0, asked = 0;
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
  function empty(s) { if (!s) return; s.out = true; for (const p of s.have.values()) free.push(p); s.have.clear(); s.box.length = 0; }
  // ---------- reading ahead ----------
  const reader = new Worker(URL.createObjectURL(new Blob([LOOP_READ], { type: 'text/javascript' }))), jobs = new Map();
  reader.onmessage = e => {
    const [k, a, b] = e.data, j = jobs.get(k); jobs.delete(k); if (!j) return; const s = j.s; s.busy--;
    for (let i = 0; i < j.n; i++) s.asked.delete(j.at + i);
    if (!a) { s.bad = (s.bad || 0) + 1; s.error = b; s.retry = performance.now() + 1000 * s.bad; return; }
    s.bad = 0; if (s.out) return;
    for (let i = 0; i < j.n; i++) s.box.push([j.at + i, new Uint8Array(a, i * s.size, s.size), new Int8Array(b, i * s.fs, s.fs)]);
  };
  const AHEAD = .7, STEP = 1 / 30;                   // seconds that are always ready
  function soon(s) { const l = []; for (let x = 0; x < AHEAD; x += STEP) { const [i, n] = loopAt(s.m, s.t + x * Math.max(1, speed)); if (!l.includes(i)) l.push(i); if (!l.includes(n)) l.push(n); } return l; }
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
      const [i, d, f] = s.box.shift(), m = s.m; let p;
      if (s.have.size < s.keep) p = place(m); else { let old = -1, u = Infinity; for (const [k, v] of s.have) if (v.used < u) { u = v.used; old = k; } p = s.have.get(old); s.have.delete(old); }
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); const y = m.w * m.h / 2;
      gl.bindTexture(gl.TEXTURE_2D, p.tex[0]); gl.compressedTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, m.w, m.h, FMT[0], d.subarray(0, y));
      gl.bindTexture(gl.TEXTURE_2D, p.tex[1]); gl.compressedTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, m.w / 2, m.h / 2, FMT[1], d.subarray(y));
      gl.bindTexture(gl.TEXTURE_2D, p.tex[2]); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, m.fw, m.fh, gl.RGBA, gl.BYTE, f);
      p.used = clock; s.have.set(i, p);
    }
  }
  const ready = (s, t) => { const [i, n] = loopAt(s.m, t); return s.have.has(i) && s.have.has(n); };
  async function use(name) {
    if (cur && cur.name === name) return cur;
    if (!next || next.name !== name) {
      if (next) empty(next); const s = next = { name, id: name.slice(5), t: loopTime[name] || 0, have: new Map(), asked: new Set(), box: [], busy: 0 };
      s.w = (async () => {
        const r = await fetch(loopFile(s.id + '\\meta.json')); if (!r.ok) throw new Error(s.id + ' ' + r.status); const m = s.m = await r.json();
        s.size = m.w * m.h * 3 / 4; s.fs = m.fw * m.fh * 4;
        s.keep = Math.min(m.n, opt.keep || (m.clips ? m.clips[0].n : 0) + 26);
        while (!(ready(s, s.t) && ready(s, s.t + .25))) {
          if (gone() || s.out) throw 'gone'; if (s.bad > 3) throw new Error(s.error);
          feed(s, 1); await wait();
        }
        if (gl.getError() === gl.OUT_OF_MEMORY) throw new Error('not enough graphics memory');
        return s;
      })();
      s.w.catch(() => { empty(s); if (next === s) next = null; });
    }
    return next.w;
  }
  function take(s) { if (cur !== s) { empty(cur); cur = s; } if (next === s) next = null; }
  function draw() {
    if (!cur) return; const [i, n, part] = loopAt(cur.m, cur.t), a = cur.have.get(i), b = cur.have.get(n); if (!a || !b) return;
    gl.viewport(0, 0, W, H); gl.useProgram(P); [a.tex[0], a.tex[1], a.tex[2], b.tex[0], b.tex[1]].forEach((t, k) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, t); }); gl.activeTexture(gl.TEXTURE0);
    ['Y0', 'C0', 'F', 'Y1', 'C1'].forEach((k, j) => gl.uniform1i(u[k], j)); gl.uniform2f(u.R, W, H); gl.uniform1f(u.u, part); gl.uniform1f(u.s, cur.m.s[i]); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // every screen refresh; when pictures keep coming late, every 2nd one, and after that fewer lines.
  // Only moments of rest count: a press or a painting being loaded may cost a picture, that says nothing about the PC
  const times = [], gaps = []; let speed = opt.speed || 1, fps = opt.fps || 120, raf = 0, rest = 0, last = 0, lastRaf = 0, long = 0, every = 1, tick = 0, seen = 0, lateN = 0, held = 0, bad = 0, hz = 60;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (lastRaf) { gaps.push(now - lastRaf); if (gaps.length >= 40) { hz = 1000 / gaps.sort((a, b) => a - b)[20]; every = Math.max(1, Math.round(hz / fps - .1)); gaps.length = 0; } } lastRaf = now;
    if (++tick % every) return;
    const dt = last ? now - last : 0, late = dt > 1600 * every / hz; last = now;
    if (dt) { times.push(dt); if (times.length > 1200) times.shift(); if (late) { long++; lateN++; } const t = cur.t + Math.min(dt, 100) / 1000 * speed; if (ready(cur, t)) loopTime[cur.name] = cur.t = t; else held++; }
    draw(); feed(cur, 1);
    if (next || opt.busy && opt.busy()) { seen = lateN = bad = 0; return; }
    if (++seen % 300 === 0) {
      bad = lateN > 15 ? bad + 1 : 0; lateN = 0;
      if (bad > 1 && !opt.fixed) {
        bad = 0;
        if (hz / every > 70) { fps = 60; gaps.length = 0; if (opt.onslow) opt.onslow(60); }
        else if (H > 1080) { H = Math.max(1080, Math.round(H * .875 / 2) * 2); W = Math.round(H * 16 / 9); canvas.width = W; canvas.height = H; draw(); if (opt.onsize) opt.onsize(H); }
        times.length = 0; long = 0;
      }
    }
  }
  return {
    gl, draw, times, prepare: use, async use(name) { take(await use(name)); return this; },
    show(name) { if (cur && cur.name === name) return true; if (!next || next.name !== name || !ready(next, next.t)) return false; take(next); return true; },
    get name() { return cur && cur.name; }, start() { clearTimeout(rest); if (!raf && cur) { last = lastRaf = 0; raf = requestAnimationFrame(frame); } },
    // out of sight for a while (an app, a game stream): give the memory back; it is there again within a few pictures
    stop() { cancelAnimationFrame(raf); raf = 0; clearTimeout(rest); if (!dead) rest = setTimeout(() => { if (raf || gone()) return; if (cur) { empty(cur); cur.out = false; } while (free.length) wipe(free.pop()); }, 20000); },
    get running() { return !!raf; }, get height() { return H; }, get held() { return (cur ? cur.have.size : 0) + (next ? next.have.size : 0) + free.length; }, get waited() { return held; }, set speed(v) { speed = v; }, get T() { return cur ? cur.t : 0; }, set T(v) { if (cur) cur.t = v; }, reset() { times.length = 0; long = 0; },
    stats() { const s = [...times].sort((a, b) => a - b), n = s.length; return n ? { fps: +(1000 / (s.reduce((a, b) => a + b) / n)).toFixed(1), median: +s[n >> 1].toFixed(2), p99: +s[Math.floor(n * .99)].toFixed(2), max: +s[n - 1].toFixed(1), late: long, frames: n } : null; },
    destroy() { dead = true; this.stop(); clearTimeout(rest); reader.terminate(); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
  };
}
