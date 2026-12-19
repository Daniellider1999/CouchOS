// Couch OS · scene wallpapers (2026-11-16)
// Three original, painterly fantasy landscapes ("Blumenwiese", "Stilles Dorf", "Alte Ruinen") and a grading pass for
// the user's own pictures/videos. Everything follows the real sun position (time of day, season) and the Home
// Assistant weather. Rendering: 1920x1080 canvas, scaled to the 4K panel by CSS.
//   static layers (sky gradient, land silhouettes, buildings, overlays) are rebuilt only when the light changes
//   (sun moves ~0.5 deg, weather or scene changes); per frame only the moving parts are drawn.
// OLED: sky colours are capped (no white), the lower part fades to true black under the dock, everything drifts,
// idle dim/black of the launcher covers it. No characters, only places.
'use strict';
const Scenes = (() => {
  const W = 1920, H = 1080, HOR = .6, HY = H * HOR;
  const LAT = 51.2, LON = 10.4;   // middle of Germany; only shifts sunrise/sunset by minutes
  let cv = null, cx = null;

  // ---------- small helpers ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
  const mul = (a, k) => a.map(v => v * k);
  const rgba = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
  function noise1(seed) {
    const r = rng(seed), v = Array.from({ length: 1024 }, r);
    return x => { const i = Math.floor(x), f = x - i, a = v[(i % 1024 + 1024) % 1024], b = v[((i + 1) % 1024 + 1024) % 1024]; return a + (b - a) * f * f * (3 - 2 * f); };
  }
  const fbm = (n, x, o = 4) => { let a = 0, m = .5, f = 1; for (let k = 0; k < o; k++) { a += m * n(x * f); m *= .5; f *= 2.03; } return a / .9375; };
  const ridged = (n, x, o = 4) => { let a = 0, m = .5, f = 1; for (let k = 0; k < o; k++) { a += m * (1 - Math.abs(2 * n(x * f) - 1)); m *= .5; f *= 2.1; } return a / .9375; };
  function canvas(w = W, h = H) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  // OLED: no channel above ~205, and the brightest sky never reaches white
  function cap(c, lim = 205) { const m = Math.max(...c); return m > lim ? c.map(v => v * lim / m) : c; }

  // ---------- sun ----------
  function sunPos(d) {
    const rad = Math.PI / 180, n = (d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5;
    const decl = -23.44 * Math.cos(2 * Math.PI / 365 * (n + 10));
    const B = 2 * Math.PI * (n - 81) / 364, eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
    const st = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600 + LON / 15 + eot / 60;
    const ha = 15 * (st - 12);
    const el = Math.asin(Math.sin(LAT * rad) * Math.sin(decl * rad) + Math.cos(LAT * rad) * Math.cos(decl * rad) * Math.cos(ha * rad)) / rad;
    return { el, ha: ((ha + 540) % 360) - 180 };
  }
  // preview overrides from the menu ("Tageszeit-Vorschau")
  const TOD = { dawn: { el: -2.5, ha: -112 }, day: { el: 34, ha: -15 }, dusk: { el: 1.5, ha: 104 }, night: { el: -26, ha: 175 } };

  // sky keys by sun elevation: top, middle, horizon, light colour, ambient light on the land
  const KEYS = [
    [-20, [8, 12, 28], [14, 19, 42], [28, 34, 66], [120, 140, 190], .2],
    [-10, [9, 14, 38], [26, 30, 70], [62, 54, 96], [150, 130, 190], .2],
    [-4, [20, 30, 70], [80, 66, 116], [186, 104, 92], [250, 150, 104], .32],
    [2, [38, 58, 112], [140, 110, 136], [236, 150, 98], [255, 176, 112], .48],
    [10, [48, 90, 150], [122, 152, 190], [212, 192, 164], [255, 220, 172], .7],
    [35, [47, 95, 154], [111, 154, 200], [191, 211, 224], [255, 238, 208], .9],
  ];
  function light(env) {
    const s = env.tod && TOD[env.tod] ? TOD[env.tod] : sunPos(env.date || new Date());
    const el = s.el;
    let i = 0; while (i < KEYS.length - 2 && el >= KEYS[i + 1][0]) i++;
    const a = KEYS[i], b = KEYS[i + 1], f = clamp((el - a[0]) / (b[0] - a[0]), 0, 1);
    let top = mix(a[1], b[1], f), mid = mix(a[2], b[2], f), hor = mix(a[3], b[3], f), sun = mix(a[4], b[4], f), amb = a[5] + (b[5] - a[5]) * f;
    const wx = env.wx || 'clear';
    const cover = { clear: .05, partly: .35, clouds: .8, fog: .7, rain: .92, storm: 1, snow: .85 }[wx] ?? .1;
    const grey = c => { const l = c[0] * .3 + c[1] * .59 + c[2] * .11; return [l * .94, l * .98, l * 1.06]; };
    const g = { partly: [.18, .96], clouds: [.5, .84], fog: [.55, .9], rain: [.62, .68], storm: [.72, .5], snow: [.55, .92] }[wx];
    if (g) { [top, mid, hor] = [top, mid, hor].map(c => mul(mix(c, grey(c), g[0]), g[1])); amb *= g[1]; sun = mix(sun, grey(sun), g[0]); }
    if (wx === 'fog') { top = mix(top, hor, .35); mid = mix(mid, hor, .5); }
    [top, mid, hor] = [top, mid, hor].map(c => cap(c));
    const night = smooth(-2, -12, el), golden = smooth(-5, 1, el) * (1 - smooth(6, 14, el));
    return { el, ha: s.ha, top, mid, hor, sun, amb, wx, cover, night, golden, day: smooth(-3, 8, el) };
  }

  // ---------- land palette (atmospheric perspective: far = close to the horizon colour, near = dark) ----------
  function landCols(L) {
    const base = mix([14, 19, 38], [38, 60, 54], L.day * .9);      // moonlit blue -> muted green
    const hz = mix(L.hor, L.mid, .35), nd = 1 - .38 * L.night;   // at night the land sits clearly below the sky
    return {
      far: cap(mul(mix(mul(hz, .82), base, .2), nd)),
      far2: cap(mul(mix(mul(hz, .7), base, .42), nd)),
      mid: cap(mul(mix(mul(hz, .55), base, .66), nd)),
      near: mul(base, .78 + .2 * L.day),
      fg: mul(base, .5),
      snow: cap(mix(L.hor, [214, 218, 228], .45 + .2 * L.day), 196),
    };
  }

  // ---------- scene definitions: build() draws static land, frame() the moving parts ----------
  const nA = noise1(11), nB = noise1(23), nC = noise1(37), nD = noise1(53), nE = noise1(71);
  function ridge(ctx, f, y0, amp, col, top, opts = {}) {
    // filled silhouette from a height function. Painterly depth: the crest carries the layer colour (or `top`),
    // the base fades into valley mist (opts.haze = how much of opts.hz shows at the bottom)
    ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 4) ctx.lineTo(x, y0 - f(x) * amp);
    ctx.lineTo(W, H); ctx.closePath();
    const g = ctx.createLinearGradient(0, y0 - amp, 0, y0 + (opts.depth || 160));
    g.addColorStop(0, rgba(top || col)); g.addColorStop(.45, rgba(col));
    g.addColorStop(1, rgba(opts.hz ? mix(col, opts.hz, opts.haze || .4) : col));
    ctx.fillStyle = g; ctx.fill();
    if (opts.rim && opts.rim[1] > .01) {   // faint light along the crest, strongest towards the sun
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineWidth = 2.2;
      const rg = ctx.createLinearGradient(0, 0, W, 0), sx = clamp(opts.rim[2], 0, 1);
      rg.addColorStop(0, rgba(opts.rim[0], opts.rim[1] * (sx < .5 ? 1 : .15))); rg.addColorStop(sx, rgba(opts.rim[0], opts.rim[1])); rg.addColorStop(1, rgba(opts.rim[0], opts.rim[1] * (sx > .5 ? 1 : .15)));
      ctx.strokeStyle = rg; ctx.beginPath();
      for (let x = 0; x <= W; x += 4) x ? ctx.lineTo(x, y0 - f(x) * amp + 1) : ctx.moveTo(x, y0 - f(x) * amp + 1);
      ctx.stroke(); ctx.restore();
    }
  }
  // light along ridges: the sun by day, a cool moon edge at night (so the mountains never vanish in the dark)
  const rimOf = (L, k = 1) => {
    const sunA = k * (.1 * L.day + .32 * L.golden) * (1 - L.cover * .8), moonA = k * .1 * L.night * (1 - L.cover * .7);
    return sunA >= moonA ? [cap(L.sun, 210), sunA, .5 + L.ha / 210] : [[150, 166, 214], moonA, .5 + (((L.ha + 360) % 360) - 180) / 230];
  };
  function snowcaps(ctx, f, y0, amp, col, line) {
    ctx.save(); ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 6) ctx.lineTo(x, y0 - f(x) * amp);
    ctx.lineTo(W, H); ctx.closePath(); ctx.clip();
    const g = ctx.createLinearGradient(0, y0 - amp, 0, y0 - amp * line);
    g.addColorStop(0, rgba(col, .85)); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
  }
  // big, calm shapes: few octaves, softened peaks (the high octaves only add a little texture)
  const mountains = x => Math.pow(.82 * ridged(nA, x / 470 + 3.1, 3) + .18 * fbm(nB, x / 70, 2), 2.1);
  const mountains2 = x => .5 * Math.pow(ridged(nB, x / 340 + 8.7, 3), 1.4) + .22 * fbm(nC, x / 150, 3);

  // shared far range used by all scenes
  function farRange(ctx, C, L, shift = 0) {
    const f = x => mountains(x + shift);
    ridge(ctx, f, HY - 30, 360, C.far, mix(C.far, L.hor, .18), { depth: 300, hz: L.hor, haze: .55, rim: rimOf(L, .8) });
    snowcaps(ctx, f, HY - 30, 360, C.snow, .62);
    ridge(ctx, x => mountains2(x + shift), HY + 10, 200, C.far2, mix(C.far2, L.hor, .1), { depth: 230, hz: L.hor, haze: .45, rim: rimOf(L, .6) });
  }

  // ----- Blumenwiese: hills, a lone tree, a field of small flowers -----
  const meadow = {
    name: 'meadow',
    build(ctx, L, C, st) {
      farRange(ctx, C, L, 0);
      const hill = x => .45 + .3 * Math.sin(x / 620 + 1.3) + .25 * fbm(nD, x / 340);
      ridge(ctx, hill, HY + 52, 80, C.mid, mix(C.mid, L.hor, .12), { hz: L.hor, haze: .3, rim: rimOf(L, .5) });
      const near = x => .4 + .38 * Math.sin(x / 760 - .5) + .22 * fbm(nE, x / 260);
      ridge(ctx, near, HY + 112, 92, C.near, mix(C.near, C.mid, .45), { depth: 120, rim: rimOf(L, .35) });
      // lone tree on the near hill (right third): tapered trunk, two branches, a canopy of many leaf clusters
      const tx = W * .745, ty = HY + 112 - near(W * .745) * 92 + 6, bark = mul(C.near, .62);
      ctx.fillStyle = rgba(bark); ctx.strokeStyle = rgba(bark); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(tx - 10, ty); ctx.bezierCurveTo(tx - 6, ty - 60, tx - 12, ty - 100, tx - 4, ty - 150); ctx.lineTo(tx + 5, ty - 150); ctx.bezierCurveTo(tx + 1, ty - 100, tx + 6, ty - 60, tx + 12, ty); ctx.fill();
      [[-1, 70, 110], [1, 60, 95], [-1, 40, 140], [1, 30, 150]].forEach(([s, l, y], i) => {
        ctx.lineWidth = 6 - i; ctx.beginPath(); ctx.moveTo(tx, ty - y); ctx.quadraticCurveTo(tx + s * l * .5, ty - y - 20, tx + s * l, ty - y - 50 - i * 6); ctx.stroke(); });
      const r = rng(5), lightSide = L.ha < 0 ? -1 : 1, shades = [mul(C.near, .55), mul(C.near, .72), cap(mix(mul(C.near, .95), L.sun, .12 * (L.day + L.golden)))];
      const blobs = [];
      for (let k = 0; k < 170; k++) {
        const a = r() * 2 * Math.PI, rr = Math.sqrt(r());
        const bx = tx + Math.cos(a) * rr * 128, by = ty - 200 + Math.sin(a) * rr * 66 - (1 - rr) * 18;
        blobs.push([bx, by, 9 + r() * 17, ((bx - tx) * lightSide / 128) * .28 + ((ty - 200 - by) / 66) * .42 + r() * .55]);
      }
      // one silhouette first (all clusters in the shadow tone, as a single path), then soft light on the upper,
      // sun-facing clusters only - reads as one canopy instead of stacked discs
      ctx.fillStyle = rgba(shades[0]); ctx.beginPath();
      for (const [bx, by, br] of blobs) { ctx.moveTo(bx + br * 1.25, by); ctx.ellipse(bx, by, br * 1.25, br, 0, 0, 6.3); }
      ctx.fill();
      blobs.sort((p, q) => p[3] - q[3]);
      for (const [bx, by, br, lit] of blobs) {
        if (lit < .3) continue;
        ctx.fillStyle = rgba(shades[lit > .66 ? 2 : 1], lit > .66 ? .55 : .4);
        ctx.beginPath(); ctx.ellipse(bx, by - br * .15, br * 1.05, br * .8, 0, 0, 6.3); ctx.fill();
      }
      st.treeTop = [tx, ty - 200];
      // foreground meadow: a soft dark rise; flowers and grass are drawn per frame on top of it
      ridge(ctx, x => .5 + .5 * fbm(nC, x / 420 + 9), HY + 150, 34, C.fg, mix(C.fg, C.near, .6), { depth: 160 });
      if (!st.flowers) {
        const q = rng(99); st.flowers = [];
        const cols = [[92, 132, 214], [146, 128, 212], [190, 196, 214], [224, 198, 132]];
        for (let k = 0; k < 900; k++) {
          const depth = Math.pow(q(), .7), y = HY + 112 + depth * 175;
          st.flowers.push({ x: q() * W, y, s: 1.6 + depth * 4.2 + q() * 1.4, h: 6 + depth * 26 + q() * 8, c: q() < .55 ? 0 : q() < .5 ? 1 : q() < .7 ? 2 : 3, p: q() * 6.3, d: depth });
        }
        st.flowers.sort((a, b) => a.y - b.y);
        st.cols = cols;
      }
    },
    frame(ctx, t, L, C, st, A) {
      const wind = { storm: 2.4, rain: 1.6, snow: .7 }[L.wx] || 1;
      const lit = .3 + .7 * L.amb, glowN = L.night;
      // grass
      ctx.strokeStyle = rgba(mul(C.near, 1.15), .9); ctx.lineWidth = 1.6; ctx.beginPath();
      for (let k = 0; k < st.flowers.length; k += 1) {
        const f = st.flowers[k], sw = Math.sin(t * .9 * wind + f.x * .004 + f.p) * f.h * .22 * wind;
        ctx.moveTo(f.x + 5, f.y); ctx.quadraticCurveTo(f.x + 5, f.y - f.h * .5, f.x + 5 + sw * 1.2, f.y - f.h * 1.15);
      }
      ctx.stroke();
      // stems + heads, grouped by colour
      ctx.strokeStyle = rgba(mul(C.near, .9)); ctx.lineWidth = 1.2; ctx.beginPath();
      for (const f of st.flowers) { const sw = Math.sin(t * .9 * wind + f.x * .004 + f.p) * f.h * .22 * wind; ctx.moveTo(f.x, f.y); ctx.quadraticCurveTo(f.x, f.y - f.h * .5, f.x + sw, f.y - f.h); }
      ctx.stroke();
      for (let c = 0; c < st.cols.length; c++) {
        const col = cap(mul(st.cols[c], lit), 190);
        ctx.fillStyle = rgba(col, .92 - glowN * .35); ctx.beginPath();
        for (const f of st.flowers) {
          if (f.c !== c) continue;
          const sw = Math.sin(t * .9 * wind + f.x * .004 + f.p) * f.h * .22 * wind;
          ctx.moveTo(f.x + sw + f.s, f.y - f.h); ctx.arc(f.x + sw, f.y - f.h, f.s, 0, 6.3);
        }
        ctx.fill();
      }
      // petals by day, fireflies at night (no flying things in rain or snow)
      if (L.wx === 'rain' || L.wx === 'storm' || L.wx === 'snow') return;
      if (L.night < .6) drift(ctx, t, st, 'petals', 34, (p, x, y) => {
        ctx.save(); ctx.translate(x, y); ctx.rotate(t * .6 + p.p * 6); ctx.scale(1, .5 + .5 * Math.sin(t * 1.3 + p.p * 9));
        ctx.fillStyle = rgba(cap(mix([230, 196, 214], L.sun, .25), 200), .55 * (1 - L.night)); ctx.beginPath(); ctx.ellipse(0, 0, 5 + p.s * 4, 3, 0, 0, 6.3); ctx.fill(); ctx.restore();
      }, { x0: -.1, y0: .25, y1: .85, vx: 22, vy: -3, wob: 40 });
      if (L.night > .2) fireflies(ctx, t, st, L.night, HY + 40, HY + 300, 46);
    },
  };

  // ----- Stilles Dorf: a small town on a hill above a lake; windows light up at dusk -----
  const town = {
    name: 'town',
    build(ctx, L, C, st) {
      farRange(ctx, C, L, 900);
      const waterY = HY + 96;
      // low hills on the far shore
      ridge(ctx, x => .35 + .4 * fbm(nC, x / 300 + 2), waterY - 4, 60, C.mid, mix(C.mid, L.hor, .15), { depth: 30, hz: L.hor, haze: .35, rim: rimOf(L, .4) });
      // the town's hill (a promontory on the right) and the town on its crest
      const hill = x => { const c = (x - W * .7) / (W * .19); return Math.max(0, 1 - c * c) ** .8 * .95 + .08 * fbm(nD, x / 160 + 4); };
      const hillY = x => waterY - 2 - hill(x) * 142;
      if (!st.houses) {
        const r = rng(7); st.houses = []; st.windows = [];
        for (let x = W * .545; x < W * .86;) {
          const mid = 1 - Math.abs(x - W * .7) / (W * .16);
          const tower = r() < .12 + .1 * mid, church = !st.church && x > W * .66;
          const w = church ? 54 : 18 + r() * 26, hgt = church ? 120 : tower ? 80 + r() * 70 : 20 + r() * 30 + mid * 18;
          st.houses.push({ x, w, h: hgt, tower: tower || church, church, roof: church ? 130 : tower ? 34 + r() * 30 : 10 + r() * 14, chim: !tower && r() < .45 ? 4 + r() * (w - 12) : -1 });
          if (church) st.church = true;
          const nw = church ? 4 : tower ? 2 : 1 + (r() * 2.2 | 0);
          for (let k = 0; k < nw; k++) st.windows.push({ hx: st.houses.length - 1, dx: 4 + r() * (w - 10), yo: 8 + r() * (hgt - 16), p: r() * 6.3, on: r() < .8, warm: r() });
          x += w * (.55 + r() * .45);
        }
      }
      const house = mul(C.near, .88);
      ctx.fillStyle = rgba(house);
      for (const b of st.houses) {
        const by = hillY(b.x + b.w / 2) + 14; b.by = by;      // base hidden behind the hill drawn next
        ctx.fillRect(b.x, by - b.h, b.w, b.h);
        ctx.beginPath(); ctx.moveTo(b.x - 3, by - b.h); ctx.lineTo(b.x + b.w / 2, by - b.h - b.roof); ctx.lineTo(b.x + b.w + 3, by - b.h); ctx.fill();
        if (b.chim >= 0) ctx.fillRect(b.x + b.chim, by - b.h - b.roof * .7, 5, b.roof * .6);
      }
      ridge(ctx, x => (waterY - hillY(x)) / 142 - .09, waterY, 142, C.near, mix(C.near, C.mid, .3), { depth: 20, rim: rimOf(L, .3) });
      for (const w of st.windows) { const b = st.houses[w.hx]; w.x = b.x + w.dx; w.y = b.by - b.h + w.yo; if (w.y > hillY(w.x) - 4) w.on = false; }
      // lake: the horizon glow reflected near the shore, darker towards the viewer; then the land reflected, fading out
      const lg = ctx.createLinearGradient(0, waterY, 0, H * .84);
      lg.addColorStop(0, rgba(cap(mul(mix(L.hor, L.mid, .25), .78)))); lg.addColorStop(.35, rgba(mul(L.mid, .42))); lg.addColorStop(1, 'rgb(0,0,0)');
      ctx.fillStyle = lg; ctx.fillRect(0, waterY, W, H - waterY);
      const refl = canvas(W, 320), rc = refl.getContext('2d');
      rc.translate(0, 320); rc.scale(1, -1); rc.drawImage(ctx.canvas, 0, waterY - 320, W, 320, 0, 0, W, 320);
      rc.setTransform(1, 0, 0, 1, 0, 0); rc.globalCompositeOperation = 'destination-in';
      const fade = rc.createLinearGradient(0, 0, 0, 320); fade.addColorStop(0, 'rgba(0,0,0,.42)'); fade.addColorStop(1, 'rgba(0,0,0,0)'); rc.fillStyle = fade; rc.fillRect(0, 0, W, 320);
      ctx.drawImage(refl, 0, waterY);
      ctx.fillStyle = rgba(cap(mix(L.hor, L.sun, .3)), .18 + .12 * L.golden); ctx.fillRect(0, waterY, W, 2);   // lit shoreline
      // near shore with reeds on the left
      const shore = x => Math.max(0, .95 - x / (W * .4)) ** 1.3 + .08 * fbm(nE, x / 80);
      ridge(ctx, shore, HY + 160, 110, C.fg, C.near, { depth: 90 });
      ctx.strokeStyle = rgba(C.fg); ctx.lineWidth = 2; ctx.beginPath();
      const q = rng(17);
      for (let k = 0; k < 120; k++) { const x = q() * W * .36, y = HY + 160 - shore(x) * 110 + 4, h = 20 + q() * 44; ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 3, y - h * .6, x + (q() - .3) * 14, y - h); }
      ctx.stroke();
      st.waterY = waterY;
    },
    frame(ctx, t, L, C, st) {
      const wy = st.waterY;
      // ripples
      ctx.strokeStyle = rgba(cap(mix(L.hor, [255, 255, 255], .1)), .1 + .06 * L.day); ctx.lineWidth = 1.4; ctx.beginPath();
      for (let k = 0; k < 70; k++) {
        const y = wy + 8 + ((k * 37) % 230), x = ((k * 211 + t * (6 + (k % 5))) % (W + 200)) - 100, len = 30 + (k % 7) * 14;
        ctx.moveTo(x, y); ctx.lineTo(x + len, y);
      }
      ctx.stroke();
      // windows: warm, slightly flickering, from dusk on; their reflections as soft streaks
      const on = smooth(-1, -7, L.el) * (L.wx === 'storm' ? .8 : 1);
      if (on > .01) {
        for (const w of st.windows) {
          if (!w.on || w.y < 0) continue;
          const fl = .75 + .25 * Math.sin(t * (1.3 + w.p) + w.p * 7);
          const col = cap(mix([255, 176, 92], [255, 206, 140], w.warm), 220);
          ctx.fillStyle = rgba(col, on * fl); ctx.fillRect(w.x, w.y, 4, 6);
          ctx.fillStyle = rgba(col, on * fl * .14); ctx.fillRect(w.x - 1, 2 * wy - w.y - 2, 6, 34 + w.warm * 30);
        }
        glowAt(ctx, W * .7, wy - 90, 420, [255, 170, 90], .08 * on);
      }
      // a few birds crossing by day
      if (L.day > .5 && L.wx !== 'rain' && L.wx !== 'storm') {
        ctx.strokeStyle = rgba(mul(C.near, .9), .8); ctx.lineWidth = 2; ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const x = ((t * (14 + k * 3) + k * 520) % (W + 400)) - 200, y = HY - 300 + k * 26 + Math.sin(t * .4 + k) * 12, s = 7 + k, fl = Math.sin(t * 5 + k * 2) * 4;
          ctx.moveTo(x - s, y - fl); ctx.quadraticCurveTo(x - s / 2, y - 3, x, y); ctx.quadraticCurveTo(x + s / 2, y - 3, x + s, y - fl);
        }
        ctx.stroke();
      }
    },
  };

  // ----- Alte Ruinen: arches and pillars on a wide plain; aurora and drifting motes at night -----
  const ruins = {
    name: 'ruins',
    build(ctx, L, C, st) {
      farRange(ctx, C, L, 2200);
      const plain = x => .4 + .3 * fbm(nD, x / 500 + 2) + .15 * Math.sin(x / 800);
      ridge(ctx, plain, HY + 60, 60, C.mid, mix(C.mid, L.hor, .1));
      const ground = HY + 168;
      ridge(ctx, x => .5 + .35 * fbm(nE, x / 260 + 6), ground, 40, C.near, mix(C.near, C.mid, .3), { depth: 120 });
      const stone = cap(mix(mix(C.near, L.hor, .22), [70, 74, 92], .25 * L.night));
      ctx.fillStyle = rgba(stone);
      const r = rng(31);
      const pillar = (x, w, h, broken) => {
        ctx.beginPath(); ctx.moveTo(x, ground); ctx.lineTo(x, ground - h);
        if (broken) { const steps = 4; for (let k = 1; k <= steps; k++) ctx.lineTo(x + w * k / steps, ground - h + (r() - .3) * 34); }
        else { ctx.lineTo(x - 6, ground - h); ctx.lineTo(x - 6, ground - h - 14); ctx.lineTo(x + w + 6, ground - h - 14); ctx.lineTo(x + w + 6, ground - h); ctx.lineTo(x + w, ground - h); }
        ctx.lineTo(x + w, ground); ctx.closePath(); ctx.fill();
      };
      // the great arch (right third), broken on its right shoulder
      const ax = W * .63, aw = W * .13, ph = 300;
      pillar(ax, 44, ph, false); pillar(ax + aw, 44, ph * .72, true);
      // the arch: tapered (thinner towards the break) and broken off raggedly, not a bent pipe
      const acx = ax + 22 + aw / 2, ar = aw / 2, a0 = Math.PI, a1 = Math.PI * 1.58;
      ctx.beginPath();
      for (let k = 0; k <= 24; k++) { const a = a0 + (a1 - a0) * k / 24, rr = ar + 15 - 7 * k / 24; ctx.lineTo(acx + Math.cos(a) * rr, ground - ph + Math.sin(a) * rr); }
      const ea = a1, ro = ar + 8, ri = ar - 8;
      ctx.lineTo(acx + Math.cos(ea + .03) * (ro - 4), ground - ph + Math.sin(ea + .03) * (ro - 4));
      ctx.lineTo(acx + Math.cos(ea - .02) * (ar + 1), ground - ph + Math.sin(ea - .02) * (ar + 1));
      ctx.lineTo(acx + Math.cos(ea + .05) * ri, ground - ph + Math.sin(ea + .05) * ri);
      for (let k = 24; k >= 0; k--) { const a = a0 + (a1 - a0) * k / 24, rr = ar - 15 + 7 * k / 24; ctx.lineTo(acx + Math.cos(a) * rr, ground - ph + Math.sin(a) * rr); }
      ctx.closePath(); ctx.fill();
      [[.535, 30, 150, true], [.56, 26, 90, true], [.835, 36, 240, true], [.88, 30, 120, false], [.915, 28, 70, true]].forEach(p => pillar(W * p[0], p[1], p[2], p[3]));
      // fallen blocks: low, angular stones, half sunk into the grass
      for (let k = 0; k < 7; k++) {
        const x = W * (.55 + r() * .4), w = 26 + r() * 40, h = 12 + r() * 20, sk = (r() - .5) * 12;
        ctx.beginPath(); ctx.moveTo(x, ground + 6); ctx.lineTo(x + sk, ground + 6 - h); ctx.lineTo(x + w + sk * .5, ground + 6 - h * (.7 + r() * .3)); ctx.lineTo(x + w, ground + 6); ctx.fill();
      }
      st.arch = [ax + 22 + aw / 2, ground - ph * .55];
      // grass in front of the bases, so the stones stand in the plain instead of on it
      ridge(ctx, x => .5 + .5 * fbm(nB, x / 120 + 3), ground + 14, 16, C.near, mix(C.near, C.mid, .2), { depth: 60 });
      ctx.strokeStyle = rgba(C.near); ctx.lineWidth = 1.6; ctx.beginPath();
      for (let k = 0; k < 260; k++) { const x = W * (.48 + r() * .5), y = ground + 6 + r() * 10, h = 8 + r() * 18; ctx.moveTo(x, y); ctx.lineTo(x + (r() - .5) * 8, y - h); }
      ctx.stroke();
      ridge(ctx, x => .5 + .5 * fbm(nB, x / 300 + 3), HY + 235, 36, C.fg, C.near, { depth: 120 });
      if (!st.aurora) {
        st.aurora = canvas(W, 420); const a = st.aurora.getContext('2d');
        const g = a.createLinearGradient(0, 0, 0, 420);
        g.addColorStop(0, 'rgba(120,80,200,0)'); g.addColorStop(.35, 'rgba(110,90,200,.35)'); g.addColorStop(.62, 'rgba(60,200,160,.75)'); g.addColorStop(.85, 'rgba(40,170,140,.25)'); g.addColorStop(1, 'rgba(40,170,140,0)');
        a.fillStyle = g; a.fillRect(0, 0, W, 420);
      }
    },
    frame(ctx, t, L, C, st) {
      // motes rising around the arch (always faint, brighter at night)
      const a = .18 + .5 * L.night;
      for (let k = 0; k < 30; k++) {
        const p = (k * .6180339) % 1, sp = 6 + (k % 7) * 2.5, life = ((t * sp / 300 + p) % 1);
        const x = st.arch[0] + Math.sin(k * 12.9) * (120 + (k % 9) * 40) + Math.sin(t * .35 + k) * 18;
        const y = st.arch[1] + 190 - life * 420;
        const al = a * Math.sin(life * Math.PI) ** 2 * (L.wx === 'rain' || L.wx === 'storm' ? .3 : 1);
        sprite(ctx, k % 4 ? 'cyan' : 'gold', x, y, 5 + (k % 4) * 2.5, al);
      }
    },
    sky(ctx, t, L, st) {
      // aurora curtains: clear nights only, very slow
      const k = L.night * (1 - smooth(.3, .8, L.cover));
      if (k < .02 || !st.aurora) return;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      // 160 slices of 12 px, edge to edge (no overlap = no seams); offset and brightness change smoothly along x
      const n = 160, sw = W / n;
      for (let i = 0; i < n; i++) {
        const x = i * sw, off = Math.sin(t * .05 + i * .06) * 46 + Math.sin(i * .023 - t * .03) * 80;
        const al = k * .42 * (.5 + .5 * Math.sin(t * .09 + i * .05) * Math.sin(i * .021 + 1)) * smooth(0, 30, i) * smooth(n, n - 30, i);
        if (al <= .01) continue;
        ctx.globalAlpha = al; ctx.drawImage(st.aurora, x, 0, sw, 420, x, 30 + off, sw, 420);
      }
      ctx.restore();
    },
  };

  const SCENES = { meadow, town, ruins };

  // ---------- shared moving parts ----------
  const sprites = {};
  function makeSprites() {
    const mk = (name, col) => { const c = canvas(64, 64), g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, `rgba(${col},1)`); r.addColorStop(.25, `rgba(${col},.55)`); r.addColorStop(1, `rgba(${col},0)`); g.fillStyle = r; g.fillRect(0, 0, 64, 64); sprites[name] = c; };
    mk('warm', '255,196,110'); mk('cyan', '120,220,230'); mk('gold', '240,206,140'); mk('cool', '170,190,230');
  }
  function sprite(ctx, name, x, y, r, a) { if (a <= .005) return; ctx.globalAlpha = Math.min(1, a); ctx.drawImage(sprites[name], x - r, y - r, r * 2, r * 2); ctx.globalAlpha = 1; }
  function glowAt(ctx, x, y, r, col, a) { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0)); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); }
  function drift(ctx, t, st, key, n, draw, o) {
    if (!st[key]) { const q = rng(key.length * 97); st[key] = Array.from({ length: n }, () => ({ x: q(), y: q(), s: q(), p: q() })); }
    for (const p of st[key]) {
      const x = ((p.x + t * o.vx * (.6 + p.s) / W) % 1.2 + o.x0) * W + Math.sin(t * .4 + p.p * 9) * o.wob;
      const y = (o.y0 + p.y * (o.y1 - o.y0)) * H + Math.sin(t * .3 + p.p * 5) * 30 + t * o.vy % 40;
      draw(p, x, y);
    }
  }
  function fireflies(ctx, t, st, k, y0, y1, n) {
    if (!st.ff) { const q = rng(4242); st.ff = Array.from({ length: n }, () => ({ x: q() * W, y: y0 + q() * (y1 - y0), p: q() * 6.3, s: q() })); }
    for (const f of st.ff) {
      const x = f.x + Math.sin(t * .23 + f.p) * 60 + Math.sin(t * .9 + f.p * 3) * 12, y = f.y + Math.sin(t * .31 + f.p * 2) * 26;
      const blink = Math.max(0, Math.sin(t * (.8 + f.s) + f.p * 5)) ** 3;
      sprite(ctx, 'warm', x, y, 7 + f.s * 7, k * blink * .9);
    }
  }

  // stars, sun, moon, clouds, fog, precipitation
  const stars = (() => { const q = rng(777); return Array.from({ length: 300 }, () => ({ x: q() * W, y: Math.pow(q(), 1.4) * HY * .95, s: .6 + q() * 1.6, p: q() * 6.3, b: q() })); })();
  let moonSprite = null;
  function makeMoon() {
    moonSprite = canvas(120, 120); const g = moonSprite.getContext('2d');
    g.fillStyle = 'rgb(196,200,214)'; g.beginPath(); g.arc(60, 60, 34, 0, 6.3); g.fill();
    g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(78, 50, 30, 0, 6.3); g.fill();
  }
  function skyLights(ctx, t, L) {
    const clear = 1 - smooth(.25, .85, L.cover);
    // stars
    if (L.night > .02 && clear > .02) {
      ctx.fillStyle = 'rgb(186,194,214)';
      for (const s of stars) {
        const a = L.night * clear * (.35 + .45 * s.b) * (.6 + .4 * Math.sin(t * (.5 + s.b) + s.p));
        if (a < .03) continue; ctx.globalAlpha = a; ctx.fillRect(s.x, s.y + Math.sin(t * .01) * 2, s.s, s.s);
      }
      ctx.globalAlpha = 1;
    }
    // sun: follows the hour angle, but kept in the right half of the sky (x 55-90 %), away from the title;
    // a soft radial core with a wide bloom, no hard disc
    const sx = W * (.55 + .35 * clamp((L.ha + 110) / 220, 0, 1)), sy = Math.max(HY * .22, HY - L.el / 60 * HY * 1.1);
    if (L.el > -6) {
      const a = (1 - L.cover * .75) * smooth(-6, 0, L.el);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      glowAt(ctx, sx, sy, 560, cap(L.sun, 190), .16 * a + .1 * L.golden);
      glowAt(ctx, sx, sy, 90, cap(mix(L.sun, [242, 230, 200], .5), 205), .5 * a * (1 - L.cover * .6));
      ctx.restore();
    }
    // moon on the opposite side of the sky
    if (L.night > .05) {
      const mha = ((L.ha + 360) % 360) - 180, mx = W * (.58 + .3 * clamp((mha + 120) / 240, 0, 1)), my = HY * (.2 + .22 * Math.abs(mha) / 180);
      const a = L.night * (1 - L.cover * .8);
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(ctx, mx, my, 260, [120, 136, 180], .12 * a); ctx.restore();
      ctx.globalAlpha = a; ctx.drawImage(moonSprite, mx - 60, my - 60); ctx.globalAlpha = 1;
    }
  }
  function cloudSprites(L) {
    const r = rng(2024), out = [];
    // clouds are always a little lighter than the sky behind them (at night: moonlit), never dark cut-outs
    const shadow = cap(mix(L.mid, L.hor, .3 + .2 * L.night)), lit = cap(mix(mix(L.hor, L.sun, .35 + .3 * L.golden), L.mid, .15));
    for (let k = 0; k < 7; k++) {
      // every puff stays inside the sprite (no clipped, rectangular edges); flat-ish bottoms, domed tops
      const c = canvas(900, 360), g = c.getContext('2d');
      for (let i = 0; i < 30; i++) {
        const u = r(), x = 230 + u * 440, rad = 36 + r() * 64 * (1 - Math.abs(u - .5)), y = 230 - rad * .55 - r() * 30 - Math.sin(u * Math.PI) * 50;
        const col = mix(shadow, lit, clamp((230 - y) / 140, 0, 1));
        const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, rgba(col, .5)); gr.addColorStop(1, rgba(col, 0));
        g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
      out.push(c);
    }
    return out;
  }
  function clouds(ctx, t, L, spr) {
    const n = Math.round(2 + L.cover * 11), a = (.22 + .68 * L.cover) * (1 - .45 * L.night * (1 - L.cover));
    for (let k = 0; k < n; k++) {
      const sp = 3 + (k % 4) * 2.2, sc = .9 + (k % 3) * .4, w = 900 * sc, h = 360 * sc;
      const x = ((k * 397 + t * sp) % (W + w)) - w, y = HY * (.02 + ((k * .37) % .5)) - h * .45;
      ctx.globalAlpha = a * (k % 2 ? .85 : 1); ctx.drawImage(spr[k % spr.length], x, y, w, h);
    }
    ctx.globalAlpha = 1;
  }
  let fogBand = null;
  function fog(ctx, t, L) {
    let a = { fog: .7, rain: .22, storm: .25, snow: .2, clouds: .1 }[L.wx] || 0;
    a += .3 * smooth(-7, -1, L.el) * (1 - smooth(4, 10, L.el)) * (L.wx === 'clear' || L.wx === 'partly' ? 1 : 0);   // morning/evening mist
    if (a < .02) return;
    if (!fogBand || fogBand.key !== L.key) {
      // flattened soft puffs, all well inside the band (no clipped, straight edges); the band tiles seamlessly
      fogBand = canvas(W * 1.5, 640); fogBand.key = L.key; const g = fogBand.getContext('2d'), c = cap(mix(L.hor, L.mid, .4), 170);
      g.save(); g.scale(1, .42);
      for (let i = 0; i < 22; i++) { const x = (i / 22) * W * 1.5, y = 760 + Math.sin(i * 2.3) * 90, r = 300 + (i % 4) * 70;
        const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rgba(c, .42)); gr.addColorStop(1, rgba(c, 0)); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
      g.restore();
    }
    for (let k = 0; k < 3; k++) {
      const x = -((t * (5 + k * 3) + k * 600) % (W * .5)), y = HY - 420 + k * 90;
      ctx.globalAlpha = a * (.7 - k * .12); ctx.drawImage(fogBand, x, y);
    }
    ctx.globalAlpha = 1;
  }
  const drops = (() => { const q = rng(55); return Array.from({ length: 360 }, () => ({ x: q(), y: q(), s: q() })); })();
  function precip(ctx, t, L) {
    if (L.wx === 'rain' || L.wx === 'storm') {
      const n = L.wx === 'storm' ? 340 : 220, slant = L.wx === 'storm' ? 9 : 4;
      ctx.strokeStyle = rgba(cap(mix(L.hor, [180, 196, 220], .5), 170), .26); ctx.lineWidth = 1.3; ctx.beginPath();
      for (let k = 0; k < n; k++) { const d = drops[k], sp = .7 + d.s, y = ((d.y + t * sp * .8) % 1) * H * .9, x = ((d.x + y / H * .05) % 1) * W, len = 22 + 18 * d.s; ctx.moveTo(x, y); ctx.lineTo(x - slant, y + len); }
      ctx.stroke();
    } else if (L.wx === 'snow') {
      ctx.fillStyle = rgba([196, 204, 222], .55); ctx.beginPath();
      for (let k = 0; k < 260; k++) { const d = drops[k], y = ((d.y + t * .035 * (.5 + d.s)) % 1) * H * .9, x = ((d.x + .015 * Math.sin(t * .5 + d.s * 20) + 1) % 1) * W, r = .9 + d.s * 2.4; ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 6.3); }
      ctx.fill();
    }
    if (L.wx === 'storm') {   // one soft, short flash every ~12 s (well below any flicker threshold)
      const ph = t % 12.7;
      if (ph < .45) { ctx.fillStyle = rgba([150, 160, 205], .12 * Math.sin(ph / .45 * Math.PI)); ctx.fillRect(0, 0, W, HY + 60); }
    }
  }

  // ---------- overlays: keep the UI readable and the dock area black ----------
  let overlay = null;
  function makeOverlay() {
    overlay = canvas(); const g = overlay.getContext('2d');
    // the dock sits from ~83 % down: fully black by 86 %, the meadow/lake stays visible above that
    const b = g.createLinearGradient(0, H * .7, 0, H * .86); b.addColorStop(0, 'rgba(0,0,0,0)'); b.addColorStop(.6, 'rgba(0,0,0,.62)'); b.addColorStop(1, 'rgba(0,0,0,1)');
    g.fillStyle = b; g.fillRect(0, H * .7, W, H * .16); g.fillStyle = '#000'; g.fillRect(0, H * .86, W, H * .14);
    // legibility: a scrim over the text side (title, subtitle, hints) and over the status/clock band
    // fades out horizontally AND vertically (an offscreen mask), so it has no visible edge anywhere
    const sc = canvas(), s = sc.getContext('2d');
    const l = s.createLinearGradient(0, 0, W * .62, 0); l.addColorStop(0, 'rgba(8,10,16,.58)'); l.addColorStop(.55, 'rgba(8,10,16,.28)'); l.addColorStop(1, 'rgba(8,10,16,0)');
    s.fillStyle = l; s.fillRect(0, 0, W * .62, H);
    s.globalCompositeOperation = 'destination-in';
    const vm = s.createLinearGradient(0, 0, 0, H); vm.addColorStop(.06, 'rgba(0,0,0,0)'); vm.addColorStop(.2, 'rgba(0,0,0,1)'); vm.addColorStop(.66, 'rgba(0,0,0,1)'); vm.addColorStop(.8, 'rgba(0,0,0,0)');
    s.fillStyle = vm; s.fillRect(0, 0, W, H);
    g.drawImage(sc, 0, 0);
    const tp = g.createLinearGradient(0, 0, 0, H * .16); tp.addColorStop(0, 'rgba(8,10,16,.5)'); tp.addColorStop(1, 'rgba(8,10,16,0)');
    g.fillStyle = tp; g.fillRect(0, 0, W, H * .16);
    const v = g.createRadialGradient(W / 2, H * .45, H * .35, W / 2, H * .45, W * .62); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.34)');
    g.fillStyle = v; g.fillRect(0, 0, W, H);
  }

  // ---------- own pictures / video loops: same light and weather, then the overlays ----------
  function fileFrame(ctx, t, L, el) {
    const iw = el.videoWidth || el.naturalWidth || el.width, ih = el.videoHeight || el.naturalHeight || el.height;
    if (!iw || !ih) return false;
    const isVid = !!el.videoWidth, s = Math.max(W / iw, H / ih) * (isVid ? 1.02 : 1.1), dw = iw * s, dh = ih * s;
    const px = isVid ? 0 : Math.sin(t / 37) * (dw - W) / 2 * .9, py = isVid ? 0 : Math.cos(t / 53) * (dh - H) / 2 * .9;   // pictures pan slowly (OLED), videos move by themselves
    ctx.drawImage(el, (W - dw) / 2 + px, (H - dh) / 2 + py, dw, dh);
    // time of day: cool and dark at night, warm at golden hour; weather: greyer and darker
    const dark = .18 + .42 * L.night + ({ rain: .15, storm: .25, clouds: .06, fog: .05, snow: .04 }[L.wx] || 0);
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    const tint = L.night > .1 ? mix([255, 255, 255], [118, 134, 196], L.night * .8) : mix([255, 255, 255], [255, 196, 150], L.golden * .45);
    ctx.fillStyle = rgba(tint); ctx.fillRect(0, 0, W, H);
    if (['clouds', 'rain', 'storm', 'fog', 'snow'].includes(L.wx)) { ctx.globalCompositeOperation = 'saturation'; ctx.fillStyle = rgba([128, 128, 128], { clouds: .35, fog: .45, snow: .4, rain: .55, storm: .6 }[L.wx]); ctx.fillRect(0, 0, W, H); }
    ctx.restore();
    ctx.fillStyle = `rgba(0,0,0,${dark})`; ctx.fillRect(0, 0, W, H);
    return true;
  }

  // ---------- frame ----------
  // static layers are cached per scene (and one entry for own files), so switching between tiles with different
  // scenes (wallpaper per tile, 2026-11-16) does not rebuild them every time; warm() builds one ahead of time
  let state = {};
  const cache = {};   // 'meadow' | 'town' | 'ruins' | 'file' -> { skyC, landC, cloudSpr, key }
  function rebuild(e, scene, L) {
    if (!overlay) { makeSprites(); makeMoon(); makeOverlay(); }
    if (!e.skyC) { e.skyC = canvas(); if (scene) e.landC = canvas(); }
    const s = e.skyC.getContext('2d'), g = s.createLinearGradient(0, 0, 0, HY + 40);
    g.addColorStop(0, rgba(L.top)); g.addColorStop(.55, rgba(L.mid)); g.addColorStop(1, rgba(L.hor));
    s.fillStyle = g; s.fillRect(0, 0, W, H);
    if (scene) {
      const l = e.landC.getContext('2d'); l.clearRect(0, 0, W, H);
      state[scene.name] = state[scene.name] || {}; scene.build(l, L, landCols(L), state[scene.name]);
      e.cloudSpr = cloudSprites(L);
    }
  }
  function prep(env) {
    const L = light(env), scene = SCENES[env.scene] || null, name = scene ? env.scene : 'file';
    L.key = [name, Math.round(L.el * 2), L.wx].join('|');
    const e = cache[name] || (cache[name] = { key: '' });
    if (L.key !== e.key) { rebuild(e, scene, L); e.key = L.key; }
    return { L, scene, e };
  }
  function render(t, env) {
    if (!cv) return;
    const { L, scene, e } = prep(env), skyC = e.skyC, landC = e.landC, cloudSpr = e.cloudSpr;
    const C = landCols(L), st = scene ? state[scene.name] : {};
    cx.globalCompositeOperation = 'source-over'; cx.globalAlpha = 1;
    if (!scene) {
      cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H);
      if (!(env.file && fileFrame(cx, t, L, env.file))) { cx.drawImage(skyC, 0, 0); }
      fog(cx, t, L); precip(cx, t, L);
    } else {
      cx.drawImage(skyC, 0, 0);
      skyLights(cx, t, L);
      if (scene.sky) scene.sky(cx, t, L, st);
      clouds(cx, t, L, cloudSpr);
      cx.drawImage(landC, 0, 0);
      fog(cx, t, L);
      scene.frame(cx, t, L, C, st);
      precip(cx, t, L);
    }
    cx.drawImage(overlay, 0, 0);
  }

  return {
    names: Object.keys(SCENES),
    init(c) { cv = c; cv.width = W; cv.height = H; cx = cv.getContext('2d', { alpha: false }); },
    render,
    warm(env) { if (cv) prep(env); },   // build a scene's static layers now (preloading the next tile's wallpaper)
    light,     // for tests and the file-variant picker
    phase(env) { const L = light(env); return L.el > 8 ? 'day' : L.el > -6 ? (L.ha < 0 ? 'dawn' : 'dusk') : 'night'; },
  };
})();
