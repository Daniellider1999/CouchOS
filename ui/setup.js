/* Couch OS setup wizard (first start, or Settings -> System -> Setup). Works with controller, keyboard and mouse;
   only names and addresses need a keyboard. English first, German with the switch at the top. Backend: src-tauri/src/wizard.rs */
const T = window.__TAURI__, invoke = T.core.invoke, $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const TX = {
  en: {
    help: 'How it works', guide: 'Open the full guide', unlocks: 'What you get', stepsT: 'Step by step', mpvS: 'Plays the episodes',
    how: {
      tv: { t: 'Control the TV with Home Assistant', p: 'Home Assistant is a free program that connects the devices in your home. Couch OS uses it as a remote for your TV.',
        get: ['The Xbox button turns the TV on and switches to Couch OS', '“Turn off” also switches the TV off', 'Volume of the TV or soundbar in the quick menu', 'The weather outside shows in the animated scenes', 'Voice assistants connected to Home Assistant can start Couch OS, music or a game'],
        do: ['Install Home Assistant on something that is always on: the Home Assistant Green box, a Raspberry Pi, or a virtual machine.', 'In Home Assistant, open Settings › Devices & services › Add integration, choose your TV brand and allow the connection on the TV.', 'Check that Home Assistant can also turn the TV on. LG and some others need a small automation for that; the full guide shows it.', 'Optional: add the Spotify integration, so “Music” also works while the TV is off. It needs Spotify Premium.', 'Back here, enter the address, sign in with an administrator account, then choose the TV and the input this PC is plugged into.'] },
      gaming: { t: 'Stream from your gaming PC', p: 'The games run on the gaming PC. This PC only shows the picture and sends your controller over.',
        get: ['Every game of that PC on the TV, even if this PC is small', 'One press wakes the gaming PC and opens Steam Big Picture', 'The Xbox button opens the quick menu in the middle of a game', 'The Moonlight tile opens every other app on that PC'],
        do: ['On the gaming PC, install Apollo or Sunshine. Open https://localhost:47990 there and create a user name and password.', 'On this PC, install Moonlight and open it. Choose the gaming PC; Moonlight shows a PIN.', 'Enter that PIN on the gaming PC, on the PIN page of Apollo or Sunshine.', 'Back here, enter the name of the gaming PC while it is on, and choose “Find it”.', 'To wake it later, turn on Wake-on-LAN in its BIOS and in the Windows settings of its network adapter. Use a network cable.'] },
      anime: { t: 'Your anime library', p: 'Seanime is a free program that recognises your video files and knows your AniList. MPV plays them.',
        get: ['New and started episodes right on the home screen', 'Resume where you stopped, skip openings with A', 'Discover, search and a page for every show', 'With AniList: your lists, a calendar of your shows, and progress that updates by itself'],
        do: ['Download the Seanime zip for Windows (not “Denshi”), unpack it to a folder that stays, such as C:\\Seanime, and start seanime.exe.', 'Seanime opens in the browser at http://127.0.0.1:43211. Choose your library folder there, and MPV as the player.', 'Sign in: click the profile picture in the side bar, then “Log in with AniList” and “Get AniList token”. Allow it, copy the token, paste it in Seanime and choose “Continue”.', 'Install MPV. In Seanime, enter the path of mpv.exe under Settings › Desktop Media Player.', 'Back here, choose the same library folder and seanime.exe. Couch OS starts Seanime by itself from then on.'] },
    },
    steps: ['Welcome', 'This PC', 'TV', 'Gaming PC', 'Anime', 'Tiles', 'Finish'],
    keys: 'A or Enter selects · B or Esc goes back · arrows move',
    next: 'Continue', back: 'Back', start: 'Set up', found: 'Installed', missing: 'Not installed', get: 'Download page',
    welT: 'Your PC, made for the sofa', welP: 'This takes about five minutes. The TV remote, a gaming PC and anime are all optional, and you can run the setup again later from the settings.',
    pcT: 'This PC', pcP: 'This is the PC that is plugged into your TV.',
    auto: 'Start with Windows', autoS: 'Couch OS opens as soon as you sign in',
    dev: 'Name in Spotify', devS: 'How this PC appears under “Connect to a device”',
    tvT: 'Control the TV', tvP: 'With Home Assistant, Couch OS can switch your TV on and off, change the input and set its volume. Without it, everything else still works and the volume is the one in Windows.',
    tvUse: 'Use Home Assistant', tvUseS: 'Your TV must already be added there',
    haUrl: 'Address', haUrlS: 'As in your browser', haGo: 'Sign in', haAgain: 'Sign in again',
    haWait: 'Sign in to Home Assistant in the window that just opened. This page continues by itself.', haOk: 'Connected',
    haErr: { unreachable: 'No Home Assistant answers at this address. Check it and try again.', address: 'This is not a web address.', service: 'The Couch OS service did not start. Restart the PC and try again.', locked: 'This setup is locked in setup.json.' },
    tvPick: 'Which TV', tvNone: 'Home Assistant has no TV yet. Add it there, then come back.', input: 'This PC is plugged into', inputS: 'Input name as your TV shows it', spot: 'Spotify', spotNone: 'None',
    gpT: 'Stream from a gaming PC', gpP: 'If you have a stronger PC in another room, Couch OS can wake it and stream its games with Moonlight. That PC needs Sunshine or Apollo.',
    gpUse: 'I have a gaming PC', gpUseS: 'It is in the same home network', gpHost: 'Its name or IP address', gpHostS: 'Turn it on while you set this up', gpFind: 'Find it',
    gpOk: (ip, mac) => `Found at ${ip}` + (mac ? ', can be woken over the network' : ', but its hardware address is unknown, so it cannot be woken'), gpNo: 'Nothing found under this name. Is it turned on?', gpHalf: 'The PC answers, but Sunshine or Apollo does not. Start it there and try again.',
    gpApp: 'App to start', gpAppS: 'Exactly as it is named in Sunshine or Apollo', gpPair: 'Pair once: open Moonlight, choose the PC and enter the PIN in Sunshine or Apollo.', ml: 'Moonlight on this PC',
    anT: 'Your anime library', anP: 'The Anime tile shows your AniList and plays the files in your own library with Seanime and MPV.',
    anUse: 'Show the Anime tile', anUseS: 'Needs Seanime and MPV on this PC', anDir: 'Library folder', anExe: 'Seanime', pick: 'Choose', none: 'Not chosen yet',
    tiT: 'Choose your tiles', tiP: 'You can reorder, rename and add more on the home screen at any time.',
    needs: { musik: 'Needs the Spotify app', youtube: 'Plays in the browser', youtubeOk: 'With VacuumTube', prime: 'Opens the app on your TV', primeWeb: 'Plays in the browser', netflix: 'Built in, with controller support', gaming: 'Streams from your gaming PC', moonlight: 'Every app on your gaming PC', livetv: 'Pluto TV, free in the browser', anime: 'Your library' },
    vt: 'VacuumTube', vtS: 'Not installed. Gives you YouTube made for TVs',
    fiT: 'Ready', fiP: 'Couch OS saves your choices and restarts.', fiHa: 'It adds its own scripts to Home Assistant. Their names start with “couchos_”; nothing of yours changes.', save: 'Finish setup', saving: 'Saving …',
    done: 'Saved. Couch OS starts now.', part: e => 'Saved, but Home Assistant did not accept every script (' + e + '). That needs an administrator account; run the setup again with one.',
    sum: ['TV', 'Gaming PC', 'Anime', 'Tiles'], off: 'Not used',
  },
  de: {
    help: 'So geht es', guide: 'Ganze Anleitung öffnen', unlocks: 'Das bringt es', stepsT: 'Schritt für Schritt', mpvS: 'Spielt die Folgen ab',
    how: {
      tv: { t: 'Fernseher mit Home Assistant steuern', p: 'Home Assistant ist ein kostenloses Programm, das die Geräte in deinem Zuhause verbindet. Couch OS nutzt es als Fernbedienung.',
        get: ['Die Xbox-Taste schaltet den Fernseher ein und wechselt zu Couch OS', '„Ausschalten“ schaltet auch den Fernseher aus', 'Lautstärke von Fernseher oder Soundbar im Schnellmenü', 'Das Wetter draußen erscheint in den animierten Szenen', 'Mit Home Assistant verbundene Sprachassistenten starten Couch OS, Musik oder ein Spiel'],
        do: ['Installiere Home Assistant auf einem Gerät, das immer läuft: Home Assistant Green, Raspberry Pi oder eine virtuelle Maschine.', 'Öffne in Home Assistant Einstellungen › Geräte & Dienste › Integration hinzufügen, wähle deine TV-Marke und erlaube die Verbindung am Fernseher.', 'Prüfe, ob Home Assistant den Fernseher auch einschalten kann. LG und einige andere brauchen dafür eine kleine Automation; sie steht in der ganzen Anleitung.', 'Freiwillig: Füge die Spotify-Integration hinzu, dann geht „Musik“ auch bei ausgeschaltetem Fernseher. Sie braucht Spotify Premium.', 'Gib hier die Adresse ein, melde dich mit einem Administrator-Konto an und wähle den Fernseher und den Eingang dieses PCs.'] },
      gaming: { t: 'Vom Gaming-PC streamen', p: 'Die Spiele laufen auf dem Gaming-PC. Dieser PC zeigt nur das Bild und schickt deinen Controller hinüber.',
        get: ['Alle Spiele dieses PCs auf dem Fernseher, auch wenn dieser PC klein ist', 'Ein Druck weckt den Gaming-PC und öffnet Steam Big Picture', 'Die Xbox-Taste öffnet mitten im Spiel das Schnellmenü', 'Die Moonlight-Kachel öffnet jede andere App des PCs'],
        do: ['Installiere auf dem Gaming-PC Apollo oder Sunshine. Öffne dort https://localhost:47990 und lege Benutzername und Passwort fest.', 'Installiere auf diesem PC Moonlight und öffne es. Wähle den Gaming-PC; Moonlight zeigt eine PIN.', 'Gib die PIN am Gaming-PC ein, auf der PIN-Seite von Apollo oder Sunshine.', 'Gib hier den Namen des Gaming-PCs ein, während er läuft, und wähle „Suchen“.', 'Zum späteren Wecken schalte Wake-on-LAN im BIOS und in den Windows-Einstellungen seiner Netzwerkkarte ein. Nimm ein Netzwerkkabel.'] },
      anime: { t: 'Deine Anime-Sammlung', p: 'Seanime ist ein kostenloses Programm, das deine Videodateien erkennt und deine AniList kennt. MPV spielt sie ab.',
        get: ['Neue und angefangene Folgen direkt auf der Startseite', 'Weiterschauen, wo du aufgehört hast, Openings mit A überspringen', 'Entdecken, Suche und eine Seite für jede Serie', 'Mit AniList: deine Listen, ein Kalender deiner Serien und Fortschritt, der sich von selbst aktualisiert'],
        do: ['Lade die Seanime-Zip für Windows herunter (nicht „Denshi“), entpacke sie in einen festen Ordner wie C:\\Seanime und starte seanime.exe.', 'Seanime öffnet sich im Browser unter http://127.0.0.1:43211. Wähle dort den Ordner deiner Sammlung und MPV als Player.', 'Anmelden: Klicke auf das Profilbild in der Seitenleiste, dann auf „Log in with AniList“ und „Get AniList token“. Erlaube es, kopiere den Token, füge ihn in Seanime ein und wähle „Continue“.', 'Installiere MPV. Trage in Seanime unter Settings › Desktop Media Player den Pfad von mpv.exe ein.', 'Wähle hier denselben Ordner und seanime.exe. Ab dann startet Couch OS Seanime von selbst.'] },
    },
    steps: ['Willkommen', 'Dieser PC', 'Fernseher', 'Gaming-PC', 'Anime', 'Kacheln', 'Fertig'],
    keys: 'A oder Enter wählt · B oder Esc geht zurück · Pfeile bewegen',
    next: 'Weiter', back: 'Zurück', start: 'Einrichten', found: 'Installiert', missing: 'Nicht installiert', get: 'Download-Seite',
    welT: 'Dein PC, gemacht fürs Sofa', welP: 'Das dauert etwa fünf Minuten. Fernsehsteuerung, Gaming-PC und Anime sind freiwillig, und du kannst die Einrichtung später in den Einstellungen wiederholen.',
    pcT: 'Dieser PC', pcP: 'Das ist der PC, der an deinem Fernseher hängt.',
    auto: 'Mit Windows starten', autoS: 'Couch OS öffnet sich gleich nach der Anmeldung',
    dev: 'Name in Spotify', devS: 'So heißt dieser PC unter „Mit einem Gerät verbinden“',
    tvT: 'Fernseher steuern', tvP: 'Mit Home Assistant kann Couch OS deinen Fernseher ein- und ausschalten, den Eingang wechseln und die Lautstärke regeln. Ohne geht alles andere trotzdem, und die Lautstärke ist die von Windows.',
    tvUse: 'Home Assistant verwenden', tvUseS: 'Dein Fernseher muss dort schon eingerichtet sein',
    haUrl: 'Adresse', haUrlS: 'Wie in deinem Browser', haGo: 'Anmelden', haAgain: 'Neu anmelden',
    haWait: 'Melde dich im gerade geöffneten Fenster bei Home Assistant an. Diese Seite macht von selbst weiter.', haOk: 'Verbunden',
    haErr: { unreachable: 'Unter dieser Adresse antwortet kein Home Assistant. Prüfe sie und versuche es noch einmal.', address: 'Das ist keine Internetadresse.', service: 'Der Couch-OS-Dienst ist nicht gestartet. Starte den PC neu und versuche es noch einmal.', locked: 'Diese Einrichtung ist in setup.json gesperrt.' },
    tvPick: 'Welcher Fernseher', tvNone: 'Home Assistant kennt noch keinen Fernseher. Füge ihn dort hinzu und komm dann zurück.', input: 'Dieser PC hängt an', inputS: 'Name des Eingangs wie am Fernseher', spot: 'Spotify', spotNone: 'Keins',
    gpT: 'Vom Gaming-PC streamen', gpP: 'Steht in einem anderen Zimmer ein stärkerer PC, kann Couch OS ihn wecken und seine Spiele mit Moonlight streamen. Auf dem PC muss Sunshine oder Apollo laufen.',
    gpUse: 'Ich habe einen Gaming-PC', gpUseS: 'Er ist im selben Heimnetz', gpHost: 'Sein Name oder seine IP-Adresse', gpHostS: 'Schalte ihn für die Einrichtung ein', gpFind: 'Suchen',
    gpOk: (ip, mac) => `Gefunden unter ${ip}` + (mac ? ', kann über das Netzwerk geweckt werden' : ', aber ohne Hardware-Adresse, er kann also nicht geweckt werden'), gpNo: 'Unter diesem Namen ist nichts zu finden. Ist er eingeschaltet?', gpHalf: 'Der PC antwortet, Sunshine oder Apollo aber nicht. Starte es dort und versuche es noch einmal.',
    gpApp: 'App, die startet', gpAppS: 'Genau wie sie in Sunshine oder Apollo heißt', gpPair: 'Einmal koppeln: Moonlight öffnen, den PC wählen und die PIN in Sunshine oder Apollo eingeben.', ml: 'Moonlight auf diesem PC',
    anT: 'Deine Anime-Sammlung', anP: 'Die Anime-Kachel zeigt deine AniList und spielt die Dateien aus deiner eigenen Sammlung mit Seanime und MPV.',
    anUse: 'Anime-Kachel zeigen', anUseS: 'Braucht Seanime und MPV auf diesem PC', anDir: 'Ordner der Sammlung', anExe: 'Seanime', pick: 'Wählen', none: 'Noch nicht gewählt',
    tiT: 'Wähle deine Kacheln', tiP: 'Auf der Startseite kannst du sie jederzeit umordnen, umbenennen und ergänzen.',
    needs: { musik: 'Braucht die Spotify-App', youtube: 'Läuft im Browser', youtubeOk: 'Mit VacuumTube', prime: 'Öffnet die App auf dem Fernseher', primeWeb: 'Läuft im Browser', netflix: 'Eingebaut, mit Controller bedienbar', gaming: 'Streamt von deinem Gaming-PC', moonlight: 'Alle Apps deines Gaming-PCs', livetv: 'Pluto TV, kostenlos im Browser', anime: 'Deine Sammlung' },
    vt: 'VacuumTube', vtS: 'Nicht installiert. Bringt YouTube für Fernseher',
    fiT: 'Bereit', fiP: 'Couch OS speichert deine Auswahl und startet neu.', fiHa: 'Es legt eigene Skripte in Home Assistant an. Ihre Namen beginnen mit „couchos_“; deine eigenen bleiben unverändert.', save: 'Einrichtung abschließen', saving: 'Wird gespeichert …',
    done: 'Gespeichert. Couch OS startet jetzt.', part: e => 'Gespeichert, aber Home Assistant hat nicht jedes Skript angenommen (' + e + '). Dafür braucht es ein Administrator-Konto; wiederhole die Einrichtung damit.',
    sum: ['Fernseher', 'Gaming-PC', 'Anime', 'Kacheln'], off: 'Nicht verwendet',
  },
};
const HOW = { 2: 'tv', 3: 'gaming', 4: 'anime' };   // steps with an explanation behind "How it works"
const TILES = [['gaming', 'Gaming'], ['musik', 'Music', 'Musik'], ['youtube', 'YouTube'], ['netflix', 'Netflix'], ['prime', 'Prime Video'], ['anime', 'Anime'], ['moonlight', 'Moonlight'], ['livetv', 'Live TV', 'Live-TV']];

