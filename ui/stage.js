// The stage (2026-12-24): one canvas that shows the wallpaper of the style Lichtspiel. Stills, the change from one to the next,
// the animated paintings (loops.js) and the dark shade under the text are mixed in ONE pass and reach the screen as one opaque
// picture. Before, up to five full-screen layers lay on top of each other while a tile changed; each costs 1 to 2 ms at 4K on a
// small PC, and a picture has 8.3 ms. It only draws while something changes. Videos and Wanderer have their own element
// underneath: then the stage fades away, and the shade is the one in #li-shade (same pictures, made by shadeInto).
const STAGE_W = 2560, STAGE_H = 1440;
// how much light the shade lets through at a place (1rem = 10 px of a 1080p picture): 0 home, 1 the Anime strip, 2 below the row
const shadeAt = (() => {
  const st = (l, x) => { if (x <= l[0][0]) return l[0][1]; for (let i = 1; i < l.length; i++) if (x < l[i][0]) return l[i - 1][1] + (l[i][1] - l[i - 1][1]) * (x - l[i - 1][0]) / (l[i][0] - l[i - 1][0]); return l[l.length - 1][1]; };
  const all = (...a) => a.reduce((t, x) => t * (1 - x / 255), 1);
  return [
    (x, y) => all(0x1a, st([[0, 0xd0], [.45, 0xa8], [1, 0]], Math.hypot((x - 192) / 90, y / 42)), st([[0, 0xa8], [.5, 0x80], [1, 0]], Math.hypot(x / 125, (y - 60.48) / 52)), st([[.34, 0], [.62, 0xb8], [.82, 255]], y / 108), st([[0, 0xa6], [.58, 0]], x / 192)),
    (x, y) => all(st([[0, 0xa8], [.45, 0xbc], [.64, 0xe0], [.84, 255]], y / 108), st([[0, 0x70], [.58, 0]], x / 192)),
    (x, y) => all(st([[0, 0xb0], [.5, 0xd0], [.88, 255]], y / 108))
  ];
})();
let shadeMap = null;                                 // 480 x 270, one channel each
function shadePixels() {
  if (shadeMap) return shadeMap; const d = shadeMap = new Uint8ClampedArray(480 * 270 * 4);
  for (let y = 0, i = 0; y < 270; y++) for (let x = 0; x < 480; x++, i += 4) { for (let k = 0; k < 3; k++) d[i + k] = Math.floor(shadeAt[k]((x + .5) * .4, (y + .5) * .4) * 255 + Math.random()); d[i + 3] = 255; }
  return d;
}
function shadeInto(list) {                           // the same shade as layers, for what does not run on the stage
  const p = shadePixels();
  [...list].forEach((box, k) => { const c = document.createElement('canvas'), x = c.getContext('2d'), d = x.createImageData(c.width = 480, c.height = 270); for (let i = 0; i < p.length; i += 4) d.data[i + 3] = 255 - p[i + k]; x.putImageData(d, 0, 0); box.replaceChildren(c); });
}
// decodes and cuts pictures to size in its own thread, so nothing on screen waits for a big photo
const STAGE_READ = `onmessage = async e => { const [k, url, w, h] = e.data; try {
  const r = await fetch(url); if (!r.ok) throw new Error(r.status); const b = await createImageBitmap(await r.blob()), s = Math.min(b.width / w, b.height / h), cw = w * s, ch = h * s;
  const c = await createImageBitmap(b, (b.width - cw) / 2, (b.height - ch) / 2, cw, ch, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }); b.close(); postMessage([k, c], [c]);
} catch (x) { postMessage([k, null, String(x)]); } };`;
function stageReader() {
  const w = new Worker(URL.createObjectURL(new Blob([STAGE_READ], { type: 'text/javascript' }))), jobs = new Map(); let n = 0;
  w.onmessage = e => { const [k, b, err] = e.data, j = jobs.get(k); jobs.delete(k); if (b) j[0](b); else j[1](new Error(err)); };
  return { get: url => new Promise((ok, no) => { jobs.set(++n, [ok, no]); w.postMessage([n, new URL(url, location.href).href, STAGE_W, STAGE_H]); }), end: () => w.terminate() };
}
function Stage(canvas, opt = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' }), reader = stageReader();
  let H = opt.height || STAGE_H, W = Math.round(H * 16 / 9); canvas.width = W; canvas.height = H;
  if (!gl) {                                         // no WebGL 2: plain pictures, no fades and no paintings
    const x = canvas.getContext('2d', { alpha: false }), all = new Map(); let key = ''; const go = k => { key = k; if (all.has(k)) x.drawImage(all.get(k), 0, 0, W, H); };
    return { plain: true, paintings: null, lit: false, load: (k, u) => reader.get(u).then(b => { all.set(k, b); }), put(k, s) { const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').drawImage(s, 0, 0, W, H); all.set(k, c); },
      has: k => all.has(k), prepare: () => Promise.reject(new Error('no WebGL 2')), drop(k) { if (k !== key) all.delete(k); }, keys: () => [...all.keys()], go, play: () => false, shade() {}, hold() {}, draw() {}, light() {}, stats: () => null, reset() {}, destroy() { reader.end(); } };
  }
  const HEAD = `#version 300 es
precision highp float;precision highp sampler2D;
uniform sampler2D A,B,D,Y0,C0,F,Y1,C1;uniform vec2 R;uniform vec3 L;uniform vec4 V;uniform float m,flip,u,s;out vec4 o;
vec3 pic(vec2 p){return textureLod(B,p,0.).rgb;}
vec3 painting(vec2 p){vec4 f=textureLod(F,p,0.)*s;
 vec2 A=textureLod(F,p-f.xy*u,0.).xy*s,B=textureLod(F,p-f.zw*(1.-u),0.).zw*s,q=p-A*u,r=p-B*(1.-u);
 vec3 c0=vec3(textureLod(Y0,q,0.).r,textureLod(C0,q,0.).rg-128./255.),c1=vec3(textureLod(Y1,r,0.).r,textureLod(C1,r,0.).rg-128./255.);
 // where the two motions disagree: switch over quicker instead of showing both
 float e=length(A+B)*R.x,d=abs(c0.x-c1.x),w=mix(u,smoothstep(.3,.7,u),smoothstep(2.,10.,e)*smoothstep(.05,.2,d));
 vec3 c=mix(c0,c1,w);return clamp(vec3(c.x+1.5748*c.z,c.x-.1873*c.y-.4681*c.z,c.x+1.8556*c.y),0.,1.);}
void main(){vec2 p=gl_FragCoord.xy/R;if(flip>.5)p.y=1.-p.y;
 // V: zoom and shift of the new picture, V.zw: the curtain (its edge, and the side it comes from)
 vec3 c=NEW((p-.5)/V.x+.5-vec2(V.y,0));float a=V.w==0.?m:V.w>0.?step(V.z,p.x):step(p.x,1.-V.z);
 if(a<1.)c=mix(textureLod(A,p,0.).rgb,c,a);
 vec3 t=mix(vec3(1),textureLod(D,p,0.).rgb,L);c*=t.x*t.y*t.z;
 float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));o=vec4(c+(n-.5)/255.,1);}`;
  const program = kind => {
    const P = gl.createProgram();
    for (const [k, src] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}'], [gl.FRAGMENT_SHADER, HEAD.replace('NEW', kind)]]) { const h = gl.createShader(k); gl.shaderSource(h, src); gl.compileShader(h); gl.attachShader(P, h); }
    gl.linkProgram(P); if (!gl.getProgramParameter(P, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('stage: ' + gl.getProgramInfoLog(P));
    const u = {}; for (const k of ['A', 'B', 'D', 'Y0', 'C0', 'F', 'Y1', 'C1', 'R', 'L', 'V', 'm', 'flip', 'u', 's']) u[k] = gl.getUniformLocation(P, k);
    gl.useProgram(P); ['A', 'B', 'D', 'Y0', 'C0', 'F', 'Y1', 'C1'].forEach((k, i) => gl.uniform1i(u[k], i)); return { P, u };
  };
  const still = program('pic'), paint = program('painting'), paintings = Loops(gl), fbo = gl.createFramebuffer(), all = new Map();
  const texture = () => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  const blank = () => { const t = texture(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, STAGE_W, STAGE_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); return t; };
  const D = texture(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 480, 270, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(shadePixels().buffer));
  const slot = k => { let t = all.get(k); if (!t) all.set(k, t = texture()); return t; };
  let old = null, cur = null, curKey = '', on = false, held = false, mid = [], fade = { at: 0, ms: 0, how: '', d: 1 }, dirty = false, raf = 0, rest = 0;
  // ---------- the shade: weights run to their goal, like the transitions in licht.css ----------
  const goal = [1, 0, 0, 1], time = [1, 1, 160, 900], w = [1, 0, 0, 1]; let lit = false;
  const smooth = x => x * x * (3 - 2 * x);
  function run(dt) { let more = false; for (let i = 0; i < 4; i++) if (w[i] !== goal[i]) { const d = dt / time[i]; w[i] = w[i] < goal[i] ? Math.min(goal[i], w[i] + d) : Math.max(goal[i], w[i] - d); more = true; } return more; }
  const out = (x, n) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), n);
  const fading = now => now < fade.at + fade.ms;
  function render(now, plain) {                      // plain: only the picture, into the texture bound to fbo
    const p = on && paintings.now(), g = p ? paint : still, u = g.u; if (!p && !cur) return;
    gl.useProgram(g.P); gl.viewport(0, 0, plain ? STAGE_W : W, plain ? STAGE_H : H); gl.uniform2f(u.R, plain ? STAGE_W : W, plain ? STAGE_H : H); gl.uniform1f(u.flip, plain ? 0 : 1);
    const x = fade.ms ? (now - fade.at) / fade.ms : 1, k = 1 - out(x / 1.25, 5), how = fade.how, go = x < 1 && old && plain !== 'new';
    if (plain === 'new' || x >= 1.25 || !how) gl.uniform4f(u.V, 1, 0, 0, 0);
    else if (how === 'curtain') { const e = 1 - out(x, 4); gl.uniform4f(u.V, 1, fade.d * .08 * e, e, go ? fade.d : 0); }
    else gl.uniform4f(u.V, 1 + (how === 'lift' ? .06 : .05) * k, how === 'lift' ? 0 : fade.d * .02 * k, 0, 0);
    gl.uniform1f(u.m, go ? out(x, 3) : 1);
    const a = lit && !plain ? smooth(w[3]) : 0; gl.uniform3f(u.L, a * smooth(w[0]), a * smooth(w[1]), a * smooth(w[2]));
    const T = [go ? old : D, p ? D : cur, D]; if (p) { T.push(...p[0]); gl.uniform1f(u.u, p[1]); gl.uniform1f(u.s, p[2]); }
    T.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function into(t, now, how) {                       // the picture as it is right now becomes a texture
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    render(now, how); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return t;
  }
  // ---------- every screen refresh, as long as something moves ----------
  // While tiles move, a painting takes every 2nd refresh and leaves the rest of the graphics chip to them.
  // When its pictures keep coming late at rest (about 10 s): every 2nd refresh for some minutes, then another try, each time
  // later, as it may have been something else on the PC. Still late: fewer lines. A press or a painting being loaded may
  // cost a picture, that says nothing about the PC.
  const times = [], gaps = []; const FULL = opt.fps || 120, FULLH = H; let fps = FULL, again = 0, wait = 3 * 6e4, last = 0, lastRaf = 0, long = 0, every = 1, tick = 0, seen = 0, lateN = 0, bad = 0, hz = 60;
  function frame(now) {
    const move = run(lastRaf ? Math.min(50, now - lastRaf) : 8) || now < fade.at + fade.ms * 1.25 + 20 || dirty, live = on && !held;
    if (!move && !live) { raf = 0; last = lastRaf = 0; return; }
    raf = requestAnimationFrame(frame); dirty = false;
    if (lastRaf) { gaps.push(now - lastRaf); if (gaps.length >= 40) { hz = 1000 / gaps.sort((a, b) => a - b)[20]; every = Math.max(1, Math.round(hz / fps - .1)); gaps.length = 0; } } lastRaf = now;
    if (again && now > again) { again = 0; fps = FULL; gaps.length = 0; every = Math.max(1, Math.round(hz / fps - .1)); if (H !== FULLH) size(FULLH); }
    if (++tick % (hz / every > 100 && opt.moving && opt.moving() ? 2 * every : every) && !move) return;
    const dt = last ? now - last : 0, late = dt > 1600 * every / hz; last = now;
    if (live) paintings.go(Math.min(dt, 100) / 1000);
    render(now);
    if (!live || move || paintings.loading || opt.busy && opt.busy()) { seen = lateN = bad = 0; return; }
    if (dt) { times.push(dt); if (times.length > 1200) times.shift(); if (late) { long++; lateN++; } }
    if (++seen % 300 === 0) {
      bad = lateN > 15 ? bad + 1 : 0; lateN = 0;
      if (bad > (hz / every > 70 ? 3 : 1)) {
        bad = 0;
        if (hz / every > 70) { fps = 60; gaps.length = 0; again = now + wait; if (opt.onslow) opt.onslow(60, Math.round(wait / 6e4)); wait = Math.min(wait * 2, 60 * 6e4); }
        else if (H > 1080) { size(Math.max(1080, Math.round(H * .875 / 2) * 2)); render(now); again = again || now + wait; if (opt.onsize) opt.onsize(H); }
        times.length = 0; long = 0;
      }
    }
  }
  function size(h) { H = h; W = Math.round(H * 16 / 9); canvas.width = W; canvas.height = H; }
  const kick = () => { dirty = true; if (!raf) raf = requestAnimationFrame(frame); };
  return {
    gl, paintings, times, plain: false,
    async load(key, url) { const b = await reader.get(url); if (gl.isContextLost()) throw new Error('gone'); this.put(key, b); b.close(); },
    put(key, src) { const t = slot(key); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src); if (key === curKey) kick(); },
    has: key => all.has(key), keys: () => [...all.keys()], drop(key) { const t = all.get(key); if (!t || t === cur || t === old) return; gl.deleteTexture(t); all.delete(key); },
    // show a still. A press in the middle of a change goes on from the picture that is there at that moment
    go(key, ms, how, d) {
      const now = performance.now(), t = all.get(key); if (!t) return; let from = cur;
      if (ms && fading(now) && old) { const i = old === mid[0] ? 1 : 0; from = into(mid[i] || (mid[i] = blank()), now, 'mixed'); }
      if (on) {                                      // the painting on screen stops here; this picture is its still from now on
        const k = 'draw:' + paintings.name; if (paintings.now()) { let s = all.get(k); if (!s) all.set(k, s = blank()); into(s, now, 'new'); if (from === cur) from = s; }
        on = false;
      }
      old = from; cur = t; curKey = key; fade = { at: now, ms: ms || 0, how, d }; kick();
    },
    prepare(name) { if (!paintings) return Promise.reject(new Error('no compressed textures')); if (!on && paintings.name !== name) paintings.leave(); return paintings.prepare(name); },
    // the painting takes over from its still
    play(name) { if (!paintings || !paintings.show(name)) return false; old = cur; on = true; fade = { at: performance.now(), ms: 260, how: '', d: 1 }; seen = lateN = bad = 0; times.length = 0; long = 0; kick(); return true; },
    // the shade: 0 home, 1 the Anime strip, 2 below the row (on top of home); ms = how long the change takes, all = 0 or 1 for the whole of it
    shade(kind, ms, sum, msSum) {
      const g = [kind === 1 ? 0 : 1, kind === 1 ? 1 : 0, kind === 2 ? 1 : 0, sum]; if (g.every((x, i) => x === goal[i])) return;
      time[0] = time[1] = Math.max(1, ms); time[2] = Math.max(1, Math.min(160, ms * 4)); time[3] = msSum; for (let i = 0; i < 4; i++) { goal[i] = g[i]; if (!lit) w[i] = g[i]; } if (lit) kick();
    },
    // lit = the shade is drawn here (the layers in #li-shade are off). Drawn at once, so both change in the same picture
    get lit() { return lit; }, light(x) { if (lit === x) return; lit = x; for (let i = 0; i < 4; i++) w[i] = goal[i]; render(performance.now()); },
    // out of sight: a painting stands still; after a while it gives its memory back
    hold(x) { if (x === held) return; held = x; clearTimeout(rest); if (!x) { if (on) kick(); return; } rest = setTimeout(() => { if (!held || !paintings || gl.isContextLost()) return; if (on) { if (paintings.now()) into(cur, performance.now(), 'new'); paintings.sleep(); } else paintings.leave(); paintings.trim(); }, 20000); },
    draw: () => render(performance.now()), set speed(v) { if (paintings) paintings.speed = v; },
    get playing() { return on ? paintings.name : ''; }, get running() { return !!raf; }, get height() { return H; }, reset() { times.length = 0; long = 0; },
    stats() { const s = [...times].sort((a, b) => a - b), n = s.length; return n ? { fps: +(1000 / (s.reduce((a, b) => a + b) / n)).toFixed(1), median: +s[n >> 1].toFixed(2), p99: +s[Math.floor(n * .99)].toFixed(2), max: +s[n - 1].toFixed(1), late: long, frames: n } : null; },
    destroy() { cancelAnimationFrame(raf); raf = 0; on = false; clearTimeout(rest); reader.end(); if (paintings) paintings.destroy(); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
  };
}
