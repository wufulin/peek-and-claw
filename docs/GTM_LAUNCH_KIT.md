# Fluffyland (Peek & Claw) — Overseas GTM Launch Kit

> **Live URLs (pre-filled & verified):**
> - **Live Demo:** `https://fluffyland.vercel.app`
> - **GitHub Repo:** `https://github.com/wufulin/peek-and-claw`
> - **1v1 Online Hub:** `wss://fluffyland-race-hub.fly.dev/ws-room`

---

## 1. 20-Second Hero Demo Video Blueprint (Filming Script)

> **Golden Rule for Off-Axis 3D:** **Over-the-shoulder smartphone footage beats pure screen recording 10×.** Viewers only feel the "my laptop screen turned into a real glass window" magic when they see a real human head moving in sync with the 3D parallax inside the display.

### Pre-Shoot Setup (2 minutes)
1. Open `https://fluffyland.vercel.app` full-screen on a laptop (MacBook works great) with webcam head tracking enabled.
2. Press **`C`** once sitting naturally to zero-calibrate, and press **`U`** to collapse the HUD bars for a clean, unobstructed glass-window shot.
3. Dim overhead room lights slightly (avoid harsh glare on the laptop screen, keep soft light on your face so MediaPipe tracks effortlessly at 60fps).
4. Place a smartphone on a stand or have a friend shoot **over-the-shoulder at ~35°–45°**, framing both **your head/shoulders** and the **full laptop screen** (1080p, 60fps, lock focus/exposure on the screen).
5. Turn laptop speakers up to ~50% so the microphone picks up the tactile arcade clicks & chime.

### Beat-by-Beat 20s Shot List

| Timestamp | Action on Camera | What the Viewer Feels (Hook) |
| :--- | :--- | :--- |
| **0:00 – 0:03** *(CRITICAL)* | **No logo, no intro text.** Start immediately with your head leaning noticeably left → right → leaning in close toward the screen. The 3D cabinet glass and plushies shift with deep window parallax. | *"Wait… is that a real 3D hologram inside a browser tab?!"* (Stops the scroll!) |
| **0:03 – 0:08** | Lean slightly left to peek *behind* a front plushie and inspect a hidden plushie's Z-depth. Tap `WASD` to slide the brushed-metal 3-prong claw directly above it (notice: zero aiming crosshair!). | Shows the core mechanic isn't a gimmick — head tracking actually solves 3D depth aiming. |
| **0:08 – 0:13** | Hit `Space` to drop. The 3 hinged prongs wrap around the plushie, sway realistically as it lifts, drop into the recessed chute, and trigger the holographic capture showcase card. | Proves real physics (no fake scripted magnet grabs) + instant dopamine payoff. |
| **0:13 – 0:18** | Switch/cut to **1v1 Split-Cabinet Race** (Unit 01 vs Unit 02). **Lean far right** so the off-axis window literally lets you peek through the acrylic divider into your opponent's live machine grabbing next door. | The unforgettable signature hook people quote-tweet and tell friends about. |
| **0:18 – 0:20** | Settle back center as the claw resets, or loop smoothly back to frame 0. | Clean infinite autoplay loop on X & Reddit. |

### Export Commands (`ffmpeg`)

```bash
# 1. High-quality 1080p 60fps MP4 for X / Reddit / YouTube Shorts
ffmpeg -i raw_shoot.mov -vf "scale=1920:-2" -r 60 -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -c:a aac -b:a 192k fluffyland_launch_x.mp4

# 2. Compact 720p MP4 (<10MB) for dragging straight into GitHub README.md
ffmpeg -i raw_shoot.mov -vf "scale=1280:-2" -r 30 -c:v libx264 -preset slow -crf 24 -pix_fmt yuv420p -an fluffyland_readme_demo.mp4
```

---

## 2. X (Twitter) Launch Thread

> **X Algorithm Rule:** **NEVER put an external link in Tweet #1.** Attach only the native 20s video to Tweet #1. Put the Live Demo + GitHub links in **Reply #1** immediately after posting.

### English Thread (Primary — Recommended for Global Reach)

