import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { attachRaceRoomHub } from '../server/raceRoomHub.mjs';

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '0.0.0.0';
const DIST_DIR = path.resolve(process.cwd(), 'dist');
const INDEX_HTML = path.join(DIST_DIR, 'index.html');
const SERVE_STATIC =
  process.env.SERVE_STATIC === 'false'
    ? false
    : fs.existsSync(INDEX_HTML);

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const startedAtMs = Date.now();

/** @type {ReturnType<typeof attachRaceRoomHub> | null} */
let hub = null;

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

const server = http.createServer((req, res) => {
  const rawUrl = (req.url || '/').split('?')[0];

  if (rawUrl === '/healthz' || rawUrl === '/health') {
    const stats =
      hub && typeof hub.getHubStats === 'function'
        ? hub.getHubStats()
        : { activeRooms: 0, activeConnections: 0 };
    sendJson(res, 200, {
      ok: true,
      service: 'fluffyland-race-hub',
      mode: SERVE_STATIC ? 'fullstack' : 'ws-only',
      wsPath: '/ws-room',
      activeRooms: stats.activeRooms,
      activeConnections: stats.activeConnections,
      uptimeSec: Math.floor((Date.now() - startedAtMs) / 1000),
    });
    return;
  }

  if (!SERVE_STATIC) {
    if (rawUrl === '/') {
      sendJson(res, 200, {
        ok: true,
        service: 'fluffyland-race-hub',
        mode: 'ws-only',
        wsPath: '/ws-room',
        healthPath: '/healthz',
      });
      return;
    }
    sendJson(res, 404, { ok: false, error: 'Not found' });
    return;
  }

  const relPath = rawUrl === '/' ? '/index.html' : rawUrl;
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  let target = path.join(DIST_DIR, safePath);

  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = INDEX_HTML;
  }
  if (!fs.existsSync(target)) {
    res.statusCode = 404;
    res.end('Run `pnpm build` first to generate dist/');
    return;
  }

  const ext = path.extname(target).toLowerCase();
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  res.setHeader('Permissions-Policy', 'camera=(self)');
  if (rawUrl.startsWith('/assets/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (rawUrl.startsWith('/mediapipe/')) {
    res.setHeader('Cache-Control', 'public, max-age=2592000');
  } else if (ext === '.html') {
    res.setHeader('Cache-Control', 'no-cache');
  }
  fs.createReadStream(target).pipe(res);
});

hub = attachRaceRoomHub(server, { allowedOrigins: ALLOWED_ORIGINS });

server.listen(PORT, HOST, () => {
  console.log(
    `[Fluffyland Online Server] Listening on http://${HOST}:${PORT} ` +
      `(mode=${SERVE_STATIC ? 'fullstack' : 'ws-only'}, ws=/ws-room, health=/healthz)`
  );
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Fluffyland Online Server] Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
