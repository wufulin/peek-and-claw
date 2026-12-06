# Peek & Claw: Pokémon Legends — 技术落地方案与开发排期

> 文档版本：v1.0
> 适用目标：基于本机 Mac 前置摄像头（兼容通用 PC/笔记本摄像头），在浏览器端复刻 *Peek & Claw* 级别的裸眼 3D 夹娃娃机体验，并围绕「宝可梦传说」主题完成完整可玩版本。

---

## 1. 项目目标与设计理念

### 1.1 核心体验目标
传统 2D 屏幕上的夹娃娃机游戏普遍存在“看不清爪子在 Z 轴（前后纵深）上是否对准目标”的痛点。本项目借助 **头动视差（Head-Coupled Perspective）+ 离轴投影（Off-Axis Projection）**，让显示器成为一面真实的娃娃机前玻璃窗：
- 玩家保持屏幕不动，通过**左右歪头、上下俯仰、前后凑近**来绕开前景遮挡，看清机台内玩偶之间的真实前后距离；
- 视觉黑科技直接转化为核心玩法优势（“先歪头找角度，再精准下爪”）；
- 结合「宝可梦传说」主题世界观（精灵球机械元素、明快现代电玩 + 古代神奥/密阿雷徽章点缀、人气宝可梦玩偶与收集图鉴），形成高辨识度的作品。

### 1.2 工程交付原则（闭环驱动）
借鉴“三步法 + 自动化评估闭环”的 AI 辅助 3D 游戏开发范式，拒绝拍脑袋调参：
1. **先跑通数学与手感，再精修美术**：Phase 1 先以白模打牢 60 FPS + 静止抖动 `< 1 px` 的透视底盘；
2. **量化与自动化验证**：引入「虚拟假人」头部轨迹模拟器，不依赖肉眼，自动测量帧率、静止像素漂移、左右视差极性；
3. **独立视觉/视频评审（Sub-agent Gate）**：Phase 2 用多视角实机截图打分（Dream Loop），Phase 3 用自动试玩录屏打分（Video QA Loop），分数未达标持续迭代；
4. **按阶段 PR 交付**：每个 Phase 独立分支开发、自测通过后通过 Pull Request 合入 `main`。

---

## 2. 总体系统架构

```mermaid
flowchart TB
    subgraph InputLayer["输入与追踪层"]
        Cam["本机前置摄像头\n640x480 @ 30~60fps"]
        Dummy["虚拟假人注入器\n(静止 / 正弦摆头 / 八字扫视)"]
        Drag["鼠标 / 触控板拖拽\n(无摄像头降级模式)"]
        MP["MediaPipe FaceLandmarker\n(WASM + WebGL GPU)"]
        Cam --> MP
    end

    subgraph TrackingPipeline["头部姿态解算与稳像管线"]
        Pose["3D 人眼坐标解算\n(双眼中心 + IPD 瞳距测 Z + 摄像头上沿偏移补偿)"]
        Calib["坐姿归零校准 & Soft Clamp 软钳制"]
        Filter["Deadzone 死区 + One-Euro Filter 一欧元滤波"]
        MP --> Pose
        Dummy --> Pose
        Drag --> Filter
        Pose --> Calib --> Filter
    end

    subgraph RenderEngine["3D 渲染与离轴投影层 (Three.js)"]
        OffAxis["OffAxisCamera\nRobert Kooima 非对称视锥体矩阵"]
        Cabinet["三联柜娃娃机场景\n主橱窗 + 左右相邻机台 + 玻璃反光层"]
        HUD["调参面板 + 右下角追踪小窗 + 操控 HUD"]
        Filter --> OffAxis --> Cabinet
    end

    subgraph GameplayLayer["玩法物理与演出层 (Phase 3~4)"]
        FSM["娃娃机 8 状态机"]
        Rapier["Rapier3D WASM 物理世界\n(天车 / 悬吊摆动 / 三爪力矩 / 防穿地)"]
        Audio["Web Audio 多套风格 BGM + 交互音效 + 捕获弹窗"]
        FSM <--> Rapier
        Rapier --> Cabinet
        FSM --> Audio
    end
```

