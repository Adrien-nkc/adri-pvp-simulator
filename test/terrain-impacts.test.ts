import assert from 'node:assert/strict';
import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';

const unit = TILE * 60;
const floor = CONFIG.groundTopRow * TILE;
function close(value: number, expected: number) {
  assert.ok(Math.abs(value - expected) < 1e-8, `${value} != ${expected}`);
}

function arena(side = 1, dead = false) {
  const game = new Engine();
  game.level.solid.fill(0, game.level.w, CONFIG.groundTopRow * game.level.w);
  for (const prop of game.props) prop.alive = false;
  const [p, dummy] = game.players;
  Object.assign(p, { x: 20 * TILE, y: floor, onGround: true, facing: side });
  Object.assign(dummy, { x: 38 * TILE, y: floor, onGround: true });
  if (dead) game.damagePlayer(dummy, dummy.hp);
  Object.assign(game.enemies[0], { x: 50 * TILE, stunT: 5 });
  const tick = () => game.update(FIXED_DT);
  function downBomb() {
    game.setKey('Space', true);
    for (let i = 0; i < 5; i++) tick();
    game.setKey('KeyS', true);
    game.setKey('KeyK', true);
    tick();
    game.setKey('KeyK', false);
    game.setKey('KeyS', false);
    const bomb = game.props.find(o => o.kind === 'bomb')!;
    close((floor - bomb.y) / TILE, 1.10155);
    return bomb;
  }
  return { game, p, dummy, tick, downBomb };
}

for (const side of [1, -1]) {
  for (const dead of [false, true]) {
    // At .10, the bomb clips the corner between frames 2 and 3.
    // At .04 the X and Y overlap intervals miss. Frame 6 is the floor hit.
    for (const [gap, hitFrame] of [[.04, 0], [.10, 3], [1.75, 6], [2, 7]]) {
      const { p, dummy, tick, downBomb } = arena(side, dead);
      dummy.x = p.x + side * gap * TILE;
      const b = downBomb();
      for (let frame = 1; frame <= 10; frame++) {
        tick();
        const hit = hitFrame !== 0 && frame >= hitFrame;
        assert.equal(p.hp, p.maxHp);
        assert.equal(dummy.alive, !dead);
        assert.equal(dummy.hp, dead ? 0 : dummy.maxHp - Number(hit));
        assert.equal(dummy.stunT, hit && !dead ? 2 : 0);
        if (!hit) assert.equal(dummy.vy, 0);
        if (frame === 6) {
          close(b.y, floor);
          close(-b.vy / unit, .105);
        }
        close(side * b.vx / unit, frame <= 6 ? .23 : .215);
        if (frame === hitFrame) {
          assert.equal(dummy.ownerId, p.id);
          // RANGE_TESTS.md:7 supersedes the provisional 15-frame grant for bomb hits.
          assert.equal(dummy.impactInvincibilityFrames, 0);
          close(side * dummy.vx / unit, frame <= 6 ? .184 : .172);
          close(-dummy.vy / unit, .10);
        }
      }
      console.log('PASS jumping down bomb', side, dead, gap, hitFrame);
    }

    for (const kind of ['rock', 'bomb', 'body']) {
      const { game, p, dummy, tick, downBomb } = arena(side, dead);
      const item = kind === 'bomb' ? downBomb() : kind === 'body' ? game.enemies[0]
        : game.props.find(o => o.kind === 'rock')!;
      const wall = side > 0 ? 25 : 15;
      for (let row = CONFIG.groundTopRow - 3; row < CONFIG.groundTopRow; row++) {
        game.level.solid[wall + row * game.level.w] = 1;
      }
      const edge = (side > 0 ? wall : wall + 1) * TILE;
      const targetX = side > 0 ? edge - dummy.w : edge;
      Object.assign(dummy, { x: targetX, stunT: dead ? 0 : .4 });
      // First overlap is on the wall collision tick. Only incoming X qualifies.
      Object.assign(item, { alive: true, ownerId: p.id, onGround: false,
        x: (side > 0 ? edge - item.w : edge) - side * .1 * TILE,
        y: floor - .74 * TILE, vx: side * .23 * unit, vy: .06 * unit });
      tick();
      close(side * item.vx / unit, -.23 * (kind === 'body' ? .125 : .25));
      assert.equal(dummy.hp, dead ? 0 : dummy.maxHp - 1);
      assert.equal(dummy.stunT, dead ? 0 : 2);
      assert.equal(dummy.ownerId, p.id);
      close(side * dummy.vx / unit, .184);
      close(-dummy.vy / unit, .10);
      tick();
      close(dummy.x, targetX);
      close(side * dummy.vx / unit, -.046);
      close((floor - dummy.y) / TILE, .09);
      close(-dummy.vy / unit, .09);
      assert.equal(dummy.alive, !dead);
      console.log('PASS wall contact and independent vertical lift', side, dead, kind);
    }
  }
}