let d = { programs: {}, tiles: [] }, S = null, tiles = new Set(['gaming', 'musik', 'youtube', 'netflix', 'prime', 'anime']), autostart = true;
let step = 0, help = false, msg = null, busy = false, ha = null, waiting = 0, finished = false;
const L = () => TX[S && S.lang === 'de' ? 'de' : 'en'];

// ---------- pieces ----------
const btn = (id, label, cls = '', off = false) => `<button class="btn ${cls}" id="${id}"${off ? ' disabled' : ''}>${esc(label)}</button>`;
const toggle = (id, label, sub, on) => `<button class="row" id="${id}" aria-pressed="${!!on}"><span>${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</span><i class="sw"></i></button>`;
const row = (label, sub, right, cls = '') => `<div class="row"><span>${esc(label)}${sub ? `<small class="${cls}">${esc(sub)}</small>` : ''}</span>${right}</div>`;
const input = (id, label, v, ph) => `<input id="${id}" value="${esc(v)}" placeholder="${esc(ph || '')}" spellcheck="false" autocomplete="off" aria-label="${esc(label)}">`;
const chips = (id, list, cur) => `<div class="chips" data-chips="${id}">${list.map(([v, n]) => `<button id="${id}-${esc(v)}" data-v="${esc(v)}" aria-pressed="${v === cur}">${esc(n)}</button>`).join('')}</div>`;
const app = (name, key, sub) => row(name, d.programs[key] ? L().found : sub || L().missing, d.programs[key] ? '' : btn('get-' + key, L().get), d.programs[key] ? 'ok' : '');
const nav = (ok = true, label) => `<div class="act">${btn('next', label || L().next, 'main', !ok || busy)}${step ? btn('back', L().back) : ''}${HOW[step] ? btn('help', L().help) : ''}</div>`;
const note = () => (msg ? `<p class="msg${msg.ok ? ' ok' : ''}" role="status">${esc(msg.t)}</p>` : '');
const tvOf = () => ha && ha.tvs.find(t => t.id === S.ha.tv);
const tileFits = id => (id === 'gaming' || id === 'moonlight' ? S.gaming.enabled : id === 'anime' ? S.anime.enabled : true);
const tileOn = id => tiles.has(id) && tileFits(id);
const tileName = ([, en, de]) => (S.lang === 'de' && de) || en;