### 2.1 目录结构规划

```text
peek-and-claw/
├── README.md
├── docs/
│   └── IMPLEMENTATION_PLAN.md      # 本落地方案与排期文档
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── public/
│   └── assets/                     # Phase 2+ 定制宝可梦玩偶贴图 / 图标 / 模型
├── src/
│   ├── main.ts                     # 应用入口与生命周期编排
│   ├── types.ts                    # 核心类型定义（HeadPose, TrackingConfig 等）
│   ├── tracking/
│   │   ├── OneEuroFilter.ts        # 一欧元低通自适应滤波器 + 死区处理
│   │   ├── HeadTracker.ts          # MediaPipe FaceLandmarker 封装与 3D 坐标解算
│   │   └── VirtualHead.ts          # 虚拟假人信号发生器（静止/扫描/抖动注入）
│   ├── camera/
│   │   └── OffAxisCamera.ts        # Robert Kooima 离轴非对称投影相机
│   ├── scene/
│   │   ├── WhiteboxCabinet.ts      # Phase 1 三联柜白模机台 + 占位玩偶 + 导轨天车
│   │   ├── GlassReflection.ts      # 前玻璃框架与动态反光层
│   │   └── PokemonThemeCabinet.ts  # Phase 2 宝可梦传说精修机台与玩偶
│   ├── physics/                    # Phase 3 Rapier3D 物理与抓爪状态机
│   ├── audio/                      # Phase 4 盲听配乐包与实机音效
│   ├── ui/
│   │   ├── DebugPanel.ts           # 可折叠实时调参面板（含 FPS/抖动监控）
│   │   └── CameraPreview.ts        # 右下角摄像头小窗 + 眼部关键点叠加绘制
│   └── styles/
│       └── main.css
└── scripts/
    └── verify-phase1.mjs           # Playwright 虚拟假人自动化验证脚本
```

---

## 3. 核心技术方案详述

### 3.1 头部 3D 坐标追踪（Mac RGB 摄像头适配）
MacBook / 外接摄像头无 TrueDepth 硬件深度传感器，采用纯视觉几何估算方案：

1. **视频流规格**：请求 `640×480`、`ideal: 30~60fps`、`facingMode: 'user'`。低分辨率可将 MediaPipe GPU 单帧推理时间压到 `6~14 ms`，避免风扇狂转与渲染掉帧。
2. **关键点提取**：
   - 使用 `@mediapipe/tasks-vision` 的 `FaceLandmarker`（`delegate: "GPU"`, `runningMode: "VIDEO"`, `numFaces: 1`）；
   - 取左眼外/内眼角（索引 `33`, `133`）中点作为左眼中心 $L$，右眼内/外眼角（索引 `362`, `263`）中点作为右眼中心 $R$；
   - 双眼中心归一化坐标 $(u, v) = \frac{L + R}{2}$；
   - 水平镜像修正：前置摄像头为镜像视角，用户向左移动时 $u$ 增大，因此屏幕坐标系横向偏移取反：$x_{norm} = -(u - 0.5)$，$y_{norm} = -(v - 0.5)$。
3. **Z 轴物理距离估算（基于瞳距 IPD）**：
   - 成人平均瞳距 $IPD \approx 6.3\text{ cm}$；
   - 设摄像头水平视场角 $FOV_h \approx 64^\circ$（可在面板微调），焦距（像素单位）$f_x = \frac{W_{vid}}{2 \tan(FOV_h / 2)}$；
   - 测量像素瞳距 $d_{px} = \|(L_x - R_x) W_{vid}, (L_y - R_y) H_{vid}\|$，反推人眼距屏幕真实距离：
     $$e_z = \text{clamp}\left(\frac{IPD \cdot f_x}{d_{px}},\ z_{\min},\ z_{\max}\right)$$
   - 横纵物理偏移（单位：cm）：
     $$e_x = 2 \cdot x_{norm} \cdot e_z \cdot \tan(FOV_h / 2)$$
     $$e_y = 2 \cdot y_{norm} \cdot e_z \cdot \tan(FOV_v / 2) + y_{\text{camOffset}}$$
   - 其中 $y_{\text{camOffset}}$ 用于补偿 MacBook 摄像头位于屏幕上边框（默认约 `+10 cm` 左右，并在点击“坐姿校准”后以当前姿态归零）。