#### Tweet 1 (Attach 20s over-the-shoulder video — NO LINKS)
```text
I built a glasses-free 3D claw machine that runs entirely in your browser.

Move your head to look around plushies, judge real Z-depth with zero aiming reticle, or lean right in 1v1 mode to literally peek into your opponent's machine next door.

100% local webcam tracking. Real 120Hz Rapier3D physics. Fully open source.
```

*(Alternative Punchier Hook for Tweet 1)*
```text
Your laptop screen is now a real glass claw machine.

Lean left to peek behind plushies. Lean in to check depth. Lean right during a 1v1 race to spy on your opponent's cabinet next door.

Runs 100% locally in the browser — zero video uploaded, zero scripted grabs, open source.
```

#### Reply 1 (Post immediately — Demo + GitHub CTA)
```text
Try it live in your browser (zero signup, mouse fallback included):
▶ https://fluffyland.vercel.app

Full MIT-licensed source code (Three.js + Rapier3D + MediaPipe):
⭐ https://github.com/wufulin/peek-and-claw

Privacy note: face tracking runs 100% on-device via WASM + WebGL. Zero webcam frames ever leave your browser.
```

#### Reply 2 (The Off-Axis Math + `<1px` Stabilization)
```text
How the "window into 3D" illusion works:

Instead of orbiting a normal camera, I anchor a custom Robert Kooima off-axis asymmetric frustum to the screen glass plane (z = 0) and feed it your 3D eye position from MediaPipe FaceLandmarker.

Raw webcam landmarks jitter, so a deadzone + One-Euro Filter brings stationary jitter under <1px while keeping fast head leans snappy.
```

#### Reply 3 (Real 120Hz Physics — Zero Fake Arcade Grabs)
```text
Most web claw games fake the grab with animations. That felt boring.

Here, 92 plushies stack in a real 120Hz @dimforge Rapier3D WASM world with a 3-prong hinged claw, contact-impulse grip assist, and realistic sway.

There's even an AST lint gate in CI (`pnpm lint:physics`) that fails the build if gameplay code ever scripts a plushie's position or velocity.
```

#### Reply 4 (1v1 Split-Cabinet + Shoutout & Credits)
```text
Press `V` to race an AI rival or spin up a 4-char room code to challenge a friend with identical seeded piles, buzzer-beater overtime, and 20Hz quantized WebSocket sync.

Inspired by Doui Lab's Peek & Claw concept and Johnny Chung Lee's classic head-tracking VR window — built from scratch with @threejs, @dimforge Rapier3D & MediaPipe.

Would love to see what you catch!
```

---

### 中文首发推文串（适合中文开发者 / 独立开发圈同步分发）

#### 主推文（只带 20 秒实拍视频，不放链接！）
```text
把 MacBook 屏幕变成了一台真·裸眼 3D 物理抓娃娃机，纯浏览器打开即玩 🕹️

左右歪头可以绕过前景玩偶看清后排 Z 轴深度，无准星纯靠裸眼对位下爪；
开启 1v1 分柜竞速，向右歪头还能直接偷看隔壁 02 号柜对手正在抓什么！

摄像头 100% 本地端侧推理（零画面上传）、120Hz Rapier3D 真物理堆叠、已全量 MIT 开源。
```

#### 回复 1（放线上 Demo + GitHub Star 链接）
```text
在线直接试玩（免登录，没摄像头也支持鼠标拖拽体验）：
▶ https://fluffyland.vercel.app

完整开源仓库（欢迎点个 Star 支持 ⭐）：
👉 https://github.com/wufulin/peek-and-claw

内置本地 MediaPipe 模型，所有画面只在浏览器 WASM + WebGL 内存中处理，不上传任何视频流。
```

#### 回复 2（技术拆解：离轴投影 + 防抖 + 零假抓物理）
```text
几个花了不少心思的工程细节：

1. 裸眼 3D：用 Robert Kooima 离轴非对称视锥体把屏幕锚定为玻璃平面（z=0），配合死区 + One-Euro 滤波把静止抖动压到 <1px；
2. 拒绝脚本假抓：92 只原创绒绒屋玩偶跑在 120Hz Rapier3D 物理世界里，CI 里甚至写了 AST 静态门禁，禁止游玩阶段用代码直接篡改刚体坐标；
3. 1v1 联机：同种子公平开局 + 4 位房间码 + 20Hz 量化状态同步 + 四元数 60FPS 插值。
```

