// Animated paintings (2026-12-23): own wallpapers whose pictures were drawn one by one. Every picture of the loop lies
// compressed in graphics memory (BC4 brightness, BC5 colour at half size), and for each screen refresh the picture between
// two of them is calculated along the motion. So it moves at the screen's own rate, without a video or a decoder.
// Made with dev/painting.py. Files: wallpapers\loops\index.json = [{"id","en","de"}] and wallpapers\loops\<id>\ meta.json, flow.gz, frames.bin, still.jpg.
// A painting can rest: meta.clips = [{from, n, t, len}, ...], the first one is the calm idle part, the second the big moment.
// Both start and end on the same picture; t = second of each picture, so that the movement never brakes to a stop there. meta.first = idle rounds before the first big moment, meta.pause = rounds between.
// Same handle as Wanderer(). One loop stays in graphics memory (about 360 MB), a second one only while they change.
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
async function Loops(canvas, opt = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const X = gl.getExtension('EXT_texture_compression_rgtc'); if (!X) throw new Error('no compressed textures');
  let H = opt.height || 1440, W = Math.round(H * 16 / 9); canvas.width = W; canvas.height = H;
  const P = gl.createProgram();
  for (const [k, src] of [[gl.VERTEX_SHADER, 'void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}'], [gl.FRAGMENT_SHADER, `
precision highp float;precision highp sampler2DArray;
uniform sampler2DArray Y,C,F;uniform vec2 R;uniform float a,b,u,s;out vec4 o;
vec3 px(vec2 p,float l){return vec3(textureLod(Y,vec3(p,l),0.).r,textureLod(C,vec3(p,l),0.).rg-128./255.);}
void main(){vec2 p=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y)/R;vec4 f=textureLod(F,vec3(p,a),0.)*s;
 vec2 A=textureLod(F,vec3(p-f.xy*u,a),0.).xy*s,B=textureLod(F,vec3(p-f.zw*(1.-u),a),0.).zw*s;
 vec3 c0=px(p-A*u,a),c1=px(p-B*(1.-u),b);
 // where the two motions disagree: switch over quicker instead of showing both
 float e=length(A+B)*R.x,d=abs(c0.x-c1.x),w=mix(u,smoothstep(.3,.7,u),smoothstep(2.,10.,e)*smoothstep(.05,.2,d));
 vec3 c=mix(c0,c1,w),r=vec3(c.x+1.5748*c.z,c.x-.1873*c.y-.4681*c.z,c.x+1.8556*c.y);
 float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));o=vec4(r+(n-.5)/255.,1);}`]]) {
    const h = gl.createShader(k); gl.shaderSource(h, '#version 300 es\n' + src); gl.compileShader(h); gl.attachShader(P, h);
  }
  gl.linkProgram(P); if (!gl.getProgramParameter(P, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('shader: ' + gl.getProgramInfoLog(P));
  const u = {}; for (const k of ['Y', 'C', 'F', 'R', 'a', 'b', 'u', 's']) u[k] = gl.getUniformLocation(P, k);
  const wait = () => new Promise(r => (document.hidden ? setTimeout(r, 16) : requestAnimationFrame(r)));
  const free = r => { for (const t of r.tex) gl.deleteTexture(t); };
  const scenes = new Map(); let cur = null, dead = false;
  const gone = () => dead || gl.isContextLost();
  function array(format, w, h, n) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, format, w, h, n);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    return t;
  }
  const get = async (f, o) => { const r = await fetch(loopFile(f), o); if (!r.ok) throw new Error(f + ' ' + r.status); return r; };
  async function build(name) {
    const id = name.slice(5), m = await (await get(id + '\\meta.json')).json(), y = m.w * m.h / 2, c = y / 2, size = y + c, all = size * m.n;
    const fl = new Int8Array(await new Response((await get(id + '\\flow.gz')).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    if (gone()) throw 'gone';
    const r = { name, m, t: loopTime[name] || 0, tex: [array(X.COMPRESSED_RED_RGTC1_EXT, m.w, m.h, m.n), array(X.COMPRESSED_RED_GREEN_RGTC2_EXT, m.w / 2, m.h / 2, m.n), array(gl.RGBA8_SNORM, m.fw, m.fh, m.n)] };
    try {
      const fs = m.fw * m.fh * 4; gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      const buf = new Uint8Array(size); let at = 0, fill = 0, i = 0;
      while (at < all) {                             // read in pieces, one picture per screen refresh: nothing else stutters
        const q = await get(id + '\\frames.bin', { headers: { range: `bytes=${at}-${Math.min(all, at + (4 << 20)) - 1}` } });
        if (q.status !== 206) throw new Error('no partial reads'); let v = new Uint8Array(await q.arrayBuffer()); if (!v.length) throw new Error('file too short'); at += v.length;
        while (v.length) {
          const k = Math.min(v.length, size - fill); buf.set(v.subarray(0, k), fill); fill += k; v = v.subarray(k); if (fill < size) break;
          if (!opt.now) await wait(); if (gone()) throw 'gone';
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, r.tex[0]); gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, m.w, m.h, 1, X.COMPRESSED_RED_RGTC1_EXT, buf.subarray(0, y));
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, r.tex[1]); gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, m.w / 2, m.h / 2, 1, X.COMPRESSED_RED_GREEN_RGTC2_EXT, buf.subarray(y));
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, r.tex[2]); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, m.fw, m.fh, 1, gl.RGBA, gl.BYTE, fl.subarray(i * fs, (i + 1) * fs));
          fill = 0; i++;
        }
      }
      if (gl.getError() === gl.OUT_OF_MEMORY) throw new Error('not enough graphics memory');
    } catch (e) { if (!gl.isContextLost()) free(r); throw e; }
    return r;
  }
  async function use(name) {
    let s = scenes.get(name);
    if (!s) {
      for (const [k, v] of scenes) if (v.r && v.r !== cur) { free(v.r); scenes.delete(k); }
      s = { w: build(name) }; scenes.set(name, s); s.w.catch(() => { if (scenes.get(name) === s) scenes.delete(name); });
    }
    if (s.r) return s.r;
    loading++; try { return (s.r = await s.w); } finally { loading--; }
  }
  function draw() {
    if (!cur) return; const { m, tex } = cur, [i, next, part] = loopAt(m, cur.t);
    gl.viewport(0, 0, W, H); gl.useProgram(P); tex.forEach((t, k) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); }); gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(u.Y, 0); gl.uniform1i(u.C, 1); gl.uniform1i(u.F, 2); gl.uniform2f(u.R, W, H); gl.uniform1f(u.a, i); gl.uniform1f(u.b, next); gl.uniform1f(u.u, part); gl.uniform1f(u.s, m.s[i]); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // every screen refresh; when pictures keep coming late, every 2nd one, and after that fewer lines.
  // Only moments of rest count: a press or a painting being loaded may cost a picture, that says nothing about the PC
  const times = [], gaps = []; let speed = opt.speed || 1, fps = opt.fps || 120, raf = 0, last = 0, lastRaf = 0, long = 0, every = 1, tick = 0, seen = 0, lateN = 0, loading = 0, bad = 0, hz = 60;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (lastRaf) { gaps.push(now - lastRaf); if (gaps.length >= 40) { hz = 1000 / gaps.sort((a, b) => a - b)[20]; every = Math.max(1, Math.round(hz / fps - .1)); gaps.length = 0; } } lastRaf = now;
    if (++tick % every) return;
    const dt = last ? now - last : 0, late = dt > 1600 * every / hz; last = now;
    if (dt) { times.push(dt); if (times.length > 1200) times.shift(); if (late) { long++; lateN++; } cur.t += Math.min(dt, 100) / 1000 * speed; loopTime[cur.name] = cur.t; }
    draw();
    if (loading || opt.busy && opt.busy()) { seen = lateN = bad = 0; return; }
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
    gl, draw, times, prepare: use, async use(name) { cur = await use(name); return this; },
    show(name) { const s = scenes.get(name); if (!s || !s.r) return false; cur = s.r; return true; },
    get name() { return cur && cur.name; }, start() { if (!raf && cur) { last = lastRaf = 0; raf = requestAnimationFrame(frame); } }, stop() { cancelAnimationFrame(raf); raf = 0; },
    get running() { return !!raf; }, get height() { return H; }, get held() { return scenes.size; }, set speed(v) { speed = v; }, get T() { return cur ? cur.t : 0; }, set T(v) { if (cur) cur.t = v; }, reset() { times.length = 0; long = 0; },
    stats() { const s = [...times].sort((a, b) => a - b), n = s.length; return n ? { fps: +(1000 / (s.reduce((a, b) => a + b) / n)).toFixed(1), median: +s[n >> 1].toFixed(2), p99: +s[Math.floor(n * .99)].toFixed(2), max: +s[n - 1].toFixed(1), late: long, frames: n } : null; },
    destroy() { dead = true; this.stop(); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
  };
}
