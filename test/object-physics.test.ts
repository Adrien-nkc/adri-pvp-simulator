import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { TILE, type EnemyState, type PlayerState, type PropKind } from '../src/game/types';

const floor = CONFIG.groundTopRow * TILE;
const unit = TILE * 60;
const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

function shot(kind: Exclude<PropKind, 'bomb'> = 'rock') {
  const game = new Engine();
  const [player, dummy] = game.players;
  const enemy = game.enemies[0];
  const item = game.props.find(p => p.kind === kind)!;
  for (const p of game.props) p.alive = p === item;
  game.level.solid.fill(0, game.level.w, CONFIG.groundTopRow * game.level.w);
  Object.assign(player, { x: 10 * TILE, y: floor, onGround: true, held: item });
  // Park independently now that an awake caveman attacks on contact.
  dummy.x = 45 * TILE;
  enemy.x = 55 * TILE;
  const tick = () => game.update(FIXED_DT);
  tick();
  if (kind === 'crate') game.setKey('KeyD', true); // stationary J puts a crate down
  game.setKey('KeyJ', true);
  tick();
  game.setKey('KeyJ', false);
  game.setKey('KeyD', false);
  if (kind === 'crate') { tick(); tick(); }
  assert.equal(player.held, null);
  assert.ok(item.vx > 0);
  player.x = 3 * TILE;
  return { game, player, item, tick, dummy, enemy };
}

// PHYSICS_TEST_LOG.md:38-42. Isolate the measured flight from hand placement.
{
  const { item, tick } = shot();
  const start = item.x;
  item.y = floor - 0.25 * TILE;
  close(item.vx / unit, 0.23);
  // The old logger sampled after one gravity step. Start this controlled
  // trajectory there, separately from the actual 0.12 release below.
  close(item.vy / unit, -0.12);
  tick();
  close(item.vy / unit, -0.11);
  item.x = start;
  item.y = floor - 0.25 * TILE;
  for (let frame = 1; frame <= 41; frame++) {
    tick();
    if (frame === 24) {
      close((item.x - start) / TILE, 5.52);
      close(item.vx / unit, 0.23);
      close(item.vy / unit, -0.065);
    }
    if (frame === 25) {
      close(item.vx / unit, 0.19);
      close(item.vy / unit, -0.055);
    }
    if (frame === 36) close((item.x - start) / TILE, 7.8);
    if (frame === 37) close(item.vx / unit, 0.15);
    if (frame < 41) assert.ok(item.vx > 0);
  }
  close((item.x - start) / TILE, 8.16);
  assert.equal(item.vx, 0);
  assert.ok(item.onGround);
  console.log('PASS measured floor rebound, following-frame friction and stop');
}

for (const kind of ['rock', 'crate', 'pot'] as const) {
  const { game, item, tick } = shot(kind);
  game.level.solid[12 + (CONFIG.groundTopRow - 1) * game.level.w] = 1;
  item.x = 12 * TILE - item.w - 1;
  item.y = floor - 0.2 * TILE;
  item.vx = 0.2 * unit;
  item.vy = -0.08 * unit;
  tick();
  assert.equal(item.alive, kind !== 'pot');
  if (item.alive) {
    // Both use the verified 0.25 wall factor and elasticity 1. The old
    // crate expectation (-0.1) came from its retired 0.5 wall response.
    close(item.vx / unit, -0.05);
    close(item.vy / unit, -0.07);
  }
  console.log('PASS wall response', kind);
}

// Specify the velocity at contact, accounting for gravity before movement.
function contact(world: ReturnType<typeof shot>, vx: number, vy: number, target: PlayerState | EnemyState = world.dummy) {
  const { item, tick } = world;
  Object.assign(item, {
    x: 15 * TILE, y: floor - 5 * TILE, onGround: false,
    vx: vx * unit, vy: vy * unit - CONFIG.gravity * TILE * FIXED_DT,
  });
  Object.assign(target, { x: item.x, y: item.y, onGround: false });
  tick();
}