#### 回复 3（致敬与互动）
```text
交互灵感致敬 Doui Lab 的 Peek & Claw 与 Johnny Chung Lee 的经典头部追踪橱窗实验，整套代码、物理系统、Web Audio 隐名黑胶配乐和 9 款原创「绒绒屋 Fluffyland」玩偶都从零重写并 MIT 开源。

大家试试不看准星几爪能抓出隐藏款 🧸
```

---

### Wave 2 Follow-Up Thread (Post on Day 3–5 for AI Engineering / DevTools Reach)

```text
A few days ago I open-sourced my browser glasses-free 3D physics claw machine.

The question I got most wasn't about Three.js — it was:
"How did you tune a 120Hz 3-prong physics claw so plushies neither clip through the glass nor slip 100% of the time?"

Here's the automated verification harness we built to solve it 🧵👇

1/ A Virtual Head simulator (`VirtualHead.ts`) that feeds deterministic sine-sweep & stationary noise into the off-axis camera so CI can assert <1px jitter without a webcam.

2/ An AST physics gate (`lint-no-scripted-motion.mjs`) that forbids cheating via `setTranslation` / `setLinvel` during active grabs.

3/ A multi-seed Monte Carlo grab benchmark (`pnpm bench:grab`) running 60 simulated physical drops per seed to verify realistic catch rates (not 0%, not 100%).

4/ Deterministic pile layout hashing (`CATALOG_HASH`) so 1v1 online players are guaranteed identical starting piles over WebSocket.

Full harness & physics tests are open source in the repo: https://github.com/wufulin/peek-and-claw
```

---

## 3. Hacker News (`Show HN`) Package

### Best Posting Window
- **Tuesday – Thursday, 8:30 AM – 10:30 AM US Eastern Time** *(Beijing Time 20:30 – 22:30 during DST / 21:30 – 23:30 standard time)*.
- Submit the **Live Demo URL (`https://fluffyland.vercel.app`)** as the submission URL (HN readers prefer clicking directly into something interactive; put the GitHub repo prominently in the top-right HUD *and* in your maker first comment).

### Title Options (Pick #1 — concise, zero hype, technical clarity)
1. **(Recommended)** `Show HN: Fluffyland – Glasses-free 3D claw machine in the browser (Off-axis + Rapier3D)`
2. `Show HN: Glasses-free 3D physics claw machine using local webcam off-axis projection`
3. `Show HN: Peek & Claw in the browser – Off-axis 3D projection, local MediaPipe, 120Hz Rapier3D`

### Maker First Comment (Post immediately after submitting)

