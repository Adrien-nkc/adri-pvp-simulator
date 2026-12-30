import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { FIXED_DT } from '../src/game/engine';
import { TILE, itemProfile, type PropKind } from '../src/game/types';
import { floor, near, room, unit, velocity } from './worldHarness';

const rock = { kind: 'rock', x: 20, height: 4 } as const;

// Provisional world contact limits. Incoming motion is sampled after gravity
// and friction, before any response. These are independent of actor damage.
for (const [vx, other, gap, hit] of [
  [.08, 0, .35, false], [.1, 0, .35, false], [.101, 0, .35, true],
  [.18, .08, .35, false], [.18, .06, .35, true],
  [.18, .18, .25, false], [.08, -.08, .35, false],
  [-.18, .18, .25, false], [.12, .25, .25, false],
  [.23, 0, .8, false], [.23, 0, .35, true],
] as const) {
  for (const side of [-1, 1]) {
    const { items: [a, b], tick } = room([
      { ...rock, vx: side * vx, owner: 1 },
      { ...rock, x: rock.x + side * gap, vx: side * other },
    ]);
    tick();
    velocity(a, side * vx, -.01);
    velocity(b, side * (hit ? vx * .8 : other), hit ? .1 : -.01);
    assert.equal(b.ownerId, hit ? 1 : null);
  }
}

for (const reverse of [false, true]) {
  const { items: [a, b], tick } = room([
    { ...rock, vx: .18, owner: 1 }, { ...rock, x: 20.5, vx: -.16, owner: 2 },
  ], reverse);
  tick();
  velocity(a, -.128, .1);
  velocity(b, .144, .1);
  assert.deepEqual([a.ownerId, b.ownerId], [2, 1]);
}

for (const [vx, vy, dx, dy, hit] of [
  [0, -.16, 0, -.35, true], [0, .16, 0, .35, true],
  [.14, -.14, .39, -.35, true], [.08, -.08, .35, -.31, false],
  [.19, -.05, .1, -.30, false], // fast tangential movement across a slow vertical contact
  [.2, .2, .49, -.25, false], // crosses the bounding rectangle but misses the corner
] as const) {
  const { items: [, b], tick } = room([
    { ...rock, vx, vy, owner: 1 }, { ...rock, x: 20 + dx, height: 4 + dy },
  ]);
  tick();
  velocity(b, hit ? vx * .8 : 0, hit ? .1 : -.01);
  assert.equal(b.ownerId, hit ? 1 : null);
}

for (const [kind, weight] of [['rock', 1], ['idol', .75], ['ushabti', .5]] as const) {
  const { items: [, b], tick } = room([{ ...rock, vx: .2 }, { ...rock, kind, x: 20.45 }]);
  assert.equal(itemProfile(kind).weight, weight);
  tick();
  velocity(b, .16, .1);
  assert.ok(b.alive);

  const bounce = room([{ ...rock, kind }]);
  const [item] = bounce.items;
  item.y = floor - .05 * TILE;
  item.vx = .2 * unit;
  item.vy = .19 * unit;
  bounce.tick();
  velocity(item, .2, .1 * weight);
  bounce.tick();
  velocity(item, .16, .1 * weight - .01);
  bounce.tick();
  near(item.vx / unit, .16);
  const row = CONFIG.groundTopRow - 5;
  bounce.game.level.solid[21 + row * bounce.game.level.w] = 1;
  Object.assign(item, { x: 21 * TILE - item.w - 1, y: floor - 4 * TILE, vx: .2 * unit, vy: 0 });
  bounce.tick();
  velocity(item, -.05, -.01);
  Object.assign(item, { x: 21.1 * TILE, y: floor - 4 * TILE + item.h + 1, vx: 0, vy: -.21 * unit });
  bounce.tick();
  velocity(item, 0, -.1 * weight);
}

