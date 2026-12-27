import assert from 'node:assert/strict';
import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE, type PropKind } from '../src/game/types';

const unit = TILE / FIXED_DT;
const floor = CONFIG.groundTopRow * TILE;
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

function test(name: string, run: () => void) {
  try {
    run();
    console.log('PASS', name);
  } catch (error) {
    console.log('FAIL', name, String(error));
    process.exitCode = 1;
  }
}

function launch(side: 1 | -1, up: boolean, gap: number | null, kind: PropKind = 'rock') {
  const game = new Engine();
  const [p1, p2] = game.players;
  game.level.solid.fill(0, game.level.w, CONFIG.groundTopRow * game.level.w);
  game.enemies[0].x = 58 * TILE;
  for (const prop of game.props) prop.alive = false;
  Object.assign(p1, { x: 30 * TILE, y: floor, onGround: true, facing: side });
  Object.assign(p2, { x: p1.x, y: floor, onGround: true });
  const tick = () => game.update(FIXED_DT);
  function press(...keys: string[]) {
    for (const k of keys) game.setKey(k, true);
    tick();
    for (const k of keys) game.setKey(k, false);
  }
  if (kind === 'bomb') press('KeyS', 'KeyK');
  press('KeyS', 'KeyJ');
  assert.equal(p1.held, p2);
  tick();
  // Place after pickup so the overlap case cannot select the rock instead.
  const item = game.props.find(prop => prop.kind === kind)!;
  Object.assign(item, { alive: gap !== null, y: floor, vx: 0, vy: 0, onGround: true,
    x: p1.x + (p1.w - item.w) / 2 + side * (gap ?? 0) * TILE });
  press(...(up ? ['KeyW', 'KeyJ'] : ['KeyJ']));
  assert.equal(p1.held, null);
  near(p2.vx / unit, side * .23);
  near(-p2.vy / unit, up ? .24 : .12);
  return { game, p1, p2, item, tick };
}

for (const side of [1, -1] as const) {
  for (const up of [false, true]) {
    for (const gap of [.7, 2, 5, 0]) {
      test(`P2 ${up ? 'up' : 'forward'} facing ${side}, rock ${gap} tiles ahead`, () => {
        const { p1, p2, item, tick } = launch(side, up, gap);
        const control = launch(side, up, null);
        let touched = false;
        let previous = item.x;
        for (let frame = 1; frame <= 180; frame++) {
          tick();
          control.tick();
          assert.equal(p1.hp, p1.maxHp, 'thrower damage on frame ' + frame);
          assert.equal(p1.stunT, 0);
          assert.equal(p1.impactInvincibilityFrames, 0);
          assert.equal(p2.hp, p2.maxHp);
          for (const key of ['x', 'y', 'vx', 'vy', 'onGround'] as const) {
            assert.equal(p2[key], control.p2[key], `rock changed P2 ${key} on frame ${frame}`);
          }
          assert.ok(side * item.vx >= 0 && side * (item.x - previous) >= 0, 'backwards on frame ' + frame);
          previous = item.x;
          if (!touched && item.vx !== 0) {
            touched = true;
            assert.equal(item.ownerId, p1.id);
            near(item.vx, p2.vx * .8);
            near(-item.vy / unit, .1);
          }
        }
        // The arcs clear some floor rocks. Guard against false hits and
        // against passing by disabling all body-to-rock interactions.
        assert.equal(touched, gap <= .7 || (!up && gap === 5));
        assert.ok(p2.onGround && item.onGround && p2.vx === 0 && item.vx === 0);
      });
    }
  }
}

for (const kind of ['crate', 'pot', 'bomb'] as const) {
  test(kind + ' body contact impulse', () => {
    const { item, p2, tick } = launch(1, false, .7, kind);
    const fuse = item.fuseT;
    tick();
    assert.ok(item.alive);
    near(item.vx, p2.vx * (kind === 'bomb' ? 1 : .8));
    near(-item.vy / unit, kind === 'bomb' ? 2 / 60 : .1);
    if (kind === 'bomb') near(item.fuseT!, fuse! - FIXED_DT);
  });
}

test('initial overlap stays harmless until separation, then the rock can hit P1', () => {
  const { p1, p2, item, tick } = launch(1, false, 0);
  tick();
  assert.equal(item.ownerId, p1.id);
  for (let i = 0; i < 6; i++) {
    tick();
    assert.equal(p1.hp, p1.maxHp);
    assert.equal(p2.hp, p2.maxHp);
  }
  assert.ok(item.x > p1.x + p1.w);
  // Simulate a separate qualifying return, without changing wall response.
  Object.assign(item, { x: p1.x + p1.w + 1, y: floor - 1, vx: -.18 * unit, vy: -.01 * unit });
  tick();
  assert.equal(p1.hp, p1.maxHp - 1);
  near(p1.vx / unit, -.18 * .8);
});