```text
Hi HN! I built Fluffyland (Peek & Claw), an open-source glasses-free 3D arcade claw machine that runs in the browser using local webcam head tracking, Robert Kooima off-axis projection, and 120Hz Rapier3D rigid-body physics.

Repo (MIT): https://github.com/wufulin/peek-and-claw

The idea was inspired by Doui Lab's Peek & Claw concept and Johnny Chung Lee's classic Wii Remote head-tracking VR window demo. I wanted to see if modern WebGL + WASM could combine that "physical glass window" illusion with an actual non-scripted 3D physics claw machine — plus a 1v1 mode where leaning right lets you peek through the acrylic divider into your opponent's live cabinet next door.

A few engineering details that turned out to be trickier (and more fun) than expected:

1. Off-axis frustum & <1px jitter stabilization
   Rather than rotating an orbital camera, `OffAxisCamera.ts` anchors the near projection plane to the screen glass (z = 0) and updates an asymmetric frustum from the user's estimated 3D eye coordinates (IPD-based pinhole depth from MediaPipe FaceLandmarker). Raw webcam landmarks jitter noticeably when sitting still, so we pass coordinates through a deadzone + One-Euro Filter (`OneEuroFilter.ts`) and verify <1px stationary jitter using a deterministic `VirtualHead` test rig.

2. 100% local privacy + bundled MediaPipe assets
   All face tracking runs on-device in WebAssembly + WebGL. The `face_landmarker.task` model and MediaPipe WASM binaries are bundled with the app (no third-party CDN calls during inference, and zero video frames ever leave the browser). If you don't want to grant camera permission, there's an instant Mouse Drag + Scroll fallback.

3. Real 120Hz Rapier3D physics (zero scripted grabs)
   92 palm-sized plushies are poured into a real multi-layer pile with a 3-prong hinged claw, momentum sway, and a recessed prize chute. To keep ourselves honest while tuning difficulty, we added a static AST check (`scripts/physics/lint-no-scripted-motion.mjs`) in CI that fails if gameplay code overrides rigid-body positions/velocities during a grab, plus a multi-seed Monte Carlo benchmark (`pnpm bench:grab`) to verify physical catch rates stay fun and fair.

4. 1v1 split-cabinet races (AI & 4-char online room codes)
   Press `V` to race an AI rival or create a 4-character room code with a friend. Both cabinets start from the exact same seeded pile layout (verified by a physics catalog hash), sync state at 20Hz with quantized payloads + 60FPS quaternion interpolation, and include buzzer-beater overtime if a claw is mid-drop when the clock hits zero.

Keyboard shortcuts if you try it: `WASD`/Arrows to move, `Space` to drop, `C` to recenter your posture, `V` for 1v1 race, `H` to open the live off-axis & Rapier3D telemetry/tuning panel, `U` to hide HUD for a pure glass-window view.

I'd love feedback on the depth perception calibration on different monitor sizes, physics feel, or any browser/WebGL quirks you hit!
```

---

## 4. Reddit Subreddit-Specific Templates

> **Reddit Rule:** Never blast identical copy across subreddits. Upload the **native 20s video** directly to Reddit, tailor the angle to each community's interests, and share the Live Demo + GitHub repo in the top comment or post body.

### A. `r/threejs` & `r/webgl` (Focus: Off-Axis Frustum Math + PBR + 120Hz WASM)
- **Title:** `I built a glasses-free 3D claw machine in Three.js using Robert Kooima off-axis projection, local MediaPipe head tracking & 120Hz Rapier3D physics (MIT open source)`
- **Comment / Body:**
  ```text
  Demo: https://fluffyland.vercel.app (works with webcam or mouse drag fallback)
  GitHub (MIT): https://github.com/wufulin/peek-and-claw

  A few Three.js / WebGL details under the hood:
  - Custom asymmetric projection matrix (`src/camera/OffAxisCamera.ts`) anchoring the screen plane at z = 0 so leaning your head shifts perspective like a real glass showcase.
  - Deadzone + One-Euro Filter (`src/tracking/OneEuroFilter.ts`) to keep stationary camera jitter <1px while staying responsive during fast leans.
  - 92 procedural PBR plushies rendered at 60fps synced to a 120Hz Rapier3D WASM world, plus recessed acrylic glass reflections and a live Unit 02 neighbor cabinet you can peek into during 1v1 races.
  - Press `H` inside the demo to inspect live off-axis eye coordinates, frustum bounds, and physics telemetry.

  Happy to answer questions about the projection matrix or Rapier3D integration!
  ```

### B. `r/webdev` & `r/SideProject` (Focus: Pure Browser Tech, Privacy & 1v1 Multiplayer)
- **Title:** `I built a browser-based glasses-free 3D claw machine where leaning right lets you peek into your friend's machine in 1v1 mode [Open Source]`
- **Comment / Body:**
  ```text
  Playable live (no signup, mouse fallback if you don't want to use webcam): https://fluffyland.vercel.app
  Source code (MIT): https://github.com/wufulin/peek-and-claw

  I wanted to build an interactive web experiment that actually feels physical:
  - **Privacy-first webcam tracking:** MediaPipe FaceLandmarker runs 100% locally in WASM + WebGL with bundled model weights — zero video ever leaves your browser.
  - **Zero aiming crosshair:** You line up the claw purely by moving your head to judge 3D depth.
  - **1v1 split-cabinet races:** Press `V` to race an AI rival or generate a 4-character invite code (`?room=XXXX`) to play a friend on identical seeded piles — and lean right to peek into their cabinet live.
  - **Procedural Web Audio:** Built a "Blind Vinyl" BGM selector where you audition 3 synthesized tracks before revealing their styles.

  Would love any feedback on performance or controls on your setup!
  ```

