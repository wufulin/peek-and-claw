export type Locale = 'en' | 'zh';

const LOCALE_STORAGE_KEY = 'fluffyland-claw:locale:v1';

type TranslationParams = Record<string, string | number>;

const EN_MESSAGES = {
  // Document & Brand
  pageTitle: 'Fluffyland · Glasses-Free 3D Physics Claw Machine',
  githubStarLabel: 'Star on GitHub',
  githubStarTitle: 'View source code & star on GitHub',
  langToggleTitle: 'Switch language (EN / 中文)',

  deckLabel: 'Arcade controls',
  stickLabel: 'Move',
  stickHint: 'Drag to aim or use WASD / arrows',
  dropLabel: 'Drop',
  creditLabel: 'Tokens remaining',
  insertCoin: 'Insert coin',
  addCoins: 'Free tokens',
  onePlay: '1 coin / play',
  playNow: 'Aim & drop',
  loadingCoins: 'Starting…',
  noCoins: 'Out of coins',
  coinIn: 'Coin in',
  playingRace: '1v1 Race',
  previewToggle: 'View tracker',
  tryAgain: 'So close! Try another grab.',
  // Top HUD
  collectionPillLabel: 'Collection',
  collectionPillTitle: 'Shortcut P: Open Fluffyland plushie collection',
  clawStateLabel: 'Claw',
  clawLoadingPhysics: 'Loading physics...',
  jitterLabel: 'Jitter',
  modeLabel: 'View',
  modeInitializing: 'Initializing',
  vinylBtn: '💿 Music',
  vinylBtnTitle: 'Shortcut B: Blind Vinyl BGM selector & audio settings',
  muteBtnTitle: 'Shortcut M: Mute / unmute audio',
  calibrateBtn: '🎯 Recenter (C)',
  calibrateBtnTitle: 'Shortcut C: Zero-calibrate to your current posture',
  panelBtn: '⚙️ Tune',
  panelBtnTitle: 'Shortcut H: Toggle off-axis & physics tuning panel',
  helpBtn: '❔ Guide',
  helpBtnTitle: 'Open quick start guide & camera setup',
  raceEntryBtn: '1v1 Race',
  raceEntryTitle: 'Shortcut V: Open 1v1 split-cabinet timed race lobby',
  topFoldTools: '☰ Menu',
  topFoldCollapse: 'Hide ▸',
  topFoldTitle: 'Expand / collapse top toolbar (Shortcut U toggles all)',

  // Bottom HUD
  bottomFoldControls: '🕹️ Controls ▸',
  bottomFoldCollapse: '◂ Hide',
  bottomFoldTitle: 'Expand / collapse bottom controls (Shortcut U toggles all)',
  dropClawTitle: 'Shortcut Space: Drop the physical 3-prong claw',
  resetPlushBtn: '🔄 Refill (R)',
  resetPlushTitle: 'Shortcut R: Reset & pour a fresh plushie pile',
  srcCamera: '📷 Webcam',
  srcDrag: '🖱️ Mouse Drag',
  srcDummySweep: '🤖 Auto Sweep',
  srcDummyStatic: '🧪 Jitter Test',
  bottomHintHtml:
    '<strong>WASD</strong> / Arrows move claw · <strong>Space</strong> drop · <strong>C</strong> recenter',
  retryCameraBtn: 'Enable Webcam',

  // Input mode labels
  modeCamera: 'Webcam 3D',
  modeDrag: 'Mouse Drag',
  modeDummySweep: 'Virtual Sweep',
  modeDummyStatic: 'Jitter Test',

  // Claw phases
  phaseIDLE: 'Ready',
  phaseLOWERING: 'Lowering',
  phaseGRABBING: 'Gripping',
  phaseLIFTING: 'Lifting',
  phaseRETURNING: 'To Chute',
  phaseRELEASING: 'Releasing',
  phaseSCORING: 'Captured!',

  // Toasts & banners
  toastCaptured: '🎉 Caught {name}! ({unique}/{total} collected)',
  toastSlip: '💨 So close! {name} slipped — lean your head to line up the Z-depth!',
  toastMouseReady:
    '🖱️ Drag the glass to look around. Insert a coin to play!',
  bannerCameraInit: 'Initializing local webcam head tracking...',
  bannerCameraFallback:
    'Webcam unavailable — switched to Mouse Drag 3D view (drag to peek, scroll for depth).',
  headNoApi:
    'Webcam API is unavailable in this browser (HTTPS required). Switched to Mouse Drag mode.',
  headRequesting: 'Requesting local webcam permission...',
  headLoadingModel: 'Loading local MediaPipe face tracker...',
  headReady: 'Local webcam head tracking ready',
  headErrDenied:
    'Webcam access denied. Allow camera in your browser bar or play with Mouse Drag.',
  headErrNotFound: 'No webcam detected — switched to Mouse Drag 3D view.',
  headErrInUse: 'Webcam is busy in another app. Close it and retry.',
  headErrGeneric: 'Failed to start webcam tracker: {msg}',

  // Camera PiP
  pipHeaderDefault: 'Head Tracking Preview',
  pipToggleTitle: 'Minimize / expand preview',
  pipPlaceholderWaiting: 'Waiting for webcam permission...',
  pipPlaceholderLoading: 'Webcam allowed · Loading face tracker model...',
  pipLabelLoading: 'Loading tracker...',
  pipLabelRequesting: 'Requesting webcam...',
  pipLabelLocked: 'Eyes locked · IPD {ipd}px',
  pipLabelSearching: 'Webcam live · Looking for face',
  pipPlaceholderError: 'Webcam failed — check permissions or use Mouse Drag',
  pipLabelNotReady: 'Webcam inactive',
  pipLabelDrag: 'Mouse Drag Viewpoint',
  pipLabelDummyStatic: 'Virtual Head · Static Jitter Test',
  pipLabelDummySweep: 'Virtual Head · Auto Sweep Demo',

  // Onboarding Modal
  onboardPrivacyPill: '100% Local Inference · Zero Video Uploaded',
  cabinetTitle: 'Peek & Claw',
  cabinetTip: 'One coin, one grab. Make it count!',
  onboardTitle: 'Pick your first plushie',
  onboardSubtitle:
    'Each token gives you one grab. Aim for up to {seconds} seconds before the claw drops automatically.',
  onboardStep1Title: 'Peek Around',
  onboardStep1Desc: 'Lean left, right, or closer to spot hidden plushies',
  onboardStep2Title: 'Aim & Drop',
  onboardStep2Desc: 'Insert a coin, aim with the stick or arrows, then press Drop or Space',
  onboardStep3Title: '1v1 Split-Cabinet',
  onboardStep3Desc: 'Press V to race AI or a friend & peek into Unit 02',
  onboardBtnCamera: '📷 Enable Webcam (Best 3D)',
  onboardBtnMouse: '🖱️ Play with Touch or Mouse',
  onboardPrivacyNote:
    'MediaPipe FaceLandmarker runs entirely on-device in WebAssembly + WebGL. No camera frames ever leave your browser.',

  // Debug Panel
  debugTitle: '3D Projection & Physics',
  debugCloseAria: 'Collapse panel',
  debugGripPresetLabel: 'Claw Grip Preset',
  debugResetDefaults: 'Reset Defaults',
  debugSliderParallax: 'Parallax Gain',
  debugSliderDepth: 'Z-Depth Sensitivity',
  debugSliderDeadzone: 'Deadzone Threshold',
  debugSliderMinCutoff: 'One-Euro Min Cutoff',
  debugSliderBeta: 'One-Euro Speed Beta',
  debugSliderFov: 'Webcam Horizontal FOV',
  debugSliderOffsetY: 'Camera Top Offset Y',
  debugToggleTheme: 'Fluffyland Showcase Cabinet (uncheck for whitebox)',
  debugToggleStab: 'Enable Deadzone + One-Euro Stabilization',
  debugToggleGlass: 'Show Dynamic Front-Glass Reflections',
  debugToggleGrid: 'Show Interior Depth Reference Grid',
  debugToggleColliders: 'Show Rapier3D Collider Wireframes',
  teleFps: 'Frame Rate',
  teleRawJitter: 'Raw Jitter (Unfiltered)',
  teleFilteredJitter: 'Stabilized Jitter',
  teleGrabQuality: 'Grab Quality',
  teleGripMargin: 'Grip Margin / Anchors',
  teleProngAngles: 'Prong Hinge Angles',
  teleFilteredPose: 'Filtered Eye Pose (cm)',
  teleRawPose: 'Raw Input Pose (cm)',
  grabSolid: 'Solid',
  grabUnstable: 'Unstable',
  grabMiss: 'Missed',
  grabNone: 'Idle',

  // Collection Modal & Capture Card
  collectionHeaderTitle: 'Fluffyland · Original Plush Collection',
  collectionClearBtn: 'Reset Progress',
  collectionCloseAria: 'Close',
  collectionFooterHint:
    'Click any unlocked plushie to replay its celebration fanfare & voice line 🎵',
  collectionSummaryHtml:
    '<span>Unlocked <strong>{unique} / {total}</strong> ({pct}%)</span><span>Total Catches: <strong>{catches}</strong></span>',
  rarityCommon: 'COMMON · Classic Plush',
  rarityRare: 'RARE · Limited Edition ✨',
  rarityLegendary: 'LEGENDARY · Secret Nebula 🌟',
  captureNewBadge: 'NEW! Added to Collection',
  captureCountBadge: 'Caught ×{count}',
  captureProgressLabel: 'Collection Progress',
  captureDismissHint: 'Click card or keep playing to dismiss',
  dexLocked: 'Locked',
  dexLockedHint: 'Catch in the cabinet to unlock',
  dexUnknownAlt: 'Locked plushie',
  dexReplayTitle: 'Click to replay {name} celebration voice & fanfare',

  // Vinyl Modal
  vinylHeaderTitle: 'Blind Vinyl BGM Selector',
  vinylHeaderSub:
    'Pick your favorite procedural arcade soundtrack by ear, then reveal the styles',
  vinylRevealBtn: '👁️ Reveal 3 Vinyl Styles',
  vinylHideBtn: '🙈 Hide Styles (Blind Mode)',
  vinylPlayBtn: '▶ Play Music',
  vinylPauseBtn: '⏸ Pause Music',
  vinylMuteOn: '🔊 Sound On',
  vinylMuteOff: '🔇 Muted',
  vinylBgmVol: 'Background Music (BGM)',
  vinylSfxVol: 'Arcade & Physics SFX',
  vinylVoiceLabel: 'Play celebration voice line on capture',
  vinylBlindSub: 'Click to audition blind · {bpm} BPM',
  vinylPlayingBadge: 'Playing',
  vinylSelectedBadge: 'Selected',
  vinylAuditionBadge: 'Audition',

  // Race Mode (Lobby, HUD, Podium, Controller)
  raceDefaultPlayerName: 'Fluffy Player',
  raceAiNormal: 'Cream Manager · AI',
  raceAiPro: 'Plush Master · AI',
  raceLobbyAria: '1v1 Split-Cabinet Timed Race Lobby',
  raceLobbyTitle: '1v1 Split-Cabinet Timed Race',
  raceLobbySub:
    'Side-by-side zero-latency cabinets · Most plushies caught before time runs out wins',
  raceTabCreate: 'Create Room (Host)',
  raceTabJoin: 'Join with Code',
  raceTabAi: 'Solo vs Arcade AI',
  raceCloseAria: 'Close',
  raceHostCodeHint:
    '4-character room code (share code or invite link for instant join)',
  racePairedStatus: '2/2 Paired{ping}',
  raceRoomReadyStatus: 'Room Ready{ping}',
  raceMyNameLabel: 'Nickname',
  raceMyNamePlaceholder: 'Enter nickname',
  raceCopyLink: 'Copy Invite Link',
  raceCopiedLink: 'Invite Link Copied!',
  raceRegenCode: 'New Code',
  raceJoinPairedHint: 'Connected to host room · Waiting for host to start',
  raceJoinInputHint: 'Enter your friend’s 4-character room code',
  raceJoinPairedBadge: 'Paired{ping}',
  raceJoinAutoBadge: 'Auto-joins at 4 chars',
  raceLeaveRoom: 'Leave Room',
  raceJoinBtn: 'Join Room',
  raceAiHeaderHint:
    'Pick your nickname & AI difficulty (live Rapier3D physics in Unit 02)',
  raceAiReadyBadge: 'Independent Rapier3D Ready',
  raceAiNormalPill: 'Rival: Cream Manager (Normal)',
  raceAiProPill: 'Rival: Plush Master (Pro)',
  raceSeatP1Me: 'P1 Host · You',
  raceSeatP1Rival: 'P1 Host · Rival',
  raceSeatP2Rival: 'P2 Guest · Rival',
  raceSeatP2Me: 'P2 Guest · You',
  raceSeatP2Guest: 'P2 Challenger',
  raceSeatP2Ai: 'P2 Arcade AI',
  raceUnit01: 'UNIT 01 · Center Play',
  raceUnit02: 'UNIT 02 · Right Live Bay',
  raceSeatMeMeta: '0ms local physics · Glasses-free 3D ready',
  raceSeatWaitingName: 'Waiting for friend...',
  raceSeatWaitingMeta: 'Share the room code or link — instant join, no signup',
  raceSeatAiMeta: 'Peach-alloy claw ready · Fair identical seed',
  raceSeatHostReadyMeta: 'Ready · {sec}s · Pure 3D eye alignment',
  raceSeatGuestJoinedMeta: 'Joined room {code}{ping}',
  raceSeatFriendJoinedMeta: 'Friend connected{ping} · Ready to start!',
  raceRulesDuration: 'Match Duration (buzzer-beater drop counts)',
  raceRulesHostOnly: ' · Host sets',
  raceDur30: '30s Blitz',
  raceDur60: '60s Sprint',
  raceDur90: '90s Classic',
  raceDur120: '120s Endurance',
  raceRulesAimLabel: 'Aiming Mode',
  raceRulesAimValue: 'Pure Glasses-Free 3D · Zero Reticle',
  raceCtaStartAi: 'Start {sec}s Solo vs AI Race!',
  raceCtaGuestWait: 'Both Ready (2 / 2)! Waiting for host [{host}] to start...',
  raceCtaHostStart: 'Both Ready! Start {sec}s 1v1 Online Race (2 / 2)',
  raceCtaJoinHint: 'Enter a 4-character room code above to join your friend',
  raceCtaHostWait: 'Waiting for a friend to join room (1 / 2)',
  raceCtaPracticeAi: 'Warm up vs AI',

  // Race Live HUD
  raceHudMeSuffix: ' (You)',
  raceHudUnitPlush: '',
  raceHudPts: '{pts} rarity pts',
  raceHudTagNormal: '1v1 RACE',
  raceHudTagUrgent: 'FINAL SPRINT',
  raceHudTagOvertime: 'OVERTIME',
  raceHudModeSeed: 'Identical Seed · Fair Match',
  raceHudModeRoom: 'Room {code}{ping}',
  raceHudQuitBtn: 'Exit',
  raceHudQuitTitle: 'Exit race and return to solo mode',
  raceHudCountdownSub: 'Identical pile seed locked · Get ready!',
  raceHudEmptyCatch: 'No catches yet',
  raceHudRivalBadge: 'LIVE · UNIT 02',
  raceHudRivalCount: '{count} caught',

  // Race Results Podium
  raceResultAria: 'Race Results',
  raceHeadlineWin: 'Victory! You won {me} – {rival}',
  raceHeadlineDraw: 'Dead Heat! Tied {me} – {rival}',
  raceHeadlineLose: 'So Close! Finished {me} – {rival}',
  raceReasonWin: 'You caught more plushies before time ran out!',
  raceReasonLose: '{rival} finished ahead on catches — run it back!',
  raceReasonRarity:
    'Tied at {count} catches — {winner} won on rarity points ({mePts} vs {rivalPts})!',
  raceReasonSpeed:
    'Tied at {count} catches ({pts} pts) — {winner} reached the score first!',
  raceReasonDraw: 'An exact tie! Play a rematch to crown the Fluffyland champion.',
  raceWinnerYou: 'you',
  raceRoomBadgeOnline: '{sec}s Online · Room {code}',
  raceRoomBadgeAi: '{sec}s Race · Seed #{seed}',
  raceCardYouTag: ' (You)',
  raceCardRivalTag: ' (Unit 02)',
  raceWinnerTag: 'WIN',
  raceStatsLine: '{attempts} drops · {count} caught · {rate}% hit rate',
  raceScoreCount: '{count}',
  raceScoreRarity: '{pts} rarity pts',
  raceSavedCollection:
    'All {count} plushies caught this match were added to your local collection',
  raceRematchRivalAsked: '{rival} wants a rematch! (1 / 2 ready)',
  raceRematchWaiting: 'Rematch requested · Waiting for {rival}...',
  raceRematchIdleOnline: 'Click Rematch or press Space for another round',
  raceRematchIdleAi: '{rival} is ready for a rematch anytime!',
  raceRematchBtnWaiting: 'Rematch Requested (1 / 2) · Waiting...',
  raceRematchBtnAccept: 'Accept Rematch Now (Space)',
  raceRematchBtnDefault: 'Rematch (Space)',
  raceBackLobbyBtn: 'Back to Lobby',
  raceExitSingleBtn: 'Solo Mode',
  raceTagBuzzer: '+{pts} Buzzer',
  raceTagLegendary: '+{pts} Secret',
  raceTagRare: '+{pts} Rare',
  raceEmptySlot: 'Empty',

  // Race Controller live status & error messages
  raceStatusIdleAim: 'Aiming claw...',
  raceStatusWaitingStart: 'Waiting for start...',
  raceStatusReadyLaunch: 'Identical seed locked · Ready to launch!',
  raceStatusRivalSearching: 'Rival is lining up their claw...',
  raceStatusOvertimeWait: 'Claw parked · Waiting for buzzer-beater finish...',
  raceStatusRivalCaught: 'Just caught {name} (+{pts} pts)!',
  raceStatusRivalSlip: 'So close! {name} slipped mid-air!',
  raceStatusAiAiming: 'Peach claw aiming for {name}...',
  raceStatusAiReset: 'Claw reset · Picking next plushie...',
  raceStatusAiDropping: 'Dropping claw on {name}!',
  raceStatusAiCarrying: 'Lifting {name} toward the chute!',
  raceStatusAiEmptyEnd: 'Empty return · Finishing up...',
  raceStatusAiEmpty: 'Empty return · Repositioning...',
  raceStatusMeAiming: 'Moving claw into position...',
  raceStatusMeDropping: 'Dropping claw!',
  raceStatusMeScoring: 'Captured {name}!',
  raceStatusMeReleasing: 'Releasing plushie...',
  raceStatusPlushFallback: 'plushie',
  raceAiNudgeSuffix: '{name} (nudge)',
  raceBannerTitle: '+1 Caught {name} (+{pts} pts) · Saved to Collection',
  raceBannerBuzzerPrefix: 'Buzzer-beater · ',
  raceBannerLead: 'Leading {me}–{rival} (+{diff})!',
  raceBannerTrail: 'Trailing {me}–{rival} — keep pushing!',
  raceBannerTieRarityLead:
    'Tied at {count}, leading on rarity pts ({mePts} vs {rivalPts})!',
  raceBannerTieRarityTrail:
    'Tied at {count}, trailing on rarity pts ({mePts} vs {rivalPts})!',
  raceBannerTieSpeed:
    'Tied at {count} ({pts} pts) — grab 1 more to take the lead!',
  raceErrServerDown:
    'Could not connect to the online room server. Check your connection or try Solo vs AI.',
  raceErrBadCode: 'Please enter a full 4-character room code.',
  raceErrConnectJoin:
    'Unable to reach the online room service. Try Solo vs AI instead.',
  raceErrRivalLeft: 'Rival [{name}] left the room.',
  raceErrCatalogMismatch:
    'Version mismatch detected — please refresh both browsers and retry.',
  raceErrRoomNotFound:
    'Room {code} was not found. Double-check the 4-character code and try again.',
  raceErrRoomFull: 'Room {code} is already full (2 / 2).',
  raceErrRoomInProgress:
    'Room {code} already has a match in progress. Try again shortly.',
  raceErrNeedOpponent: 'Waiting for a friend to join the room before starting.',
  raceFallbackHost: 'Host',
  raceFallbackP1: 'Host P1',
  raceFallbackP2: 'Guest P2',
} as const;