function viewTv() {
  const on = S.ha.enabled, tv = tvOf(), inputs = ((tv && tv.inputs) || []).filter(x => /hdmi|^pc/i.test(x));
  let rows = toggle('haUse', L().tvUse, L().tvUseS, on);
  if (on) rows += row(L().haUrl, ha ? L().haOk : L().haUrlS, `<div class="act">${input('haUrl', L().haUrl, S.ha.url, 'http://homeassistant.local:8123')}${btn('haGo', ha ? L().haAgain : L().haGo, '', busy)}</div>`, ha ? 'ok' : '');
  if (on && ha) {
    rows += ha.tvs.length ? row(L().tvPick, '', chips('tv', ha.tvs.map(t => [t.id, t.name]), S.ha.tv)) : row(L().tvNone, '', '');
    // a TV that is off often reports no inputs: then the name is typed
    if (tv) rows += inputs.length ? row(L().input, '', chips('input', inputs.map(x => [x, x]), S.ha.input)) : row(L().input, L().inputS, input('inputTxt', L().input, S.ha.input, 'HDMI 1'));
    if (ha.spotify.length) rows += row(L().spot, '', chips('spotify', [...ha.spotify.map(t => [t.id, t.name]), ['', L().spotNone]], S.ha.spotify));
  }
  return `<h1>${L().tvT}</h1><p>${L().tvP}</p><div class="rows">${rows}</div>${note()}${nav(!on || !!(tv && S.ha.input))}`;
}
function viewGaming() {
  const on = S.gaming.enabled;
  let rows = toggle('gpUse', L().gpUse, L().gpUseS, on);
  if (on) rows += row(L().gpHost, L().gpHostS, `<div class="act">${input('host', L().gpHost, S.gaming.host, 'GAMING-PC')}${btn('find', L().gpFind, '', busy)}</div>`) +
    row(L().gpApp, L().gpAppS, input('app', L().gpApp, S.gaming.app)) + app(L().ml, 'moonlight');
  return `<h1>${L().gpT}</h1><p>${L().gpP}</p><div class="rows">${rows}</div>${note()}${on && d.programs.moonlight && !msg ? `<p>${L().gpPair}</p>` : ''}${nav(!on || !!S.gaming.host)}`;
}
function viewAnime() {
  const on = S.anime.enabled, exe = S.anime.seanime_exe;
  let rows = toggle('anUse', L().anUse, L().anUseS, on);
  if (on) rows += row(L().anDir, S.anime.dir || L().none, btn('pickDir', L().pick)) + row(L().anExe, exe || L().missing, `<div class="act">${exe ? '' : btn('get-seanime', L().get)}${btn('pickExe', L().pick)}</div>`) + app('MPV', 'mpv', L().mpvS);
  return `<h1>${L().anT}</h1><p>${L().anP}</p><div class="rows">${rows}</div>${nav(!on || !!S.anime.dir)}`;
}
function viewTiles() {
  const n = L().needs, P = d.programs;
  const list = TILES.filter(t => tileFits(t[0])).map(t => {
    const id = t[0], sub = id === 'youtube' && P.vacuumtube ? n.youtubeOk : id === 'prime' && !S.ha.enabled ? n.primeWeb : id === 'musik' && P.spotify ? 'Spotify' : n[id];
    return toggle('tile-' + id, tileName(t), sub, tiles.has(id));
  });
  return `<h1>${L().tiT}</h1><p>${L().tiP}</p><div class="rows two">${list.join('')}</div>${P.vacuumtube || !tiles.has('youtube') ? '' : `<div class="rows">${app(L().vt, 'vacuumtube', L().vtS)}</div>`}${nav(TILES.some(t => tileOn(t[0])))}`;
}
function viewFinish() {
  const tv = tvOf(), vals = [S.ha.enabled ? (tv ? tv.name : S.ha.tv) + ', ' + S.ha.input : L().off, S.gaming.enabled ? S.gaming.host + ', ' + S.gaming.app : L().off, S.anime.enabled ? S.anime.dir : L().off,
    TILES.filter(t => tileOn(t[0])).map(tileName).join(', ')];
  return `<h1>${L().fiT}</h1><p>${L().fiP}${S.ha.enabled ? ' ' + L().fiHa : ''}</p><div class="rows">${vals.map((v, i) => row(L().sum[i], v, '')).join('')}</div>${note()}${finished ? '' : nav(true, busy ? L().saving : L().save)}`;
}
function viewHelp() {
  const h = L().how[HOW[step]];
  return `<h1>${esc(h.t)}</h1><p>${esc(h.p)}</p><div class="how"><section><h2>${L().unlocks}</h2><ul>${h.get.map(x => `<li>${esc(x)}</li>`).join('')}</ul></section>
    <section><h2>${L().stepsT}</h2><ol>${h.do.map(x => `<li>${esc(x)}</li>`).join('')}</ol></section></div><div class="act">${btn('helpBack', L().back, 'main')}${btn('get-guide-' + HOW[step], L().guide)}</div>`;
}
const VIEWS = [
  () => `<h1 class="big">${L().welT}</h1><p>${L().welP}</p>${nav(true, L().start)}`,
  () => `<h1>${L().pcT}</h1><p>${L().pcP}</p><div class="rows">${toggle('auto', L().auto, L().autoS, autostart)}${row(L().dev, L().devS, input('device', L().dev, S.device || d.pc))}</div>${nav()}`,
  viewTv, viewGaming, viewAnime, viewTiles, viewFinish,
];