### C. `r/gamedev` (Focus: Real 3-Prong Physics vs Scripted Arcade Cheats)
- **Title:** `Zero scripted grabs: I built a 120Hz Rapier3D physical claw machine you aim by moving your head (and enforced "no fake physics" with an AST linter)`
- **Comment / Body:**
  ```text
  Playable in browser: https://fluffyland.vercel.app
  Open source (MIT): https://github.com/wufulin/peek-and-claw

  Real arcade claw machines are notorious for rigged grip timers, and most 3D web claw games just teleport/attach the prize to the claw on contact.

  I wanted the opposite — true physical uncertainty where plushies can slip out of two prongs, nudge neighbors off the pile, or tumble into the chute on momentum:
  - 92 stacked rigid-body plushies in a 120Hz Rapier3D world with an articulated 3-prong claw + impulse grip assist.
  - A static AST lint rule in CI (`scripts/physics/lint-no-scripted-motion.mjs`) that explicitly bans gameplay code from setting plushie translations/velocities directly.
  - Multi-seed Monte Carlo physics tests (`pnpm bench:grab`) to tune prong friction and spring force so catch rates sit in a satisfying sweet spot without cheating.
  - 1v1 split-cabinet race mode with identical seeded piles and buzzer-beater overtime.

  Curious how other devs here balance "100% honest physics" vs "feels good to play"!
  ```

---

## 5. Launch Week Timeline & Second-Wave Channels

| Day | Channel | Goal & Action |
| :--- | :--- | :--- |
| **Day 0 (Pre-flight)** | Deploy & QA | Deploy static frontend (Vercel/CF Pages) + WS hub (Fly.io/Railway), verify HTTPS webcam + 1v1 room code + OG preview card, record 20s over-the-shoulder video, update GitHub Website & Social Preview & README demo video. |
| **Day 1 (Tue–Thu, 8:30–10:30 AM ET)** | **X (Twitter)** + **Show HN** | Post X Thread (video only in #1, links in Reply #1) and submit Live Demo to `Show HN` with the maker first comment. Stay online for 2–3 hours to reply thoughtfully to every comment and ship quick bug fixes live. |
| **Day 2** | **Reddit** (`r/threejs`, `r/webdev`, `r/gamedev`) | Post native video to `r/threejs` first; space out `r/webdev` and `r/gamedev` by 6–12 hours with their distinct angles. |
| **Day 3–5** | **Wave 2 Engineering Thread** + **Product Hunt** | Post the Wave 2 thread on X / Dev.to ("Virtual Head + AST Physics Gate + Monte Carlo Bench"). Launch on **Product Hunt** once initial user feedback is fixed and GitHub already has social proof stars. |
| **Day 5–7** | **Ecosystem Newsletters & Showcases** | Submit to high-conversion free aggregators below using the 2-sentence pitch! |

### Newsletter & Showcase Submission Blurb (Copy-Paste)
Submit to: **Three.js Discourse Showcase**, **Codrops Collective**, **JavaScript Weekly**, **Bytes.dev**, **Console.dev**, **TLDR Web Dev**.

```text
Title: Fluffyland (Peek & Claw) — Open-Source Glasses-Free 3D Physics Claw Machine
URL: https://fluffyland.vercel.app
Repo: https://github.com/wufulin/peek-and-claw

Pitch: An open-source browser claw machine combining Robert Kooima off-axis 3D projection, 100% local MediaPipe webcam head tracking (<1px jitter via One-Euro Filter), and a real 120Hz Rapier3D physics pile of 92 plushies (with an AST linter banning scripted grabs) — plus 1v1 split-cabinet races where leaning right lets you peek into your opponent's live machine next door.
```
