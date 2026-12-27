// Phase 5 reference frames use tiles, 60 Hz and positive Y up.
import assert from 'node:assert/strict';
import { blastVelocity, Engine, FIXED_DT } from '../src/game/engine';
import { TILE, type Movable } from '../src/game/types';

const unit = TILE * 60;
function near(value: number, expected: number, tolerance = 1e-8) {
  assert.ok(Math.abs(value - expected) < tolerance, `${value} != ${expected}`);
}
function test(name: string, run: () => void) {
  try { run(); console.log('PASS', name); }
  catch (error) { console.log('FAIL', name, String(error)); process.exitCode = 1; }
}

type Kind = 'player' | 'dummy' | 'caveman' | 'corpse' | 'rock';
function arena(kind: Kind) {
  const game = new Engine();
  const { w, h, solid } = game.level;
  const floor = (h - 1) * TILE;
  // Interior cells are removable. Keep an uninterrupted bedrock floor.
  for (let row = 1; row < h - 1; row++) solid.fill(0, row * w + 1, (row + 1) * w - 1);
  const [p, dummy] = game.players;
  const enemy = game.enemies[0];
  for (const prop of game.props) prop.alive = false;
  Object.assign(p, { x: 4 * TILE, y: floor, onGround: true });
  Object.assign(dummy, { x: 7 * TILE, y: floor, onGround: true });
  Object.assign(enemy, { x: 10 * TILE, y: floor, onGround: true, stunT: 20 });
  const tick = () => game.update(FIXED_DT);
  game.setKey('KeyK', true);
  tick();
  game.setKey('KeyK', false);
  const bomb = game.props.find(o => o.kind === 'bomb')!;
  Object.assign(bomb, { y: floor, onGround: true, vx: 0, vy: 0, fuseT: FIXED_DT });
  const target: Movable = kind === 'player' ? p : kind === 'dummy' ? dummy :
    kind === 'rock' ? game.props.find(o => o.kind === 'rock')! : enemy;
  Object.assign(target, { x: 24 * TILE, y: floor, onGround: true, vx: 0, vy: 0, alive: kind !== 'corpse' });
  if ('hp' in target) {
    target.hp = kind === 'corpse' ? 0 : 99;
    target.stunT = kind === 'caveman' ? 5 : 0;
  }
  return { game, p, target, bomb, tick, floor };
}

// AIR_TESTS.md:1-7. The recording's f0 offsets are at spawn. Sample the
// target's real f1 position when applying damage, including its falling motion.
for (const [height, expected] of [[0, .2467], [.5, .1911], [-.5, .3022], [-1, -.3089], [1, .1356]]) {
  test('airborne offset ' + height, () => {
    const { target, bomb, floor, tick } = arena('dummy');
    bomb.y = floor - 8 * TILE;
    bomb.x = target.x + (target.w - bomb.w) / 2 - TILE;
    Object.assign(target, { y: bomb.y + (.35 - height) * TILE, vy: .01 * unit, onGround: false });
    const y = target.y;
    tick();
    near((target.y - y) / TILE, .02);
    near(target.vx / unit, 2 / 9);
    near(-target.vy / unit, expected, .00005);
    tick();
    near(target.vx / unit, 2 / 9 - .015);
    near(-target.vy / unit, expected - .01, .00005);
    tick();
    near(target.vx / unit, 2 / 9 - .015);
  });
}

test('damage-frame zero, tie directions, mirrored X and axis independence', () => {
  near(blastVelocity(0, 0).vx, 1 / 3);
  near(blastVelocity(1, 0).vy, 2.2 / 9);
  near(blastVelocity(-1, -.8).vy, 1 / 3); // provisional tie
  for (const dy of [-1.2, -.8, 0, .5, 1.35]) {
    near(blastVelocity(-1, dy).vx, -2 / 9);
    near(blastVelocity(1.5, dy).vy, blastVelocity(0, dy).vy);
  }
});

test('force scale does not extend the existing contact region', () => {
  const { target, bomb, tick } = arena('dummy');
  bomb.x = target.x + (target.w - bomb.w) / 2 - 2.5 * TILE;
  tick();
  assert.ok('hp' in target);
  assert.equal(target.hp, 99);
  assert.equal(target.ownerId, null);
  assert.equal(target.stunT, 0);
  assert.ok(target.onGround && target.vx === 0 && target.vy === 0);
});

for (const kind of ['dummy', 'caveman', 'corpse', 'rock'] as const) {
  for (const side of [1, -1]) {
    test('moving ' + kind + ' ' + side, () => {
      const { game, target, bomb, tick, floor } = arena(kind);
      const centerHeight = kind === 'rock' ? .16 : .55;
      bomb.y = floor - 7 * TILE;
      bomb.x = target.x + (target.w - bomb.w) / 2 - side * TILE;
      Object.assign(target, { y: bomb.y + (centerHeight - .2) * TILE, onGround: false,
        vx: side * .145 * unit, vy: -.14 * unit });
      // Move the rock after the bomb in the simulation's stable ID order.
      if (kind === 'rock' && side < 0) target.id = bomb.id + 1;
      game.props.reverse();
      const x = target.x, y = target.y;
      tick();
      near((target.x - x) / TILE, side * .145);
      near((y - target.y) / TILE, .13);
      near(target.vx / unit, side * (3 - 1.145) / 9);
      near(-target.vy / unit, (3 - .93) / 9);
    });
  }
}