{
  const profile = CONFIG.objectPhysics.ushabti;
  const original = profile.world.incomingScale;
  try {
    Object.assign(profile.world, { incomingScale: 1.5 });
    const { items: [, b], tick } = room([{ ...rock, vx: .2 }, { ...rock, kind: 'ushabti', x: 20.45 }]);
    tick();
    velocity(b, .24, .15);
    near(profile.weight, .5);
  } finally {
    Object.assign(profile.world, { incomingScale: original });
  }
}

for (const speed of [.13, .16]) {
  const { items: [a, b], tick } = room([
    { kind: 'rock', x: 20, vx: speed, owner: 1 }, { kind: 'rock', x: 20.35 },
  ]);
  tick();
  velocity(a, speed - .04, 0);
  velocity(b, speed > .14 ? .096 : 0, speed > .14 ? .1 : 0);
  tick(80);
  assert.ok(a.onGround && b.onGround);
  assert.equal(a.ownerId, null);
  assert.equal(a.lastOwnerId, 1);
  assert.equal(b.lastOwnerId, speed > .14 ? 1 : null);
  velocity(a, 0, 0);
  velocity(b, 0, 0);
}

function chain(reverse: boolean) {
  const { items: [a, b, c], tick } = room([
    { ...rock, vx: .23, owner: 1 }, { ...rock, x: 20.5 }, { ...rock, x: 20.95 },
  ], reverse);
  const history = [];
  for (let frame = 1; frame <= 60; frame++) {
    tick();
    if (frame === 1) {
      velocity(b, .184, .1);
      velocity(c, 0, -.01);
    }
    if (frame === 2) {
      velocity(c, .1472, .1);
      assert.equal(c.ownerId, 1);
    }
    history.push([a, b, c].map(o => [o.x, o.y, o.vx, o.vy, o.ownerId]));
  }
  return history;
}
assert.deepEqual(chain(false), chain(true));
assert.deepEqual(chain(false), chain(false));

{
  const { items: [a, b], tick } = room([{ ...rock, vx: .2 }, { ...rock, x: 20.4 }]);
  tick();
  velocity(b, .16, .1);
  b.vx = b.vy = 0;
  tick();
  velocity(b, 0, -.01); // still overlapping, despite renewed relative speed
  b.x += 3 * TILE;
  tick();
  b.x = a.x + .4 * TILE;
  tick();
  velocity(b, .16, .1);
}

for (const kind of ['pot', 'eggplant', 'skull'] as const) {
  for (const incoming of [true, false]) {
    const { items, game, tick } = room([
      { ...rock, kind: incoming ? 'rock' : kind, vx: .2 },
      { ...rock, kind: incoming ? kind : 'rock', x: 20.45 },
    ]);
    tick(2);
    assert.equal(items[incoming ? 1 : 0].alive, false);
    assert.ok(items[incoming ? 0 : 1].alive);
    assert.deepEqual(game.drainSounds().filter(s => s === 'potBreak'), ['potBreak']);
  }
}

// Without changing the profile, a weak wall hit only shatters a thrown pot.
for (const thrown of [false, true]) {
  const { game, items: [pot], player, tick } = room([{ ...rock, kind: 'pot' }]);
  if (thrown) {
    player.held = pot;
    game.setKey('KeyJ', true);
    tick();
    assert.ok(game.isThrown(pot));
  }
  const row = CONFIG.groundTopRow - 4;
  game.level.solid[21 + row * game.level.w] = 1;
  Object.assign(pot, {
    x: 21 * TILE - pot.w - 1, y: floor - 3 * TILE, vx: .06 * unit, vy: 0, onGround: false,
  });
  tick();
  assert.equal(pot.alive, !thrown);
  if (!thrown) velocity(pot, -.015, -.01);
}