assert.equal(unit * 0.15, 576);
for (const [vx, vy, damage] of [
  [0.15, 0, 0], [-0.15, 0, 0], [0, 0.15, 0], [0, -0.15, 0],
  [0.14, 0.14, 0], [0.155, 0, 1], [-0.16, 0, 1],
  [0, 0.1512, 1], [0, -0.16, 1], [0.2, -0.2, 1],
]) {
  const world = shot();
  const { dummy, item } = world;
  const hp = dummy.hp;
  contact(world, vx, vy);
  assert.equal(hp - dummy.hp, damage, `impact ${vx}, ${vy}`);
  close(item.vx / unit, vx);
  close(item.vy / unit, vy);
}
console.log('PASS strict axis thresholds, diagonals, signed velocities and momentum');

{
  const world = shot();
  world.dummy.vx = -0.2 * unit;
  contact(world, 0.1, 0);
  assert.equal(world.dummy.hp, world.dummy.maxHp);
  console.log('PASS relative speed alone is harmless');
}

for (const kind of ['pot', 'rock', 'crate'] as const) {
  const world = shot(kind);
  const { item, dummy, enemy } = world;
  Object.assign(enemy, { x: 15 * TILE, y: floor - 5 * TILE, stunT: 1 });
  // Qualify the item but isolate its hit from a secondary dummy hit (0.18 × 0.8).
  contact(world, 0.18, 0);
  assert.equal(dummy.hp, dummy.maxHp - 1);
  assert.equal(item.alive, kind !== 'pot');
  assert.equal(enemy.hp, enemy.maxHp - (kind === 'pot' ? 0 : 1));
  console.log('PASS first actor contact and projectile lifetime', kind);
}

for (const slide of [false, true]) {
  for (const vx of [0.23, 0.18]) {
    const { item, dummy, tick } = shot();
    const land = (vy = 0.1) => {
      item.y = floor - 1;
      item.vy = vy * unit;
      item.vx = vx * unit;
      tick();
    };
    land();
    assert.ok(item.vy < 0);
    if (slide) {
      // Spend the pending bounce friction, then set a controlled second landing.
      tick();
      land(0.05); // weaker second contact, below the Phase 3 cutoff
      assert.ok(item.onGround);
    }
    Object.assign(dummy, { x: item.x, y: floor, onGround: true });
    tick();
    close(item.vx / unit, vx - 0.04);
    assert.equal(dummy.hp, dummy.maxHp - (vx === 0.23 ? 1 : 0));
  }
  console.log('PASS fast and slow', slide ? 'slide' : 'rebound');
}

function protectedRockContact(world: ReturnType<typeof shot>, vx: number) {
  // The old 15-frame player timer is now an explicit tuning case. The default
  // rock profile grants zero to players (CONTACT_TESTS.md:27) and 15 to enemies.
  const tuning = CONFIG.objectPhysics.rock.impact;
  const original = tuning.invincibilityFrames;
  try {
    Object.assign(tuning, { invincibilityFrames: 15 });
    contact(world, vx, 0);
  } finally {
    Object.assign(tuning, { invincibilityFrames: original });
  }
}