export type MessageKey = keyof typeof EN_MESSAGES;

const ZH_MESSAGES: Record<MessageKey, string> = {
  // Document & Brand
  pageTitle: '绒绒屋 Fluffyland · 裸眼3D真实物理抓娃娃机',
  githubStarLabel: 'GitHub',
  githubStarTitle: '查看开源仓库并点亮 Star',
  langToggleTitle: '切换界面语言（EN / 中文）',

  // Top HUD
  collectionPillLabel: '收藏册',
  collectionPillTitle: '快捷键 P：打开绒绒屋玩偶收藏册',
  clawStateLabel: '爪态',
  clawLoadingPhysics: '加载物理中',
  jitterLabel: '抖动',
  modeLabel: '模式',
  modeInitializing: '初始化中',
  deckLabel: '街机操作台',
  stickLabel: '移动',
  stickHint: '拖动摇杆，或使用 WASD / 方向键瞄准',
  dropLabel: '抓取',
  creditLabel: '剩余游戏币',
  insertCoin: '投币',
  addCoins: '免费领币',
  onePlay: '一币一抓',
  playNow: '瞄准抓取',
  loadingCoins: '准备中',
  noCoins: '游戏币用完啦',
  coinIn: '投币中',
  playingRace: '双人竞速',
  previewToggle: '视角预览',
  tryAgain: '差一点！再试一次吧。',
  vinylBtn: '💿 选乐',
  vinylBtnTitle: '快捷键 B：黑胶盲听选乐与音效设置',
  muteBtnTitle: '快捷键 M：快速静音/恢复',
  calibrateBtn: '🎯 校准 (C)',
  calibrateBtnTitle: '快捷键 C：以当前坐姿归零校准',
  panelBtn: '⚙️ 调参',
  panelBtnTitle: '快捷键 H：展开/收起调参面板',
  helpBtn: '❔ 引导',
  helpBtnTitle: '打开新手引导与摄像头说明',
  raceEntryBtn: '双人竞速',
  raceEntryTitle: '快捷键 V：打开 1v1 分柜限时竞速大厅',
  topFoldTools: '☰ 菜单',
  topFoldCollapse: '收起 ▸',
  topFoldTitle: '展开/折叠顶部状态与工具栏（快捷键 U 一键切换全部）',

  // Bottom HUD
  bottomFoldControls: '🕹️ 操控 ▸',
  bottomFoldCollapse: '◂ 收起',
  bottomFoldTitle: '展开/折叠底部操控栏（快捷键 U 一键切换全部）',
  dropClawTitle: '快捷键 Space：下爪抓取',
  resetPlushBtn: '🔄 重置 (R)',
  resetPlushTitle: '快捷键 R：重置全部玩偶',
  srcCamera: '📷 摄像头',
  srcDrag: '🖱️ 拖拽',
  srcDummySweep: '🤖 假人扫视',
  srcDummyStatic: '🧪 测抖',
  bottomHintHtml:
    '<strong>WASD</strong> / 方向键移动天车 · <strong>Space</strong> 抓取 · <strong>C</strong> 校准',
  retryCameraBtn: '开启摄像头',

  // Input mode labels
  modeCamera: '前置摄像头',
  modeDrag: '鼠标拖拽',
  modeDummySweep: '假人扫视',
  modeDummyStatic: '假人测抖',

  // Claw phases
  phaseIDLE: '待机对准',
  phaseLOWERING: '下爪中',
  phaseGRABBING: '合爪抓取',
  phaseLIFTING: '提升中',
  phaseRETURNING: '送往捕获口',
  phaseRELEASING: '开爪释放',
  phaseSCORING: '捕获成功!',

  // Toasts & banners
  toastCaptured: '🎉 捕获成功！{name} 归你啦！（收藏册 {unique}/{total}）',
  toastSlip: '💨 差一点！{name} 滑脱了，试着歪头再对准 Z 轴！',
  toastMouseReady:
    '拖动玻璃查看纵深，投币后用摇杆瞄准。',
  bannerCameraInit: '正在初始化摄像头追踪...',
  bannerCameraFallback: '摄像头不可用，已切换为鼠标拖拽视角',
  headNoApi: '当前浏览器环境不支持摄像头接口，已切换为降级交互模式',
  headRequesting: '正在请求本机前置摄像头权限...',
  headLoadingModel: '正在加载本地 MediaPipe 头部追踪模型...',
  headReady: '本机前置摄像头追踪已就绪',
  headErrDenied: '摄像头权限被拒绝，请在浏览器地址栏允许访问或使用鼠标拖拽模式',
  headErrNotFound: '未检测到可用摄像头，已自动切换为降级视角模式',
  headErrInUse: '摄像头正被其他应用占用，请关闭占用后重试',
  headErrGeneric: '摄像头或追踪模型启动失败：{msg}',

  // Camera PiP
  pipHeaderDefault: '摄像头追踪预览',
  pipToggleTitle: '最小化/展开',
  pipPlaceholderWaiting: '等待摄像头授权...',
  pipPlaceholderLoading: '摄像头已授权 · 正在加载面部追踪模型...',
  pipLabelLoading: '加载追踪模型中...',
  pipLabelRequesting: '请求摄像头权限...',
  pipLabelLocked: '已锁定双目 · IPD {ipd}px',
  pipLabelSearching: '摄像头运行中 · 寻找人脸',
  pipPlaceholderError: '摄像头启动失败，请检查权限或切换鼠标拖拽',
  pipLabelNotReady: '摄像头未就绪',
  pipLabelDrag: '鼠标拖拽视点模拟',
  pipLabelDummyStatic: '虚拟假人 · 静止测抖模式',
  pipLabelDummySweep: '虚拟假人 · 扫视演示模式',

  // Onboarding Modal
  onboardPrivacyPill: '100% 本地端侧推理 · 绝不上传摄像头画面',
  cabinetTitle: '绒绒屋',
  cabinetTip: '投一枚币，带一只绒绒回家',
  onboardTitle: '想带哪只绒绒回家？',
  onboardSubtitle:
    '每枚游戏币可抓一次。投币后有 {seconds} 秒瞄准，时间到会自动下爪。',
  onboardStep1Title: '歪头看纵深',
  onboardStep1Desc: '左右歪头或凑近，绕开遮挡精准对准前后爪位',
  onboardStep2Title: '移动与下爪',
  onboardStep2Desc: '投币后用摇杆或方向键瞄准，按抓取或空格下爪',
  onboardStep3Title: '1v1 分柜竞速',
  onboardStep3Desc: '按 V 键对战 AI 或好友，向右探头偷看 02 号柜',
  onboardBtnCamera: '📷 开启前置摄像头（最佳裸眼 3D）',
  onboardBtnMouse: '🖱️ 使用触屏或鼠标体验',
  onboardPrivacyNote:
    'MediaPipe 面部追踪完全在本地浏览器 WASM + WebGL 中运行，不会录制或上传任何视频。',

  // Debug Panel
  debugTitle: '透视与稳像参数',
  debugCloseAria: '收起',
  debugGripPresetLabel: '抓力手感预设',
  debugResetDefaults: '恢复默认参数',
  debugSliderParallax: '视差增益 (Gain)',
  debugSliderDepth: 'Z 轴纵深敏感度',
  debugSliderDeadzone: '死区防抖阈值',
  debugSliderMinCutoff: 'One-Euro 静止截止频率',
  debugSliderBeta: 'One-Euro 快速跟手系数',
  debugSliderFov: '摄像头水平视角 FOV',
  debugSliderOffsetY: '摄像头上边框偏移 Y',
  debugToggleTheme: '绒绒屋精修物理橱窗（取消切回白模）',
  debugToggleStab: '启用 Deadzone + One-Euro 稳像',
  debugToggleGlass: '显示前玻璃动态反光层',
  debugToggleGrid: '显示机台内部深度参照网格',
  debugToggleColliders: '显示 Rapier3D 物理碰撞体线框',
  teleFps: '渲染帧率',
  teleRawJitter: '原始抖动 (未滤波)',
  teleFilteredJitter: '稳像后抖动',
  teleGrabQuality: '抓取质量',
  teleGripMargin: '握持裕度 / 锚点',
  teleProngAngles: '爪臂物理角',
  teleFilteredPose: '人眼滤波坐标 (cm)',
  teleRawPose: '原始输入坐标 (cm)',
  grabSolid: '稳固 (solid)',
  grabUnstable: '摇晃 (unstable)',
  grabMiss: '未抓牢 (miss)',
  grabNone: '待机 (none)',

  // Collection Modal & Capture Card
  collectionHeaderTitle: '绒绒屋 Fluffyland · 原创毛绒收藏册',
  collectionClearBtn: '清空记录',
  collectionCloseAria: '关闭',
  collectionFooterHint: '点击已解锁的玩偶卡片可重播专属捕获庆祝旋律与语音 🎵',
  collectionSummaryHtml:
    '<span>已解锁 <strong>{unique} / {total}</strong> ({pct}%)</span><span>累计捕获 <strong>{catches}</strong> 次</span>',
  rarityCommon: 'COMMON · 常驻毛绒款',
  rarityRare: 'RARE · 稀有款 ✨',
  rarityLegendary: 'LEGENDARY · 隐藏星云款 🌟',
  captureNewBadge: 'NEW! 新收录收藏册',
  captureCountBadge: '已捕获 ×{count}',
  captureProgressLabel: '收藏册收集进度',
  captureDismissHint: '点击卡片或继续操作即可收起',
  dexLocked: '未捕获',
  dexLockedHint: '橱窗中捕获即可解锁',
  dexUnknownAlt: '未知玩偶',
  dexReplayTitle: '点击重播 {name} 捕获语音与庆祝音效',

  // Vinyl Modal
  vinylHeaderTitle: '隐名黑胶盲听选台',
  vinylHeaderSub: '先凭耳朵挑出最顺耳的抓娃娃配乐，再揭晓曲风',
  vinylRevealBtn: '👁️ 揭晓 3 套黑胶曲风',
  vinylHideBtn: '🙈 重新隐藏曲风（盲听模式）',
  vinylPlayBtn: '▶ 播放配乐',
  vinylPauseBtn: '⏸ 暂停配乐',
  vinylMuteOn: '🔊 声音已开启',
  vinylMuteOff: '🔇 已全局静音',
  vinylBgmVol: '背景配乐音量 (BGM)',
  vinylSfxVol: '机械与捕获音效音量 (SFX)',
  vinylVoiceLabel: '捕获成功后播放趣味语音播报',
  vinylBlindSub: '点击试听盲测 · {bpm} BPM',
  vinylPlayingBadge: '正在播放',
  vinylSelectedBadge: '已选定',
  vinylAuditionBadge: '试听',

  // Race Mode (Lobby, HUD, Podium, Controller)
  raceDefaultPlayerName: '绒绒玩家',
  raceAiNormal: '奶油店长 · AI',
  raceAiPro: '绒偶大师 · AI',
  raceLobbyAria: '双人分柜限时竞速大厅',
  raceLobbyTitle: '双人分柜限时竞速 · 对战大厅',
  raceLobbySub: '一人一柜 0 延迟独立抓取 · 规定时间内抓获毛绒玩偶多者获胜',
  raceTabCreate: '创建房间（我是房主）',
  raceTabJoin: '输入房间码加入',
  raceTabAi: '单人 vs 街机 AI',
  raceCloseAria: '关闭',
  raceHostCodeHint: '本局 4 位房间码（好友输入号码或点开邀请链接秒进）',
  racePairedStatus: '双人已配对{ping}',
  raceRoomReadyStatus: '房间已就绪{ping}',
  raceMyNameLabel: '我的昵称',
  raceMyNamePlaceholder: '输入你的昵称',
  raceCopyLink: '复制对战邀请链接',
  raceCopiedLink: '已复制对战链接！',
  raceRegenCode: '重新生成号码',
  raceJoinPairedHint: '已成功连入好友房间 · 等待房主发车开赛',
  raceJoinInputHint: '输入好友的 4 位房间码（支持粘贴或邀请链接直连）',
  raceJoinPairedBadge: '已配对成功{ping}',
  raceJoinAutoBadge: '输入满 4 位自动入房',
  raceLeaveRoom: '退出当前房间',
  raceJoinBtn: '加入房间',
  raceAiHeaderHint: '玩家昵称与 AI 难度（右侧副柜与实况窗同步真实物理）',
  raceAiReadyBadge: '独立 Rapier3D 物理已就绪',
  raceAiNormalPill: '对手：奶油店长（标准）',
  raceAiProPill: '对手：绒偶大师（高手）',
  raceSeatP1Me: 'P1 房主 · 我方',
  raceSeatP1Rival: 'P1 房主 · 对手',
  raceSeatP2Rival: 'P2 挑战者 · 对手',
  raceSeatP2Me: 'P2 挑战者 · 我方',
  raceSeatP2Guest: 'P2 挑战者',
  raceSeatP2Ai: 'P2 街机 AI',
  raceUnit01: 'UNIT 01 居中操控',
  raceUnit02: 'UNIT 02 右侧实况',
  raceSeatMeMeta: '本机 0ms 物理 · 裸眼 3D 视窗就绪',
  raceSeatWaitingName: '等待好友加入...',
  raceSeatWaitingMeta: '发房间码或邀请链接给好友，点开秒进无需注册',
  raceSeatAiMeta: '蜜桃合金天车已就绪 · 同随机种子公平开局',
  raceSeatHostReadyMeta: '已就绪 · {sec}秒 · 裸眼 3D 真实对准',
  raceSeatGuestJoinedMeta: '已连入房间 {code}{ping}',
  raceSeatFriendJoinedMeta: '好友已连入就绪{ping} · 可立即发车！',
  raceRulesDuration: '比赛限时（压哨下爪有效）',
  raceRulesHostOnly: ' · 房主设定',
  raceDur30: '30秒 极速',
  raceDur60: '60秒 闪电',
  raceDur90: '90秒 标准',
  raceDur120: '120秒 耐力',
  raceRulesAimLabel: '对准模式',
  raceRulesAimValue: '纯裸眼 3D 歪头对准 · 无准星',
  raceCtaStartAi: '立即开启 {sec} 秒单人 vs AI 竞速对决！',
  raceCtaGuestWait: '双方已就绪 (2 / 2)！等待房主【{host}】点击发车...',
  raceCtaHostStart: '双方已就绪！立即开启 {sec} 秒双人联机竞速 (2 / 2)',
  raceCtaJoinHint: '输入上方 4 位房间码连入好友房间后即可开赛',
  raceCtaHostWait: '等待好友加入房间后即可发车 (1 / 2)',
  raceCtaPracticeAi: '先和 AI 热身',

  // Race Live HUD
  raceHudMeSuffix: ' (我)',
  raceHudUnitPlush: '只',
  raceHudPts: '{pts} 稀有分',
  raceHudTagNormal: '分柜竞速',
  raceHudTagUrgent: '最后冲刺',
  raceHudTagOvertime: '压哨判定中',
  raceHudModeSeed: '同种子裸眼公平局',
  raceHudModeRoom: '房间 {code}{ping}',
  raceHudQuitBtn: '退出',
  raceHudQuitTitle: '退出本局返回单人模式',
  raceHudCountdownSub: '同随机种子已就位 · 准备抢抓！',
  raceHudEmptyCatch: '待首抓',
  raceHudRivalBadge: 'LIVE 隔壁 02号柜',
  raceHudRivalCount: '{count} 只',

  // Race Results Podium
  raceResultAria: '竞速赛果结算',
  raceHeadlineWin: '竞速胜利！{me} 比 {rival} 赢得对决',
  raceHeadlineDraw: '势均力敌！{me} 比 {rival} 战成平手',
  raceHeadlineLose: '惜败对手！{me} 比 {rival} 差一点翻盘',
  raceReasonWin: '规定时间内你的抓获毛绒玩偶数量领先获胜！',
  raceReasonLose: '{rival}在规定时间内抓获数量领先获胜，再来一局反超！',
  raceReasonRarity:
    '双方同抓 {count} 只，{winner}凭更高稀有度总分（{mePts} vs {rivalPts}）胜出！',
  raceReasonSpeed:
    '双方同抓 {count} 只（{pts} 分），{winner}凭更早达成时间绝杀胜出！',
  raceReasonDraw: '双方战绩难分高下，再来一局决出绒绒屋抓娃王！',
  raceWinnerYou: '你',
  raceRoomBadgeOnline: '{sec}秒联机 · 房间 {code}',
  raceRoomBadgeAi: '{sec}秒竞速 · 种子 #{seed}',
  raceCardYouTag: '（我）',
  raceCardRivalTag: '（隔壁副柜）',
  raceWinnerTag: '胜方',
  raceStatsLine: '下爪 {attempts} 次抓中 {count} 只 · 命中率 {rate}%',
  raceScoreCount: '{count} 只',
  raceScoreRarity: '{pts} 稀有度分',
  raceSavedCollection: '本局抓获的 {count} 只原创毛绒玩偶已全部收录至本地收藏册',
  raceRematchRivalAsked: '{rival} 已发起再战邀请！（已准备 1 / 2）',
  raceRematchWaiting: '已发出再战邀请 · 等待 {rival} 确认...',
  raceRematchIdleOnline: '点击下方「再来一局」或按 Space 发起同房再战',
  raceRematchIdleAi: '{rival} 已准备就绪，随时可再战一局！',
  raceRematchBtnWaiting: '已发出再战邀请 (1 / 2) · 等待对手...',
  raceRematchBtnAccept: '接受挑战 · 立即再战 (Space)',
  raceRematchBtnDefault: '再来一局 (Space)',
  raceBackLobbyBtn: '返回大厅',
  raceExitSingleBtn: '退出至单人',
  raceTagBuzzer: '+{pts} 压哨',
  raceTagLegendary: '+{pts} 传说',
  raceTagRare: '+{pts} 稀有',
  raceEmptySlot: '空槽位',

  // Race Controller live status & error messages
  raceStatusIdleAim: '待机对准中',
  raceStatusWaitingStart: '等待开赛...',
  raceStatusReadyLaunch: '双方同种子已就位 · 准备发车！',
  raceStatusRivalSearching: '隔壁对手正在操控天车寻找目标...',
  raceStatusOvertimeWait: '已收杆 · 等待压哨回合最终结算...',
  raceStatusRivalCaught: '刚抓获【{name}】(+{pts}分)！',
  raceStatusRivalSlip: '差一点！【{name}】半空滑脱了',
  raceStatusAiAiming: '蜜桃合金爪正在瞄准【{name}】...',
  raceStatusAiReset: '天车复位就绪 · 正在物色下一只目标...',
  raceStatusAiDropping: '正在下爪抓取【{name}】！',
  raceStatusAiCarrying: '抓起【{name}】送往洞口！',
  raceStatusAiEmptyEnd: '空爪回城 · 等待结算...',
  raceStatusAiEmpty: '空爪回城调整中...',
  raceStatusMeAiming: '天车移动对准目标中...',
  raceStatusMeDropping: '正在下爪抓取玩偶！',
  raceStatusMeScoring: '成功捕获【{name}】！',
  raceStatusMeReleasing: '正在释放玩偶...',
  raceStatusPlushFallback: '玩偶',
  raceAiNudgeSuffix: '{name}（拨边）',
  raceBannerTitle: '+1 抓获【{name}】（+{pts}分）· 已同步收录收藏册',
  raceBannerBuzzerPrefix: '压哨命中 · ',
  raceBannerLead: '当前 {me} vs {rival} 领先 {diff} 只！',
  raceBannerTrail: '当前 {me} vs {rival} 紧追对手！',
  raceBannerTieRarityLead:
    '同为 {count} 只，凭稀有分 ({mePts} vs {rivalPts}) 反超领先！',
  raceBannerTieRarityTrail:
    '追至 {count} 只，稀有分 ({mePts} vs {rivalPts}) 仍落后！',
  raceBannerTieSpeed:
    '追至 {count} 只 {pts} 分（对手更早达成，再抓 1 只反超）！',
  raceErrServerDown: '连接房间服务器失败，请检查本地或网络服务，或先体验单人 AI',
  raceErrBadCode: '请输入完整的 4 位房间码',
  raceErrConnectJoin: '无法连接到联机房间服务，可先切换「单人 vs 街机 AI」体验',
  raceErrRivalLeft: '对手【{name}】已离开房间',
  raceErrCatalogMismatch:
    '版本不一致（开局布局目录校验不匹配），请双方刷新页面后重试',
  raceErrRoomNotFound: '未找到房间 {code}，请确认 4 位房间码是否正确',
  raceErrRoomFull: '房间 {code} 已满员 (2 / 2)',
  raceErrRoomInProgress: '房间 {code} 比赛进行中，请稍候加入',
  raceErrNeedOpponent: '等待好友加入房间后即可发车！',
  raceFallbackHost: '房主',
  raceFallbackP1: '房主 P1',
  raceFallbackP2: '挑战者 P2',
};

