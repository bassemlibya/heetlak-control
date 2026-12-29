// Local E2E helper: serve www/ and proxy /api/* to the local panel Worker (same-origin test).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', 'www');
const panelRoot = path.resolve(import.meta.dirname, '..', 'panel', 'public');
const port = Number(process.env.PORT || 3003);
const target = { host: '127.0.0.1', port: Number(process.env.API_PORT || 8798) };
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.ogg': 'audio/ogg' };

http.createServer((req, res) => {
  if (req.url.startsWith('/api/')) {
    const headers = Object.assign({}, req.headers, { host: target.host + ':' + target.port });
    delete headers['content-length'];
    const pr = http.request({ host: target.host, port: target.port, path: req.url, method: req.method, headers }, (pres) => {
      res.writeHead(pres.statusCode, pres.headers);
      pres.pipe(res);
    });
    pr.on('error', (e) => { res.writeHead(502, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'bad_gateway' })); });
    req.pipe(pr);
    return;
  }
  let p = req.url.split('?')[0];
  let base = root;
  if (p === '/__panel' || p.startsWith('/__panel/')) { base = panelRoot; p = p.slice('/__panel'.length) || '/'; }
  let file = path.join(base, p === '/' ? 'index.html' : decodeURIComponent(p));
  if (!file.startsWith(base)) { res.writeHead(403); res.end(); return; }
  readFile(file).then((buf) => {
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  }).catch(() => { res.writeHead(404); res.end('not found'); });
}).listen(port, '0.0.0.0', () => console.log('e2e server on ' + port + ' -> api ' + target.port));