// RANGE_TESTS.md:7 measures from the thrower's position before the K update.
// Measured bomb velocities at contact are in tiles/frame, positive Y up.
for (const [distance, frame, vx, vy, kick] of [
  [1.5, 4, .230, -.190, .184],
  [3, 11, .215, .055, .172],
  [5, 20, .215, -.035, .172],
  [7, 30, .155, 0, .124],
  [10, 0, 0, 0, 0],
]) {
  const { game, p, dummy, tick, downBomb } = arena();
  game.setKey('KeyD', true);
  dummy.x = p.x + (5 * .145 + distance) * TILE;
  const b = downBomb();
  game.setKey('KeyD', false);
  for (let i = 1; i <= (frame || 41); i++) {
    assert.ok(dummy.onGround);
    if (distance === 7 && i === frame) assert.ok(b.onGround && b.vx > 0);
    tick();
    assert.equal(dummy.hp, dummy.maxHp - Number(i === frame));
  }
  close(b.vx / unit, vx);
  close(-b.vy / unit, vy);
  close(dummy.vx / unit, kick);
  close(-dummy.vy / unit, frame ? .10 : 0);
  assert.equal(dummy.stunT / FIXED_DT, frame ? 120 : 0);
  assert.equal(dummy.impactInvincibilityFrames, 0);
  if (distance === 7) assert.ok(b.onGround);
  console.log('PASS running jump downward contact', distance, frame);
}

{
  // Isolate projectile age by restarting a settled bomb just before expiry.
  const { dummy, tick, downBomb } = arena();
  const b = downBomb();
  const fuseFrames = Math.round(CONFIG.bomb.fuseSeconds / FIXED_DT);
  for (let i = 0; i < fuseFrames - 2; i++) tick();
  assert.ok(b.alive && b.onGround && b.vx === 0);
  dummy.x = b.x + b.w + .1 * TILE;
  b.vx = .170 * unit; // one grounded friction step leaves .155
  tick();
  assert.ok(b.alive && b.onGround);
  close(b.fuseT!, FIXED_DT);
  close(b.vx / unit, .155);
  assert.equal(dummy.hp, dummy.maxHp - 1);
  assert.equal(dummy.stunT / FIXED_DT, 120);
  close(dummy.vx / unit, .124);
  close(-dummy.vy / unit, .100);
  assert.equal(dummy.impactInvincibilityFrames, 0);
  console.log('PASS settled bomb moving again on the last live fuse frame');
}

for (const [vx, vy, damage] of [[.15, 0, 0], [0, .15, 0], [.14, .14, 0], [.155, 0, 1], [0, .1512, 1]]) {
  const { dummy, downBomb, tick } = arena();
  const bomb = downBomb();
  // Vertical eligibility on the exact floor tick, before rebound.
  Object.assign(bomb, { x: dummy.x, y: floor - 1, vx: vx * unit, vy: vy * unit - CONFIG.gravity * TILE * FIXED_DT });
  tick();
  assert.equal(dummy.hp, dummy.maxHp - damage);
  assert.equal(dummy.stunT, damage ? 2 : 0);
  assert.equal(dummy.vy < 0, !!damage);
  console.log('PASS strict bomb component thresholds', vx, vy);
}

{
  const { dummy, tick, downBomb } = arena();
  const b = downBomb();
  dummy.impactInvincibilityFrames = 2;
  function hit() {
    Object.assign(b, { x: dummy.x, y: dummy.y, vx: .23 * unit, vy: -.01 * unit, onGround: false });
    tick();
  }
  hit();
  assert.equal(dummy.impactInvincibilityFrames, 1);
  assert.equal(dummy.stunT, 0);
  assert.equal(dummy.vx, 0);
  assert.equal(dummy.vy, 0);
  hit();
  assert.equal(dummy.hp, dummy.maxHp);
  function separate() {
    b.x = 30 * TILE;
    tick();
  }
  separate();
  hit();
  assert.equal(dummy.hp, dummy.maxHp - 1);
  for (let i = 0; i < 16; i++) hit();
  assert.equal(dummy.impactInvincibilityFrames, 0);
  assert.equal(dummy.hp, dummy.maxHp - 1);
  separate();
  hit();
  assert.equal(dummy.hp, dummy.maxHp - 2);
  console.log('PASS bomb invincibility, continuous contact and re-entry after separation');
}
