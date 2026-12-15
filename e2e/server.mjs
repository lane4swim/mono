// Statischer Server für apps/web mit Weiterleitung von /api, /auth und
// /health an die API. Die Web-App spricht die API ohne Basis-URL an
// (gleicher Ursprung), so wie hinter dem Reverse Proxy im Betrieb.
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../apps/web');
const PROXY_PREFIXES = ['/api/', '/auth/', '/health'];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function proxy(req, res, apiOrigin) {
  const target = new URL(req.url, apiOrigin);
  const upstream = http.request(target, {
    method: req.method,
    headers: { ...req.headers, host: target.host },
  }, (up) => {
    res.writeHead(up.statusCode ?? 502, up.headers);
    up.pipe(res);
  });
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
    res.end('API nicht erreichbar');
  });
  req.pipe(upstream);
}

async function serveStatic(req, res) {
  const { pathname } = new URL(req.url, 'http://localhost');
  const relative = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  const file = path.resolve(WEB_ROOT, '.' + relative);
  // Nur Dateien unterhalb von apps/web ausliefern.
  if (!file.startsWith(WEB_ROOT + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error('kein Dateipfad');
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('nicht gefunden');
  }
}

export function startWebServer({ port, apiOrigin }) {
  const server = http.createServer((req, res) => {
    if (PROXY_PREFIXES.some((p) => req.url.startsWith(p))) proxy(req, res, apiOrigin);
    else serveStatic(req, res);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.E2E_WEB_PORT ?? 5180);
  const apiOrigin = process.env.E2E_API_ORIGIN ?? 'http://127.0.0.1:3100';
  await startWebServer({ port, apiOrigin });
  console.log(`E2E-Webserver auf http://127.0.0.1:${port} (API: ${apiOrigin})`);
}
