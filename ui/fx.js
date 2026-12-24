// Couch OS effects (2026-11-17): audio-reactive Now Playing background, rain on glass, album colours, synced lyrics.
// Both GPU layers render at 960x540 (scaled up soft), ~30 fps, only while they are on screen. OLED: colours are capped
// below white, everything keeps moving, nothing bright stands still.
'use strict';
const FX = (() => {
  // ---------- WebGL2 helpers ----------
  const VS = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;
  function program(gl, fs) {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);   // one big triangle
    const loc = gl.getAttribLocation(p, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = {}; const U = n => (n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n)));
    return { p, U };
  }
  const NOISE = `
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float nz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++){ v += a*nz(p); p = p*2.03 + vec2(1.7, 9.2); a *= .5; } return v; }`;

  // ---------- album colours: three distinct, lively colours from the cover ----------
  const rgbHsl = ([r, g, b]) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l]; const d = mx - mn, s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h / 6, s, l]; };
  const hslRgb = ([h, s, l]) => { if (!s) return [l, l, l].map(v => Math.round(v * 255));
    const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q, f = t => { t = (t + 1) % 1;
      return t < 1 / 6 ? p + (q - p) * 6 * t : t < .5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map(v => Math.round(v * 255)); };
  function colors(url) {
    return new Promise(res => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas'); c.width = c.height = 36; const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(im, 0, 0, 36, 36); const d = x.getImageData(0, 0, 36, 36).data;
        const bins = Array.from({ length: 18 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
        let grey = { w: 0, r: 0, g: 0, b: 0 };
        for (let i = 0; i < d.length; i += 4) {
          const [h, s, l] = rgbHsl([d[i], d[i + 1], d[i + 2]]);
          if (l < .08 || l > .95) continue;
          const tgt = s < .18 ? grey : bins[Math.floor(h * 18) % 18], w = s < .18 ? .3 : (.25 + s) * (1 - Math.abs(l - .5));
          tgt.w += w; tgt.r += d[i] * w; tgt.g += d[i + 1] * w; tgt.b += d[i + 2] * w;
        }
        const avg = b => [b.r / b.w, b.g / b.w, b.b / b.w];
        const picks = [];
        bins.map((b, i) => ({ b, i })).filter(x => x.b.w > 0).sort((a, z) => z.b.w - a.b.w).forEach(({ b, i }) => {
          if (picks.length < 3 && picks.every(p => Math.min(Math.abs(p.i - i), 18 - Math.abs(p.i - i)) >= 2)) picks.push({ i, c: avg(b) });
        });
        let cols = picks.map(p => p.c);
        if (!cols.length) cols = [grey.w ? avg(grey) : [150, 140, 130]];
        // fill up with shifted hues of the first colour
        while (cols.length < 3) { const [h, s, l] = rgbHsl(cols[0]); cols.push(hslRgb([(h + .08 * cols.length) % 1, Math.max(s, .3), l])); }
        res(cols.map(c => c.map(Math.round)));
      };
      im.onerror = () => res(null);
      im.src = url;
    });
  }
  // a soft accent from an album colour (like the hand-picked ones: lively but not neon, readable on black)
  const accentOf = c => { const [h, s, l] = rgbHsl(c); return hslRgb([h, Math.min(.62, Math.max(.32, s)), .66]).join(','); };

  // ---------- Now Playing visualizer ----------
  const VIZ_FS = `#version 300 es
precision highp float;
uniform vec2 u_res; uniform float u_t; uniform float u_b[24]; uniform vec3 u_c1, u_c2, u_c3;
uniform vec2 u_ctr; uniform float u_rad; uniform float u_on;
uniform int u_mode; uniform float u_bt;   // 0 flow (liquid + halo), 1 bars, 2 rings, 3 particles; u_bt = beat clock (runs faster on bass)
// 2026-11-28: two strengths (menu sliders). u_b = bands for the background flow, already scaled by viz.kb
// ("Hintergrund-Bewegung"); u_tb = the flow's own clock (faster with viz.kb). u_e = bands for the effects (halo, bars,
// rings, particles), boosted with punch by "Visualizer-Stärke" in viz.frame.
uniform float u_e[24]; uniform float u_tb;
uniform sampler2D u_bg; uniform float u_ba;   // the blurred cover behind everything, and how far it is faded in
out vec4 o;
${NOISE}
vec3 h23(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz)*q.zyx); }
vec3 hue(vec3 c){ return c / max(.001, max(c.r, max(c.g, c.b))); }   // full-strength hue of an album colour
float band(float x){ x = clamp(x, 0., 22.999); int i = int(floor(x)); float f = fract(x); f = f*f*(3.-2.*f); return mix(u_e[i], u_e[i+1], f); }
void main(){
  vec2 uv = gl_FragCoord.xy / u_res; float asp = u_res.x / u_res.y; vec2 p = vec2(uv.x*asp, uv.y);
  float bass = (u_b[0]+u_b[1]+u_b[2]+u_b[3])*.25, hi = 0.;   // background
  for (int i = 15; i < 24; i++) hi += u_b[i]; hi /= 9.;
  float eb = (u_e[0]+u_e[1]+u_e[2]+u_e[3])*.25, eh = 0.;    // effects
  for (int i = 15; i < 24; i++) eh += u_e[i]; eh /= 9.;
  float t = u_t, tf = u_tb;
  // slow liquid flow, pushed by the bass (its speed and push follow the background slider)
  vec2 q = vec2(fbm(p*1.25 + vec2(0., tf*.04)), fbm(p*1.25 + vec2(5.2, 1.3) - tf*.03));
  vec2 r = vec2(fbm(p*1.6 + 3.*q + vec2(1.7, 9.2) + tf*.05 + bass*.25), fbm(p*1.6 + 3.*q + vec2(8.3, 2.8) - tf*.045 - bass*.2));
  float n = fbm(p*1.15 + (2.1 + bass*1.8)*r);
  vec3 col = mix(u_c3*.22, u_c1, smoothstep(.28, .88, n));
  col = mix(col, u_c2, smoothstep(.35, .95, r.x*r.y*2.3));
  col *= (.18 + .5*n*n + bass*.32 + hi*.1);
  if (u_mode != 0) col *= .42;   // the other looks keep the flow only as a dim backdrop
  // centre of the cover (no cover on screen: the middle of the screen)
  float rad = u_rad > .01 ? u_rad : .22;
  vec2 d = p - (u_rad > .01 ? vec2(u_ctr.x*asp, u_ctr.y) : vec2(.5*asp, .5)); float L = length(d), ang = atan(d.y, d.x);
  if (u_mode == 1) {
    // spectrum bars along the bottom, mirrored from the middle; the whole row drifts slowly sideways (OLED)
    float x = abs(uv.x - .5 + sin(t*.031)*.035)*2.1, N = 30.;
    float bi = floor(x*N), fx = fract(x*N), v = min(band(min(bi, N - 1.)/(N - 1.)*23.), 1.4);
    float base = .05, h = .012 + v*.15 + eb*.02, y = uv.y - base, aa = 1.5/u_res.y;
    float w = smoothstep(.12, .2, fx)*smoothstep(.88, .8, fx)*step(x, 1.);
    vec3 bc = hue(mix(u_c1, u_c2, clamp(bi/N, 0., 1.)));
    float body = w*smoothstep(-aa, aa, y)*smoothstep(h + aa, h - aa, y);
    col += bc*body*(.2 + .4*clamp(y/max(h, .01), 0., 1.) + v*.15);   // max ~20 % of the height: stays under the text and hints
    col += bc*w*exp(-pow((y - h)/.006, 2.))*(.25 + v*.3);                      // bright cap
    col += bc*w*step(y, 0.)*exp(y/.02)*(.05 + v*.12);                          // reflection under the base line
  } else if (u_mode == 2) {
    // rings rippling out from the cover; the beat clock pushes them, each band bends its part of the ring
    float k = (L - rad*1.04)/(rad*.5);
    if (k > 0.) {
      float x = abs(ang)/3.14159*23., v = band(x)*.5 + band(x - 1.)*.25 + band(x + 1.)*.25;
      float ph = k - u_bt*.9 + v*.45 + sin(ang*2. + t*.3)*.04;
      float f = fract(ph), line = exp(-pow((f - .5)/(.045 + v*.03), 2.));
      vec3 rc = hue(mix(u_c1, u_c2, .5 + .5*sin(ang + t*.15 + floor(ph)*.9)));
      col += rc*line*exp(-k*.5)*(.1 + eb*.55 + v*.35);
    }
    col += hue(u_c1)*.4*exp(-max(L - rad, 0.)/(rad*(.25 + eb*.35)))*(.05 + eb*.2)*smoothstep(rad*.6, rad*1.02, L);
  } else if (u_mode == 3) {
    // particles streaming out from the cover (log-polar grid: they speed up and grow on the way out), faster on the beat
    for (int l = 0; l < 3; l++) {
      float fl = float(l);
      vec2 g = vec2((log(max(L, 1e-3)) - u_bt*(.32 + fl*.08))*5.5, ang/6.2832*(26. + fl*9.)) + vec2(fl*.37, fl*.61);
      vec2 id = floor(g), f = fract(g) - .5; vec3 nn = h23(id + fl*17.);
      if (nn.z > .55) continue;
      vec2 off = (nn.xy - .5)*.5;
      float r = length((f - off)*vec2(1., 1.6)), sz = .07 + nn.x*.07 + min(eb, 1.4)*.05;
      float tw = .55 + .45*sin(t*(1.5 + nn.y*3.) + nn.x*20.) + eh*.6;
      vec3 pc = hue(nn.y < .33 ? u_c1 : nn.y < .66 ? u_c2 : mix(u_c1, u_c3, .5));
      col += pc*smoothstep(sz, 0., r)*tw*(.3 + eb*.45)*smoothstep(rad*.95, rad*1.3, L);
    }
  }
  // spectrum halo around the cover: mirrored bands around the circle, a glow that breathes with the bass
  if (u_mode == 0 && u_rad > .01) {
    float x = abs(ang) / 3.14159 * 23.;
    // blend neighbours around the circle so the halo is a soft wave, not a star
    float v = (band(x)*.5 + band(x - 1.)*.25 + band(x + 1.)*.25);
    float R = u_rad*(1. + min(eb, 1.4)*.05), ring = R + min(v, 1.4)*u_rad*.26 + sin(ang*3. + t*.6)*u_rad*.012;
    vec3 rc = mix(u_c1, u_c2, .5 + .5*sin(ang + t*.2));
    rc = rc / max(.001, max(rc.r, max(rc.g, rc.b)));   // full-strength hue, then dimmed below
    float line = exp(-pow((L - ring) / (u_rad*.01 + .0015), 2.));
    float halo = exp(-pow((L - ring) / (u_rad*.09), 2.));
    col += rc * (line*(.22 + v*.4) + halo*(.06 + v*.16));
    col += u_c1 * .5 * exp(-max(L - R, 0.) / (u_rad*(.3 + eb*.4))) * (.06 + eb*.22) * smoothstep(R*.6, R*1.02, L);
  }
  col *= smoothstep(1.3, .2, length((uv - .5)*vec2(asp*.75, 1.)));
  col = min(col, vec3(.55));   // OLED: never close to white
  float a = clamp(max(col.r, max(col.g, col.b))*2.2, 0., 1.);
  // cover, visualizer and vignette in one opaque picture (three full-screen layers at 4K cost half the frame rate)
  vec3 c = texture(u_bg, vec2(uv.x, 1. - uv.y)).rgb*u_ba; c = c*(1. - a*u_on) + col*u_on;
  c *= 1. - mix(.2, .8, min(1., length((uv - .5)*2.)*.7071));
  o = vec4(c + (fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5)/255., 1.);
}`;
  const viz = { cv: null, gl: null, pg: null, b: new Float32Array(24), want: new Float32Array(24), on: 0, target: 0, last: 0,
    c: [[.8, .5, .4], [.5, .4, .8], [.3, .3, .4]], cT: null, cover: null, ok: true, bg: null, ba: 0, baT: 0, mode: 0, bt: 0,
    // 2026-11-28: kb = background movement, kf = effect strength (0..3, 1 = the look before the sliders)
    kb: 1, kf: 1, tb: 0, s: new Float32Array(24), avg: new Float32Array(24), e: new Float32Array(24), bs: new Float32Array(24) };
  const VIZ_MODES = { flow: 0, bars: 1, rings: 2, particles: 3 };
  viz.setMode = m => { viz.mode = VIZ_MODES[m] ?? 0; };
  viz.setLevels = (kb, kf) => { viz.kb = Math.max(0, +kb || 0); viz.kf = Math.max(0, +kf || 0); };
  viz.init = (cv, cover) => {
    viz.cv = cv; viz.cover = cover;
    try {
      const gl = viz.gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false }); viz.pg = program(gl, VIZ_FS);
      viz.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, viz.tex); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    }
    catch (e) { viz.ok = false; console.warn('viz', e); }
  };
  // the cover as background, blurred once in small; null = fade out
  viz.back = url => {
    viz.bg = url; if (!url) viz.baT = 0; if (!url || !viz.ok) return;
    const im = new Image(); if (!url.startsWith('data:')) im.crossOrigin = 'anonymous';
    im.onload = () => {
      if (viz.bg !== url) return; const c = document.createElement('canvas'), W = c.width = 256, H = c.height = 144, x = c.getContext('2d'), w = W + .24 * H, h = 1.24 * H, k = Math.max(w / im.width, h / im.height);
      x.filter = 'blur(' + .04 * W + 'px) saturate(1.4) brightness(.4)'; x.drawImage(im, (W - im.width * k) / 2, (H - im.height * k) / 2, im.width * k, im.height * k);
      try { const gl = viz.gl; gl.bindTexture(gl.TEXTURE_2D, viz.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); viz.baT = 1; } catch (e) { console.warn('cover', e); }
    };
    im.src = url;
  };
  viz.audio = a => { if (Array.isArray(a)) for (let i = 0; i < 24; i++) viz.want[i] = a[i] || 0; };
  viz.colors = cols => { viz.cT = cols.map(c => c.map(v => v / 255)); };
  viz.show = on => { viz.target = on ? 1 : 0; if (!on) viz.want.fill(0); };
  viz.frame = (now, t, shown) => {
    if (!viz.ok || !viz.gl) return;
    if (!shown) { viz.on = 0; return; }
    if (now - viz.last < 32) return;
    const dt = Math.min(.1, (now - viz.last) / 1000);
    viz.last = now;
    viz.on += (viz.target - viz.on) * .06; viz.ba = viz.ba < viz.baT ? Math.min(viz.baT, viz.ba + dt / 1.2) : Math.max(viz.baT, viz.ba - dt / .4);
    // background bands: as before, scaled by the background slider
    const kb = viz.kb, kf = viz.kf, boost = Math.max(0, kf - 1);
    for (let i = 0; i < 24; i++) { viz.b[i] += (viz.want[i] - viz.b[i]) * .45; viz.bs[i] = viz.b[i] * kb; }
    // effect bands: faster attack when stronger, plus "punch" = how far a band jumps above its own recent level, so
    // beats stand out instead of everything just getting bigger (the auto gain keeps raw levels fairly even)
    const rate = Math.min(.85, .45 + boost * .2);
    for (let i = 0; i < 24; i++) {
      const w = viz.want[i];
      viz.s[i] += (w - viz.s[i]) * rate;
      viz.avg[i] += (w - viz.avg[i]) * .03;
      viz.e[i] = Math.min(1.8, viz.s[i] * kf + Math.max(0, viz.s[i] - viz.avg[i]) * boost * 1.6);
    }
    viz.bt += dt * (.12 + Math.min(1.5, (viz.e[0] + viz.e[1] + viz.e[2] + viz.e[3]) * .25) * 1.2);   // beat clock: rings/particles move faster on bass
    viz.tb += dt * (.15 + .85 * kb);   // flow clock: 0 = nearly still (never fully: OLED), 1 = as before
    if (viz.cT) for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) viz.c[k][j] += (viz.cT[k][j] - viz.c[k][j]) * .04;
    const gl = viz.gl, U = viz.pg.U, cv = viz.cv;
    gl.viewport(0, 0, cv.width, cv.height); gl.useProgram(viz.pg.p);
    gl.uniform2f(U('u_res'), cv.width, cv.height); gl.uniform1f(U('u_t'), t); gl.uniform1fv(U('u_b'), viz.bs); gl.uniform1fv(U('u_e'), viz.e);
    gl.uniform1f(U('u_tb'), viz.tb % 10000);
    gl.uniform3fv(U('u_c1'), viz.c[0]); gl.uniform3fv(U('u_c2'), viz.c[1]); gl.uniform3fv(U('u_c3'), viz.c[2]);
    const r = viz.cover && !viz.cover.hidden ? viz.cover.getBoundingClientRect() : null, H = innerHeight;
    if (r && r.width) { gl.uniform2f(U('u_ctr'), (r.left + r.width / 2) / innerWidth, 1 - (r.top + r.height / 2) / H); gl.uniform1f(U('u_rad'), r.width * .74 / H); }
    else gl.uniform1f(U('u_rad'), 0);
    gl.uniform1i(U('u_bg'), 0); gl.uniform1f(U('u_ba'), viz.ba * viz.ba * (3 - 2 * viz.ba)); gl.uniform1f(U('u_on'), viz.on); gl.uniform1i(U('u_mode'), viz.mode); gl.uniform1f(U('u_bt'), viz.bt % 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  // ---------- rain on glass ----------
  // Drops on a window in front of the wallpaper: small beads that come and go, and bigger drops sliding down with a
  // trail; each drop shows the wallpaper behind it upside down (refraction), with a dark rim and a soft highlight.
  const RAIN_FS = `#version 300 es
precision highp float;
uniform sampler2D u_bg; uniform vec2 u_res; uniform float u_t; uniform float u_amt;
out vec4 o;
vec3 N13(float p){ vec3 p3 = fract(vec3(p)*vec3(.1031, .11369, .13787)); p3 += dot(p3, p3.yzx + 19.19);
  return fract(vec3((p3.x+p3.y)*p3.z, (p3.x+p3.z)*p3.y, (p3.y+p3.z)*p3.x)); }
float N(float t){ return fract(sin(t*12345.564)*7658.76); }
// beads: grid cells of size k px, one bead each, fading in and out -> (dir from centre / radius, mask)
vec3 beads(vec2 P, float k, float t, float dens){
  vec2 id = floor(P/k), c = (id + .5)*k;
  vec3 n = N13(id.x*107.45 + id.y*3543.654);
  if (n.z > dens) return vec3(0.);
  vec2 bp = c + (n.xy - .5)*k*.7;
  float r = k*(.08 + .17*fract(n.z*17.3));
  float life = fract(t*.05 + n.x*3.1);
  float fade = smoothstep(0., .04, life) * smoothstep(1., .55, life);
  vec2 d = (P - bp)/r;
  return vec3(d, smoothstep(1., .65, length(d)) * fade);
}
// sliding drops: one per 110 px column, falling at their own pace, wobbling, with a trail of beads above
vec3 slider(vec2 P, float t, float dens, float lane){
  float cw = 110.; float id = floor(P.x/cw);
  vec3 n = N13(id*35.2 + 7. + lane*91.7);
  if (n.z > dens) return vec3(0.);
  float speed = .045 + n.y*.06;
  float f = fract(t*speed + n.x);
  float y = mix(1180., -100., f);
  float x0 = (id + .5)*cw + (n.x - .5)*40.;
  float wob = sin(P.y*.018 + id*3.) * 6.;
  float r = 11. + 10.*n.y;
  vec2 d = (P - vec2(x0 + wob, y)) / r;
  d.y *= d.y > 0. ? .75 : 1.15;          // rounder bottom, thinner top
  float m = smoothstep(1., .7, length(d));
  vec3 res = vec3(d, m);
  // trail: small beads above the drop, thinning out
  float above = P.y - y;
  if (above > 0. && above < 260.) {
    float seg = floor(above/24.);
    float tx = x0 + sin((y + seg*24.)*.018 + id*3.)*6.;
    vec2 td = vec2(P.x - tx, mod(above, 24.) - 12.) / (3.2*(1. - above/300.));
    float tm = smoothstep(1., .6, length(td)) * step(.35, N(seg + id*13.)) * (1. - above/260.);
    if (tm > res.z) res = vec3(td, tm);
  }
  return res;
}
void main(){
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 P = uv * vec2(1920., 1080.);
  float t = u_t;
  vec3 a = beads(P, 46., t, .6*u_amt);
  vec3 b = beads(P + 17., 23., t*1.3, .45*u_amt);
  vec3 c = beads(P + 53., 120., t*.7, .35*u_amt);
  vec3 s = slider(P, t, .8*u_amt, 0.);
  vec3 s2 = slider(P + vec2(55., 0.), t*1.17, .55*u_amt, 1.);
  vec3 d = a; if (b.z > d.z) d = b; if (c.z > d.z) d = c; if (s.z > d.z) d = s; if (s2.z > d.z) d = s2;
  if (d.z < .01) { o = vec4(0.); return; }
  float L = length(d.xy);
  vec2 ruv = clamp(uv - d.xy*.055*vec2(1., 1.7), 0., 1.);   // lens: the scene behind, flipped and shrunk
  vec3 col = texture(u_bg, ruv).rgb * (1.08 - .45*smoothstep(.55, 1., L));   // dark rim
  col += vec3(.5) * smoothstep(.34, .0, length(d.xy - vec2(-.3, .4)));   // highlight (upper left)
  col *= 1. - .25*smoothstep(.2, 1., -d.y);   // drops are darker at the bottom edge
  col = min(col, vec3(.7));
  o = vec4(col * d.z, d.z);
}`;
  const rain = { cv: null, gl: null, pg: null, tex: null, small: null, sx: null, ok: true, shown: false, last: 0, n: 0 };
  rain.init = cv => {
    rain.cv = cv;
    try {
      const gl = rain.gl = cv.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false });
      rain.pg = program(gl, RAIN_FS);
      rain.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, rain.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      rain.small = document.createElement('canvas'); rain.small.width = 480; rain.small.height = 270; rain.sx = rain.small.getContext('2d');
    } catch (e) { rain.ok = false; console.warn('rain', e); }
  };
  rain.hide = () => { if (rain.shown) { rain.shown = false; rain.cv.style.display = 'none'; } };
  // src = the visible wallpaper canvas; amt 0..1 (rain .75, storm 1)
  rain.frame = (now, t, src, amt) => {
    if (!rain.ok || !rain.gl) return;
    if (!rain.shown) { rain.shown = true; rain.cv.style.display = 'block'; }
    if (now - rain.last < 32) return;
    rain.last = now;
    const gl = rain.gl, U = rain.pg.U, cv = rain.cv;
    if (src && rain.n++ % 2 === 0) {   // the scene behind is refreshed every second frame (15 fps is plenty inside drops)
      rain.sx.drawImage(typeof src === 'function' ? src() : src, 0, 0, 480, 270);
      gl.bindTexture(gl.TEXTURE_2D, rain.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, rain.small);
    }
    gl.viewport(0, 0, cv.width, cv.height); gl.useProgram(rain.pg.p);
    gl.uniform2f(U('u_res'), cv.width, cv.height); gl.uniform1f(U('u_t'), t); gl.uniform1f(U('u_amt'), amt);
    gl.uniform1i(U('u_bg'), 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  // ---------- lyrics (LRC from lrclib.net) ----------
  function parseLrc(text) {
    if (!text) return null;
    const out = [];
    for (const raw of String(text).split(/\r?\n/)) {
      const tags = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
      if (!tags.length) continue;
      const s = raw.replace(/\[[^\]]*\]/g, '').trim();
      for (const m of tags) out.push({ t: +m[1] * 60 + +m[2], s });
    }
    out.sort((a, b) => a.t - b.t);
    return out.length ? out : null;
  }

  return { colors, accentOf, viz, rain, parseLrc };
})();
