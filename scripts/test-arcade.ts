import assert from 'node:assert/strict';
import test from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { challengeUrl, readChallenge, type Challenge } from '../src/arcade/Challenge';
import { COIN_RULES, CoinPlay, stickInput } from '../src/arcade/CoinPlay';
import { detectInitialLocale, setLocale, t } from '../src/i18n';
import { plushText } from '../src/i18n/plush';
import { FLUFFYLAND_CAST } from '../src/scene/FluffylandPlushies';
import { OffAxisCamera } from '../src/camera/OffAxisCamera';
import { cabinetViewport } from '../src/scene/CabinetViewport';
import { ClawPhysicsWorld } from '../src/physics/ClawPhysicsWorld';
import {
  CHUTE_CENTER_X, CHUTE_CENTER_Z, CHUTE_DROP_X, CHUTE_HALF_W, CLAW_BOUNDS,
  OPENING_DISPLAY, PILE_MAX_ALLOWED_PENETRATION, TOTAL_PILE_COUNT,
} from '../src/physics/PhysicsConfig';

test('English is the default even in a Chinese browser, with explicit link and saved preferences taking priority', (ctx) => {
  ctx.mock.getter(navigator, 'language', () => 'zh-CN');
  const location = { search: '' };
  const storage = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location, localStorage } });
  ctx.after(() => {
    setLocale('en');
    Reflect.deleteProperty(globalThis, 'window');
  });

  assert.equal(detectInitialLocale(), 'en');
  setLocale('zh');
  assert.equal(detectInitialLocale(), 'zh');
  location.search = '?lang=EN-US';
  assert.equal(detectInitialLocale(), 'en');
  location.search = '?lang=ja-JP';
  assert.equal(detectInitialLocale(), 'ja');
  location.search = '?lang=ko-KR';
  assert.equal(detectInitialLocale(), 'ko');
  location.search = '?lang=unknown';
  assert.equal(detectInitialLocale(), 'zh');
  setLocale('ja');
  assert.equal(detectInitialLocale(), 'ja');
  localStorage.getItem = () => { throw new Error('storage disabled'); };
  assert.equal(detectInitialLocale(), 'en');
  location.search = '?lang=zh-CN';
  assert.equal(detectInitialLocale(), 'zh');
});

test('switching locale updates the cabinet, controls and collectible descriptions together', (ctx) => {
  ctx.after(() => setLocale('en'));
  for (const [locale, title, move, drop, bear] of [
    ['zh', '绒绒屋', '移动', '抓取', '蜂蜜小熊'],
    ['ja', 'ふわふわランド', '移動', 'つかむ', 'はちみつベア'],
    ['ko', '플러피랜드', '이동', '잡기', '허니 베어'],
    ['en', 'Fluffyland', 'Move', 'Drop', 'Honey Bear'],
  ] as const) {
    setLocale(locale);
    assert.deepEqual([t('cabinetTitle'), t('stickLabel'), t('dropLabel')], [title, move, drop]);
    const { name, voiceLine } = plushText(FLUFFYLAND_CAST[0]);
    assert.equal(name, bear);
    assert.ok(voiceLine.includes(bear));
    assert.ok(t('toastCaptured', { name, unique: 1, total: 9 }).includes(bear));
    const summary = t('collectionSummaryHtml', { unique: 1, total: 9, pct: 11, catches: 2 });
    assert.match(summary, /1 \/ 9/);
    assert.doesNotMatch(summary, /\{\w+\}/);
  }
});

