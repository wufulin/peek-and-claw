# Peek & Claw: Pokémon Legends（宝可梦传说 · 裸眼3D夹娃娃机）

> 基于本机前置摄像头 + 实时头部追踪 + 离轴投影（Off-Axis Projection）的浏览器端裸眼 3D 夹娃娃机小游戏，主题为 **宝可梦传说（Pokémon Legends）**。
> 灵感源自独立工作室 Doui Lab 的 *Peek & Claw*。

## 核心特性

- **真·裸眼 3D 玻璃橱窗（Off-Axis Projection）**：将屏幕锚定为虚拟娃娃机的前玻璃平面（`z = 0`），通过非对称透视视锥体实时响应玩家头部 X / Y / Z 位移——向左歪头看遮挡、向前凑近看纵深，精准对齐前后爪位。
- **纯本地端侧视觉追踪**：使用 MediaPipe `FaceLandmarker`（WebAssembly + WebGL GPU）在浏览器本地完成人脸关键点推理，**不上传任何摄像头画面**，零后端依赖。
- **稳像与零抖动管线**：结合死区阈值（Deadzone）与 **One-Euro Filter（一欧元滤波）**，实现静止状态画面抖动 `< 1 px`、大幅歪头低延迟跟手，并支持一键坐姿归零校准与鼠标/触控板拖拽降级模式。
- **宝可梦传说主题世界观**：三联柜电玩橱窗构图、精灵球风格天车与三爪、宝可梦传说系列主题玩偶（含普通款、闪光异色款与传说隐藏款）及收集图鉴演出。
- **工程化自动化闭环验证**：
  - Phase 1：内置「虚拟假人（Virtual Head）」仿真器，自动化量化验证 FPS 与静止像素抖动；
  - Phase 2：多角度实机截图 + Sub-agent 视觉裁判打分（Dream Loop）；
  - Phase 3：自动试玩脚本录屏 + Sub-agent 看视频检出物理穿模并自修闭环。

## 技术栈

| 模块 | 技术选型 |
| :--- | :--- |
| 构建与语言 | Vite + TypeScript |
| 3D 渲染 | Three.js（自定义离轴投影矩阵 + PBR 光影） |
| 头部 3D 追踪 | `@mediapipe/tasks-vision` (`FaceLandmarker`) |
| 3D 物理引擎 | `@dimforge/rapier3d-compat`（Phase 3 接入） |
| 滤波算法 | Deadzone + One-Euro Filter |
| 音频系统 | Web Audio API（多风格盲听 BGM + 程序化交互音效） |
| 自动化验证 | Playwright + 虚拟假人测试注入器 |

## 研发路线与排期

完整技术细节、算法公式、美术规范、验收门禁与详细排期见：[docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md)。

- [x] **Phase 1（PR #1 已合入）**：白模三联柜 + 离轴投影 + Mac 摄像头头部追踪 + One-Euro 滤波 + 实时调参面板 + 虚拟假人自动化测试（稳 60 FPS，静止抖动 `< 1 px`）
- [x] **Phase 2（PR #2 已合入）**：宝可梦传说主题美术精修 + 三联柜橱窗光影 + 玻璃动态反光 + 9 款定制 3D 宝可梦毛绒玩偶 + Dream Loop Sub-agent 视觉打分（`6.9 → 8.2 → 8.8 / 10 PASS`）
- [x] **Phase 3（PR #3）**：Rapier3D WASM 物理抓娃娃闭环 + 8 状态抓取状态机 + 逐爪独立防穿模抱合 + 真实镂空出货井道 + 自动试玩录屏 & Sub-agent 看视频自修闭环（`6.8 → 8.2 → 8.9 / 10 PASS`）
- [ ] **Phase 4**：3 套风格 BGM 盲听选台 + 物理音效 + 捕获奖品图鉴卡与语音播报 + 完整打磨

## 本地开发与验证

```bash
pnpm install
pnpm dev
```

打开 Chrome 访问 `http://localhost:5173`，允许使用本机前置摄像头即可体验裸眼 3D 抓娃娃：
- **左右/上下/前后歪头**：触发 Robert Kooima 离轴投影，绕开前景玩偶偷看前后 Z 轴深度；
- **`WASD` / 方向键**：操控精灵球天车移动对准目标，配合地面投影瞄准环与垂直落点辅助线；
- **`Space` / 底部红色「下爪抓取」按钮**：触发完整物理抓取流程（张爪下放 → 逐爪抱合 → 惯性提升 → 偏心滑脱或送至 `PRIZE DROP` 捕获口掉洞计分）；
- **`R` 键**：一键重置全部 9 只宝可梦玩偶；**`C` 键**：以当前坐姿归零校准；**`H` 键**：展开/收起调参面板；
- 底部可随时切换 **前置摄像头 / 鼠标拖拽 / 假人扫视 / 假人测抖** 四种视角源。

### 自动化验证（虚拟假人 + 多视角视觉 + 全自动试玩录屏）

```bash
pnpm build
pnpm verify:phase1
pnpm verify:phase2
pnpm verify:phase3
```

## 隐私说明

本项目所有摄像头画面仅在浏览器本地内存中实时推理，**不会保存、录制或向任何外部服务器传输**。

## 版权与免责声明

本项目为个人技术学习与交互实验作品，非商业用途；“宝可梦 / Pokémon” 相关名称与角色归原版权方所有。
