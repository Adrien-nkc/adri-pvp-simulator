import assert from 'node:assert/strict';
import { Engine } from '../src/game/engine';
import { TILE } from '../src/game/types';
import { room, unit, near, velocity } from './worldHarness';

function launch(kind: 'lockedChest' | 'rock', target: 'rock' | 'idol',
  side: -1 | 1, up: boolean, run: boolean, distance: number) {
  const scene = room([{ kind, x: 20 }, { kind: target, x: 22 }]);
  const { game, player, items: [item, other], tick } = scene;
  Object.assign(player, { x: 20 * TILE, facing: side, held: item });
  if (run) game.setKey(side === 1 ? 'KeyD' : 'KeyA', true);
  tick();
  other.x = player.x + (player.w - other.w) / 2 + side * distance * TILE;
  game.setKey('KeyW', up);
  game.setKey('KeyJ', true);
  tick();
  game.setKey('KeyJ', false);
  game.setKey('KeyW', false);
  assert.ok(game.isThrown(item));
  return scene;
}

let scenarios = 0, transfers = 0;
for (const kind of ['lockedChest', 'rock'] as const)
for (const target of ['idol', 'rock'] as const)
for (const side of [-1, 1] as const)
for (const up of [false, true])
for (const run of [false, true])
for (let quarter = 2; quarter <= 10; quarter++) {
  const distance = quarter / 4;
  const { game, player, items: [source, other], tick } = launch(kind, target, side, up, run, distance);
  let transferred = false;
  const label = [kind, target, side, up, run, distance].join(' ');
  for (let frame = 1; frame <= 70; frame++) {
    tick();
    if (!transferred && other.ownerId !== null) {
      transferred = true;
      transfers++;
      assert.equal(other.ownerId, player.id);
      assert.equal(other.lastOwnerId, player.id);
      assert.equal(game.isThrown(other), false, 'a push must retain loose-item physics');
      velocity(other, source.vx / unit * .8, .1);
    }
    assert.equal(player.hp, player.maxHp, label + ' frame ' + frame);
    assert.equal(player.stunT, 0);
    near(player.vx / unit, run ? side * .145 : 0);
    near(player.vy, 0);
  }
  // Longer throws can fly clear. A close throw must actually push the target.
  if (distance === .5) assert.ok(transferred, label);
  scenarios++;
}
console.log('PASS', scenarios, 'throw scenarios,', transfers, 'actual transfers');

// Propagation continues through a second loose item. After the idol has
// cleared the thrower, the newly launched key still needs its own guard.
{
  const { game, player, items: [source, idol], tick } = launch('rock', 'idol', 1, false, true, .5);
  tick();
  source.alive = false;
  tick(2);
  assert.ok(idol.x > player.x + player.w);
  const key = game.spawnProp('key', idol.x + idol.w + 1, idol.y);
  tick();
  assert.equal(key.ownerId, player.id);
  velocity(key, .24, .1);
  idol.alive = false;
  // Isolate the overlap on the key's first step without changing its velocity.
  player.x = key.x;
  tick();
  assert.equal(player.hp, player.maxHp);
  assert.equal(player.stunT, 0);
  tick(60);
  assert.equal(key.ownerId, null);
  assert.equal(key.lastOwnerId, player.id);
  Object.assign(key, { x: player.x, y: player.y, onGround: false, vx: .22 * unit });
  tick();
  assert.equal(player.hp, player.maxHp - 1);
}

// Isolate the secondary projectile from the direct throw after the real hit.
for (const victim of ['dummy', 'enemy', 'return'] as const) {
  const { game, player, dummy, items: [source, other], tick } = launch('lockedChest', 'idol', 1, false, true, .5);
  tick();
  velocity(other, .208, .1);
  source.alive = false;
  if (victim === 'return') {
    game.setKey('KeyD', false);
    tick(5);
    assert.equal(player.hp, player.maxHp);
    // After genuine separation, a new incoming contact uses direct throw rules.
    Object.assign(other, { x: player.x + player.w + 1, y: player.y, vx: -.2 * unit, vy: 0 });
    tick();
    assert.equal(player.hp, player.maxHp - 1);
    near(player.vx / unit, -.16);
  } else {
    const target = victim === 'dummy' ? dummy : new Engine(42).enemies[0];
    if (target.kind === 'caveman') {
      game.enemies.push(target);
      target.stunT = 1;
    }
    Object.assign(target, { x: other.x + other.w + 1, y: player.y, onGround: true });
    tick();
    assert.equal(target.hp, target.maxHp - 1);
    assert.equal(target.ownerId, player.id);
    near(target.vx / unit, .208 * .8);
    near(target.vy / unit, -.1);
    assert.equal(player.hp, player.maxHp);
  }
}
