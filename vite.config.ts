import { defineConfig, type Plugin } from 'vite';
import { createHash } from 'node:crypto';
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

function resolvePublicSiteUrl(): string {
  const explicit = process.env.VITE_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProd) return `https://${vercelProd.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  const vercelPreview = process.env.VERCEL_URL?.trim();
  if (vercelPreview) return `https://${vercelPreview.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  const cfPages = process.env.CF_PAGES_URL?.trim();
  if (cfPages) return cfPages.replace(/\/+$/, '');
  return '';
}

// Cards and their images can be cached independently by social platforms.
function siteMetadataPlugin(): Plugin {
  const siteUrl = resolvePublicSiteUrl();
  const source = fs.readFileSync(new URL('./public/og-preview.png', import.meta.url));
  const revision = createHash('sha256').update(source).digest('hex').slice(0, 12);
  const fileName = `assets/og-preview-${revision}.png`;
  return {
    name: 'peek-claw-site-metadata',
    config() {
      return { define: { __CARD_REVISION__: JSON.stringify(revision) } };
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName, source });
    },
    transformIndexHtml(html, ctx) {
      if (ctx.server) return html;
      return {
        html: html.replaceAll('content="/og-preview.png"', `content="${siteUrl}/${fileName}"`),
        tags: siteUrl ? [{ tag: 'meta', attrs: { property: 'og:url', content: `${siteUrl}/` } }] : [],
      };
    },
  };
}

export default defineConfig({
  plugins: [mediapipeWasmPlugin(), raceRoomWsPlugin(), siteMetadataPlugin()],
  server: {
    port: 5173,
    host: true,
  },
});
