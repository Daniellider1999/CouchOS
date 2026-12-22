// The interface in a normal browser, with demo data instead of the launcher: node dev/serve.mjs, then http://localhost:8790
//   /?ha=0        without Home Assistant        /?pc=0   without a gaming PC       /?anime=0  without the Anime tile
//   /?music=1     Spotify is playing            /?lang=de                         /setup.html the setup wizard
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), port = +(process.argv[2] || 8790);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.jpg': 'image/jpeg', '.avif': 'image/avif', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };
http.createServer((q, r) => {
  const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), dir = u.startsWith('/dev/') ? root : u === '/tiles.json' ? path.join(root, 'src-tauri', 'defaults') : path.join(root, 'ui');
  const f = path.normalize(path.join(dir, u === '/' ? 'index.html' : u));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  let b = fs.readFileSync(f);
  if (f.endsWith('.html')) b = b.toString().replace('<head>', '<head><script src="/dev/demo.js"></script>');
  r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(b);
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