// Independent ballistic segments. Each entry is the movement frame when a
// new arc begins and its initial upward speed, including the final low-speed stop.
const actorArcs = [[0, 1.85 / 9], [41, .10222222222], [61, 0]];
const caveArcs = [[0, 1.85 / 9], [41, .03833333333], [48, 0]];
const rockArcs = [[0, 2.24 / 9], [49, .12055555556], [73, .05972222222], [84, 0]];

function trajectory(kind: Kind, separation: number, distance: number,
  wall: 'open' | 'solid' | 'breakable' = 'open', gap = 0) {
  const { game, p, target, bomb, tick, floor } = arena(kind);
  const player = kind === 'player' || kind === 'dummy';
  const rock = kind === 'rock';
  const arcs = player ? actorArcs : rock ? rockArcs : caveArcs;
  const wallX = wall === 'solid' ? game.level.w - 1 : 25;
  const block = wallX + (game.level.h - 2) * game.level.w;
  if (wall === 'breakable') game.level.solid[block] = 1;
  if (wall !== 'open') target.x = (wallX - gap) * TILE - target.w;
  const x = target.x;
  bomb.x = target.x + (target.w - bomb.w) / 2 - separation * TILE;
  tick();
  near(target.x, x);
  near(target.y, floor);
  near(target.vx / unit, (3 - separation) / 9);
  near(-target.vy / unit, arcs[0][1]);
  assert.equal(target.ownerId, p.id);
  if ('hp' in target) {
    assert.equal(target.hp, kind === 'corpse' ? 0 : 88);
    assert.equal(target.alive, kind !== 'corpse');
    near(target.stunT / FIXED_DT, kind === 'corpse' ? 0 : 200);
  }
  if (wall !== 'open') assert.equal(game.level.solid[block], Number(wall === 'solid'));

  let peak = 0, firstLanding = 0, wallHit = 0, stopped = false;
  let expectedX = 0, vx = (3 - separation) / 9;
  for (let frame = 1; frame <= 100; frame++) {
    const grounded = target.onGround;
    const previousStun = 'hp' in target ? target.stunT : 0;
    tick();
    const [start, up] = arcs.findLast(([t]) => t <= frame)!;
    const n = frame - start;
    const height = up ? n * up - .005 * n * (n + 1) : 0;
    near((floor - target.y) / TILE, height);
    near(-target.vy / unit, up ? up - n * .01 : 0);
    peak = Math.max(peak, height);
    if (target.y === floor && !firstLanding) firstLanding = frame;
    const afterBounce = arcs.some(([t]) => t > 0 && frame === t + 1);
    if ((player && frame === 1) || afterBounce || frame > arcs.at(-1)![0]) {
      vx = Math.sign(vx) * Math.max(0, Math.abs(vx) - (rock ? .04 : .015));
    }
    expectedX += vx;
    if (wall === 'solid' && !wallHit && expectedX > gap) {
      wallHit = frame;
      expectedX = gap;
      vx = player && frame === 1 ? 0 : -vx * (player || rock ? .25 : .125);
    }
    near((target.x - x) / TILE, expectedX);
    near(target.vx / unit, vx);
    if ('hp' in target && target.alive) near(target.stunT, previousStun - (grounded ? FIXED_DT : 0));
    if (target.onGround && target.vx === 0 && target.vy === 0) {
      stopped = true;
      assert.equal(target.ownerId, null);
      break;
    }
    assert.equal(target.ownerId, p.id);
  }
  assert.ok(stopped);
  assert.equal(firstLanding, rock ? 49 : 41);
  near(peak, rock ? 2.9733 : 2.0111, .00005);
  near((target.x - x) / TILE, distance, .0002);
  if (wall === 'solid') assert.equal(wallHit, gap === .01 ? 1 : 3);
}

for (const [separation, distance] of [[1, 13.4771], [1.25, 11.4655], [1.5, 9.5066], [1.75, 7.5993]]) {
  test('player distance sweep ' + separation, () => trajectory('player', separation, distance));
}
for (const [kind, flat, adjacent, delayed] of [
  ['dummy', 13.4771, .01, -2.1332],
  ['player', 13.4771, .01, -2.1332],
  ['caveman', 11.8905, -1.1906, -.545],
  ['corpse', 11.8905, -1.1906, -.545],
  ['rock', 17.0133, -3.0301, -2.329],
] as const) {
  if (kind !== 'player') test(kind + ' flat flight', () => trajectory(kind, 1, flat));
  test(kind + ' first-step wall', () => trajectory(kind, 1, adjacent, 'solid', .01));
  test(kind + ' delayed wall', () => trajectory(kind, 1, delayed, 'solid', .6));
  test(kind + ' removed wall', () => trajectory(kind, 1, flat, 'breakable', .01));
}