for (const key of ['enemy', 'dummy'] as const) {
  const world = shot();
  const target = world[key];
  target.stunT = 0.5;
  if (key === 'dummy') protectedRockContact(world, -0.2);
  else contact(world, -0.2, 0, target);
  assert.equal(target.hp, target.maxHp - 1);
  assert.equal(target.stunT, 120 * FIXED_DT);
  assert.equal(target.impactInvincibilityFrames, 15);
  close(target.vx / unit, -0.16);
  close(target.vy / unit, -0.1);
  // Separate, then re-enter on the last protected step.
  target.x = 35 * TILE;
  for (let i = 1; i < 14; ++i) world.tick();
  target.vx = target.vy = 0;
  contact(world, 0.2, 0, target);
  assert.equal(target.impactInvincibilityFrames, 1);
  assert.equal(target.hp, target.maxHp - 1);
  // Stun stays frozen while airborne: the launched target never touched
  // the ground during these ticks, so the counter is still at 120 frames.
  assert.equal(target.stunT, 120 * FIXED_DT);
  close(target.vx, 0);
  close(target.vy, CONFIG.gravity * TILE * FIXED_DT);
  // Expiry during contact must not manufacture another impact.
  contact(world, 0.2, 0, target);
  assert.equal(target.impactInvincibilityFrames, 0);
  assert.equal(target.hp, target.maxHp - 1);
  target.x = 35 * TILE;
  world.tick();
  contact(world, 0.2, 0, target);
  assert.equal(target.hp, target.maxHp - 2);
  assert.equal(target.stunT, 120 * FIXED_DT);
  close(target.vx, 0.16 * unit);
  world.item.alive = false;
  // The counter only drains on grounded frames: wait out the arc, then
  // verify exactly 120 grounded physics frames remain before recovery.
  let grounded = 0;
  let ticks = 0;
  while (target.stunT > 0 && ticks++ < 600) {
    if (target.onGround) ++grounded;
    world.tick();
  }
  assert.equal(target.stunT, 0);
  close(grounded, 120);
  console.log('PASS stunned damage, timer boundary, re-entry and recovery', key);
}

{
  const world = shot();
  const { dummy, enemy } = world;
  contact(world, 0.2, 0);
  for (let frame = 1; frame <= 20; frame++) {
    contact(world, frame === 10 ? 0.05 : 0.2, 0);
  }
  assert.equal(dummy.hp, dummy.maxHp - 1);
  // Each contact re-places the dummy mid-air, so the stun counter never
  // sees a grounded frame and stays frozen at the full 120 frames.
  assert.equal(dummy.stunT, 120 * FIXED_DT);
  assert.equal(world.game.blood.length, CONFIG.blood.countPerHit);
  contact(world, 0.2, 0, enemy);
  assert.equal(enemy.hp, enemy.maxHp - 1);
  console.log('PASS long contact including a slow frame, then another target');
}

{
  const world = shot();
  const { dummy, game, tick } = world;
  const second = game.props.find(p => p.kind === 'rock' && p !== world.item)!;
  protectedRockContact(world, 0.2);
  Object.assign(second, {
    alive: true, x: dummy.x, y: dummy.y, vx: -0.2 * unit, vy: 0, onGround: false,
  });
  tick();
  assert.equal(dummy.hp, dummy.maxHp - 1);
  assert.ok(dummy.vx > 0);
  assert.equal(game.blood.length, CONFIG.blood.countPerHit);
  console.log('PASS invincibility blocks a different projectile');
}

for (const kind of ['rock', 'crate'] as const) {
  const world = shot(kind);
  contact(world, 0.25, 0);
  close(world.dummy.vx, 0.2 * unit);
  close(world.dummy.vy, -0.1 * unit);
  console.log('PASS velocity-only knockback', kind);

  const profile = CONFIG.objectPhysics[kind].impact;
  const original = profile.knockbackXScale;
  try {
    Object.assign(profile, { knockbackXScale: 1 });
    for (const vx of [0.25, -0.2, 0.2]) {
      const custom = shot(kind);
      contact(custom, vx, 0);
      close(custom.dummy.vx, vx * unit);
      close(custom.dummy.vy, -0.1 * unit);
      assert.equal(custom.dummy.hp, custom.dummy.maxHp - 1);
      assert.equal(custom.dummy.stunT, 120 * FIXED_DT);
    }
  } finally {
    Object.assign(profile, { knockbackXScale: original });
  }
  console.log('PASS configurable 1.0 knockback', kind);
}

{
  const world = shot();
  contact(world, 0, 0.16);
  close(world.dummy.vx, 0);
  close(world.dummy.vy, -0.1 * unit);
  console.log('PASS vertical-only impact has no sideways push');
}

