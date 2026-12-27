// Stands in for the Rust side (window.__TAURI__) with invented shows, songs and devices. Loaded by dev/serve.mjs only.
(() => {
  const q = new URLSearchParams(location.search), on = k => q.get(k) !== '0', A = n => `/dev/art/${n}.jpg`, now = Date.now() / 1000;
  const lang = q.get('lang') || 'en', HA = on('ha'), PC = on('pc'), ANIME = on('anime'), MUSIC = q.get('music') === '1';
  if (!location.pathname.includes('setup')) window.COUCH_SETUP = { lang, device: 'LIVINGROOM', home: 'C:\\CouchOS', input: 'HDMI 1', ha: HA, pc: PC, pcName: 'Gaming PC', anime: ANIME, animeDir: 'D:\\Anime', downloads: false, locked: false };
  const SHOWS = [['Lantern Road', 'c-town-dusk', 'Adventure'], ['The Last Cartographer', 'c-ruins-dawn', 'Fantasy'], ['Salt and Cedar', 'c-meadow-dusk', 'Slice of Life'], ['Winterlight', 'c-town-snow', 'Drama'], ['Quiet Orbit', 'c-ruins-night', 'Sci-Fi'],
    ['Harbor of Glass', 'c-town-night', 'Mystery'], ['Where the Wind Sleeps', 'c-meadow-day', 'Adventure'], ['Rain Over Hanamura', 'c-town-rain', 'Romance'], ['Stone Choir', 'c-ruins-dusk', 'Fantasy'], ['First Frost', 'c-meadow-snow', 'Drama'], ['Moss and Iron', 'c-ruins-fog', 'Action'], ['Early Train', 'c-town-dawn', 'Slice of Life']];
  const EP = ['The Bridge at Dusk', 'North of the Map', 'Smoke and Pine'];
  const it = i => ({ id: 100 + i, title: SHOWS[i][0], ep: [7, 4, 10][i], epTitle: EP[i], cover: A(SHOWS[i][1]), still: A(SHOWS[i][1]), banner: A(SHOWS[i][1]), color: '#b8793f', unwatched: i ? 1 : 2, ageH: 5 + i * 30, fresh: true, path: 'x' });
  const media = i => { const s = SHOWS[i % SHOWS.length]; return { id: 100 + i % SHOWS.length, title: s[0], cover: A(s[1]), banner: A(s[1]), color: '#b8793f', format: 'TV', year: 2026, season: 'FALL', episodes: 12, score: 74 + (i * 7) % 17, status: i % 3 ? 'FINISHED' : 'RELEASING', genres: [s[2]], progress: i % 5,
    description: 'A courier follows a line of lanterns over the mountains, and finds that somebody has been lighting them ahead of her.' }; };
  const row = (o, n = 10) => Array.from({ length: n }, (_, i) => media(i + o));
  const WIZ = { setup: { done: false, locked: false, lang, home: '', device: '', api_lan: false,
    ha: { enabled: false, url: '', tv: '', input: '', spotify: '', prefix: 'couchos_', scenes: {}, start_service: true },
    gaming: { enabled: false, name: 'Gaming PC', host: '', ip: '', mac: '', app: 'Steam Big Picture', moonlight: '' },
    anime: { enabled: false, dir: '', seanime: 'http://127.0.0.1:43211', seanime_exe: '', seanime_data: '', sort: false, downloads: false } },
    pc: 'LIVINGROOM', tiles: [], autostart: false, programs: { moonlight: 'C:\\Moonlight.exe', spotify: 'C:\\Spotify.exe', vacuumtube: '', seanime: 'C:\\Seanime\\seanime.exe', mpv: 'x', ffmpeg: 'x' } };
  const HIDE = [...(PC ? [] : ['gaming', 'moonlight']), ...(ANIME ? [] : ['anime'])];
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let signed = 0;
  const R = {
    get_config: async () => {
      const t = (await (await fetch('/tiles.json')).text()).replace(/\{\{PC_NAME_EN\}\}/g, 'the gaming PC').replace(/\{\{PC_NAME_DE\}\}/g, 'dem Gaming-PC').replace(/\{\{PC_APP\}\}/g, 'Steam Big Picture').replace(/\{\{[A-Z_]+\}\}/g, '');
      const tiles = JSON.parse(t).tiles.filter(x => !x.id.includes('@') && !HIDE.includes(x.id));
      return { tiles, all: tiles, presets: [] };
    },
    get_status: () => ({ service: true, update: q.get('update'), ha: HA, ts: 1, tv: HA ? 'on' : null, source: HA ? 'HDMI 1' : null, weather: HA ? 'partlycloudy' : null, gamepc: PC, stream: false, active: null, pads: [{ n: 1, kind: 'xbox', via: 'bt', bat: 'full', pct: 84, chg: false, addr: 'aa' }], spotify: MUSIC ? { state: 'playing', title: 'Slow Lanterns', artist: 'Paper Boats', source: 'LIVINGROOM' } : { state: 'idle' } }),
    anime_feed: () => ANIME ? ({ items: [it(0), it(1), it(2)], airing: [{ title: SHOWS[3][0], ep: 11, at: now + 86400, cover: A(SHOWS[3][1]) }, { title: SHOWS[4][0], ep: 9, at: now + 186400, cover: A(SHOWS[4][1]) }], later: [{ title: SHOWS[5][0], ep: 1, at: now + 9 * 86400, cover: A(SHOWS[5][1]) }, { title: SHOWS[6][0], ep: 1, at: now + 97 * 86400, cover: A(SHOWS[6][1]) }], notes: [], library: { shows: 13, files: 164 }, coming: [] }) : ({ items: [], airing: [], notes: [], library: {}, coming: [] }),
    anime_hub_home: () => ({ watching: row(0, 5), trending: row(3), season: row(5), seasonName: ['FALL', 2026], popular: row(2), top: row(4), movies: row(1), genres: ['Action', 'Drama', 'Fantasy'] }),
    anime_hub_media: a => ({ ...media(a.id - 100), relations: [], recommendations: row(4, 6), characters: [], studios: ['Paper Moon'], airing: null }),
    np_state: () => MUSIC ? { authed: true, device: 'LIVINGROOM', skew: 0, local: true, state: { state: 'playing', attributes: { media_title: 'Slow Lanterns', media_artist: 'Paper Boats', media_album_name: 'Evening Ferry', source: 'LIVINGROOM', media_position: 64, at_ms: Date.now(), media_duration: 213, entity_picture: 'a' } } } : { authed: true, device: 'LIVINGROOM', state: null },
    np_cover: () => A('c-meadow-dusk'), np_lyrics: () => null, jam_state: () => null,
    pads_view: () => [], pads_search: () => null, pads_forget: () => null, wallpapers: () => [], wallpaper_play: () => ({}),
    overlay_info: () => ({}), ov_volume: () => ({ level: 34, muted: false }), ui_ready: () => null, ui_log: () => null, launch_tile: () => '', anime_play: () => '', save_tiles: () => null, action: () => '',
    wiz_get: () => JSON.parse(JSON.stringify(WIZ)), wiz_ha_connect: async () => { await wait(500); signed = Date.now(); }, wiz_open: () => null, wiz_pick: () => 'D:\\Anime',
    wiz_ha_entities: () => signed && Date.now() - signed > 1200 ? { signedIn: true, tvs: [{ id: 'media_player.living_room_tv', name: 'Living room TV', inputs: ['HDMI 1', 'HDMI 2', 'HDMI 3', 'Live TV'], input: 'HDMI 1' }], spotify: [{ id: 'media_player.spotify', name: 'Spotify' }] } : { signedIn: false },
    wiz_find_pc: async () => { await wait(500); return { ip: '192.0.2.20', up: true, mac: '02:00:00:00:00:01' }; }, wiz_save: async () => { await wait(800); return { scripts: [], failed: null }; },
  };
  const L = window.EV = {};
  window.CALLS = [];
  window.__TAURI__ = {
    core: { convertFileSrc: p => p, invoke: async (k, a) => { CALLS.push([k, a]); if (k in R) return R[k](a || {}); throw 'demo: ' + k; } },
    event: { listen: (n, f) => { L[n] = f; return Promise.resolve(() => {}); } },
  };
  window.ERR = [];
  addEventListener('error', e => ERR.push(e.message + ' ' + e.filename + ':' + e.lineno));
  addEventListener('unhandledrejection', e => ERR.push('rejected: ' + ((e.reason && e.reason.stack) || e.reason)));
})();
