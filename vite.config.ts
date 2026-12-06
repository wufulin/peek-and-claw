import { defineConfig } from 'vite';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
// @ts-expect-error ESM server module shared with standalone launcher
import { attachRaceRoomHub } from './server/raceRoomHub.mjs';

/**
 * Serve MediaPipe WASM files directly from node_modules during dev
 * and copy them into dist/mediapipe/wasm during production build,
 * avoiding CDN latency/flakiness for WASM runtime binaries.
 */
function mediapipeWasmPlugin() {
  const wasmSrcDir = path.resolve(
    process.cwd(),
    'node_modules/@mediapipe/tasks-vision/wasm'
  );
  const urlPrefix = '/mediapipe/wasm/';

  return {
    name: 'mediapipe-wasm-local',
    configureServer(server: {
      middlewares: {
        use: (
          fn: (
            req: { url?: string },
            res: {
              statusCode: number;
              setHeader: (k: string, v: string) => void;
              end: (buf: Buffer) => void;
            },
            next: () => void
          ) => void
        ) => void;
      };
    }) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.startsWith(urlPrefix)) {
          next();
          return;
        }
        const rel = req.url.slice(urlPrefix.length).split('?')[0];
        const safeName = path.basename(rel);
        const filePath = path.join(wasmSrcDir, safeName);
        if (!fs.existsSync(filePath)) {
          next();
          return;
        }
        if (safeName.endsWith('.wasm')) {
          res.setHeader('Content-Type', 'application/wasm');
        } else if (safeName.endsWith('.js')) {
          res.setHeader('Content-Type', 'application/javascript');
        }
        res.statusCode = 200;
        res.end(fs.readFileSync(filePath));
      });
    },
    closeBundle() {
      if (!fs.existsSync(wasmSrcDir)) return;
      const outDir = path.resolve(process.cwd(), 'dist/mediapipe/wasm');
      fs.mkdirSync(outDir, { recursive: true });
      for (const file of fs.readdirSync(wasmSrcDir)) {
        fs.copyFileSync(path.join(wasmSrcDir, file), path.join(outDir, file));
      }
    },
  };
}

function raceRoomWsPlugin() {
  return {
    name: 'peek-claw-race-room-ws',
    configureServer(server: { httpServer: http.Server | null }) {
      if (server.httpServer) {
        attachRaceRoomHub(server.httpServer);
      }
    },
    configurePreviewServer(server: { httpServer: http.Server | null }) {
      if (server.httpServer) {
        attachRaceRoomHub(server.httpServer);
      }
    },
  };
}

export default defineConfig({
  plugins: [mediapipeWasmPlugin(), raceRoomWsPlugin()],
  server: {
    port: 5173,
    host: true,
  },
});