test('portrait keeps the controls and a larger cabinet in view, including the claw stops and prize chute', () => {
  for (const [w, h] of [[320, 568], [375, 667], [390, 844], [430, 932], [768, 1024]]) {
    const view = cabinetViewport(w, h, 29, 22, false);
    const race = cabinetViewport(w, h, 29, 22, true);
    assert.equal(view.deck + view.glass + view.sky, h);
    assert.ok(view.glass > h * 0.6 && view.sky <= h * 0.16);
    assert.ok(view.deck >= 112 && view.deck === race.deck);
    assert.ok(race.sky >= 170 && race.glass > h * 0.48);
    const camera = new OffAxisCamera(22, w / view.glass);
    const visible = (x: number, z: number) => {
      const px = camera.projectToScreenPx(new Vector3(x, 0, z), w, view.glass).x;
      assert.ok(px > w * 0.036 && px < w * 0.964, `${w}x${h}: (${x}, ${z}) at ${px}px`);
    };
    for (const sign of [-1, 1]) {
      for (const eye of [-0.32, 0, 0.32]) {
        camera.updateOffAxis(eye * camera.screenWidth, 0, 56, sign * view.travel);
        for (const z of [CLAW_BOUNDS.minZ, CLAW_BOUNDS.maxZ]) {
          visible(sign * CLAW_BOUNDS.maxX - 2, z);
          visible(sign * CLAW_BOUNDS.maxX + 2, z);
        }
      }
    }
    camera.updateOffAxis(0, 0, 56, view.travel * CHUTE_DROP_X / CLAW_BOUNDS.maxX);
    visible(CHUTE_CENTER_X - CHUTE_HALF_W, CHUTE_CENTER_Z);
    visible(CHUTE_CENTER_X + CHUTE_HALF_W, CHUTE_CENTER_Z);
  }
  const desktop = cabinetViewport(1440, 820, 29, 22, false);
  assert.equal(desktop.travel, 0);
  assert.equal(desktop.sky, 0);
  assert.equal(desktop.bay, Math.round(desktop.glass * 29 / 22));
});

function cabinet() {
  const wallet = new Map<string, string>();
  return () => new CoinPlay(() => ({
    getItem: key => wallet.get(key) ?? null,
    setItem: (key, data) => { wallet.set(key, data); },
  }));
}

test('one debit and one accepted drop across double taps, timeouts and a busy rig', () => {
  const play = cabinet()();
  let attempts = 0;
  const drop = () => { attempts++; return true; };
  assert.equal(play.drop(drop), false);
  assert.equal(play.insert(), true);
  assert.equal(play.insert(), false);
  assert.equal(play.balance, 9);
  assert.equal(play.drop(drop), false);
  play.advance(COIN_RULES.insertMs, drop);
  assert.equal(play.seconds, 30);
  assert.equal(play.drop(() => false), false);
  assert.equal(play.active, true);
  play.advance(29_999, drop);
  assert.equal(play.seconds, 1);
  play.advance(1, drop);
  assert.equal(play.drop(drop), false);
  play.advance(20, drop);
  assert.equal(attempts, 1);
  assert.equal(play.balance, 9);
  assert.equal(play.paid, false);
});

test('restore an unused credit and its clock, never replay a physical drop', () => {
  const load = cabinet();
  const play = load();
  play.insert();
  assert.equal(load().balance, 9);
  assert.equal(load().insert(), false);
  play.advance(COIN_RULES.insertMs + 6300, () => assert.fail());
  const restored = load();
  assert.equal(restored.seconds, 24);
  assert.equal(restored.drop(() => true), true);
  restored.advance(30_000, () => assert.fail());
  assert.equal(load().active, false);
  assert.equal(load().balance, 9);
});

test('only refill an empty wallet once the final credit is spent', () => {
  const play = cabinet()();
  for (let i = 0; i < 10; i++) {
    assert.equal(play.insert(), true);
    play.refill();
    assert.equal(play.balance, 9 - i);
    play.advance(COIN_RULES.insertMs, () => assert.fail());
    assert.equal(play.drop(() => true), true);
  }
  assert.equal(play.insert(), false);
  play.refill();
  assert.equal(play.balance, 10);
  assert.equal(play.paid, false);
});

test('disabled storage does not prevent in-memory play', () => {
  const play = new CoinPlay(() => { throw new Error('storage disabled'); });
  assert.equal(play.insert(), true);
  play.advance(31_000, () => true);
  assert.equal(play.balance, 9);
  assert.equal(play.active, false);
});

test('stick dead zone, proportional travel and radial clamp', () => {
  assert.deepEqual(stickInput(0.06, 0.08), { x: 0, z: 0 });
  assert.ok(stickInput(0.2, 0).x > 0 && stickInput(0.2, 0).x < stickInput(0.7, 0).x);
  assert.deepEqual(stickInput(3, -4), { x: 0.6, z: -0.8 });
});

