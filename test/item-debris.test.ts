import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';
import { floor, near, room, unit } from './worldHarness';

const fx = CONFIG.itemDebris;
for (const [kind, material, count, min, max] of [
  ['pot', 'ceramic', 4, .25, .5], ['skull', 'bone', 3, .3, .6],
  ['eggplant', 'eggplant', 4, .28, .55],
] as const) {
  for (const cause of ['floor', 'ceiling', 'wall', 'whip', 'rock', 'pellet', 'blast']) {
    const { game, player, items: [item], tick } = room([{ kind, x: 20 }]);
    const pieces = game.itemDebris.pieces;
    const row = CONFIG.groundTopRow;
    if (cause === 'floor') Object.assign(item, { y: floor - 1, vy: .15 * unit, onGround: false });
    if (cause === 'ceiling') {
      game.level.solid[(row - 3) * game.level.w + 20] = 1;
      Object.assign(item, { y: floor - 2 * TILE + item.h + 1, vy: -.18 * unit, onGround: false });
    }
    if (cause === 'wall') {
      game.level.solid[(row - 1) * game.level.w + 21] = 1;
      Object.assign(item, { x: 21 * TILE - item.w - 1, vx: .2 * unit });
    }
    if (cause === 'whip') {
      player.x = 19 * TILE - player.w / 2;
      game.setKey('KeyJ', true);
    }
    if (cause === 'rock') {
      for (const side of [-1, 1]) {
        const rock = game.spawnProp('rock', 0, floor);
        rock.x = side < 0 ? item.x + item.w + 1 : item.x - rock.w - 1;
        rock.vx = side * .23 * unit;
      }
    }
    if (cause === 'pellet') {
      player.x = 18 * TILE;
      player.held = game.spawnProp('shotgun', player.x, floor);
      game.setKey('KeyJ', true);
    }
    if (cause === 'blast') {
      const bomb = game.spawnProp('bomb', item.x - TILE, floor);
      bomb.fuseT = .001;
      // A blast launches the item. The subsequent wall hit breaks it.
      for (let r = row - 7; r < row; r++) game.level.solid[r * game.level.w + 23] = 1;
      tick();
      assert.ok(item.alive && item.vx > 0);
      assert.equal(pieces.length, 0);
    }
    for (let i = 0; i < 30 && item.alive; i++) tick();
    const label = kind + ' ' + cause;
    assert.equal(item.alive, false, label);
    assert.equal(pieces.length, count, label);
    assert.equal(new Set(pieces.map(s => s.vx)).size, count);
    assert.equal(new Set(pieces.map(s => s.vy)).size, count);
    for (const s of pieces) {
      assert.equal(s.material, material);
      assert.equal(s.age, 0);
      near(s.x + s.w / 2, item.x + item.w / 2);
      near(s.y - s.h / 2, item.y - item.h / 2);
      assert.ok(Math.abs(s.vx / unit) <= .1 && -s.vy / unit >= .1 && -s.vy / unit <= .2);
      assert.ok(s.angle >= 0 && s.angle < 2 * Math.PI && Math.abs(s.spin) <= .2);
      for (const n of [s.widthPx, s.heightPx]) assert.ok(n >= min * TILE && n <= max * TILE);
      assert.ok(s.w < s.widthPx && s.h < s.heightPx);
    }
    tick();
    assert.equal(pieces.length, count, label + ' duplicate burst');
  }
}

function setup() {
  const scene = room([]);
  const { itemDebris } = scene.game;
  itemDebris.burst('ceramic', 20.5 * TILE, floor - 4.5 * TILE);
  const pieces = itemDebris.pieces;
  pieces.length = 1;
  return { ...scene, pieces, s: pieces[0] };
}

{
  const { tick, s } = setup();
  const { x, y, vx, vy, angle, spin } = s;
  tick(5);
  near(s.vx, vx);
  near(s.vy, vy + .05 * unit);
  near(s.x, x + 5 * vx / unit * TILE);
  near(s.y, y + (5 * vy / unit + .15) * TILE);
  near(s.angle, angle + 5 * spin);
}

for (const side of [-1, 1]) for (const speed of [.02, .09]) {
  const { game, tick, s, pieces } = setup();
  game.level.solid[(CONFIG.groundTopRow - 5) * game.level.w + 20 + side] = 1;
  const edge = side > 0 ? 21 * TILE - s.w : 20 * TILE;
  s.x = edge - side;
  s.vx = side * speed * unit;
  tick();
  near(s.x, edge);
  near(s.vx / unit, -side * speed * .25);
  assert.equal(pieces.length, speed < fx.slowWallSpeed ? 0 : 1);
}
{
  const { game, tick, s, pieces } = setup();
  game.level.solid[(CONFIG.groundTopRow - 6) * game.level.w + 20] = 1;
  const ceiling = floor - 5 * TILE;
  s.y = ceiling + s.h + 1;
  s.vy = -.19 * unit;
  tick();
  near(s.y - s.h, ceiling);
  near(s.vy / unit, .09);
  assert.equal(s.expires, fx.maxFrames);
  assert.equal(pieces.length, 1);
}

for (const rebound of [false, true]) for (const speed of [.05, .18]) {
  const { tick, s, pieces } = setup();
  s.y = floor - 1;
  s.vy = (speed - .01) * unit;
  s.rebound = rebound;
  tick();
  near(s.y, floor);
  near(s.vy / unit, speed > CONFIG.bounceCutoff ? -speed * .5 : 0);
  const duration = rebound && speed > CONFIG.bounceCutoff ? fx.reboundFrames : fx.shortFrames;
  tick(duration - 1);
  assert.equal(pieces.length, 1);
  assert.ok(s.y <= floor);
  tick();
  assert.equal(pieces.length, 0);
}

{
  const { game, tick, pieces, s } = setup();
  for (let i = 0; i < fx.maxFrames - 1; i++) {
    // Keep the particle in open air to isolate the age safeguard.
    s.vy = 0;
    tick();
  }
  assert.equal(pieces.length, 1);
  tick();
  assert.equal(pieces.length, 0);
  for (let i = 0; i < 50; i++) game.itemDebris.burst('bone', 20 * TILE, floor - TILE);
  assert.equal(pieces.length, fx.maxActive);
  tick(fx.maxFrames);
  assert.equal(pieces.length, 0);
}

{
  function play(withDebris: boolean) {
    const { game, player, dummy, tick } = room([{ kind: 'crate', x: 7 }, { kind: 'rock', x: 8 }]);
    dummy.x = 10 * TILE;
    if (withDebris) {
      for (let i = 4; i <= 10; i++) game.itemDebris.burst('bone', i * TILE, floor - TILE);
      for (const s of game.itemDebris.pieces) s.vx = .23 * unit;
    }
    game.setKey('KeyD', true);
    tick(20);
    const before = [player.hp, dummy.hp, game.props[0].crateHp];
    player.held = game.spawnProp('shotgun', player.x, floor);
    game.setKey('KeyJ', true);
    tick(3);
    return { before, players: game.players, props: game.props, pellets: game.shotgunPellets,
      sounds: game.drainSounds(), pickups: game.cratePickups };
  }
  assert.deepEqual(play(true), play(false));
}
console.log('PASS material debris, terrain response, lifetime and gameplay isolation');
