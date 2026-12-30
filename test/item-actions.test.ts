import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import { projectileProfile, TILE } from '../src/game/types';

const unit = TILE / FIXED_DT;
const floor = CONFIG.groundTopRow * TILE;
function near(actual: number, expected: number, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) < tolerance, actual + ' != ' + expected);
}

function room(kind: 'rock' | 'crate' | 'pot', facing: 1 | -1) {
  const game = new Engine();
  const p = game.players[0];
  game.enemies.length = 0;
  game.players[1].x = 55 * TILE;
  game.level.solid.fill(0, game.level.w, CONFIG.groundTopRow * game.level.w);
  const item = game.props.find(o => o.kind === kind)!;
  for (const prop of game.props) prop.alive = prop === item;
  Object.assign(p, { x: 25 * TILE, y: floor, facing, onGround: true });
  Object.assign(item, { x: p.x, y: floor, onGround: true });
  const key = (code: string, down = true) => game.setKey(code, down);
  const tick = () => game.update(FIXED_DT);
  return { game, p, item, key, tick };
}

for (const [kind, w, h, offset, weight] of [
  ['rock', .32, .28, -.02, 1], ['pot', .4, .65, -.025, 1],
  ['crate', .8, .8, -.04, .75], ['bomb', .4, .4, 0, 1],
] as const) {
  const { game, key, tick } = room('rock', 1);
  key('KeyK');
  tick();
  const prop = game.props.find(o => o.kind === kind)!;
  const metric = kind === 'bomb' ? null : CONFIG.itemMetrics[kind];
  near(prop.w / TILE, w);
  near(prop.h / TILE, h);
  if (metric) near(metric.centerOffsetY, offset);
  else near(prop.y - prop.h / 2, game.players[0].y - .55 * TILE);
  near(metric?.spriteTiles ?? CONFIG.bomb.spriteSizeTiles, 1.25);
  const profile = projectileProfile(prop);
  near(profile.weight, weight);
  near(profile.friction, kind === 'bomb' ? .015 : .04);
  near(profile.elasticity, 1);
  console.log('PASS physical profile', kind);
}

{
  const { item, tick } = room('pot', 1);
  item.vx = .1 * unit;
  tick();
  near(item.vx / unit, .06);
  console.log('PASS pot sliding friction');
}

{
  const { item, key, tick, p } = room('rock', 1);
  key('KeyS');
  key('KeyJ');
  tick();
  item.x += TILE * 2;
  for (let i = 2; i <= 6; i++) tick();
  assert.equal(p.held, null);
  assert.equal(item.ownerId, null);
  console.log('PASS a displaced pickup cannot attach at a distance');
}

for (const facing of [1, -1] as const) {
  {
    // Keep falling-speed coverage from the old straight-drop test. The
    // measured toss only has room to accelerate downward off a ledge.
    const { p, item, key, tick, game } = room('crate', facing);
    p.y -= TILE * 3;
    game.level.solid[(CONFIG.groundTopRow - 3) * game.level.w + 25] = 1;
    p.x = (25.5 + facing * .45) * TILE - p.w / 2;
    p.held = item;
    key('KeyS');
    key('KeyJ');
    for (let i = 0; i < 6; i++) tick();
    assert.equal(p.held, null);
    const speeds: number[] = [];
    for (let i = 0; i < 40; i++) {
      tick();
      if (item.vy < 0 && speeds.length) break;
      if (item.vy <= 0) continue;
      speeds.push(item.vy);
      assert.ok(item.vy <= CONFIG.maxFallSpeed * TILE);
    }
    assert.ok(speeds.length >= 3 && speeds.every((v, i) => !i || v > speeds[i - 1]));
    console.log('PASS crate falling acceleration and speed cap', facing);
  }
  for (const kind of ['rock', 'crate'] as const) {
    const { p, item, key, tick } = room(kind, facing);
    const start = p.x;
    const move = facing === 1 ? 'KeyD' : 'KeyA';
    key('KeyS');
    key('KeyJ');
    key(move);
    for (let frame = 1; frame <= 6; frame++) {
      tick();
      key('KeyJ', false);
      key('KeyS', false);
      // Previously frozen for six ticks. From rest S starts a crawl,
      // then releasing it resumes full speed during the same pickup.
      const speed = frame === 1 ? CONFIG.player.crawlSpeed : CONFIG.player.runSpeed;
      near(p.vx, facing * speed * TILE);
      near(p.x, start + facing * (CONFIG.player.crawlSpeed +
        (frame - 1) * CONFIG.player.runSpeed) * TILE * FIXED_DT);
      assert.equal(p.held, frame === 6 ? item : null);
      assert.equal(item.ownerId, frame === 6 ? p.id : null);
    }
    for (const motion of ['walk', 'run', 'turn', 'jump', 'rise']) {
      key('ShiftLeft', motion === 'walk');
      if (motion === 'turn') {
        key(move, false);
        key(facing === 1 ? 'KeyA' : 'KeyD');
      }
      key('Space', motion === 'jump' || motion === 'rise');
      tick();
      const direction = motion === 'walk' || motion === 'run' ? facing : -facing;
      near((p.x - p.prevX) / TILE, direction * (motion === 'walk' ? .0725 : .145));
      for (const [x, y, px, py] of [[item.x, item.y, p.x, p.y], [item.prevX, item.prevY, p.prevX, p.prevY]]) {
        near((x + item.w / 2 - px - p.w / 2) / TILE, direction * (kind === 'rock' ? .25 : .40));
        near((py - y + item.h / 2) / TILE - .55 - CONFIG.itemMetrics[kind].centerOffsetY, kind === 'rock' ? -.25 : -.05);
      }
      near(item.vy, 0);
      assert.equal(p.held, item);
    }
    assert.ok(p.y < floor);
    console.log('PASS pickup, movement and interpolation', kind, facing);
  }

  for (const action of ['rock', 'crate', 'throw'] as const) {
    const throwing = action === 'throw';
    const { p, item, key, tick } = room(throwing ? 'crate' : action, facing);
    p.held = item;
    key('KeyS', !throwing);
    tick();
    const x = item.x;
    key('KeyJ');
    for (let frame = 1; frame < (throwing ? 3 : 6); frame++) {
      tick();
      key('KeyJ', false);
      assert.equal(p.held, item);
      near(item.x, x);
    }
    tick();
    assert.equal(p.held, null);
    near(item.vx / unit, facing * (throwing ? .1725 : .08));
    near(-item.vy / unit, throwing ? .08 : .03);
    near(item.prevX, x);
    near(item.x - x, item.vx * FIXED_DT);
    for (let n = 0; n < 60 && item.vx; n++) tick();
    assert.ok(item.onGround && item.vx === 0);
    // Reference distances are rounded to about four decimal places.
    near((item.x - x) / TILE, facing * (throwing ? 3.39501 : .68002), .0001);
    console.log('PASS release and travel', action, facing);
  }

  const { p, item, key, tick } = room('crate', facing);
  item.x = p.x + p.w / 2 + facing * 1.1 * TILE - item.w / 2;
  assert.equal(item.crateHp, 1);
  key('KeyJ');
  for (let frame = 0; frame < 20 && item.crateHp; frame++) tick();
  assert.equal(item.crateHp, 0);
  assert.equal(item.alive, true);
  near(item.vx / unit, facing * .1);
  near(-item.vy / unit, .1);
  const x = item.x;
  tick();
  assert.equal(item.alive, false);
  near(item.x, x);
  console.log('PASS whip break', facing);
}