// ---------- drawing and focus ----------
let drawn = -1;
function draw(focusId) {
  const keep = focusId || (document.activeElement && document.activeElement.id), m = $('main');
  const view = step + (help ? '?' : '');
  m.classList.toggle('still', drawn === view); drawn = view; document.body.classList.toggle('help', help);
  document.documentElement.lang = S.lang;
  m.innerHTML = help ? viewHelp() : VIEWS[step]();
  $('keys').textContent = L().keys;
  $('steps').innerHTML = L().steps.map((n, i) => `<li class="${i < step ? 'done' : ''}"${i === step ? ' aria-current="step"' : ''}>${esc(n)}</li>`).join('');
  document.querySelectorAll('#lang button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === S.lang)));
  const el = keep && $(keep), next = $('next');
  (el && !el.disabled ? el : next && !next.disabled ? next : focusables()[0] || document.body).focus();
}
const focusables = () => [...document.querySelectorAll('#main button:not([disabled]), #main input, #lang button')];
// the nearest control in that direction, judged by where it is on screen
function move(dir) {
  const cur = document.activeElement, all = focusables();
  if (!all.includes(cur)) { if (all[0]) all[0].focus(); return; }
  const c = cur.getBoundingClientRect(), v = dir === 'up' || dir === 'down', s = dir === 'up' || dir === 'left' ? -1 : 1;
  let best = null, score = Infinity;
  for (const e of all) {
    if (e === cur) continue;
    const r = e.getBoundingClientRect();
    const along = v ? s * (r.top + r.bottom - c.top - c.bottom) / 2 : s > 0 ? r.left - c.right : c.left - r.right;
    if (along < (v ? Math.min(r.height, c.height) / 2 : -2)) continue;
    const gap = v ? Math.max(0, r.left - c.right, c.left - r.right) : Math.max(0, r.top - c.bottom, c.top - r.bottom);
    if (!v && gap > 0) continue;
    const q = along + gap * 2 + (v ? Math.abs(r.left - c.left) * .05 : 0);
    if (q < score) { score = q; best = e; }
  }
  if (best) { best.focus(); if (best.select) best.select(); }
}
function go(n) {
  if (n < 0 || n >= VIEWS.length || busy || finished) return;
  step = n; help = false; msg = null; clearTimeout(waiting); draw('next');
}

// ---------- actions ----------
async function haConnect() {
  busy = true; msg = null; ha = null; draw();
  let ok = false;
  try { await invoke('wiz_ha_connect', { url: S.ha.url }); ok = true; msg = { t: L().haWait, ok: true }; }
  catch (e) { msg = { t: L().haErr[e] || String(e) }; }
  busy = false; draw('haGo');
  if (ok) haPoll();
}
async function haPoll(quiet) {
  clearTimeout(waiting);
  try {
    const r = await invoke('wiz_ha_entities');
    if (r.signedIn) {
      ha = r; msg = null;
      if (!tvOf()) { S.ha.tv = r.tvs.length ? r.tvs[0].id : ''; S.ha.input = ''; }
      const tv = tvOf();
      if (tv && !S.ha.input && /hdmi|^pc/i.test(tv.input || '')) S.ha.input = tv.input;
      if (!r.spotify.some(x => x.id === S.ha.spotify)) S.ha.spotify = r.spotify.length ? r.spotify[0].id : '';
      if (step === 2 && !help) draw(quiet ? null : 'next');
      return;
    }
  } catch (e) { /* the service is starting or Home Assistant is busy: ask again */ }
  if (!quiet && step === 2) waiting = setTimeout(haPoll, 1500);
}
async function findPc() {
  busy = true; msg = null; draw();
  try {
    const r = await invoke('wiz_find_pc', { host: S.gaming.host });
    S.gaming.ip = r.ip; S.gaming.mac = r.mac || '';
    msg = r.up ? { t: L().gpOk(r.ip, r.mac), ok: true } : { t: r.mac ? L().gpHalf : L().gpNo };
  } catch (e) { msg = { t: L().gpNo }; }
  busy = false; draw(msg.ok ? 'next' : 'find');
}
async function save() {
  busy = true; msg = null; draw();
  if (S.device === d.pc) S.device = '';
  if (d.programs.moonlight) S.gaming.moonlight = d.programs.moonlight;
  try {
    const r = await invoke('wiz_save', { setup: S, tiles: TILES.map(t => t[0]).filter(tileOn), autostart });
    finished = true; msg = { t: r.failed ? L().part(r.failed) : L().done, ok: !r.failed };
  } catch (e) { msg = { t: L().haErr[e] || String(e) }; }
  busy = false; draw();
}
async function pick(kind, set) { const p = await invoke('wiz_pick', { kind }); if (p) { set(p); draw(); } }

document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled || !S) return;
  const id = b.id, box = b.closest('[data-chips]');
  if (b.dataset.lang) { S.lang = b.dataset.lang; draw(); b.focus(); return; }
  if (box) {
    const k = box.dataset.chips; S.ha[k] = b.dataset.v;
    if (k === 'tv') { const t = tvOf(); S.ha.input = t && /hdmi|^pc/i.test(t.input || '') ? t.input : ''; }
    draw(); return;
  }
  if (id === 'next') { if (step === VIEWS.length - 1) save(); else go(step + 1); return; }
  if (id === 'back') { go(step - 1); return; }
  if (id === 'help' || id === 'helpBack') { help = id === 'help'; draw(help ? 'helpBack' : 'help'); return; }
  if (id === 'haGo') { haConnect(); return; }
  if (id === 'find') { findPc(); return; }
  if (id === 'pickDir') { pick('folder', p => { S.anime.dir = p; }); return; }
  if (id === 'pickExe') { pick('exe', p => { S.anime.seanime_exe = p; }); return; }
  if (id.startsWith('get-')) { invoke('wiz_open', { what: id.slice(4) }); return; }
  if (id === 'auto') autostart = !autostart;
  else if (id === 'haUse') { S.ha.enabled = !S.ha.enabled; msg = null; if (S.ha.enabled && S.ha.url && !ha) haPoll(true); }
  else if (id === 'gpUse') { S.gaming.enabled = !S.gaming.enabled; msg = null; }
  else if (id === 'anUse') S.anime.enabled = !S.anime.enabled;
  else if (id.startsWith('tile-')) { const t = id.slice(5); if (!tiles.delete(t)) tiles.add(t); }
  draw();
});
document.addEventListener('input', e => {
  const v = e.target.value.trim(), id = e.target.id, next = $('next');
  if (id === 'device') S.device = v;
  else if (id === 'haUrl') S.ha.url = v;
  else if (id === 'inputTxt') { S.ha.input = v; next.disabled = !v; }
  else if (id === 'app') S.gaming.app = v;
  else if (id === 'host') { S.gaming.host = v; S.gaming.ip = S.gaming.mac = ''; next.disabled = !v; }
});
const goBack = () => { if (help) { help = false; draw('help'); } else go(step - 1); };
const enter = el => (el.id === 'haUrl' ? haConnect() : el.id === 'host' ? findPc() : move('down'));
function press(b) {
  const el = document.activeElement;
  if (['up', 'down', 'left', 'right'].includes(b)) move(b);
  else if (b === 'a') { if (el.tagName === 'INPUT') enter(el); else el.click(); }
  else if (b === 'b') goBack();
}
document.addEventListener('keydown', e => {
  document.body.classList.add('kbd');
  const el = document.activeElement, inp = el && el.tagName === 'INPUT';
  if (e.key === 'Escape') { e.preventDefault(); goBack(); return; }
  if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) press('a'); return; }   // a held key acts once
  const dir = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key];
  if (dir && !(inp && (dir === 'left' || dir === 'right'))) { e.preventDefault(); move(dir); }
});
T.event.listen('pad', e => { document.body.classList.add('kbd'); press(e.payload); });

// ---------- the evening behind it (ui/scenes.js, the same renderer as the home screen) ----------
Scenes.init($('scene'));
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const env = { date: new Date(), tod: 'dusk', wx: 'clear', scene: 'meadow' };
let last = -1e9;
(function loop(t) {
  if (t - last > 33 && !(calm.matches && last >= 0)) { last = t; Scenes.render(t / 1000, env); }
  requestAnimationFrame(loop);
})(0);

invoke('wiz_get').then(r => {
  d = r; S = r.setup;
  S.lang = S.lang === 'de' ? 'de' : 'en';
  if (!S.anime.seanime_exe) S.anime.seanime_exe = r.programs.seanime;
  if (r.tiles.length) { tiles = new Set(r.tiles); autostart = r.autostart; }   // run again: what is there now
  draw();
  if (S.ha.url) haPoll(true);
}).catch(e => { $('main').innerHTML = `<h1>Couch OS</h1><p class="msg">${esc(e)}</p>`; });
