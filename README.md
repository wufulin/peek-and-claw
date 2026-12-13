<div align="center">

<img src="docs/images/arcade.webp" alt="Fluffyland — Glasses-Free 3D Physics Claw Machine" width="840" />

# Fluffyland

**A glasses-free 3D arcade claw machine in your browser — powered by 100% local webcam head tracking, Robert Kooima off-axis projection, and real 120Hz Rapier3D physics.**

[![License: MIT](https://img.shields.io/badge/License-MIT-4ce3a8.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6.svg)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-0.174-000000.svg)](https://threejs.org/)
[![Rapier3D](https://img.shields.io/badge/Rapier3D-WASM%20120Hz-ff7b54.svg)](https://rapier.rs/)
[![CI](https://github.com/wufulin/peek-and-claw/actions/workflows/ci.yml/badge.svg)](https://github.com/wufulin/peek-and-claw/actions/workflows/ci.yml)

**English** · [简体中文](README.zh-CN.md)

<h3><a href="https://fluffyland.vercel.app">▶ Play Live Demo in Browser (Zero Signup · Webcam or Mouse)</a></h3>

<!-- GTM TIP: Replace the preview image above with a 15-20s native GitHub video of you leaning your head in front of your laptop! -->

</div>

---

## What Makes It Feel Like Magic

Move your head left, right, or closer to your laptop screen — the browser viewport becomes a real glass arcade window (`z = 0`). Lean around front plushies to inspect hidden Z-depth, line up a **true 3-prong physical claw** with zero aiming reticle, or lean right during a **1v1 split-cabinet race** to literally peek into your opponent's live machine next door.

- **True Glasses-Free 3D Window (Off-Axis Projection)** — Custom asymmetric perspective frustum ([OffAxisCamera.ts](src/camera/OffAxisCamera.ts)) anchored to the screen glass plane, responding in real time to your 3D eye coordinates `(x, y, z)`.
- **100% Local Privacy-First Head Tracking** — MediaPipe `FaceLandmarker` (WASM + WebGL GPU) with locally bundled model assets (`public/mediapipe/`). **Zero video frames ever leave your browser**, zero backend required for solo play, plus instant Mouse/Trackpad Drag fallback.
- **Sub-Pixel Stabilization (`< 1 px` Jitter)** — Deadzone + **One-Euro Filter** ([OneEuroFilter.ts](src/tracking/OneEuroFilter.ts)) delivers rock-solid stationary framing while staying snappy during fast head leans.
- **120Hz Rapier3D Rigid-Body Physics (Zero Scripted Grabs)** — 92 palm-sized original **Fluffyland** plushies stacked in a real multi-layer pile, brushed-metal 3-prong hinged claw, impulse grip assist, momentum sway, and a real recessed prize chute. Enforced by a static AST gate ([lint-no-scripted-motion.mjs](scripts/physics/lint-no-scripted-motion.mjs)) that forbids scripted velocity/position overrides during gameplay.
- **1v1 Split-Cabinet Timed Races (AI & Online Room Codes)** — Identical seeded piles for fair matches, buzzer-beater overtime, 4-character invite codes (`?room=XXXX`), 20Hz quantized WebSocket sync with 60FPS quaternion interpolation, and a live Unit 02 neighbor cabinet you can peek into.
- **Share a challenge** — After a catch or race, save a result card or copy a link to the same starting pile. Friends can chase your plushie or try to beat your score in a timed AI race.
- **Procedural Web Audio & Blind Vinyl BGM Selector** — 3 synthesized arcade tracks you audition blind before revealing their styles, impulse-scaled cotton/acrylic collision SFX, celebratory fanfares, and a persistent 9-plushie collection cabinet.
- **English, 简体中文, 日本語 and 한국어** — Starts in English. Choose a language in the welcome screen or top-right menu to save it on this device. A link with `?lang=en`, `?lang=zh`, `?lang=ja` or `?lang=ko` overrides that preference for the visit.

---

## Quick Start

```bash
pnpm install
pnpm dev
```

Open `http://localhost:5173` in Chrome, Edge, or Safari, choose **Enable Webcam** or **Play with Touch or Mouse**, then press **Insert coin**. Drag the joystick on the left to aim and press **Drop** on the right.

Solo play starts with 10 free tokens. Each token buys one grab. After 30 seconds the claw drops automatically. When you run out, press **Free tokens** at the coin slot to refill. AI and online races are free.

In portrait mode the view follows the claw. Move the joystick left to see the prize chute. During a race the opponent’s view appears above the cabinet. [See the portrait layout](docs/images/arcade-mobile.webp).

> **Note on HTTPS:** Browsers allow webcam access on `localhost` and any `https://` origin. If you deploy to Vercel, Cloudflare Pages, or GitHub Pages, HTTPS is provided automatically.

---

## Controls

| Input | Action |
| :--- | :--- |
| **Move Head** *(or Mouse Drag + Scroll)* | Peek around & inspect 3D Z-depth inside the glass cabinet |
| **Joystick / `WASD` / Arrow Keys** | Aim the claw. Push the stick further to move faster. |
| **Drop button / `Space`** | Drop the physical 3-prong claw |
| **`V`** | Open 1v1 Split-Cabinet Race Lobby (Solo vs AI or Online Room) |
| **`P`** | Open 9-plushie Fluffyland Collection Cabinet |
| **`B`** | Open Blind Vinyl BGM Selector & Audio Mixer |
| **`C`** | Zero-calibrate head tracking to your current posture |
| **`R`** | Pour a fresh pile while waiting for a solo token |
| **`H`** | Toggle Off-Axis Projection & Rapier3D Telemetry Panel |
| **`U`** | Collapse / expand all HUD bars for a pure glass-window view |
| **`M`** | Mute / unmute audio |

---

## Deploying to Production (Static Frontend + 1v1 Online Hub)

Single-player and **Solo vs Arcade AI** are 100% static and ready for one-click HTTPS deployment on **Vercel** (`vercel.json`) or **Cloudflare Pages** (`public/_headers`).

To enable **4-character room code online 1v1 matches** (`/ws-room`), deploy the lightweight WebSocket hub to **Fly.io** (`fly.toml`) or **Railway** (`railway.toml`), then set `VITE_ROOM_WS_URL=wss://<your-hub-domain>/ws-room` in your static frontend's environment variables.

Or run both locally / on a single host:

```bash
pnpm build
pnpm start:online
# Serves dist/, /ws-room, and /healthz on http://0.0.0.0:4173 (configurable via PORT)
```

See the complete step-by-step guide in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) and `.env.example`.

---

## Architecture & Engineering Highlights

```text
src/
├── camera/OffAxisCamera.ts          # Robert Kooima asymmetric off-axis frustum
├── tracking/
│   ├── HeadTracker.ts               # Local MediaPipe FaceLandmarker + pinhole IPD depth
│   ├── OneEuroFilter.ts             # Deadzone + One-Euro adaptive low-pass filter
│   └── VirtualHead.ts               # Deterministic virtual head for automated jitter tests
├── physics/
│   ├── ClawPhysicsWorld.ts          # 120Hz Rapier3D WASM world & 7-state claw machine
│   ├── claw/                        # Articulated 3-prong ClawRig + impulse GripAssist
│   └── plush/                       # 9 original Fluffyland species + seeded PileGenerator
├── scene/                           # Three.js three-bay cabinet, PBR plushies, glass reflection
├── race/                            # Split-cabinet 1v1 RaceController, AI Rival, 60FPS interpolator
├── network/                         # Quantized 20Hz SnapshotCodec + WebSocket RoomTransport
├── audio/ArcadeAudioEngine.ts       # Pure Web Audio synth BGM + collision impulse SFX
├── i18n/index.ts                    # English, Chinese, Japanese and Korean UI
└── ui/                              # Onboarding, Collection, Blind Vinyl, Debug Telemetry, Race UI
```

### Automated Verification Suite

This project includes deterministic physics gates and browser verification scripts:

```bash
pnpm typecheck          # Strict TypeScript check
pnpm test:arcade        # Tokens, timer, joystick and opening-pile physics
pnpm test:physics       # AST no-scripted-motion lint + Rapier3D unit suites (P1-P3)
pnpm test:physics:p4    # 1v1 layout hash & quantized sync determinism tests
pnpm bench:grab         # Multi-seed physical grab success benchmark
pnpm build              # Production Vite bundle + local MediaPipe WASM copy
```

---

## Privacy

All webcam processing runs strictly inside your browser's local memory via WebAssembly and WebGL. **No video, images, or facial landmarks are ever recorded, stored, or transmitted to any server.**

---

## Inspiration & Credits

- Inspired by the glasses-free 3D arcade concept of **Doui Lab's *Peek & Claw*** — all code, physics, audio, and the original **Fluffyland** plushie cast in this repository are built from scratch for the open-source web.
- Off-axis projection math based on **Robert Kooima's** *Generalized Perspective Projection* and Johnny Chung Lee's classic head-tracking VR window demo.
- Powered by [Three.js](https://threejs.org/), [Rapier3D](https://rapier.rs/) (Apache-2.0), and [MediaPipe Tasks Vision](https://developers.google.com/mediapipe) (Apache-2.0, model bundled in `public/mediapipe/`).

---

## Contributing & License

Contributions, bug reports, and new plushie ideas are very welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

Released under the [MIT License](LICENSE).
