// For dev/smoke.ps1: offers the given installer once as a newer release. node dev/update-feed.mjs <setup.exe> [port]
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const file = readFileSync(process.argv[2]), port = +(process.argv[3] || 8791), name = 'CouchOS-9.9.9-setup.exe';
createServer((req, res) => {
  if (req.url === '/' + name) { res.end(file); setTimeout(() => process.exit(0), 3000); return; }
  res.end(JSON.stringify({ tag_name: 'v9.9.9', assets: [{ name, browser_download_url: `http://127.0.0.1:${port}/${name}`, digest: 'sha256:' + createHash('sha256').update(file).digest('hex') }] }));
}).listen(port, '127.0.0.1');
