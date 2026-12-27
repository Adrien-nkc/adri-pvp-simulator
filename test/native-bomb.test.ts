// Bomb Physics Lab v1.0. Independent expectations in tiles/frame, positive up.
import assert from 'node:assert/strict';
import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';

const floor = CONFIG.groundTopRow * TILE;
const speed = TILE * 60;
const vertical = { forward: .150, up: .300, down: -.150, place: -.075 };
type Aim = keyof typeof vertical;

function close(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
}

function arena(side: 1 | -1 = 1) {
  const game = new Engine();
  game.level.solid.fill(0, game.level.w, CONFIG.groundTopRow * game.level.w);
  for (const prop of game.props) prop.alive = false;
  const [p, dummy] = game.players;
  Object.assign(p, { x: 30 * TILE, y: floor, onGround: true, facing: side });
  dummy.x = 2 * TILE;
  Object.assign(game.enemies[0], { x: 58 * TILE, stunT: 5 });
  const tick = () => game.update(FIXED_DT);
  function press(...keys: string[]) {
    for (const k of keys) game.setKey(k, true);
    tick();
    for (const k of keys) game.setKey(k, false);
  }
  return { game, p, tick, press };
}

function aimKeys(aim: Aim) {
  return aim === 'forward' ? [] : [aim === 'up' ? 'KeyW' : 'KeyS'];
}

function launch(world: ReturnType<typeof arena>, aim: Aim, ...keys: string[]) {
  const { game, p, press } = world;
  if (aim === 'place') press('KeyS');
  press('KeyK', ...aimKeys(aim), ...keys);
  const b = game.props.find(o => o.kind === 'bomb')!;
  close(b.w / TILE, .4);
  close(b.h / TILE, .4);
  close(b.x + b.w / 2, p.x + p.w / 2);
  close((p.y - b.y + b.h / 2) / TILE, aim === 'place' ? .30 : .55);
  close(b.vx / speed, p.facing * (aim === 'place' ? .15 : .23));
  close(-b.vy / speed, vertical[aim]);
  close(b.fuseT!, 151 / 60);
  assert.equal(b.onGround, false);
  assert.equal(b.ownerId, p.id);
  assert.equal(b.damageSourceId, p.id);
  return b;
}

// Initial clearance, aim, first floor frame/distance, rest frame/distance,
// ground-release contact frames with outgoing vy, and peak above release.
for (const [height, aim, landing, dx, rest, end, sequence, maxHeight] of [
  [.35, 'forward', 32, 7.360, 63, 12.235, [[32, .085], [48, 0]], 1.050],
  [.35, 'up', 61, 14.030, 119, 24.515, [[61, .155], [91, .0725], [105, 0]], 4.350],
  [.35, 'down', 3, .690, 35, 5.780, [[3, .090], [20, 0]], 0],
  [1.1016, 'forward', 36, 8.280, 71, 14.015],
  [1.1016, 'up', 63, 14.490, 124, 25.605],
  [1.1016, 'down', 6, 1.380, 41, 7.115],
  [1.3386, 'forward', 37, 8.510, 73, 14.460],
  [1.3386, 'up', 64, 14.720, 126, 26.050],
  [1.3386, 'down', 8, 1.840, 54, 9.805, [[8, .115], [30, .0525], [40, 0]]],
  [.10, 'place', 2, .300, 12, .975, [[2, 0]], 0],
] as const) {
  for (const side of [1, -1] as const) {
    const world = arena(side);
    const { p, tick, game } = world;
    if (height > .35) {
      // Start one gravity step higher so K samples the specified post-move height.
      p.y -= (height - .35 + .01) * TILE;
      p.onGround = false;
    }
    const b = launch(world, aim);
    const x = b.x, y = b.y;
    close((floor - y) / TILE, height);
    let peak = 0, contacts = 0;
    for (let frame = 1; frame <= rest; frame++) {
      const speedBefore = side * b.vx / speed;
      const touching = b.y === floor;
      const wasGrounded = b.onGround;
      tick();
      close(b.fuseT!, (151 - frame) / 60);
      close(side * b.vx / speed, Math.max(0, speedBefore - (touching ? .015 : 0)));
      if (!contacts) peak = Math.max(peak, (y - b.y) / TILE); // initial arc only
      if (b.y === floor && !wasGrounded) {
        if (!contacts) {
          assert.equal(frame, landing);
          close(side * (b.x - x) / TILE, dx);
        }
        if (sequence) {
          assert.equal(frame, sequence[contacts][0]);
          close(-b.vy / speed, sequence[contacts][1]);
        }
        contacts++;
      }
      assert.equal(b.onGround && b.vx === 0 && b.vy === 0, frame === rest);
      assert.equal(p.hp, p.maxHp);
    }
    assert.ok(contacts > 0);
    if (sequence) assert.equal(contacts, sequence.length);
    if (maxHeight !== undefined) close(peak, maxHeight);
    close(side * (b.x - x) / TILE, end);
    assert.equal(b.ownerId, null);
    assert.equal(b.damageSourceId, p.id);
    const restingX = b.x, angle = b.rotation;
    for (let frame = rest + 1; frame < 151; frame++) {
      tick();
      assert.ok(b.alive && b.onGround);
      assert.equal(b.y, floor);
      assert.equal(b.x, restingX);
      assert.equal(b.vy, 0);
      assert.equal(b.rotation, angle);
      close(b.fuseT!, (151 - frame) / 60);
    }
    tick();
    assert.equal(b.alive, false);
    assert.equal(game.explosions.length, 1);
    console.log('PASS trajectory and stable fuse', height, aim, side);
  }
}

