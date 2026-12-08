// Tiny static server that mimics GitHub Pages: the app lives under /debrief/.
// Usage: node tools/serve.mjs [port]   ->  http://localhost:4173/debrief/
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || process.env.PORT || 4173);
const BASE = '/debrief/';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
};
const ALLOWED = /^(index\.html|sw\.js|manifest\.webmanifest|css\/[\w.-]+|js\/[\w.-]+|icons\/[\w.-]+)$/;

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/' || url.pathname === '/debrief') { res.writeHead(302, { location: BASE }); return res.end(); }
  if (!url.pathname.startsWith(BASE)) { res.writeHead(404); return res.end('not found'); }
  let rel = decodeURIComponent(url.pathname.slice(BASE.length)) || 'index.html';
  rel = normalize(rel).replace(/\\/g, '/');
  if (!ALLOWED.test(rel)) { res.writeHead(404); return res.end('not found'); }
  try {
    const file = join(root, rel);
    await stat(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404); res.end('not found');
  }
}).listen(port, () => console.log(`Debrief on http://localhost:${port}${BASE}`));