test('the front row settles facing the window and a token drives a full Rapier cycle', async () => {
  const world = new ClawPhysicsWorld();
  await world.init(OPENING_DISPLAY.seed, OPENING_DISPLAY.frontRow);
  const pile = world.getPileMetrics();
  assert.equal(pile.activeCount, TOTAL_PILE_COUNT);
  assert.equal(pile.chuteExclusionViolations, 0);
  assert.ok(pile.maxPenetrationCm <= PILE_MAX_ALLOWED_PENETRATION);
  assert.ok(pile.coverageRatio >= 0.85);
  const nearGlass = world.getSnapshot().plushStates.filter(p =>
    p.pos.z > -6 && new Vector3(0, 0, 1).applyQuaternion(new Quaternion().copy(p.quat)).z > 0.76
  );
  assert.ok(new Set(nearGlass.map(p => p.speciesId)).size >= 4);
  const play = cabinet()();
  const drop = () => world.triggerDrop();
  play.insert();
  play.advance(31_000, drop);
  assert.equal(world.getPhase(), 'LOWERING');
  assert.equal(play.drop(drop), false);
  assert.equal(world.canDrop(), false);
  for (let i = 0; i < 1800 && !world.canDrop(); i++) world.stepSingleFixedSubstep();
  assert.equal(world.canDrop(), true);
  assert.equal(world.getSnapshot().dropAttemptCount, 1);
  assert.equal(play.paid, false);
});

test('opening challenge links drop room, profile and camera parameters', () => {
  const page = new URL('https://example.org/play/?room=AB12&name=private&source=camera#old');
  const game: Challenge = { kind: 'solo', layout: null, target: 'honey_bear', grip: 'arcade' };
  const url = challengeUrl(page, game, 'ko', '0123456789ab');
  assert.equal(url.pathname, '/play/');
  assert.equal(url.searchParams.get('card'), '0123456789ab');
  const old = new URL(url);
  old.searchParams.delete('card');
  assert.deepEqual(readChallenge(old.searchParams), game);
  assert.equal(url.searchParams.get('lang'), 'ko');
  assert.equal(url.searchParams.get('source'), 'drag');
  assert.doesNotMatch(url.href, /AB12|private|camera|#old|pile=/);
  assert.deepEqual(readChallenge(url.searchParams), game);
  for (const [key, value] of Object.entries({
    room: 'ABCD', seed: '39', target: '<script>', grip: 'constructor', challenge: 'unknown',
  })) {
    const params = new URLSearchParams(url.searchParams);
    params.set(key, value);
    assert.equal(readChallenge(params), null);
  }
});

test('a shared race or refill restores the actual starting pile after different play histories', async () => {
  const host = new ClawPhysicsWorld();
  const friend = new ClawPhysicsWorld();
  await host.init(OPENING_DISPLAY.seed, OPENING_DISPLAY.frontRow);
  await friend.init(OPENING_DISPLAY.seed, OPENING_DISPLAY.frontRow);
  host.triggerDrop();
  for (let i = 0; i < 160; i++) host.stepSingleFixedSubstep();
  for (const animatePour of [false, true]) {
    host.resetAllPlushies({ seed: 125334, animatePour });
    if (animatePour) for (let i = 0; i < 380; i++) host.stepSingleFixedSubstep();
    assert.ok(host.canDrop());
    const layout = host.getLayout();
    const game: Challenge = animatePour
      ? { kind: 'solo', layout, target: 'cream_bunny', grip: 'casual' }
      : { kind: 'race', layout, laser: true, score: 3, seconds: 30, grip: 'arcade' };
    const url = challengeUrl(new URL('https://fluffyland.vercel.app/'), game, 'en', '0123456789ab');
    assert.ok(url.href.length < 2048);
    const decoded = readChallenge(url.searchParams);
    assert.ok(decoded?.layout);
    assert.deepEqual({ ...decoded, layout }, game);
    assert.equal(decoded.layout.seed, layout.seed);
    friend.applyLayout(decoded.layout);
    assert.equal(friend.getLayoutHash(), layout.layoutHash);
    assert.ok(friend.canDrop());
    if (game.kind === 'race') {
      const pile = url.searchParams.get('pile')!;
      for (const [key, value] of Object.entries({
        room: 'ABCD', grip: 'unknown', seconds: '300', laser: '2', score: '-1', catalog: 'bad',
        seed: '4294967296', pile: 'A'.repeat(pile.length),
      })) {
        const params = new URLSearchParams(url.searchParams);
        params.set(key, value);
        assert.equal(readChallenge(params), null, key);
      }
      url.searchParams.set('pile', pile.slice(1));
      assert.equal(readChallenge(url.searchParams), null);
    }
  }
});