for (const side of [1, -1] as const) {
  for (const aim of ['forward', 'up', 'down'] as const) {
    for (const [vx, vy, jump] of [
      [0, 0, false], [.0725, 0, false], [.145, 0, false],
      [0, .1403, false], [0, -.0897, false], [.0725, .1403, false],
      [.145, .1403, false], [.145, -.0897, false], [0, 0, true], [.145, 0, true],
    ] as const) {
      const world = arena(side);
      const { p, tick } = world;
      Object.assign(p, { vx: side * vx * speed, vy: -vy * speed, y: floor - (vy ? 3 * TILE : 0), onGround: !vy });
      const keys: string[] = vx ? [side === 1 ? 'KeyD' : 'KeyA'] : [];
      if (vx === .0725) keys.push('ShiftLeft');
      if (jump) keys.push('Space');
      const b = launch(world, aim, ...keys);
      if (jump) assert.ok(p.jumping && p.vy < 0);
      const x = b.x, y = b.y;
      tick();
      close(b.vx / speed, side * .23);
      close(-b.vy / speed, vertical[aim] - .01);
      close((b.x - x) / TILE, side * .23);
      close((y - b.y) / TILE, vertical[aim] - .01);
      assert.equal(p.hp, p.maxHp);
      console.log('PASS native release and first movement', side, aim, vx, vy, jump);
    }
  }
}

// The six reported rock rows match sampling player vy one update BEFORE J.
// Check that interpretation separately from an exact pre-J velocity sample.
for (const [vy, observed, immediate] of [
  [.1403, [.2403, .3603, .0003], [.2503, .3703, .0103]],
  [-.0897, [.0103, .1303, -.2297], [.0203, .1403, -.2197]],
] as const) {
  for (const [i, aim] of (['forward', 'up', 'down'] as const).entries()) {
    for (const leadFrame of [false, true]) {
      const { game, p, press, tick } = arena();
      const rock = game.props.find(o => o.kind === 'rock')!;
      rock.alive = true;
      Object.assign(p, { held: rock, vx: .145 * speed, vy: -vy * speed, y: floor - 3 * TILE, onGround: false });
      if (leadFrame) press('KeyD');
      const expected = leadFrame ? observed[i] : immediate[i];
      press('KeyJ', ...aimKeys(aim));
      close(rock.vx / speed, .375);
      close(-rock.vy / speed, expected + .01);
      tick();
      close(rock.vx / speed, .375);
      close(-rock.vy / speed, expected);
      console.log('PASS held rock pre-update momentum', aim, vy, leadFrame);
    }
  }
}
for (const vx of [0, .145]) {
  const { game, p, press } = arena();
  const rock = game.props.find(o => o.kind === 'rock')!;
  rock.alive = true;
  Object.assign(p, { held: rock, vx: vx * speed });
  press('KeyS', 'KeyJ', ...(vx ? ['KeyD'] : []));
  assert.equal(p.held, null);
  close(rock.vx / speed, .23 + vx);
  close(-rock.vy / speed, .12);
  console.log('PASS simultaneous grounded down + rock throw', vx);
}
