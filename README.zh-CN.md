<div align="center">

<img src="docs/images/arcade.webp" alt="绒绒屋 Fluffyland — 裸眼 3D 真实物理抓娃娃机" width="840" />

# 绒绒屋 Fluffyland

**基于 100% 本地前置摄像头头部追踪 + Robert Kooima 离轴投影 + 120Hz Rapier3D 真实刚体物理的浏览器端裸眼 3D 夹娃娃机。**

[![License: MIT](https://img.shields.io/badge/License-MIT-4ce3a8.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6.svg)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-0.174-000000.svg)](https://threejs.org/)
[![Rapier3D](https://img.shields.io/badge/Rapier3D-WASM%20120Hz-ff7b54.svg)](https://rapier.rs/)

[English](README.md) · **简体中文**

<h3><a href="https://fluffyland.vercel.app">▶ 立即在线试玩（免登录 · 支持摄像头 / 鼠标）</a></h3>

</div>

---

## 核心特性

- **真·裸眼 3D 玻璃橱窗（Off-Axis Projection）**：将屏幕锚定为虚拟娃娃机的前玻璃平面（`z = 0`），通过非对称透视视锥体实时响应玩家头部 X / Y / Z 位移——向左歪头绕开前景遮挡、向前凑近看纵深，无准星纯靠裸眼对齐前后爪位。
- **100% 本地端侧视觉追踪（零隐私担忧）**：使用 MediaPipe `FaceLandmarker`（WASM + WebGL GPU）与本地内置模型（`public/mediapipe/`）在浏览器本地完成推理，**绝不上传任何摄像头画面**；单人/AI 模式零后端依赖，并支持鼠标/触控板拖拽丝滑降级。
- **亚像素稳像与零抖动管线**：结合死区阈值（Deadzone）与 **One-Euro Filter（一欧元滤波）**，实现静止画面抖动 `< 1 px`、大幅歪头低延迟跟手，支持 `C` 键一键坐姿归零校准。
- **120Hz Rapier3D 真实物理堆叠（零脚本假抓）**：92 只原创 **绒绒屋 Fluffyland** 毛绒玩偶堆叠成多层真实娃娃山，搭配三爪铰链物理爪、接触冲量握持辅助、起吊惯性晃动与真实镂空出货井道；由静态 AST 门禁（`pnpm lint:physics`）严格禁止游玩阶段脚本篡改刚体位置/速度。
- **分享战绩**。单人抓到玩偶或竞速结束后，可以保存战绩图、复制挑战链接或打开 X 发帖页。好友能从同一开局抓指定玩偶，或在同样时限内和 AI 竞速，挑战你的成绩。
- **1v1 分柜限时竞速（AI 陪练 & 在线 4 位房间码联机）**：同随机种子公平开局、压哨出手保护、对手实况视窗（横屏在右侧，竖屏在上方）、20Hz 量化 WebSocket 状态同步与四元数平滑插值。
- **纯 Web Audio 程序化音频 & 隐名黑胶盲听选台**：3 套原创合成器配乐先盲听再揭晓曲风、基于碰撞冲量的毛绒/亚克力物理音效、全息捕获展示卡与 `localStorage` 本地 9 格原创收藏册。
- **英语、简体中文、日语和韩语**。首次打开默认英语，在引导页或右上角菜单选择语言后，本机会记住选择。链接中的 `?lang=en`、`?lang=zh`、`?lang=ja` 或 `?lang=ko` 优先于已保存的偏好。

---

## 快速启动

```bash
pnpm install
pnpm dev
```

打开浏览器访问 `http://localhost:5173`，在引导中选择「开启前置摄像头」或「使用触屏或鼠标体验」。点操作台中央的「投币」，拖动左侧摇杆瞄准，再按右侧「抓取」。

单人模式初始有 10 枚免费游戏币，每枚可抓一次。投币后有 30 秒瞄准，时间到会自动下爪。用完后在投币口点「免费领币」即可补满。AI 和联机竞速都免投币。

手机竖屏时，镜头跟着抓爪左右移动。把摇杆推向左侧即可看清出货口。查看[竖屏效果](docs/images/arcade-mobile.webp)和[机柜实现说明](docs/architecture.md)。

> 浏览器要求在 `localhost` 或 `https://` 环境下才允许调用摄像头；部署到 Vercel / Cloudflare Pages / GitHub Pages 可自动获得 HTTPS。

---

## 操控说明

| 操作 | 功能 |
| :--- | :--- |
| **左右/上下/前后歪头** *(或鼠标拖拽 + 滚轮)* | 触发离轴投影，绕开前景玩偶观察 Z 轴深度 |
| **摇杆 / `WASD` / 方向键** | 移动天车，摇杆推得越远移动越快 |
| **抓取按钮 / `Space`** | 下爪抓取 |
| **`V`** | 打开 1v1 分柜限时竞速大厅（单人 vs AI / 创建或加入房间） |
| **`P`** | 打开 9 款原创毛绒玩偶收藏册 |
| **`B`** | 打开隐名黑胶盲听选台与音效设置 |
| **`C`** | 以当前坐姿归零校准 |
| **`R`** | 单人模式等待投币时重新倒入一池玩偶 |
| **`H`** | 展开/收起透视与物理遥测调参面板 |
| **`U`** | 一键折叠/展开上下 HUD，呈现纯净玻璃橱窗视角 |
| **`M`** | 一键静音 / 恢复 |

---

## 生产环境部署（静态前端 + 1v1 联机服务）

单人模式与 AI 竞速为 100% 纯静态前端，已内置 **Vercel**（`vercel.json`）与 **Cloudflare Pages**（`public/_headers`）开箱配置，自动提供 HTTPS 与摄像头权限头。

如需开启 4 位房间码在线 1v1 联机（`/ws-room`），可将轻量 WebSocket 房间服务直接部署到 **Fly.io**（`fly.toml`）或 **Railway**（`railway.toml`），并在静态前端环境变量中配置 `VITE_ROOM_WS_URL=wss://<你的联机域名>/ws-room`。

也可单机/单容器一键运行前后端：

```bash
pnpm build
pnpm start:online
# 默认监听 http://0.0.0.0:4173（同端口托管 dist/、/ws-room 联机服务与 /healthz 健康检查）
```

完整部署步骤与环境变量说明请见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) 与 `.env.example`。

---

## 自动化验证套件

```bash
pnpm typecheck          # TypeScript 严格类型检查
pnpm test:arcade        # 投币、倒计时、摇杆与首局真实抓取流程
pnpm test:physics       # AST 禁脚本假抓检查 + Rapier3D 物理单元测试 (P1-P3)
pnpm test:physics:p4    # 1v1 布局哈希一致性与量化同步测试
pnpm bench:grab         # 多随机种子真实物理抓取基准测试
pnpm build              # 生产构建（自动打包本地 MediaPipe WASM）
```

---

## 隐私与致敬

- **隐私说明**：所有摄像头画面仅在本地浏览器内存中实时推理，**不会保存、录制或向任何外部服务器传输**。
- **致敬**：交互灵感源自独立工作室 Doui Lab 的 *Peek & Claw* 以及 Robert Kooima 离轴投影理论；本项目全部代码、物理引擎集成、音频与原创 **绒绒屋 Fluffyland** 玩偶均为开源 Web 独立实现。
- **开源协议**：本项目基于 [MIT License](LICENSE) 开源；内置的 MediaPipe 模型与 Rapier3D 遵循各自的 Apache-2.0 协议。