const DICTIONARIES: Record<Locale, Record<MessageKey, string>> = {
  en: EN_MESSAGES,
  zh: ZH_MESSAGES,
};

function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'en';

  try {
    const params = new URLSearchParams(window.location.search);
    const queryLang = params.get('lang')?.toLowerCase();
    if (queryLang === 'en' || queryLang === 'en-us') return 'en';
    if (queryLang === 'zh' || queryLang === 'zh-cn') return 'zh';
  } catch {
    // ignore
  }

  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'en' || saved === 'zh') return saved;
  } catch {
    // ignore
  }

  if (typeof navigator !== 'undefined' && navigator.language) {
    if (navigator.language.toLowerCase().startsWith('zh')) {
      return 'zh';
    }
  }
  return 'en';
}

let currentLocale: Locale = detectInitialLocale();
const listeners = new Set<(locale: Locale) => void>();

export function getLocale(): Locale {
  return currentLocale;
}

export function setLocale(next: Locale): void {
  if (next === currentLocale) return;
  currentLocale = next;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
  } catch {
    // ignore
  }
  applyDocumentLocaleMeta();
  for (const fn of listeners) {
    fn(currentLocale);
  }
}

export function toggleLocale(): Locale {
  const next: Locale = currentLocale === 'en' ? 'zh' : 'en';
  setLocale(next);
  return next;
}

export function subscribeLocale(fn: (locale: Locale) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function t(key: MessageKey, params?: TranslationParams): string {
  let str = DICTIONARIES[currentLocale][key] ?? EN_MESSAGES[key];
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      str = str.replaceAll(`{${k}}`, String(v));
    }
  }
  return str;
}

export function applyDocumentLocaleMeta(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = currentLocale === 'zh' ? 'zh-CN' : 'en';
  document.title = t('pageTitle');
}