{
  const tuning = CONFIG.objectPhysics.rock.impact;
  const original = { ...tuning };
  try {
    Object.assign(tuning, { damage: 0, stunFrames: 0, knockbackXScale: 0.5,
      knockbackUpTilesPerFrame: 0.05, minVxTilesPerFrame: 0.3, minVyTilesPerFrame: 0.1 });
    const slow = shot();
    contact(slow, 0.2, 0);
    close(slow.dummy.vx, 0);
    const fast = shot();
    contact(fast, 0.2, 0.11);
    assert.equal(fast.dummy.hp, fast.dummy.maxHp);
    assert.equal(fast.dummy.stunT, 0);
    assert.equal(fast.game.blood.length, 0);
    close(fast.dummy.vx, 0.1 * unit);
    close(fast.dummy.vy, -0.05 * unit);
    assert.equal(CONFIG.objectPhysics.crate.impact.damage, 1);
  } finally {
    Object.assign(tuning, original);
  }
  console.log('PASS independent axis limits, damage, stun and impulse tuning');
}

// 0.4 used to rebound at 0.2. With 25% return it is harmless. 0.64 returns at 0.16.
for (const launch of [0.23, 0.4, 0.64]) {
  const { game, player, item, tick } = shot();
  player.x = 10 * TILE;
  item.vx = launch * unit;
  item.vy = -0.11 * unit; // isolate the previous return height from the new release
  const held = game.props.find(prop => prop.kind === 'crate')!;
  held.alive = true;
  player.held = held;
  game.level.solid[12 + (CONFIG.groundTopRow - 1) * game.level.w] = 1;
  let returned = false;
  for (let i = 0; i < 20 && player.hp === player.maxHp; i++) {
    tick();
    if (item.vx < 0) returned = true;
    if (!returned) assert.equal(player.hp, player.maxHp);
  }
  assert.ok(returned);
  assert.equal(player.hp, player.maxHp - (launch === 0.64 ? 1 : 0));
  if (launch === 0.64) {
    close(player.vx / unit, -0.128);
    assert.equal(player.stunT, 120 * FIXED_DT);
    assert.equal(player.impactInvincibilityFrames, 0);
    assert.equal(player.held, null);
    assert.equal(game.blood.length, CONFIG.blood.countPerHit);
    item.alive = false;
    Object.assign(player, { x: 5 * TILE, y: floor, onGround: true, vx: 0, vy: 0 });
    game.setKey('KeyD', true);
    for (let frame = 1; frame < 120; frame++) tick();
    close(player.x, 5 * TILE);
    tick();
    assert.equal(player.stunT, 0);
    assert.ok(player.x > 5 * TILE);
  } else {
    assert.equal(player.held, held);
    assert.equal(game.blood.length, 0);
  }
  console.log('PASS release safety and returning rock', launch);
}

{
  const { game, dummy, enemy, player, item, tick } = shot();
  item.alive = false;
  player.held = dummy;
  tick();
  game.setKey('KeyJ', true);
  tick();
  game.setKey('KeyJ', false);
  assert.equal(player.held, null);
  Object.assign(dummy, { x: 15 * TILE, y: floor - 1, vx: 0.22 * unit, vy: 0.03 * unit });
  tick();
  assert.ok(dummy.onGround);
  Object.assign(enemy, { x: dummy.x + dummy.w, y: floor, onGround: true });
  tick();
  assert.equal(dummy.hp, dummy.maxHp);
  assert.equal(enemy.hp, enemy.maxHp - 1);
  assert.equal(enemy.stunT, 120 * FIXED_DT);
  assert.equal(enemy.impactInvincibilityFrames, 15);
  // The last movement used the pre-friction speed. No extra target physics
  // should run after contact just because the projectile was a player.
  close(enemy.vx, (dummy.x - dummy.prevX) / FIXED_DT * 0.8);
  close(enemy.vy / unit, -0.1);
  console.log('PASS body slide after landing, no self-hit or early timer tick');
}