4. **稳像管线（解决 `< 1 px` 静止抖动的核心）**：
   - **一级：自适应死区（Deadzone）**：在目标值变化小于死区半径（如 `0.18 cm`）时抑制高频传感器白噪声，超过阈值平滑过渡，防止微小噪声穿透滤波；
   - **二级：One-Euro Filter（一欧元滤波器）**：
     - 根据瞬时速度 $|\dot{x}|$ 动态调节截止频率 $f_c = f_{c,\min} + \beta |\dot{x}|$；
     - 静止时（$|\dot{x}| \approx 0$）使用极低截止频率（如 `minCutoff = 0.6 Hz`），将原始 ~7.5px 抖动压制至 `< 1 px`；
     - 快速歪头时（$|\dot{x}|$ 大）截止频率瞬时拉高（`beta = 0.04`），无明显拖影感。
   - **三级：软钳制（Soft Clamp）与丢脸回中**：
     - 用 `tanh` 软边界限制极端偏移角度，防止贴近屏幕边角造成视锥体畸变；
     - 人脸移出画面超过 `500 ms` 后，按指数插值平滑回正，无画面突跳。

### 3.2 离轴投影矩阵（Off-Axis Projection）
采用图形学经典论文 Robert Kooima *Generalized Perspective Projection* 推导，将虚拟屏幕平面严格固定在世界坐标 $z = 0$，宽高为 $(W_s, H_s)$（按物理显示器比例缩放，如标准高 `H_s = 22 cm`，宽 `W_s = H_s * aspect`）：

- 虚拟相机位于经过视差增益缩放后的人眼坐标 $(e_x, e_y, e_z)$，**相机旋转固定为 `(0, 0, 0)`（始终垂直看向 $-Z$ 轴）**；
- 设近裁剪面 `near = 1.0`（cm），远裁剪面 `far = 300.0`（cm），将屏幕四角投影到近裁剪面上：
  $$left = \left(-\frac{W_s}{2} - e_x\right) \cdot \frac{near}{e_z}, \quad right = \left(\frac{W_s}{2} - e_x\right) \cdot \frac{near}{e_z}$$
  $$bottom = \left(-\frac{H_s}{2} - e_y\right) \cdot \frac{near}{e_z}, \quad top = \left(\frac{H_s}{2} - e_y\right) \cdot \frac{near}{e_z}$$
- 每帧调用：
  ```ts
  camera.position.set(ex, ey, ez);
  camera.quaternion.identity();
  camera.projectionMatrix.makePerspective(left, right, top, bottom, near, far);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  ```
- **三联柜防穿帮布局**：
  - 主娃娃机内腔位于 $z \in [-38, 0]\text{ cm}$，宽度约占屏幕中间 `64%`；
  - 左右两侧紧邻布置「相邻娃娃机机箱边缘 + 装饰爪 + 侧机玩偶」，即使玩家大幅歪头斜看，视锥体边缘永远落在真实游乐场机台内部，极大增强空间真实感。

### 3.3 「宝可梦传说」主题视觉与资产规划（Phase 2 重点）

| 设计要素 | 规划方案 |
| :--- | :--- |
| **整体氛围** | 明快日系电玩城 × 宝可梦传说（洗翠/密阿雷清新蓝金白配色），明亮柔和顶灯 + 浅蓝渐变星光背板，拒绝灰暗低对比 |
| **机台结构** | 白色+宝可梦蓝烤漆金属框、精灵球纹饰顶灯灯箱、金边圆角亚克力出货槽、三联柜视野（左右隐约可见隔壁机台玩偶） |
| **机械抓爪** | 精灵球主题配色天车与爪头（红白/高级球黑金可切换）+ 金属三爪 + 橡胶防滑爪尖 |
| **前玻璃质感** | $z = 0$ 透明框体 + 动态斜向柔光反光带（反光位置随人眼坐标缓慢反向移动，强化玻璃存在感） |
| **首发玩偶阵容（8~10 款）** | **御三家/人气款**：皮卡丘、伊布、木木枭、火球鼠、水水獭、波加曼、胖丁、耿鬼<br>**稀有/隐藏款**：异色闪光皮卡丘（星光粒子）、卡比兽（超大重型挑战款）、梦幻/阿尔宙斯（传说隐藏款） |
| **玩偶呈现技术** | 优先采用定制高颜值 Q 版毛绒/棉花娃娃 3D 模型或立体饱满材质方案（可结合 AI 生图 + 立体造型混合管线），确保在任意偷看角度下不显“纸片穿帮” |

