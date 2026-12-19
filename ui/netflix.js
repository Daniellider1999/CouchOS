// Couch OS: Netflix inside the launcher (2026-11-30). Runs in the launcher's own Netflix window (src-tauri/src/inapp.rs),
// injected before the page's scripts. The launcher calls __couch.press('a'|'b'|'up'...) for the controller; the
// keyboard arrives here directly. The page itself stays Netflix's own; this adds
//   - a focus frame that moves over posters, buttons and dialogs (nav)
//   - a player bar, seeking, audio/subtitle choice and skip prompts on the couch (player)
//   - an on-screen keyboard for search and sign-in (osk)
// Messages to the launcher go out as document titles ("couch!<n>!{json}"): volume, exit, log. In Edge (tile "browser":
// "edge", inapp.rs) the launcher adds window.__couchSend instead, a DevTools binding: same text, sent at once.
(() => {
  if (window.top !== window || window.__couch) return;
  const DE = (navigator.language || 'de').toLowerCase().startsWith('de');
  const T = (d, e) => (DE ? d : e);
  let seq = 0;
  // one title at a time, 80 ms apart, so no message swallows the next; clicks and volume go before log lines
  const outq = []; let sending = false, pageTitle = 'Netflix';
  function pump() {
    if (!outq.length) { sending = false; document.title = pageTitle; return; }
    sending = true;
    if (!document.title.startsWith('couch!')) pageTitle = document.title || 'Netflix';
    document.title = 'couch!' + (++seq) + '!' + JSON.stringify(outq.shift());
    setTimeout(pump, 80);
  }
  const send = (m) => { if (typeof window.__couchSend === 'function') { window.__couchSend('couch!' + (++seq) + '!' + JSON.stringify(m)); return; } if (m.a === 'log') outq.push(m); else { const n = outq.findIndex((x) => x.a === 'log'); n < 0 ? outq.push(m) : outq.splice(n, 0, m); } if (!sending) pump(); };
  const log = (t) => send({ a: 'log', t: String(t).slice(0, 600) });
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const shown = (e) => {
    if (!e || !e.isConnected) return false;
    const r = e.getBoundingClientRect();
    if (r.width < 6 || r.height < 6) return false;
    return e.checkVisibility ? e.checkVisibility({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true }) : true;
  };

  // ---------- own elements ----------
  const CSS = `
  #cq-root{position:fixed;inset:0;pointer-events:none;z-index:2147483647;font-family:system-ui,"Segoe UI",sans-serif;color:#eef1f7}
  #cq-ring{position:fixed;left:0;top:0;border:4px solid #fff;border-radius:10px;box-shadow:0 0 0 3px rgba(0,0,0,.55),0 0 30px rgba(255,255,255,.35);opacity:0;transition:transform .13s cubic-bezier(.2,.8,.2,1),width .13s,height .13s,opacity .2s}
  #cq-help{position:fixed;right:2vw;bottom:2vw;display:flex;gap:1.3vw;padding:.7vw 1.1vw;border-radius:1vw;background:rgba(10,12,18,.86);font-size:1vw;opacity:0;transition:opacity .3s}
  #cq-help.on{opacity:1} #cq-help b,.cq-k b{display:inline-block;min-width:1.5vw;text-align:center;margin-right:.4vw;padding:0 .35vw;border:2px solid currentColor;border-radius:1vw}
  #cq-hud{position:fixed;left:0;right:0;bottom:0;padding:9vw 4vw 2.6vw;background:linear-gradient(transparent,rgba(0,0,0,.88));opacity:0;transition:opacity .25s}
  #cq-hud.on{opacity:1} #cq-t{font-size:1.9vw;font-weight:650;margin-bottom:1vw;text-shadow:0 2px 8px #000}
  #cq-bar{height:.5vw;border-radius:.3vw;background:rgba(255,255,255,.25);overflow:hidden} #cq-bar i{display:block;height:100%;width:0;background:#e8ecf4}
  #cq-l{display:flex;justify-content:space-between;margin-top:.7vw;font-size:1.15vw;font-variant-numeric:tabular-nums}
  .cq-k{display:flex;gap:1.5vw;opacity:.75;font-size:1vw}
  #cq-prompt{position:fixed;right:4vw;bottom:13vw;padding:.9vw 1.5vw;border-radius:.8vw;background:rgba(240,243,250,.95);color:#10131a;font-size:1.3vw;font-weight:650;display:none}
  #cq-panel{position:fixed;right:4vw;bottom:11vw;display:none;gap:2.4vw;padding:1.6vw 2vw;border-radius:1.2vw;background:rgba(12,14,20,.95);font-size:1.2vw;max-height:64vh}
  #cq-panel h4{margin:0 0 .7vw;font-size:1vw;opacity:.6;font-weight:600} #cq-panel ul{list-style:none;margin:0;padding:0;max-height:54vh;overflow:hidden}
  #cq-panel li{padding:.5vw 1vw;border-radius:.6vw;min-width:13vw;white-space:nowrap} #cq-panel li.sel:before{content:"✓ "} #cq-panel li.on{background:#eef1f7;color:#10131a}
  #cq-osk{position:fixed;left:50%;bottom:3vw;transform:translateX(-50%);display:none;padding:1.2vw;border-radius:1.2vw;background:rgba(12,14,20,.97);font-size:1.4vw}
  #cq-osk div{display:flex;gap:.45vw;margin:.22vw 0;justify-content:center} #cq-osk span{min-width:3vw;padding:.55vw .5vw;text-align:center;border-radius:.6vw;background:rgba(255,255,255,.09)} #cq-osk span.on{background:#eef1f7;color:#10131a}
  #cq-black{position:fixed;inset:0;background:#000;opacity:0;transition:opacity .6s;display:none} #cq-black.on{opacity:1;display:block}
  html::-webkit-scrollbar,body::-webkit-scrollbar{width:0!important;height:0!important}
  html.cq-play,html.cq-play *{cursor:none!important}`;
  const el = (id, html = '') => { const d = document.createElement('div'); d.id = id; d.innerHTML = policy(html); return d; };
  // Netflix may enforce Trusted Types one day; fall back to plain strings without it
  let tt = null; try { tt = window.trustedTypes && trustedTypes.createPolicy('couch', { createHTML: (s) => s }); } catch (e) { /* not allowed */ }
  const policy = (s) => (tt ? tt.createHTML(s) : s);
  const html = (n, s) => { n.innerHTML = policy(s); };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let root, ring, help, hud, prompt, panel, osk, black;
  function mount() {
    if (root && root.isConnected) return;
    if (!document.documentElement) return;
    if (!root) {
      root = el('cq-root');
      const st = document.createElement('style'); st.textContent = CSS; root.appendChild(st);
      ring = el('cq-ring'); help = el('cq-help'); prompt = el('cq-prompt'); panel = el('cq-panel'); osk = el('cq-osk'); black = el('cq-black');
      hud = el('cq-hud', '<div id="cq-t"></div><div id="cq-bar"><i></i></div><div id="cq-l"><span id="cq-c"></span><span class="cq-k"></span><span id="cq-d"></span></div>');
      for (const n of [ring, hud, prompt, panel, osk, help, black]) root.appendChild(n);
    }
    // outside <body>: React replaces body content; in full screen only the full-screen element shows
    (document.fullscreenElement || document.documentElement).appendChild(root);
  }

  // ---------- mode ----------
  const onWatch = () => /^\/([a-z]{2}(-[a-z]{2})?\/)?watch\//i.test(location.pathname);
  const video = () => $$('video').find((v) => v.readyState > 0 && v.getBoundingClientRect().width > innerWidth * 0.4);
  const POSTPLAY = '[data-uia*="postplay" i], [class*="postplay" i]';
  function dialogRoot() {
    const list = $$('[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open], .previewModal--container, .nf-modal, [data-uia="error-modal"]')
      .filter((d) => shown(d) && !root.contains(d) && d.getBoundingClientRect().width > 160 && $$(SEL, d).some(shown));
    return list[list.length - 1] || null;
  }
  const playing = () => onWatch() && !!video() && !$$(POSTPLAY).some((e) => shown(e) && $$('a,button', e).some(shown)) && !dialogRoot();

  // ---------- nav ----------
  const SEL = 'a[href], button, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="menuitemradio"], [role="checkbox"], ' +
    'input:not([type="hidden"]), select, textarea, [tabindex="0"], summary';
  let cur = null, lastRect = null;
  // Netflix redraws elements (profile tiles on focus, rows while loading): take over the new element in the same place
  function resync() {
    if (valid(cur)) return true;
    const ae = document.activeElement, list = candidates();
    let hit = list.find((e) => e === ae || (ae && ae !== document.body && e.contains(ae)));
    if (!hit && lastRect) {
      const cx = lastRect.left + lastRect.width / 2, cy = lastRect.top + lastRect.height / 2;
      hit = list.find((e) => { const r = e.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - cx) < 24 && Math.abs(r.top + r.height / 2 - cy) < 24; });
    }
    cur = hit || null;
    return !!cur;
  }
  const what = (e) => e ? `${e.tagName.toLowerCase()} uia=${e.getAttribute('data-uia') || '-'} role=${e.getAttribute('role') || '-'} href=${(e.getAttribute('href') || '-').split('?')[0].slice(0, 40)}` : 'nothing';
  function candidates() {
    const r0 = dialogRoot() || document.body;
    if (!r0) return [];
    const all = $$(SEL, r0).filter((e) => {
      if (root.contains(e) || e.disabled || e.getAttribute('aria-disabled') === 'true' || e.closest('[inert]')) return false;
      const r = e.getBoundingClientRect();
      if (r.width < 12 || r.height < 12 || r.width * r.height > innerWidth * innerHeight * 0.8) return false;
      const cx = r.left + r.width / 2;
      if (cx < 0 || cx > innerWidth || r.bottom < -innerHeight * 0.9 || r.top > innerHeight * 1.9) return false;
      return shown(e);
    });
    // one target per card: keep the outermost link/card; real buttons inside a big clickable block stay
    const set = new Set(all);
    return all.filter((e) => {
      const r = e.getBoundingClientRect();
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
        if (!set.has(p)) continue;
        const q = p.getBoundingClientRect();
        if (q.width * q.height < r.width * r.height * 6 && q.width < innerWidth * 0.5) return false;
      }
      return true;
    });
  }
  function focusOn(e, smooth = true) {
    cur = e;
    if (!e) return;
    lastRect = e.getBoundingClientRect();
    e.focus({ preventScroll: true });
    const r = e.getBoundingClientRect();
    if (r.top < innerHeight * 0.14 || r.bottom > innerHeight * 0.88) e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: smooth ? 'smooth' : 'auto' });
  }
  const valid = (e) => e && e.isConnected && shown(e) && (!dialogRoot() || dialogRoot().contains(e));
  function first() {
    const c = candidates();
    const inView = c.filter((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
    const body = inView.filter((e) => e.getBoundingClientRect().top > innerHeight * 0.1);   // not the top bar
    const pref = body.find((e) => e.matches('.profile-link, [data-uia^="profile-selector+tile"]')) ||
      body.find((e) => e.matches('[data-uia="play-button"], a[href*="/watch/"][class*="play" i], button[class*="play" i]') || /^(play|abspielen|weiter(schauen)?|resume|fortsetzen)$/i.test(e.textContent.trim())) ||
      inView.find((e) => e.matches('input:not([type="checkbox"])')) ||
      inView.find((e) => { const r = e.getBoundingClientRect(); return r.width > 120 && r.height > 60 && r.top > innerHeight * 0.1; });
    return pref || inView[0] || c[0] || null;
  }
  const OV = (a, b) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  function best(dir, a, list) {
    let hit = null, score = Infinity;
    for (const e of list) {
      if (e === cur) continue;
      const r = e.getBoundingClientRect();
      const dx = r.left + r.width / 2 - (a.left + a.width / 2), dy = r.top + r.height / 2 - (a.top + a.height / 2);
      let s;
      if (dir === 'left' || dir === 'right') {
        if (OV(a, r) < Math.min(a.height, r.height) * 0.35) continue;   // same row only
        const m = dir === 'right' ? dx : -dx;
        if (m < 4) continue;
        s = m + Math.abs(dy) * 1.5;
      } else {
        const gap = dir === 'down' ? r.top - a.bottom : a.top - r.bottom;
        const m = dir === 'down' ? dy : -dy;
        if (m < 8 || gap < -Math.min(a.height, r.height) * 0.6) continue;
        s = Math.max(gap, 0) + m * 0.4 + Math.min(Math.abs(dx) * 0.35, innerHeight * 0.12) + Math.abs(dx) * 0.02;   // the next row wins, also a short one (Continue Watching)
      }
      if (s < score) { score = s; hit = e; }
    }
    return hit;
  }
  // a row of posters only holds what is on screen: at its end press Netflix's own arrow of that row
  function rowArrow(dir) {
    const a = cur.getBoundingClientRect();
    const words = dir === 'right' ? /next|weiter|nächste|more|mehr/i : /prev|zurück|vorherige|back/i;
    for (let p = cur.parentElement, n = 0; p && p !== document.body && n < 9; p = p.parentElement, n++) {
      const b = $$('button, [role="button"], .handle', p).find((x) => {
        const id = [x.className, x.getAttribute('data-uia'), x.getAttribute('aria-label')].join(' ');
        const r = x.getBoundingClientRect();
        return words.test(id) && r.width > 0 && OV(a, r) > 8 && (dir === 'right' ? r.right > innerWidth * 0.9 : r.left < innerWidth * 0.1) && !root.contains(x);
      });
      if (b) return b;
    }
    return null;
  }
  let busy = 0;
  function move(dir) {
    if (performance.now() < busy) return;
    if (!resync()) { focusOn(first()); return; }
    const a = cur.getBoundingClientRect();
    const hit = best(dir, a, candidates());
    const horiz = dir === 'left' || dir === 'right';
    if (hit && !(horiz && hit.matches('.handle, [data-uia*="handle" i]'))) { focusOn(hit); return; }
    if (horiz) {
      const b = hit && hit.matches('.handle, [data-uia*="handle" i]') ? hit : rowArrow(dir);
      if (!b) return;
      press1(b); busy = performance.now() + 800;
      setTimeout(() => {
        busy = 0;
        const row = candidates().filter((e) => !e.matches('.handle, [data-uia*="handle" i]') && OV(a, e.getBoundingClientRect()) > a.height * 0.35)
          .sort((x, y) => x.getBoundingClientRect().left - y.getBoundingClientRect().left);
        const n = dir === 'right' ? row[0] : row[row.length - 1];
        if (n) focusOn(n);
      }, 800);
    } else scrollBy({ top: (dir === 'down' ? 0.6 : -0.6) * innerHeight, behavior: 'smooth' });
  }
  function click(e) {
    const r = e.getBoundingClientRect(), o = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    e.dispatchEvent(new PointerEvent('pointerdown', { ...o, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    e.dispatchEvent(new MouseEvent('mousedown', { ...o, buttons: 1 }));
    e.dispatchEvent(new PointerEvent('pointerup', { ...o, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    e.dispatchEvent(new MouseEvent('mouseup', o));
    e.click();
  }
  // A real mouse click from the launcher (trusted, inapp.rs) in the middle of the element; a plain click() if something
  // covers it. Scripted pointer events are not enough: Netflix's profile tiles ignored or doubled them (2026-11-30).
  function press1(e, tell) {
    const go = () => {
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const top = x > 0 && y > 0 && x < innerWidth && y < innerHeight ? document.elementFromPoint(x, y) : null;
      const free = top && (e.contains(top) || top.contains(e));
      if (free) send({ a: 'click', x: Math.round(x), y: Math.round(y) }); else e.click();
      if (tell) log(`A: ${what(e)} ${free ? 'mouse' : 'click, covered by ' + what(top)}`);
    };
    const r = e.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) { e.scrollIntoView({ block: 'center' }); setTimeout(go, 120); } else go();
  }
  const isText = (e) => e && (e.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="range"]), textarea') || e.isContentEditable);
  function activate() {
    if (!resync()) { focusOn(first()); log('A: no target, focus ' + what(cur)); return; }
    if (isText(cur)) { cur.focus(); oskOpen(); return; }
    press1(cur, true);
    setTimeout(() => { if (!resync() && !playing()) focusOn(first()); }, 900);
  }
  const titleId = (e) => { const h = e && (e.closest('a[href]') || e.querySelector('a[href]')); const m = h && h.getAttribute('href').match(/\/(?:watch|title)\/(\d+)|jbv=(\d+)/); return m && (m[1] || m[2]); };
  function back() {
    const d = dialogRoot();
    if (d) {
      const x = $$('[data-uia*="close" i], [aria-label*="close" i], [aria-label*="schließen" i]', d).find(shown);
      if (x) { press1(x); cur = null; return; }
      if (/jbv=/.test(location.search)) { history.back(); cur = null; return; }
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, which: 27, bubbles: true }));
      cur = null;
      return;
    }
    if (/^\/([a-z]{2}(-[a-z]{2})?\/?)?(browse\/?)?$/i.test(location.pathname) || /login|profiles/i.test(location.pathname)) { send({ a: 'exit' }); return; }
    const was = location.href;
    history.back(); cur = null;
    setTimeout(() => { if (location.href === was) location.href = 'https://www.netflix.com/browse'; }, 900);
  }

  // ---------- player ----------
  function api() {
    try {
      const vp = window.netflix.appContext.state.playerApp.getAPI().videoPlayer, ids = vp.getAllPlayerSessionIds();
      return vp.getVideoPlayerBySessionId(ids.find((i) => /^watch/.test(i)) || ids[0]) || null;
    } catch (e) { return null; }
  }
  const call = (o, f, ...a) => { try { return o && o[f] ? o[f](...a) : undefined; } catch (e) { return undefined; } };
  const now = () => { const t = call(api(), 'getCurrentTime'); const v = video(); return Number.isFinite(t) ? t / 1000 : v ? v.currentTime : 0; };
  const dur = () => { const t = call(api(), 'getDuration'); const v = video(); return Number.isFinite(t) && t > 0 ? t / 1000 : v ? v.duration : 0; };
  const paused = () => { const v = video(); return !v || v.paused; };
  function setPaused(p) {
    const a = api(), v = video();
    if (a && a.play && a.pause) call(a, p ? 'pause' : 'play'); else if (v) p ? v.pause() : v.play().catch(() => {});
  }
  // Netflix's own controls exist in the page only while the mouse moves
  const wake = () => { const p = document.querySelector('[data-uia="player"]') || video(); if (p) for (const t of ['mousemove', 'pointermove']) p.dispatchEvent(new MouseEvent(t, { bubbles: true, clientX: 40 + Math.random() * 60, clientY: 200 })); };
  const control = (sel) => { wake(); send({ a: 'move' }); setTimeout(() => { const b = document.querySelector(sel); if (b) press1(b); else log('player: no control ' + sel); }, 450); };
  const SKIP = '[data-uia="player-skip-intro"], [data-uia="player-skip-recap"], [data-uia="player-skip-preplay"], [data-uia^="next-episode-seamless"], [data-uia^="interrupt-autoplay-continue"], [data-uia*="skip-credits"], [data-uia="viewing-prompt-continue"]';
  const skipBtn = () => $$(SKIP).find((e) => shown(e) && e.getBoundingClientRect().width > 20);
  let hudUntil = 0, target = null, seekT = 0, note = '';
  const fmt = (s) => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? h + ':' + String(m).padStart(2, '0') + ':' + x : m + ':' + x; };
  function title() {
    const t = document.querySelector('[data-uia="video-title"]');
    if (t && t.textContent.trim()) { const p = [...t.children].map((c) => c.textContent.trim()).filter(Boolean); cacheTitle = p.length ? p.join(' · ') : t.textContent.trim(); }
    return cacheTitle;
  }
  let cacheTitle = '';
  const showHud = (ms = 3500, n = '') => { note = n; hudUntil = performance.now() + ms; };
  function seekBy(s) {
    const d = dur() || Infinity;
    target = Math.min(Math.max((target == null ? now() : target) + s, 0), d - 2);
    showHud();
    clearTimeout(seekT);
    seekT = setTimeout(() => {
      const to = target, a = api(), delta = to - now();
      if (a && a.seek) call(a, 'seek', Math.round(to * 1000));
      else { // without the player API only Netflix's own 10 s buttons are safe (setting currentTime breaks its stream)
        wake();
        setTimeout(() => { const b = document.querySelector(delta > 0 ? '[data-uia="control-forward10"]' : '[data-uia="control-back10"]'); for (let i = Math.min(12, Math.round(Math.abs(delta) / 10)); b && i > 0; i--) click(b); }, 350);
      }
      setTimeout(() => { target = null; }, 600);
    }, 450);
  }
  // audio and subtitles
  let pan = null;
  const name = (t) => t.displayName || t.languageDescription || t.bcp47 || '?';
  const same = (a, b) => a && b && (a === b || (a.trackId != null ? a.trackId === b.trackId : a.id != null ? a.id === b.id : name(a) === name(b)));
  function panOpen() {
    const a = api(), au = call(a, 'getAudioTrackList') || [], st = (call(a, 'getTimedTextTrackList') || []).filter((t) => !t.isForcedNarrative || t.isNoneTrack);
    if (!au.length && !st.length) { control('[data-uia="control-audio-subtitle"]'); log('player: no track lists'); return; }
    const ca = call(a, 'getAudioTrack'), cs = call(a, 'getTimedTextTrack');
    pan = { c: 0, l: [au, st], i: [Math.max(0, au.findIndex((t) => same(t, ca))), Math.max(0, st.findIndex((t) => same(t, cs)))], cur: [ca, cs] };
    panDraw();
  }
  function panDraw() {
    panel.style.display = pan ? 'flex' : 'none';
    if (!pan) return;
    html(panel, [T('Ton', 'Audio'), T('Untertitel', 'Subtitles')].map((h, c) => `<div><h4>${h}</h4><ul>` + pan.l[c].map((t, i) => `<li class="${same(t, pan.cur[c]) ? 'sel ' : ''}${c === pan.c && i === pan.i[c] ? 'on' : ''}">${esc(name(t))}</li>`).join('') + '</ul></div>').join(''));
    const on = panel.querySelector('li.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  }
  function panKey(b) {
    const n = pan.l[pan.c].length;
    if (b === 'b' || b === 'y') pan = null;
    else if (b === 'left' || b === 'right') { const c = b === 'left' ? 0 : 1; if (pan.l[c].length) pan.c = c; }
    else if (b === 'up' || b === 'down') pan.i[pan.c] = Math.min(Math.max(pan.i[pan.c] + (b === 'up' ? -1 : 1), 0), n - 1);
    else if (b === 'a' && n) { const t = pan.l[pan.c][pan.i[pan.c]]; call(api(), pan.c ? 'setTimedTextTrack' : 'setAudioTrack', t); pan.cur[pan.c] = t; }
    panDraw();
  }
  function leave() {
    const was = location.href;
    history.back();
    setTimeout(() => { if (onWatch() && location.href === was) location.href = 'https://www.netflix.com/browse'; }, 1200);
  }
  function playerKey(b, rep) {
    if (pan) return panKey(b);
    if (b === 'a') { const s = skipBtn(); if (s) { press1(s); return; } const p = !paused(); setPaused(p); showHud(3500, p ? '❚❚' : '▶'); }
    else if (b === 'x') { const s = skipBtn(); if (s) press1(s); else { showHud(3000, T('Nächste Folge', 'Next episode')); control('[data-uia="control-next"]'); } }
    else if (b === 'y') { showHud(6000); panOpen(); }
    else if (b === 'left') seekBy(rep > 6 ? -30 : -10);
    else if (b === 'right') seekBy(rep > 6 ? 30 : 10);
    else if (b === 'lb') seekBy(-60);
    else if (b === 'rb') seekBy(60);
    else if (b === 'up' || b === 'rt') { send({ a: 'vol', d: 1 }); showHud(1800, T('Lautstärke ▲', 'Volume ▲')); }
    else if (b === 'down' || b === 'lt') { send({ a: 'vol', d: -1 }); showHud(1800, T('Lautstärke ▼', 'Volume ▼')); }
    else if (b === 'menu') showHud(6000);
    else if (b === 'b') { if (performance.now() < hudUntil && !paused()) hudUntil = 0; else leave(); }
  }

  // ---------- on-screen keyboard ----------
  const ROWS = [['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'], [...'qwertzuiop'], [...'asdfghjkl', 'ö'], [...'yxcvbnmäü', 'ß'], ['@', '.', '-', '_', '!', '?', '+', '#', '&', '/'], ['⇧', '␣', '⌫', '✓']];
  let k = null;
  const field = () => (isText(document.activeElement) ? document.activeElement : k && k.f && k.f.isConnected ? k.f : null);
  function oskOpen() { k = { r: 1, c: 0, up: false, f: document.activeElement }; oskDraw(); }
  function oskDraw() {
    osk.style.display = k ? 'block' : 'none';
    if (k) html(osk, ROWS.map((r, y) => '<div>' + r.map((x, i) => `<span class="${y === k.r && i === k.c ? 'on' : ''}">${esc(k.up && x.length === 1 && x !== 'ß' ? x.toUpperCase() : x)}</span>`).join('') + '</div>').join(''));
  }
  function put(s) {
    const f = field(); if (!f) return;
    f.focus();
    const v = s === null ? f.value.slice(0, -1) : f.value + s;
    Object.getOwnPropertyDescriptor(f.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(f, v);   // React listens to the native setter
    f.dispatchEvent(new InputEvent('input', { bubbles: true, data: s, inputType: s === null ? 'deleteContentBackward' : 'insertText' }));
    f.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function oskDone() {
    const f = field(); k = null; oskDraw();
    if (f) { for (const t of ['keydown', 'keypress', 'keyup']) f.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true })); cur = f; }
  }
  function oskKey(b) {
    if (b === 'b') { k = null; oskDraw(); return; }
    if (b === 'menu') { oskDone(); return; }
    if (b === 'x') put(null);
    else if (b === 'y') put(' ');
    else if (b === 'lb') k.up = !k.up;
    else if (b === 'up' || b === 'down') { const n = Math.min(Math.max(k.r + (b === 'up' ? -1 : 1), 0), ROWS.length - 1); k.c = Math.min(Math.round(k.c * (ROWS[n].length - 1) / Math.max(1, ROWS[k.r].length - 1)), ROWS[n].length - 1); k.r = n; }
    else if (b === 'left') k.c = (k.c + ROWS[k.r].length - 1) % ROWS[k.r].length;
    else if (b === 'right') k.c = (k.c + 1) % ROWS[k.r].length;
    else if (b === 'a') {
      const x = ROWS[k.r][k.c];
      if (x === '⇧') k.up = !k.up; else if (x === '␣') put(' '); else if (x === '⌫') put(null);
      else if (x === '✓') { oskDone(); return; } else put(k.up ? x.toUpperCase() : x);
    }
    oskDraw();
  }

  // ---------- input ----------
  let lastPress = performance.now(), lastB = '', reps = 0, lastAt = 0, helpUntil = 0, helpFor = '';
  function press(b) {
    mount();
    const t = performance.now();
    reps = b === lastB && t - lastAt < 260 ? reps + 1 : 0; lastB = b; lastAt = t;
    const asleep = black.classList.contains('on');
    lastPress = t; black.classList.remove('on');
    if (asleep) return;
    const mode = k ? 'osk' : playing() ? 'play' : 'nav';
    if (mode !== helpFor) { helpFor = mode; helpUntil = t + 6000; }
    if (mode === 'osk') return oskKey(b);
    if (mode === 'play') return playerKey(b, reps);
    if (pan) { pan = null; panDraw(); }
    if (b === 'up' || b === 'down' || b === 'left' || b === 'right') move(b);
    else if (b === 'a') activate();
    else if (b === 'b') back();
    else if (b === 'y') { const id = titleId(cur); if (id) { const u = new URL(location.href); u.pathname = u.pathname.startsWith('/watch') ? '/browse' : u.pathname; u.searchParams.set('jbv', id); location.href = u.href; } }
    else if (b === 'x') { if (!/^\/search/.test(location.pathname)) location.href = 'https://www.netflix.com/search'; else { const i = document.querySelector('input[type="search"], input[data-uia*="search" i], input[name*="search" i]'); if (i) { focusOn(i); oskOpen(); } } }
    else if (b === 'menu') { location.href = 'https://www.netflix.com/browse'; }
    else if (b === 'lb' || b === 'rb') { scrollBy({ top: (b === 'rb' ? 0.8 : -0.8) * innerHeight, behavior: 'smooth' }); cur = null; }
    else if (b === 'lt' || b === 'rt') send({ a: 'vol', d: b === 'rt' ? 1 : -1 });
  }
  const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'a', Escape: 'b', PageUp: 'lb', PageDown: 'rb' };
  const NAVK = { Backspace: 'b', ' ': 'a', m: 'menu', y: 'y', x: 'x' };
  addEventListener('keydown', (e) => {
    if (!e.isTrusted || e.ctrlKey || e.altKey || e.metaKey) return;   // keys made by this script or the page
    const typing = isText(document.activeElement);
    if (k && e.key.length === 1) { k = null; oskDraw(); }              // a real keyboard types: on-screen keyboard away
    let b = KEYS[e.key];
    if (typing && !playing()) { if (e.key === 'Enter' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') return; } else if (!b) b = NAVK[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!b) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.repeat && 'abxy'.includes(b)) return;
    press(b);
  }, true);

  let holdPaused = false;
  window.__couch = Object.freeze({
    press,
    // overlay / home screen over Netflix: pause, and go on when the overlay is left again
    hold() { if (playing() && !paused()) { holdPaused = true; setPaused(true); } else if (!onWatch()) $$('video').forEach((v) => v.pause()); },
    resume() { if (holdPaused) { holdPaused = false; setPaused(false); } lastPress = performance.now(); },
    scroll(d) { if (!playing()) scrollBy({ top: d }); lastPress = performance.now(); },
  });

  // ---------- drawing ----------
  let lastUrl = '', quiet = false, quietDone = false;
  function frame() {
    requestAnimationFrame(frame);
    // a film plays and nothing of ours shows: no DOM or layout work at all (quiet is set by the 500 ms check below)
    if (quiet && root && !pan && performance.now() >= hudUntil && !black.classList.contains('on')) {
      if (!quietDone) { quietDone = true; hud.classList.remove('on'); ring.style.opacity = 0; help.classList.remove('on'); }
      // nothing of ours over the video, unless the skip prompt is up (set by the 500 ms check)
      const want = prompt.style.display === 'block' ? '' : 'none';
      if (root.style.display !== want) root.style.display = want;
      return;
    }
    quietDone = false;
    mount();
    if (!root) return;
    if (root.style.display) root.style.display = '';
    const play = playing(), t = performance.now();
    document.documentElement.classList.toggle('cq-play', play);
    const ringOn = !play && cur && cur.isConnected && !k;
    if (ringOn) {
      const r = cur.getBoundingClientRect();
      ring.style.transform = `translate(${r.left - 7}px,${r.top - 7}px)`; ring.style.width = r.width + 6 + 'px'; ring.style.height = r.height + 6 + 'px';
    }
    ring.style.opacity = ringOn ? 1 : 0;
    const on = play && (t < hudUntil || paused() || pan);
    hud.classList.toggle('on', !!on);
    if (on) {
      const d = dur(), n = target == null ? now() : target;
      root.querySelector('#cq-t').textContent = (note ? note + '   ' : '') + title();
      root.querySelector('#cq-bar i').style.width = (d ? (n / d) * 100 : 0) + '%';
      root.querySelector('#cq-c').textContent = fmt(n); root.querySelector('#cq-d').textContent = d ? '-' + fmt(d - n) : '';
    }
    const s = play && !pan && skipBtn();
    prompt.style.display = s ? 'block' : 'none';
    if (s) prompt.textContent = 'A   ' + (s.textContent.trim().slice(0, 40) || T('Überspringen', 'Skip'));
    help.classList.toggle('on', t < helpUntil && !play);
  }
  const keys = (l) => l.map(([b, x]) => `<span><b>${b}</b>${x}</span>`).join('');
  setInterval(() => {
    mount();
    if (!root) return;
    { const pl = playing(); quiet = pl && !paused(); if (quiet) { document.documentElement.classList.add('cq-play'); const s = !pan && skipBtn(); prompt.style.display = s ? 'block' : 'none'; if (s) prompt.textContent = 'A   ' + (s.textContent.trim().slice(0, 40) || T('Überspringen', 'Skip')); } }
    if (location.href !== lastUrl) { lastUrl = location.href; pan = null; panDraw(); if (k) { k = null; oskDraw(); } target = null; cacheTitle = ''; log('page ' + location.pathname + (onWatch() ? '' : location.search.replace(/[?&](?!jbv)[^&]*/g, ''))); setTimeout(() => { if (!playing() && !resync()) focusOn(first(), false); }, 1500); }
    const n = playing() ? keys([['A', 'Pause'], ['←→', '10 s'], ['X', T('nächste Folge', 'next episode')], ['Y', T('Ton/Untertitel', 'audio/subtitles')], ['↑↓', T('Lautstärke', 'volume')], ['B', T('zurück', 'back')]]) : '';
    const kEl = root.querySelector('.cq-k'); if (n && kEl.dataset.n !== n) { kEl.dataset.n = n; html(kEl, n); }
    const hp = helpFor === 'osk' ? keys([['A', T('tippen', 'type')], ['X', '⌫'], ['Y', '␣'], ['LB', '⇧'], ['Menu', T('fertig', 'done')], ['B', T('zu', 'close')]])
      : keys([['A', T('öffnen', 'open')], ['B', T('zurück', 'back')], ['X', T('Suche', 'search')], ['Y', 'Details'], ['Menu', T('Start', 'home')], ['View', T('beenden', 'quit')], ['Xbox', T('Menü', 'menu')]]);
    if (help.dataset.n !== hp) { help.dataset.n = hp; html(help, hp); }
    // OLED: a paused picture or the poster page untouched for 5 min goes black; the first press only wakes
    if (performance.now() - lastPress > 300000 && !(playing() && !paused())) black.classList.add('on');
    if (playing() && !paused()) black.classList.remove('on');
    if (cur && !playing() && !valid(cur)) resync(); else if (cur && cur.isConnected) lastRect = cur.getBoundingClientRect();
  }, 500);
  // what the player page offers, once per film, so a changed Netflix layout shows up in the log
  let told = '';
  setInterval(() => {
    if (!playing() || told === location.pathname) return;
    told = location.pathname;
    const v = video(), a = api();
    setTimeout(() => log(`player: ${v && v.videoWidth}x${v && v.videoHeight} api=${!!a} seek=${!!(a && a.seek)} audio=${(call(a, 'getAudioTrackList') || []).length} subs=${(call(a, 'getTimedTextTrackList') || []).length}`), 20000);
  }, 3000);
  // ---------- smooth playback (2026-12-04) ----------
  // User: the picture stuttered / froze now and then. Plain Edge plays the same episode smoothly at 120 Hz without any
  // speed or refresh-rate trick, so the cause was this window: our full-screen layers over the video (black cover,
  // player bar, focus ring, kept invisible only by opacity 0) - a layer above protected video can push it off its
  // hardware plane. While a film plays untouched the whole Couch OS layer is now out of the page (display none), only
  // the small skip-intro prompt comes back when Netflix offers it. (Refresh switching and a 1.001 speed fit were tried
  // first and dropped:.) A log line now and then: decoded frames per film second, dropped frames.
  const sm = { path: '', logs: 0, drop: 0, cnt: null };
  setInterval(() => {
    if (location.pathname !== sm.path) { sm.path = location.pathname; sm.logs = 0; sm.drop = 0; sm.cnt = null; }
    const v = video();
    if (!v || !playing() || paused() || v.seeking) { sm.cnt = null; return; }
    const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null, t = performance.now();
    if (!q) return;
    if (!sm.cnt || q.totalVideoFrames < sm.cnt.f || v.currentTime < sm.cnt.m) { sm.cnt = { f: q.totalVideoFrames, m: v.currentTime, t }; return; }
    if (t - sm.cnt.t < (sm.logs ? 300000 : 30000)) return;
    const fps = (q.totalVideoFrames - sm.cnt.f) / (v.currentTime - sm.cnt.m), dd = q.droppedVideoFrames - sm.drop;
    sm.drop = q.droppedVideoFrames; sm.logs++; sm.cnt = { f: q.totalVideoFrames, m: v.currentTime, t };
    log(`smooth: film ${fps.toFixed(2)} fps, dropped +${dd}, our layer ${root && root.style.display === 'none' ? 'off' : 'on'}`);
  }, 5000);
  addEventListener('fullscreenchange', mount);
  if (document.documentElement) requestAnimationFrame(frame); else addEventListener('DOMContentLoaded', () => requestAnimationFrame(frame));
})();