{
  const { game, item, dummy, tick } = shot();
  item.alive = false;
  const loose = game.props.find(p => p.kind === 'rock' && p !== item)!;
  Object.assign(loose, { alive: true, x: 15 * TILE, y: floor, vx: 0.2 * unit, onGround: true });
  Object.assign(dummy, { x: loose.x + loose.w, y: floor, onGround: true });
  tick();
  assert.equal(dummy.hp, dummy.maxHp - 1);
  console.log('PASS loose sliding rock without a throw flag');
}

{
  const config = CONFIG.objectPhysics.rock;
  const original = { ...config };
  try {
    Object.assign(config, { wallElasticity: 0.25, floorElasticity: 0.75, ceilingElasticity: 0.4 });
    const { game, item, tick } = shot();
    game.level.solid[12 + (CONFIG.groundTopRow - 1) * game.level.w] = 1;
    Object.assign(item, { x: 12 * TILE - item.w - 1, y: floor - 1,
      vx: 0.2 * unit, vy: 0.19 * unit });
    tick();
    close(item.vx / unit, -0.05);
    close(item.vy / unit, -0.15); // 0.20 contact clears the new cutoff
    const ceiling = shot();
    ceiling.game.level.solid[10 + (CONFIG.groundTopRow - 3) * game.level.w] = 1;
    Object.assign(ceiling.item, { x: 10 * TILE, y: floor - 2 * TILE + item.h + 1,
      vx: 0.1 * unit, vy: -0.21 * unit });
    ceiling.tick();
    close(ceiling.item.vx / unit, 0.1);
    close(ceiling.item.vy / unit, 0.08);
  } finally {
    Object.assign(config, original);
  }
  console.log('PASS independent wall, floor and ceiling responses');
}

// The previous 23/34/39 contacts assumed release at 0.11. With 0.12
// before gravity the discrete flight is 25 steps, then 12, then 5 to stop.
{
  const { item, tick } = shot();
  const x = item.x;
  // Replace the old .189375 sprite-tool anchor with the measured rock origin.
  close((floor - item.y) / TILE, .55 - .25 - .02 - .14);
  for (let frame = 1; frame <= 42; frame++) {
    tick();
    if (frame === 25) {
      close((item.x - x) / TILE, 5.75);
      close(item.vy / unit, -0.065);
    }
    if (frame === 37) close((item.x - x) / TILE, 8.03);
    if (frame < 42) assert.ok(item.vx > 0);
  }
  close((item.x - x) / TILE, 8.39);
  assert.equal(item.vx, 0);
  console.log('PASS current gameplay release and trajectory');
}

{
  const world = shot();
  const baseline = shot();
  const { game, item, dummy, tick } = world;
  const draw = () => {
    const lines: string[] = [];
    const ctx = new Proxy({ fillText: (line: string) => lines.push(line) }, {
      get: (obj, key) => Reflect.get(obj, key) ?? (() => {}),
    }) as unknown as CanvasRenderingContext2D;
    const images = new Proxy({}, { get: () => ({ naturalWidth: 2048 }) }) as RenderImages;
    renderScene(ctx, game, images, 1280, 720, 1, 0);
    return lines.join('\n');
  };
  assert.equal(draw(), '');
  game.setKey('KeyV', true);
  contact(world, 0.2, 0);
  contact(baseline, 0.2, 0);
  const output = draw();
  assert.ok(output.includes('rock#' + item.id) && output.includes('0.2000'));
  assert.match(output, /dummy#\d+.*120\s+0\s/);
  assert.match(output, /rock#\d+.*dummy#\d+.*damage 1/);
  assert.deepEqual(item, baseline.item);
  assert.deepEqual(dummy, baseline.dummy);
  item.y = floor - 1;
  item.vy = 0.1 * unit;
  tick();
  assert.match(draw(), /rock#\d+.*floor/);
  game.setKey('KeyV', false);
  game.setKey('KeyV', true);
  tick();
  assert.equal(draw(), '');
  console.log('PASS V overlay, live speeds, collisions, damage, timers and physics parity');
}