### 3.4 物理抓娃娃与状态机设计（Phase 3 重点）
采用 `@dimforge/rapier3d-compat`（WASM 60Hz 固定步长 `dt = 1/60`）：
- **状态机流转**：
  `IDLE` → `MOVING` → `LOWERING` → `GRABBING` → `LIFTING` → `RETURNING` → `RELEASING` → `SCORING` → `IDLE`
- **防穿模与手感要点**：
  1. **硬限位 + 射线探测**：`LOWERING` 阶段实时做向下 `castRay` / 接触传感检测，距机台底板预留安全高度（`clawTipY >= floorY + 0.5cm`），从根本上杜绝视频中“爪子直接戳进地面”的 Bug；
  2. **物理悬吊摆动**：天车为 `KinematicPositionBased`，下方通过球铰链 + 角阻尼悬挂 `Dynamic` 爪头，移动和急停时爪子自然微摆；
  3. **力矩可控三爪**：3 根爪臂以 `RevoluteJoint` 围绕爪头均匀成 $120^\circ$ 分布，采用有限最大力矩（Motor MaxForce）合拢 + 爪尖高摩擦（`friction = 1.4`）碰撞体；
  4. **出货槽触发器**：左下角亚克力围栏内设置 `Sensor` 碰撞体，玩偶中心落入槽底即判定捕获成功并触发演出。

### 3.5 音频与交互演出（Phase 4 重点）
- **盲听选台 BGM（3 套程序化/合成候选）**：
  - Track A：`Retro Pallet 8-bit`（复古掌机像素风）
  - Track B：`Hisui Toybox`（轻快木琴/玩具盒冒险风）
  - Track C：`UFO Kawaii Arcade`（日系电玩城抓娃娃轻快电子风）
- **物理音效**：天车电机嗡鸣（随移动启停）、下爪滑轮声、三爪咔嗒合拢、玩偶掉落闷响、捕获成功宝可梦风格庆祝旋律（Fanfare）。
- **捕获演出**：弹出「宝可梦传说图鉴捕获卡」（显示稀有度、尺寸重量、捕获耗时、星光特效），并写入 `localStorage` 本地收藏柜。

---

## 4. 自动化验收与质量门禁

| 阶段 | 验证手段 | 量化通过红线 |
| :--- | :--- | :--- |
| **Phase 1** | Playwright + `VirtualHead` 自动测试脚本 (`scripts/verify-phase1.mjs`) | 1. 稳定渲染帧率（Headless/GPU 实机达标，本机 Chrome 目标 **60 FPS**）<br>2. 模拟传感器噪声下，开启稳像后屏幕中心锚点投影抖动 **`< 1.0 px`**<br>3. 左/右/上/下/前后假人位移，投影位移方向 100% 符合真实橱窗物理规律<br>4. `tsc --noEmit` 与 `vite build` 零错误 |
| **Phase 2** | Playwright 多角度实机截图（正视、左歪 25°、右歪 25°、俯视）+ 独立 Sub-agent 视觉评审 | 构图还原、照明层次、三联柜防穿帮、宝可梦主题辨识度综合得分 **≥ 8.5 / 10** |
| **Phase 3** | Playwright 自动试玩脚本连续抓取 5 局 + Canvas 录制视频 + 独立 Sub-agent 看视频打分 | 0 次穿地/穿墙穿模、稳定成功抓起并投入出货槽、视频综合手感评分 **≥ 8.5 / 10** |
| **Phase 4** | 端到端回归测试 + 本机 Chrome 实机人工听测 BGM 与摄像头联调 | 全流程零控制台错误、图鉴持久化正常、降级拖拽模式完整可用 |