// A real throw transfers only on its movement step. An item in hand is
// excluded even when a loose projectile passes through its exact location.
{
  const { game, player, items: [a, b], tick } = room([rock, { ...rock, kind: 'idol', x: 21 }]);
  player.held = a;
  tick();
  Object.assign(b, { x: a.x + .5 * TILE, y: a.y, vx: -.2 * unit, vy: 0 });
  tick();
  assert.equal(player.held, a);
  velocity(a, 0, 0);
  velocity(b, -.2, -.01);
  Object.assign(b, { x: a.x + .4 * TILE, y: a.y, vx: 0, vy: 0 });
  game.setKey('KeyJ', true);
  tick();
  assert.ok(game.isThrown(a));
  near(b.vx, 0);
  tick();
  velocity(b, .184, .1);
  assert.equal(b.ownerId, player.id);
}

{
  const profile = CONFIG.objectPhysics.key;
  const previous = profile.gravityScale;
  try {
    Object.assign(profile, { gravityScale: .5 });
    const { items: [key, other], tick } = room([{ ...rock, kind: 'key', vx: .2 }, { ...rock, x: 24 }]);
    tick(3);
    velocity(key, .2, -.015);
    velocity(other, 0, -.03);
  } finally {
    Object.assign(profile, { gravityScale: previous });
  }
}

for (const kind of ['crate', 'present', 'chest', 'lockedChest'] as const) {
  const { game, items: [, target], tick } = room([
    { ...rock, vx: .23 }, { ...rock, kind, x: 20.65 }, { ...rock, x: 21.3, vx: -.23 },
  ]);
  tick();
  velocity(target, .184, .1);
  tick(5);
  const locked = kind === 'lockedChest';
  assert.equal(target.alive, locked);
  assert.equal(game.cratePickups.length, locked ? 0 : 1);
  if (!locked) assert.equal(game.cratePickups[0].kind, target.crateContents);
  assert.equal(game.drainSounds().filter(s => s === 'crateBreak').length, locked ? 0 : 1);
}

// Native throw registration selects an independent profile. Temporarily tune
// it to prove that free movement and explicit throws can differ.
for (const thrown of [false, true]) {
  const { game, player, items: [a, b], tick } = room([{ ...rock }, { ...rock, x: 21 }]);
  if (thrown) {
    player.held = a;
    game.setKey('KeyJ', true);
    tick();
    assert.ok(game.isThrown(a));
  }
  Object.assign(a, { x: b.x - .4 * TILE, y: b.y, vx: .14 * unit, vy: 0, onGround: false });
  const limits = CONFIG.objectPhysics.rock.world.thrown;
  const original = limits.minX;
  try {
    Object.assign(limits, { minX: .15 });
    tick();
    velocity(b, thrown ? 0 : .112, thrown ? -.02 : .1);
  } finally {
    Object.assign(limits, { minX: original });
  }
}

function fire(kind: PropKind, heldByDummy = false) {
  const { game, items: [gun, target], player, dummy, tick } = room([
    { kind: 'shotgun', x: 4 }, { kind, x: 6 },
  ]);
  player.held = gun;
  if (heldByDummy) {
    Object.assign(dummy, { hp: 10, maxHp: 10, held: target, x: 6 * TILE });
    target.ownerId = dummy.id;
  }
  game.setKey('KeyJ', true);
  tick(3);
  const spread = game.shotgunPellets.map(p => [p.vx, p.vy]);
  assert.equal(spread.length, CONFIG.shotgun.pelletCount);
  for (let i = 0; i < 12 && !target.vx && target.alive; i++) tick();
  return { game, target, dummy, spread };
}
{
  const { target, spread } = fire('idol');
  velocity(target, .1, .1);
  assert.equal(target.ownerId, 1);
  assert.deepEqual(spread, fire('idol').spread);
  assert.equal(fire('skull').target.alive, false);
  const opened = fire('chest');
  assert.equal(opened.game.cratePickups.length, 1);
  assert.equal(opened.target.alive, false);
  const { dummy, target: dropped } = fire('rock', true);
  assert.equal(dummy.held, null);
  assert.equal(dummy.hp, 6);
  near(dummy.stunT / FIXED_DT, 120);
  velocity(dropped, .1, .1);
  assert.equal(dropped.ownerId, dummy.id);
}

console.log('PASS world contacts, responses, terrain, chains, repeatability and shotgun integration');
