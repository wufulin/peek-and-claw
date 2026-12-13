# Deployment Guide

**Fluffyland** is designed so **solo play & Solo vs AI Race are 100% static** (zero backend cost, infinite CDN scale), while **1v1 Online Room Codes** run on a tiny standalone Node WebSocket hub (`/ws-room`).

## Recommended Architecture (Lowest Cost + Highest Reliability)

| Layer | Recommended Hosts | Cost Profile | What It Serves |
| :--- | :--- | :--- | :--- |
| **Static Frontend (HTTPS)** | **Vercel** or **Cloudflare Pages** | Free tier handles launch traffic spikes | Vite app, Three.js, Rapier3D WASM, bundled MediaPipe model (`public/mediapipe/`), Solo & AI Race |
| **1v1 Online Room Hub (WSS)** | **Fly.io** or **Railway** | ~$0 idle on Fly.io (`auto_stop_machines`) / low-cost Hobby on Railway | `/ws-room` WebSocket relay & authoritative 10Hz match clock + `/healthz` |

> **Why HTTPS matters:** Modern browsers restrict `navigator.mediaDevices.getUserMedia` (webcam head tracking) to `localhost` and `https://` origins. Both Vercel and Cloudflare Pages provision HTTPS automatically, and `vercel.json` / `public/_headers` include `Permissions-Policy: camera=(self)`.

---

## 1. Deploy the Online 1v1 Room Hub (Optional for Solo, Required for 4-Char Room Codes)

Deploy the WebSocket hub first so you have its public `wss://` URL ready when configuring the static frontend.

### Option A: Fly.io (`fly.toml` included)

```bash
# 1. Install & login to flyctl (https://fly.io/docs/flyctl/install/)
fly auth login

# 2. Create the app (edit `app = "..."` in fly.toml to a globally unique name first)
fly apps create your-fluffyland-hub

# 3. Deploy the lightweight WS-only container (~50MB, Node 24 Alpine + `ws`)
fly deploy

# 4. IMPORTANT: keep exactly 1 machine so P1 and P2 share the in-memory room Map
fly scale count 1

# 5. Verify health endpoint
curl https://your-fluffyland-hub.fly.dev/healthz
```

Your WebSocket URL is:
```text
wss://your-fluffyland-hub.fly.dev/ws-room
```

> **Scale-to-zero behavior:** `fly.toml` sets `min_machines_running = 0` with `auto_start_machines = true`. When no matches are active, Fly pauses the VM (virtually $0 cost) and automatically wakes it in ~300ms when someone opens the 1v1 Online lobby.

### Option B: Railway (`railway.toml` included)

1. Go to [Railway](https://railway.app) → **New Project** → **Deploy from GitHub repo** → select `wufulin/peek-and-claw`.
2. Railway automatically detects `railway.toml` and `Dockerfile` (WS-only mode, `/healthz` health check, `numReplicas = 1`).
3. Open **Settings → Networking → Generate Domain** (e.g. `fluffyland-hub.up.railway.app`).
4. Verify `https://<your-domain>/healthz` returns `{"ok":true,"mode":"ws-only",...}`.

Your WebSocket URL is:
```text
wss://<your-domain>/ws-room
```

### Optional Security Hardening (Fly.io & Railway)

Once your static frontend domain is live, you can optionally lock down WebSocket upgrades to your domain(s) by setting:

```env
ALLOWED_ORIGINS=https://your-site.vercel.app,https://your-custom-domain.com
```

---

## 2. Deploy the Static Frontend (HTTPS)

### Option A: Vercel (`vercel.json` included)

1. Import `wufulin/peek-and-claw` in [Vercel](https://vercel.com/new).
2. Vercel auto-detects `vercel.json` (`pnpm install --frozen-lockfile`, `pnpm build`, output `dist/`) and `packageManager` (`pnpm@11.5.2`).
3. In **Project Settings → Environment Variables**, add:
   - `VITE_ROOM_WS_URL` = `wss://<your-hub-domain>/ws-room` *(leave blank if deploying Solo + AI only)*
   - `VITE_SITE_URL` = `https://<your-custom-domain>` *(optional — Vercel automatically sets `VERCEL_PROJECT_PRODUCTION_URL`, which `vite.config.ts` uses to rewrite `og:image` / `twitter:image` to absolute HTTPS URLs)*
4. Click **Deploy**.

### Option B: Cloudflare Pages (`public/_headers` included)

1. Open **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git** and choose `wufulin/peek-and-claw`.
2. Configure build settings:
   - **Build command:** `pnpm build`
   - **Build output directory:** `dist`
3. Add **Environment Variables**:
   - `NODE_VERSION` = `22` (or `24`)
   - `VITE_ROOM_WS_URL` = `wss://<your-hub-domain>/ws-room` *(optional)*
   - `VITE_SITE_URL` = `https://<your-custom-domain>` *(optional — Cloudflare automatically provides `CF_PAGES_URL`)*
4. Click **Save and Deploy**. `public/_headers` is copied into `dist/_headers` automatically, setting `Permissions-Policy: camera=(self)`, WASM MIME headers, and immutable asset caching.

---

## 3. Alternative: Single-Container All-in-One Deployment

If you prefer hosting both the static frontend and `/ws-room` on a single Fly.io / Railway / Docker host (zero CORS or `VITE_ROOM_WS_URL` config needed):

```bash
docker build --build-arg BUILD_STATIC=true -t fluffyland-all-in-one .
docker run -p 4173:4173 fluffyland-all-in-one
```

Or on Fly.io, change `BUILD_STATIC = "true"` and `SERVE_STATIC = "true"` in `fly.toml`, then run `fly deploy`.

---

## 4. Post-Deploy Launch Checklist

Before posting on X, Hacker News, or Reddit:

1. **Test on a real laptop over HTTPS**:
   - Confirm the onboarding card appears in English by default (and switches cleanly to 中文).
   - Confirm **Enable Webcam (Best 3D)** loads the local MediaPipe model with zero console errors.
   - Confirm **Play with Mouse / Trackpad** works smoothly if webcam permission is denied.
   - Open two browser windows, press `V`, create a 4-char online room, and verify `UNIT 02` live peeking works over `wss://`.
2. **Verify Social Link Cards**:
   - Check `view-source:https://<your-live-url>/` and confirm `og:image` and `twitter:image` point to `https://<your-live-url>/assets/og-preview-<hash>.png`. Verify the PNG matches `public/og-preview.png` and the new challenge link uses the same 12-character SHA-256 prefix in `card`. Rebuilding with the previous image restores its previous URLs.
   - Test link unfurling on [opengraph.xyz](https://www.opengraph.xyz/) or by pasting into a private Discord/Slack channel.
3. **Update GitHub Repo & README**:
   - Set **GitHub Repo → About → Website** to your live HTTPS URL:
     ```bash
     gh repo edit wufulin/peek-and-claw --homepage "https://<your-live-url>"
     ```
   - Upload `public/og-preview.png` in **GitHub Repo → Settings → Social preview**.
   - Uncomment the **Play Live Demo** CTA at the top of `README.md` (and `README.zh-CN.md`) and swap the hero banner for your 20-second over-the-shoulder demo video!