---

## 5. 四阶段开发排期表

| 阶段 | 交付分支 / PR | 核心交付物 | 预计工时 | 状态 |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 0** | `main`（初始化） | 目录结构、`README.md`、本落地方案 `docs/IMPLEMENTATION_PLAN.md`、GitHub 仓库初始化与 description | 0.5h | 已完成 |
| **Phase 1** | PR #1 `feat/phase1-offaxis-tracking` | Vite + Three.js 骨架、白模三联柜娃娃机、Off-Axis 离轴投影、MediaPipe 摄像头追踪、Deadzone + One-Euro 滤波、实时调参面板、摄像头小窗、鼠标拖拽降级、虚拟假人测试脚本与实机报告 | 2~3h | 已合入 `main` |
| **Phase 2** | PR #2 `feat/phase2-pokemon-visuals` | 宝可梦传说主题机台美术精修、三联柜背板插画、玻璃动态反光、9 款定制 3D 宝可梦毛绒玩偶、多视角截图 + Sub-agent Dream Loop 视觉打分 `6.9 → 8.2 → 8.8 / 10 PASS` | 4~6h | 已合入 `main` |
| **Phase 3** | PR #3 `feat/phase3-rapier-physics` | Rapier3D WASM 物理引擎接入、8 状态抓取状态机、逐爪独立防穿模抱合、镂空出货井道、偏心滑脱物理、自动试玩录屏 + Sub-agent 看视频自修闭环 `6.8 → 8.2 → 8.9 / 10 PASS` | 4~6h | 已合入 |
| **Phase 4** | PR #4 / #5 `feat/phase4-audio-pokedex` | 3 套可切 BGM 隐名黑胶盲听选台、纯 Web Audio 机械/抓捕音效、全息捕获奖品展示卡（离屏 2× SSAA 3D 立绘 + 中文语音播报）、`localStorage` 持久化 9 格图鉴收藏柜、上下 HUD 默认折叠收纳 | 2~3h | 已合入 |
| **Phase 5A** | PR #6 `feat/phase5a-race-mode-and-rival-bay` | 双人分柜限时竞速基座：同种子公平摆位、30/60/90/120s 倒计时与压哨保护、自动补货、无准星硬核模式、右侧邻柜实况 + 60FPS 3D 监控视窗、独立 Rapier3D 智能 AI 对手、视频裁判自修 `7.9 → 9.1 / 10 PASS` | 3h | 已合入 |
| **Phase 5B** | PR #7 `feat/phase5b-online-room-race` | 在线 4 位房间码联机对战：Vite 同端口 + 独立 `start:online` WebSocket 房间服务、`?room=XXXX` 邀请链接直连、双端邻柜 20Hz 实况同步 + 60FPS 插值、权威计分与双人再战闭环 | 3h | 当前 PR 交付 |

---

## 6. 风险与应对预案

1. **暗光环境下摄像头追踪抖动增大**
   - 预案：提供实时可调的 `Deadzone` 和 `One-Euro minCutoff` 参数滑块，并给出弱光告警提示；极端环境可一键切到鼠标/触控板拖拽模式。
2. **外接显示器与 MacBook 内置摄像头位置不一致**
   - 预案：内置快捷键 `C` / HUD「以此坐姿校准」按钮，动态记录当前人脸偏移作为中心零点，同时支持调整摄像头垂直偏置（`Camera Y Offset`）。
3. **MediaPipe 模型 CDN 在弱网下首次加载较慢**
   - 预案：界面展示清晰的模型加载进度条；后续支持将 `.wasm` 与 `.task` 模型文件镜像缓存至 `public/mediapipe/` 实现离线秒开。
4. **物理抓取容易“太难抓不起”或“一夹就穿模飞出”**
   - 预案：Phase 3 引入固定时间步长、CCD（连续碰撞检测）开关、爪力上限曲线，并通过自动试玩录屏 + Sub-agent 视觉评审量化调优抓取成功率在 `40%~65%` 甜点区（对准即可稳抓）。
