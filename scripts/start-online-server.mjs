import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { attachRaceRoomHub } from '../server/raceRoomHub.mjs';

const PORT = Number(process.env.PORT || 4173);
const DIST_DIR = path.resolve(process.cwd(), 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const rawUrl = (req.url || '/').split('?')[0];
  const relPath = rawUrl === '/' ? '/index.html' : rawUrl;
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  let target = path.join(DIST_DIR, safePath);

  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(DIST_DIR, 'index.html');
  }
  if (!fs.existsSync(target)) {
    res.statusCode = 404;
    res.end('Run `pnpm build` first to generate dist/');
    return;
  }

  const ext = path.extname(target).toLowerCase();
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  fs.createReadStream(target).pipe(res);
});

attachRaceRoomHub(server);

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `[Peek & Claw Online Server] Listening on http://0.0.0.0:${PORT} (WebSocket Room Hub at /ws-room)`
  );
});
