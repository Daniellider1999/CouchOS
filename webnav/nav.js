// Couch OS TV navigation for web apps driven by the Xbox controller or a keyboard.
// The launcher turns the D-pad into arrow keys and A into Enter; this script moves a visible
// focus frame to the nearest clickable thing in that direction and "clicks" it on Enter.
// Keyboard (2026-11-18): the same arrows/Enter, plus Backspace or Esc = back, Tab follows the frame, and a small
// help line shows the controls of the device used last. The launcher sends F24 right before every key it makes
// from the controller, so a key without that marker came from a real keyboard.
(() => {
  if (window.__couchNav) return;
  window.__couchNav = true;
  document.documentElement.classList.add('couch-nav');

  const SEL = 'a[href], button, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], ' +
              'input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"]), summary, [onclick]';
  let cur = null;

  // really visible: inside the window, has a size, and neither it nor a parent is hidden or transparent
  // (Seanime puts an invisible hover popup over every card; its links must not count)
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return false;
    if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return false;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) < 0.05) return false;
      if (e === el && s.pointerEvents === 'none') return false;
    }
    return true;
  };

  const clickable = (el) => el.matches(SEL) || getComputedStyle(el).cursor === 'pointer';

  function candidates() {
    const set = new Set();
    // inside an open dialog only its own controls count
    const dialog = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog[open]')].filter(visible).pop();
    const root = dialog || document.body;
    root.querySelectorAll(SEL).forEach((el) => set.add(el));
    root.querySelectorAll('div, li, img, span, article, section').forEach((el) => {
      if (getComputedStyle(el).cursor === 'pointer') set.add(el);
    });
    // keep the outermost clickable element (a card, not every child inside it)
    const list = [...set].filter((el) => visible(el) && !(el.parentElement && el.parentElement.closest && hasClickableAncestor(el, set)));
    return list;
  }
  function hasClickableAncestor(el, set) {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (set.has(p) && visible(p)) return true;
    return false;
  }

  // the frame is its own element above the page, so containers with overflow:hidden cannot clip it
  const ring = document.createElement('div');
  ring.id = 'couch-ring';
  document.documentElement.appendChild(ring);
  function placeRing() {
    if (!cur || !document.contains(cur)) { ring.style.opacity = '0'; return; }
    const r = cur.getBoundingClientRect();
    ring.style.opacity = '1';
    ring.style.transform = `translate(${r.left - 6}px, ${r.top - 6}px)`;
    ring.style.width = `${r.width + 12}px`;
    ring.style.height = `${r.height + 12}px`;
  }
  (function loop() { placeRing(); requestAnimationFrame(loop); })();

  // ---------- which device is in use (controller keys come with the F24 marker) + help line ----------
  let mode = null, padUntil = 0, helpTimer = 0;
  const de = (navigator.language || '').toLowerCase().startsWith('de');
  const HELP = {
    pad: de ? [['A', 'öffnen'], ['B', 'zurück'], ['X', 'schließen'], ['R-Stick', 'scrollen'], ['View', 'beenden'], ['Xbox', 'Menü']]
            : [['A', 'open'], ['B', 'back'], ['X', 'close'], ['R-stick', 'scroll'], ['View', 'quit'], ['Xbox', 'menu']],
    kbd: de ? [['← ↑ → ↓', 'bewegen'], ['Enter', 'öffnen'], ['Esc', 'zurück'], ['Bild ↓', 'scrollen'], ['Esc halten', 'Couch-OS-Menü']]
            : [['← ↑ → ↓', 'move'], ['Enter', 'open'], ['Esc', 'back'], ['Page ↓', 'scroll'], ['hold Esc', 'Couch OS menu']],
  };
  const help = document.createElement('div');
  help.id = 'couch-help';
  document.documentElement.appendChild(help);
  function showHelp(ms) {
    help.innerHTML = HELP[mode].map(([k, t]) => `<span><i>${k}</i>${t}</span>`).join('');
    help.classList.add('on');
    clearTimeout(helpTimer);
    helpTimer = setTimeout(() => help.classList.remove('on'), ms);
  }
  function setMode(m) {
    if (m === mode) return;
    mode = m;
    document.documentElement.dataset.couchInput = m;
    showHelp(6000);
  }

  function setFocus(el) {
    if (cur) cur.classList.remove('couch-focus');
    cur = el;
    if (!el) { placeRing(); return; }
    el.classList.add('couch-focus');
    if (!el.matches('a[href], button, input, select, textarea, [tabindex]')) el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }

  function move(dir) {
    const list = candidates();
    if (!list.length) return;
    if (!cur || !document.contains(cur) || !visible(cur)) {
      // start on the biggest item that is not a whole page section (usually the first anime card)
      const area = (e) => { const r = e.getBoundingClientRect(); return r.width * r.height; };
      const max = innerWidth * innerHeight * 0.45;
      const pick = list.filter((e) => area(e) < max).sort((a, b) => {
        const d = area(b) - area(a);
        if (Math.abs(d) > 2000) return d;
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        return (ra.top - rb.top) || (ra.left - rb.left);
      })[0];
      setFocus(pick || list[0]);
      return;
    }
    const a = cur.getBoundingClientRect();
    const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bestScore = Infinity;
    for (const el of list) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      const bx = r.left + r.width / 2, by = r.top + r.height / 2;
      const dx = bx - ax, dy = by - ay;
      let main, cross;
      if (dir === 'left')  { if (r.right > a.left + 4) continue;  main = a.left - r.right;  cross = Math.abs(dy); }
      if (dir === 'right') { if (r.left < a.right - 4) continue;  main = r.left - a.right;  cross = Math.abs(dy); }
      if (dir === 'up')    { if (r.bottom > a.top + 4) continue;  main = a.top - r.bottom;  cross = Math.abs(dx); }
      if (dir === 'down')  { if (r.top < a.bottom - 4) continue;  main = r.top - a.bottom;  cross = Math.abs(dx); }
      const score = Math.max(main, 0) + cross * 2.2;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) setFocus(best);
    else if (dir === 'down') scrollBy({ top: innerHeight * 0.6, behavior: 'smooth' });
    else if (dir === 'up') scrollBy({ top: -innerHeight * 0.6, behavior: 'smooth' });
  }

  // A / Enter: act like a real mouse press, on the real control.
  // (1) the frame often sits on a wrapper (a card, a dialog row) - a click on it does not reach the button inside,
  //     because clicks bubble up, not down: take the actual control inside if the wrapper is not one itself;
  // (2) menu and dropdown triggers of common UI kits open on pointerdown, which a bare click() never sends:
  //     dispatch pointerdown/mousedown/pointerup/mouseup and then click, at the control's centre.
  const ACTIONABLE = 'button, a[href], [role="button"], [role="link"], [role="menuitem"], [role="menuitemcheckbox"], ' +
                     '[role="menuitemradio"], [role="option"], [role="tab"], [role="switch"], [role="checkbox"], summary, input, select, [onclick]';
  function target(el) {
    if (el.matches(ACTIONABLE)) return el;
    const inner = [...el.querySelectorAll(ACTIONABLE)].filter(visible);
    if (!inner.length) return el;
    // the largest visible control inside the frame (a card's main link, a row's button)
    const area = (e) => { const r = e.getBoundingClientRect(); return r.width * r.height; };
    return inner.sort((a, b) => area(b) - area(a))[0];
  }
  function activate(el) {
    const t = target(el);
    if (t.disabled || t.getAttribute('aria-disabled') === 'true') return;
    const r = t.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const base = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0 };
    const ptr = (type, buttons) => new PointerEvent(type, { ...base, buttons, pointerId: 1, pointerType: 'mouse', isPrimary: true });
    const mouse = (type, buttons) => new MouseEvent(type, { ...base, buttons });
    t.dispatchEvent(ptr('pointerdown', 1)); t.dispatchEvent(mouse('mousedown', 1));
    t.dispatchEvent(ptr('pointerup', 0)); t.dispatchEvent(mouse('mouseup', 0));
    t.click();
  }

  const typing = () => {
    const el = document.activeElement;
    return el && (el.matches('input:not([type="checkbox"]):not([type="radio"]), textarea, select') || el.isContentEditable);
  };

  const dialogOpen = () => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], ' +
    '[aria-modal="true"], dialog[open]')].some(visible);

  addEventListener('keyup', (e) => { if (e.key === 'F24') { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  addEventListener('keydown', (e) => {
    if (e.key === 'F24') {   // marker from the launcher: the next key is the controller
      e.preventDefault(); e.stopImmediatePropagation();
      padUntil = performance.now() + 250; setMode('pad');
      return;
    }
    const kbd = performance.now() > padUntil;
    if (kbd && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) setMode('kbd');
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    // keyboard only: Backspace = back; Esc = back when nothing is open (an open dialog/menu closes itself on Esc)
    if (kbd && !typing() && (e.key === 'Backspace' || (e.key === 'Escape' && !dialogOpen()))) {
      e.preventDefault(); e.stopPropagation();
      history.back();
      return;
    }
    const dirs = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
    if (dirs[e.key]) {
      if (typing() && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return; // move the caret instead
      e.preventDefault(); e.stopPropagation();
      move(dirs[e.key]);
    } else if (e.key === 'Enter' && cur && document.contains(cur) && !typing()) {
      e.preventDefault(); e.stopPropagation();
      activate(cur);
      // whatever opened (page, dialog) gets a fresh start
      setTimeout(() => { if (!cur || !document.contains(cur) || !visible(cur)) setFocus(null); }, 300);
    }
  }, true);

  // Tab / Shift+Tab (keyboard, or LB/RB) and focus the app moves itself (a dialog that opens): the frame follows,
  // so Enter always acts on what is framed. Page-sized containers (focused after a route change) are skipped.
  addEventListener('focusin', (e) => {
    const el = e.target;
    if (!(el instanceof Element) || el === cur || el === document.body || el === document.documentElement) return;
    if (cur && cur.contains(el)) return;
    const r = el.getBoundingClientRect();
    if (r.width * r.height > innerWidth * innerHeight * 0.45 || !visible(el)) return;
    if (cur) cur.classList.remove('couch-focus');
    cur = el; el.classList.add('couch-focus');
  }, true);

  // after a page change inside the app, start again from the top
  let lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) { lastUrl = location.href; setFocus(null); }
    if (cur && !document.contains(cur)) cur = null;
  }, 400);
})();
