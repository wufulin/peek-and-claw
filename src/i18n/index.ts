import { JA_MESSAGES } from './ja';
import { KO_MESSAGES } from './ko';

export const LANGUAGES = {
  en: { name: 'English', tag: 'en-US' },
  zh: { name: '简体中文', tag: 'zh-CN' },
  ja: { name: '日本語', tag: 'ja-JP' },
  ko: { name: '한국어', tag: 'ko-KR' },
} as const;
export type Locale = keyof typeof LANGUAGES;

const LOCALE_STORAGE_KEY = 'fluffyland-claw:locale:v1';

type TranslationParams = Record<string, string | number>;

const EN_MESSAGES = {
  // Document & Brand
  pageTitle: 'Fluffyland · Glasses-Free 3D Physics Claw Machine',
  githubStarLabel: 'Star on GitHub',
  githubStarTitle: 'View source code & star on GitHub',
  langToggleTitle: 'Language',
  gameTitle: 'Grab a pal!',
  chuteLabel: 'PRIZE DROP',
  chuteHint: 'Take me home!',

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
  muteSound: 'Mute (M)',
  unmuteSound: 'Unmute (M)',
  muteBtnTitle: 'Shortcut M: Mute / unmute audio',
  calibrateBtn: 'Recenter (C)',
  calibrateBtnTitle: 'Shortcut C: Zero-calibrate to your current posture',
  panelBtn: 'Tune',
  panelBtnTitle: 'Shortcut H: Toggle off-axis & physics tuning panel',
  helpBtn: 'Guide',
  helpBtnTitle: 'Open quick start guide & camera setup',
  raceEntryBtn: '1v1 Race',
  raceEntryTitle: 'Open 1v1 Race (V)',
  topFoldTools: '☰ Menu',
  topFoldCollapse: 'Close',
  topFoldTitle: 'Expand / collapse top toolbar (Shortcut U toggles all)',

  // Bottom HUD
  bottomFoldControls: '☰ Controls',
  bottomFoldCollapse: 'Close',
  bottomFoldTitle: 'Expand / collapse bottom controls (Shortcut U toggles all)',
  dropClawTitle: 'Shortcut Space: Drop the physical 3-prong claw',
  resetPlushBtn: 'Refill (R)',
  resetPlushTitle: 'Shortcut R: Reset & pour a fresh plushie pile',
  srcCamera: 'Webcam',
  srcDrag: 'Mouse Drag',
  srcDummySweep: 'Auto Sweep',
  srcDummyStatic: 'Jitter Test',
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
  cabinetTitle: 'Fluffyland',
  onboardTitle: 'Pick your first plushie',
  onboardSubtitle:
    'Each token gives you one grab. Aim for up to {seconds} seconds before the claw drops automatically.',
  onboardStep1Title: 'Peek Around',
  onboardStep1Desc: 'Lean left, right, or closer to spot hidden plushies',
  onboardStep2Title: 'Aim & Drop',
  onboardStep2Desc: 'Insert a coin, aim with the stick or arrows, then press Drop or Space',
  onboardStep3Title: '1v1 Split-Cabinet',
  onboardStep3Desc: 'Press V to race a friend or the AI',
  onboardBtnCamera: '📷 Enable Webcam (Best 3D)',
  onboardBtnMouse: '🖱️ Play with Touch or Mouse',
  onboardPrivacyNote:
    'MediaPipe runs on your device. Camera images stay in your browser.',

  // Debug Panel
  debugTitle: '3D Projection & Physics',
  debugCloseAria: 'Collapse panel',
  gripCasual: 'Casual (Generous)',
  gripArcade: 'Authentic Arcade',
  gripHardcore: 'Hardcore Realism',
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
  collectionHeaderTitle: 'Plush Collection',
  collectionClearBtn: 'Reset progress',
  collectionCloseAria: 'Close',
  collectionFooterHint:
    'Tap a collected plushie to hear its voice and music.',
  collectionSummaryHtml:
    '<span>Unlocked <strong>{unique} / {total}</strong> ({pct}%)</span><span>Catches <strong>{catches}</strong></span>',
  rarityCommon: 'COMMON · Classic Plush',
  rarityRare: 'RARE · Limited Edition ✨',
  rarityLegendary: 'LEGENDARY · Secret Nebula 🌟',
  captureNewBadge: 'NEW! Added to Collection',
  captureCountBadge: 'Caught ×{count}',
  captureProgressLabel: 'Collection Progress',
  shareResult: 'Share result',
  shareOnX: 'Post on X',
  shareSave: 'Save image',
  shareCopy: 'Copy challenge link',
  shareNative: 'Share…',
  shareManual: 'Copy the link below or save the card.',
  shareHint: 'To include the card on X, save it and attach it to your post.',
  sharePrize: 'I caught {name}!',
  shareScore: 'Caught {count} in {sec}s',
  shareInvite: 'Same pile. Your turn!',
  challengePrize: 'Can you catch {name}?',
  challengeRace: 'Beat {count} in {sec}s',
  challengeSoloHint: 'Same starting pile. Insert a coin and aim with the joystick.',
  challengeRaceHint: 'Race the AI on the same starting pile and beat the shared score.',
  challengeStart: 'Take the challenge',
  challengeWon: 'Challenge complete!',
  captureDismissHint: 'Click card or keep playing to dismiss',
  dexLocked: 'Locked',
  dexLockedHint: 'Catch a plushie to add it to your collection.',
  dexUnknownAlt: 'Locked plushie',
  dexReplayTitle: 'Click to replay {name} celebration voice & fanfare',

  // Vinyl Modal
  vinylBlindTitle: 'Mystery Vinyl {code}',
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
  raceLobbyTitle: '1v1 Race',
  raceLobbySub: 'Catch the most plushies before time runs out.',
  raceTabCreate: 'Create room',
  raceTabJoin: 'Join room',
  raceTabAi: 'Play AI',
  raceCloseAria: 'Close',
  raceHostCodeHint: 'Room code',
  raceCreating: 'Creating room…',
  raceSeatWaitingName: 'Waiting for a friend…',
  racePairedStatus: '{rival} joined',
  raceMyNameLabel: 'Nickname',
  raceCopyLink: 'Copy invite link',
  raceCopyShort: 'Copy link',
  raceCopiedLink: 'Copied!',
  raceCopyFailed: 'Copy failed',
  raceRegenCode: 'New code',
  raceRetry: 'Try again',
  raceJoinInputHint: '4 characters',
  raceLeaveRoom: 'Leave room',
  raceJoinBtn: 'Join room',
  raceDifficulty: 'Difficulty',
  raceAiNormalPill: 'Normal',
  raceAiProPill: 'Pro',
  raceRulesDuration: 'Time',
  raceSeconds: '{sec}s',
  raceStart: 'Start race',
  raceCtaGuestWait: 'Waiting for {host} to start',

  // Race HUD
  raceHudMe: 'You',
  raceHudAi: 'AI',
  raceHudAiPro: 'Pro AI',
  raceHudUnitPlush: '',
  raceHudPts: '{pts} pts',
  raceHudTagNormal: 'TIME',
  raceHudTagUrgent: 'HURRY!',
  raceHudTagOvertime: 'OVERTIME',
  raceHudModeSeed: 'vs AI',
  raceHudModeRoom: '{code}{ping}',
  raceHudQuitBtn: 'Exit',
  raceHudQuitTitle: 'Return to solo play',
  raceHudCountdownSub: 'Get ready!',
  raceHudEmptyCatch: 'No catches',
  raceHudRivalBadge: 'LIVE',
  raceHudRivalCount: '{count} caught',

  // Race results
  raceResultAria: 'Race results',
  raceHeadlineWin: 'You win! {me}–{rival}',
  raceHeadlineDraw: 'Draw! {me}–{rival}',
  raceHeadlineLose: 'You lost {me}–{rival}',
  raceReasonRarity: '{winner} won on rarity points.',
  raceReasonSpeed: '{winner} reached the score first.',
  raceWinnerYou: 'You',
  raceRoomBadgeOnline: '{sec}s · {code}',
  raceRoomBadgeAi: '{sec}s · AI',
  raceCardYouTag: ' (You)',
  raceCardRivalTag: ' (Rival)',
  raceWinnerTag: 'WIN',
  raceStatsLine: 'Drops {attempts} · Hit rate {rate}%',
  raceScoreCount: '{count}',
  raceScoreRarity: '{pts} rarity pts',
  raceSavedCollection: 'Saved to collection',
  raceRematchRivalAsked: '{rival} wants a rematch.',
  raceRematchBtnWaiting: 'Waiting for rival…',
  raceRematchBtnAccept: 'Accept rematch',
  raceRematchBtnDefault: 'Rematch',
  raceBackLobbyBtn: 'Lobby',
  raceExitSingleBtn: 'Solo',
  raceTagBuzzer: '+{pts} Buzzer',
  raceTagLegendary: '+{pts} Secret',
  raceTagRare: '+{pts} Rare',

  // Race status and errors
  raceStatusIdleAim: 'Aiming…',
  raceStatusWaitingStart: 'Waiting to start…',
  raceStatusReadyLaunch: 'Ready!',
  raceStatusRivalSearching: 'Aiming…',
  raceStatusOvertimeWait: 'Waiting for the last drop…',
  raceStatusRivalCaught: 'Caught {name} (+{pts})',
  raceStatusRivalSlip: '{name} slipped!',
  raceStatusAiAiming: 'Aiming for {name}',
  raceStatusAiReset: 'Choosing a plushie…',
  raceStatusAiDropping: 'Going for {name}',
  raceStatusAiCarrying: 'Lifting {name}',
  raceStatusAiEmptyEnd: 'Missed the last grab',
  raceStatusAiEmpty: 'Repositioning…',
  raceStatusMeAiming: 'Aiming…',
  raceStatusMeDropping: 'Dropping…',
  raceStatusMeScoring: 'Caught {name}!',
  raceStatusMeReleasing: 'Releasing…',
  raceStatusPlushFallback: 'plushie',
  raceAiNudgeSuffix: '{name} (nudge)',
  raceBannerTitle: 'Caught {name} (+{pts})',
  raceBannerBuzzerPrefix: 'Buzzer-beater · ',
  raceBannerLead: 'Leading by {diff}',
  raceBannerTrail: 'Trailing {me}–{rival}',
  raceBannerTieRarityLead: 'Tied on catches, ahead on rarity',
  raceBannerTieRarityTrail: 'Tied on catches, behind on rarity',
  raceBannerTieSpeed: 'One more catch to lead!',
  raceErrServerDown: 'Couldn’t create a room. Try again or play AI.',
  raceErrBadCode: 'Enter a 4-character room code.',
  raceErrConnectJoin: 'Couldn’t connect. Try again or play AI.',
  raceErrRivalLeft: '{name} left the room.',
  raceErrCatalogMismatch: 'Different versions. Both players should refresh.',
  raceErrRoomNotFound: 'Room {code} not found. Check the code.',
  raceErrRoomFull: 'Room {code} is full.',
  raceErrRoomInProgress: 'Room {code} is playing. Try later.',
  raceErrNeedOpponent: 'Wait for a friend to join.',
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
  langToggleTitle: '切换语言',
  gameTitle: '欢乐抓娃娃',
  chuteLabel: '取物口',
  chuteHint: '带我回家！',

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
  muteSound: '静音 (M)',
  unmuteSound: '恢复声音 (M)',
  muteBtnTitle: '快捷键 M：快速静音/恢复',
  calibrateBtn: '校准 (C)',
  calibrateBtnTitle: '快捷键 C：以当前坐姿归零校准',
  panelBtn: '调参',
  panelBtnTitle: '快捷键 H：展开/收起调参面板',
  helpBtn: '引导',
  helpBtnTitle: '打开新手引导与摄像头说明',
  raceEntryBtn: '双人竞速',
  raceEntryTitle: '打开双人竞速 (V)',
  topFoldTools: '☰ 菜单',
  topFoldCollapse: '收起',
  topFoldTitle: '展开/折叠顶部状态与工具栏（快捷键 U 一键切换全部）',

  // Bottom HUD
  bottomFoldControls: '☰ 操控',
  bottomFoldCollapse: '收起',
  bottomFoldTitle: '展开/折叠底部操控栏（快捷键 U 一键切换全部）',
  dropClawTitle: '快捷键 Space：下爪抓取',
  resetPlushBtn: '重置 (R)',
  resetPlushTitle: '快捷键 R：重置全部玩偶',
  srcCamera: '摄像头',
  srcDrag: '拖拽视角',
  srcDummySweep: '自动扫视',
  srcDummyStatic: '抖动测试',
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
  gripCasual: '休闲畅抓',
  gripArcade: '真实街机',
  gripHardcore: '硬核拟真',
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
  collectionHeaderTitle: '毛绒收藏册',
  collectionClearBtn: '清空记录',
  collectionCloseAria: '关闭',
  collectionFooterHint: '点击已收藏的玩偶，重听专属语音和音乐。',
  collectionSummaryHtml:
    '<span>已解锁 <strong>{unique} / {total}</strong> ({pct}%)</span><span>累计捕获 <strong>{catches}</strong> 次</span>',
  rarityCommon: 'COMMON · 常驻毛绒款',
  rarityRare: 'RARE · 稀有款 ✨',
  rarityLegendary: 'LEGENDARY · 隐藏星云款 🌟',
  captureNewBadge: 'NEW! 新收录收藏册',
  captureCountBadge: '已捕获 ×{count}',
  captureProgressLabel: '收藏册收集进度',
  shareResult: '分享战绩',
  shareOnX: '分享到 X',
  shareSave: '保存图片',
  shareCopy: '复制挑战链接',
  shareNative: '更多分享方式',
  shareManual: '请手动复制下方链接或保存图片。',
  shareHint: '想在 X 帖文里带上战绩卡？保存图片后，在发帖时添加。',
  sharePrize: '我抓到了{name}！',
  shareScore: '{sec} 秒抓到 {count} 只',
  shareInvite: '同一局，换你来抓！',
  challengePrize: '你能抓到{name}吗？',
  challengeRace: '{sec} 秒内超过 {count} 只',
  challengeSoloHint: '开局布局相同。投币后，使用摇杆瞄准。',
  challengeRaceHint: '与 AI 竞速，挑战好友同一开局的抓取纪录。',
  challengeStart: '开始挑战',
  challengeWon: '挑战成功！',
  captureDismissHint: '点击卡片或继续操作即可收起',
  dexLocked: '未捕获',
  dexLockedHint: '抓到的玩偶会自动加入收藏册。',
  dexUnknownAlt: '未知玩偶',
  dexReplayTitle: '点击重播 {name} 捕获语音与庆祝音效',

  // Vinyl Modal
  vinylBlindTitle: '候选黑胶 {code}',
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
  raceLobbyTitle: '双人竞速',
  raceLobbySub: '限时内，抓得多的人赢',
  raceTabCreate: '创建房间',
  raceTabJoin: '加入房间',
  raceTabAi: '挑战 AI',
  raceCloseAria: '关闭',
  raceHostCodeHint: '房间码',
  raceCreating: '正在建房…',
  raceSeatWaitingName: '等待好友加入',
  racePairedStatus: '{rival} 已加入',
  raceMyNameLabel: '昵称',
  raceCopyLink: '复制邀请链接',
  raceCopyShort: '复制链接',
  raceCopiedLink: '已复制',
  raceCopyFailed: '复制失败',
  raceRegenCode: '换码',
  raceRetry: '重试',
  raceJoinInputHint: '输入 4 位房间码',
  raceLeaveRoom: '退出房间',
  raceJoinBtn: '加入房间',
  raceDifficulty: '难度',
  raceAiNormalPill: '标准',
  raceAiProPill: '高手',
  raceRulesDuration: '时长',
  raceSeconds: '{sec} 秒',
  raceStart: '开始比赛',
  raceCtaGuestWait: '等待房主 {host} 开始',

  // Race HUD
  raceHudMe: '我',
  raceHudAi: 'AI',
  raceHudAiPro: '高手 AI',
  raceHudUnitPlush: '只',
  raceHudPts: '{pts} 分',
  raceHudTagNormal: '倒计时',
  raceHudTagUrgent: '最后冲刺',
  raceHudTagOvertime: '压哨',
  raceHudModeSeed: '挑战 AI',
  raceHudModeRoom: '{code}{ping}',
  raceHudQuitBtn: '退出',
  raceHudQuitTitle: '返回单人模式',
  raceHudCountdownSub: '准备！',
  raceHudEmptyCatch: '待首抓',
  raceHudRivalBadge: '实况',
  raceHudRivalCount: '{count} 只',

  // Race results
  raceResultAria: '比赛结果',
  raceHeadlineWin: '你赢了！{me} 比 {rival}',
  raceHeadlineDraw: '平局！{me} 比 {rival}',
  raceHeadlineLose: '惜败！{me} 比 {rival}',
  raceReasonRarity: '{winner}凭稀有分胜出',
  raceReasonSpeed: '{winner}更早达到这个分数',
  raceWinnerYou: '你',
  raceRoomBadgeOnline: '{sec} 秒 · {code}',
  raceRoomBadgeAi: '{sec} 秒 · AI',
  raceCardYouTag: '（我）',
  raceCardRivalTag: '（对手）',
  raceWinnerTag: '胜',
  raceStatsLine: '下爪 {attempts} 次 · 命中率 {rate}%',
  raceScoreCount: '{count} 只',
  raceScoreRarity: '稀有分 {pts}',
  raceSavedCollection: '已加入收藏册',
  raceRematchRivalAsked: '{rival} 邀你再战',
  raceRematchBtnWaiting: '等待对手确认',
  raceRematchBtnAccept: '接受再战',
  raceRematchBtnDefault: '再来一局',
  raceBackLobbyBtn: '返回大厅',
  raceExitSingleBtn: '单人模式',
  raceTagBuzzer: '+{pts} 压哨',
  raceTagLegendary: '+{pts} 传说',
  raceTagRare: '+{pts} 稀有',

  // Race status and errors
  raceStatusIdleAim: '瞄准中',
  raceStatusWaitingStart: '等待开始',
  raceStatusReadyLaunch: '准备就绪',
  raceStatusRivalSearching: '瞄准中',
  raceStatusOvertimeWait: '等待最后一爪',
  raceStatusRivalCaught: '抓到{name}（+{pts} 分）',
  raceStatusRivalSlip: '{name}滑落了',
  raceStatusAiAiming: '瞄准{name}',
  raceStatusAiReset: '挑选目标',
  raceStatusAiDropping: '抓取{name}',
  raceStatusAiCarrying: '提起{name}',
  raceStatusAiEmptyEnd: '最后一爪落空',
  raceStatusAiEmpty: '重新瞄准',
  raceStatusMeAiming: '瞄准中',
  raceStatusMeDropping: '下爪中',
  raceStatusMeScoring: '抓到{name}！',
  raceStatusMeReleasing: '松爪中',
  raceStatusPlushFallback: '玩偶',
  raceAiNudgeSuffix: '{name}（拨边）',
  raceBannerTitle: '抓到{name}（+{pts} 分）',
  raceBannerBuzzerPrefix: '压哨 · ',
  raceBannerLead: '领先 {diff} 只',
  raceBannerTrail: '暂时落后 {me} 比 {rival}',
  raceBannerTieRarityLead: '数量相同，稀有分领先',
  raceBannerTieRarityTrail: '数量相同，稀有分落后',
  raceBannerTieSpeed: '再抓一只就领先！',
  raceErrServerDown: '建房失败，请重试或挑战 AI',
  raceErrBadCode: '请输入 4 位房间码',
  raceErrConnectJoin: '连接失败，请重试或挑战 AI',
  raceErrRivalLeft: '{name} 已离开',
  raceErrCatalogMismatch: '版本不同，请双方刷新',
  raceErrRoomNotFound: '找不到房间 {code}，请核对房间码',
  raceErrRoomFull: '房间 {code} 已满',
  raceErrRoomInProgress: '房间 {code} 正在比赛，请稍后加入',
  raceErrNeedOpponent: '请等待好友加入',
  raceFallbackHost: '房主',
  raceFallbackP1: '房主 P1',
  raceFallbackP2: '挑战者 P2',
};

const DICTIONARIES: Record<Locale, Record<MessageKey, string>> = {
  en: EN_MESSAGES,
  zh: ZH_MESSAGES,
  ja: JA_MESSAGES,
  ko: KO_MESSAGES,
};

export function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'en';

  const query = new URLSearchParams(window.location.search).get('lang')?.toLowerCase();
  for (const [locale, { tag }] of Object.entries(LANGUAGES)) {
    if (query === locale || query === tag.toLowerCase()) return locale as Locale;
  }

  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved && Object.hasOwn(LANGUAGES, saved)) return saved as Locale;
  } catch {
    // A restricted browser can still switch languages for this session.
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
  document.documentElement.lang = currentLocale === 'zh' ? 'zh-CN' : currentLocale;
  document.title = t('pageTitle');
}
