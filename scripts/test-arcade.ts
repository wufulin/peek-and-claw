import assert from 'node:assert/strict';
import test from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { COIN_RULES, CoinPlay, stickInput } from '../src/arcade/CoinPlay';
import { ClawPhysicsWorld } from '../src/physics/ClawPhysicsWorld';
import { OPENING_DISPLAY, PILE_MAX_ALLOWED_PENETRATION, TOTAL_PILE_COUNT } from '../src/physics/PhysicsConfig';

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
