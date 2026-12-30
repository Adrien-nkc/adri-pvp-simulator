import assert from 'node:assert/strict';
import { Engine, FIXED_DT } from '../src/game/engine';
import { TILE } from '../src/game/types';
import { CONFIG } from '../src/game/config';

function test(name: string, run: () => void) {
  try { run(); console.log('PASS', name); }
  catch (error) { console.log('FAIL', name, String(error)); process.exitCode = 1; }
}

// Move a real lit bomb away from its launch position for the last fuse tick.
function scene(bx: number, by: number) {
  const game = new Engine();
  game.setKey('KeyK', true);
  game.update(FIXED_DT);
  game.setKey('KeyK', false);
  const bomb = game.props.find(o => o.kind === 'bomb')!;
  Object.assign(bomb, {
    x: bx * TILE - bomb.w / 2, y: by * TILE + bomb.h / 2, fuseT: FIXED_DT,
  });
  const { w, solid } = game.level;
  const cell = (x: number, y: number) => x + y * w;
  const explode = () => {
    game.update(FIXED_DT);
    assert.equal(bomb.alive, false);
    assert.equal(game.explosions.length, 1);
  };
  return { game, cell, solid, explode };
}

for (const kind of ['player', 'caveman'] as const) {
  for (const [distance, hit] of [
    [.9, true], [1.55, true], [1.57, true], [1.59, true], [1.59592, true], [1.60421, true],
    [1.61, false], [1.62421, false], [1.68591, false], [1.7, false], [1.9, false], [2.5, false],
  ] as const) {
    test(kind + ' nearest hitbox point at ' + distance + ' across axes and diagonals', () => {
      const d = Math.SQRT1_2;
      for (const [dx, dy] of [[1,0], [-1,0], [0,1], [0,-1], [d,d], [d,-d], [-d,d], [-d,-d]]) {
        const { game, explode } = scene(18.5, 14.5);
        const target = kind === 'player' ? game.players[0] : game.enemies[0];
        assert.deepEqual([target.w / TILE, target.h / TILE], kind === 'player' ? [.56, .7] : [.7, .85]);
        const x = (18.5 + distance * dx) * TILE + Math.sign(dx) * target.w / 2;
        const y = (14.5 + distance * dy) * TILE + Math.sign(dy) * target.h / 2;
        Object.assign(target, { x: x - target.w / 2, y: y + target.h / 2, vx: 0,
          vy: -.01 * TILE / FIXED_DT, onGround: false, hp: 99, stunT: kind === 'player' ? 0 : 2 });
        explode();
        assert.equal(target.hp, hit ? 88 : 99, 'direction ' + [dx, dy]);
        game.update(FIXED_DT);
        assert.equal(target.hp, hit ? 88 : 99);
      }
    });
  }
}

test('damage samples the resolved box after motion, including crouch height', () => {
  for (const crouch of [true, false]) {
    const { game, explode, cell, solid } = scene(18.5, 20 - .7 - 1.59);
    solid[cell(18, 20)] = 1;
    const p = game.players[0];
    Object.assign(p, { x: 18.5 * TILE - p.w / 2, y: 20 * TILE, onGround: true, hp: 99 });
    game.setKey('KeyS', crouch);
    explode();
    assert.equal(p.hp, crouch ? 99 : 88);
  }
  const { game, explode } = scene(18.5, 14.5);
  const p = game.players[0];
  Object.assign(p, { x: (18.5 + 1.61) * TILE, y: 14.5 * TILE, onGround: false, hp: 99 });
  game.setKey('KeyA', true);
  explode();
  assert.equal(p.hp, 88);
});

test('T draws both physical circles at the moving bomb center', () => {
  const game = new Engine();
  game.setKey('KeyT', true);
  game.setKey('KeyK', true);
  game.update(FIXED_DT);
  game.update(FIXED_DT);
  const bomb = game.props.find(o => o.kind === 'bomb')!;
  const arcs: number[][] = [];
  const ctx = {
    save() {}, restore() {}, strokeRect() {}, fillRect() {}, beginPath() {}, stroke() {},
    moveTo() {}, lineTo() {}, arc(x: number, y: number, r: number) { arcs.push([x, y, r]); },
  } as unknown as CanvasRenderingContext2D;
  game.drawDebugFlightTrace(ctx);
  assert.equal(CONFIG.bomb.blastRadiusTiles, 1.607);
  assert.deepEqual(arcs, [1.607, 1.6].map(r => [bomb.x + bomb.w / 2, bomb.y - bomb.h / 2, r * TILE]));
});

// Central 5x5 crops from EXPLOSION_TEST.md, lines 1, 5, 11, 15 and 19.
// X = destroyed, # = preserved, . = empty. Lab offsets use positive Y up.
for (const [name, bx, by, map] of [
  ['symmetric floor', 0, .7, '...../...../XXXXX/#XXX#/#####'],
  ['fractional floor', .125, .7, '...../...../#XXXX/#XXX#/#####'],
  ['floor seam', .5, .7, '...../...../#XXXX/#XXXX/#####'],
  ['wall', .3, -.01, '...X#/...XX/...XX/...XX/...X#'],
  ['ceiling', 0, .29, '#XXX#/XXXXX/...../...../.....'],
  ['corner', .3, .7, '...XX/...XX/#XXXX/#XXX#/#####'],
  ['cavity', 0, -.01, '#XXX#/XXXXX/XX.XX/XXXXX/#XXX#'],
] as const) {
  test(name, () => {
    const { cell, solid, explode } = scene(18.5 + bx, 14.5 - by);
    const expected = solid.slice();
    map.split('/').forEach((row, y) => {
      [...row].forEach((tile, x) => {
        const i = cell(16 + x, 12 + y);
        solid[i] = Number(tile !== '.');
        expected[i] = Number(tile === '#');
      });
    });
    explode();
    assert.deepEqual(solid, expected);
  });
}

for (const side of [-1, 1]) {
  for (const [distance, survives] of [[2.1, 0], [2.100001, 1]] as const) {
    test(`edge at center distance ${side * distance}`, () => {
      const { cell, solid, explode } = scene(18.5 + side * distance, 14.51);
      const i = cell(18, 14);
      solid[i] = 1;
      explode();
      assert.equal(solid[i], survives);
    });
  }
}

// Only the nearest corner intersects at (1.13, 1.13). Moving both axes
// 0.01 tiles farther leaves the whole tile outside the circle.
for (const [gap, survives] of [[1.13, 0], [1.14, 1]] as const) {
  test('diagonal corner gap ' + gap, () => {
    const { cell, solid, explode } = scene(18 - gap, 14 - gap);
    const i = cell(18, 14);
    solid[i] = 1;
    explode();
    assert.equal(solid[i], survives);
  });
}

test('bedrock survives next to destructible terrain', () => {
  const { cell, solid, explode } = scene(1.25, 1.25);
  solid[cell(2, 1)] = 1;
  explode();
  assert.equal(solid[cell(2, 1)], 0);
  assert.equal(solid[cell(1, 0)], 1);
  assert.equal(solid[cell(0, 1)], 1);
  assert.equal(solid[cell(0, 0)], 1);
});

test('the old square corner misses outside the circular entity boundary', () => {
  const { game, cell, solid, explode } = scene(18.5, 14.5);
  const dummy = game.players[1];
  const unit = TILE / FIXED_DT;
  Object.assign(dummy, {
    x: (18.5 + 1.75) * TILE - dummy.w / 2, y: (14.5 - 1.75 + .55) * TILE,
    vx: 0, vy: -.01 * unit, onGround: false, hp: 99,
  });
  solid[cell(16, 16)] = 1;
  explode();
  assert.equal(solid[cell(16, 16)], 1);
  assert.equal(dummy.hp, 99);
  assert.equal(dummy.vx, 0);
  assert.equal(dummy.vy, 0);
});

test('diagonal contact inside the circle still uses origin-based impulse', () => {
  const { game, explode } = scene(18.5, 14.5);
  const dummy = game.players[1];
  const unit = TILE / FIXED_DT;
  Object.assign(dummy, {
    x: (18.5 + 1.75) * TILE - dummy.w / 2, y: (14.5 - 1 + .55) * TILE,
    vx: 0, vy: -.01 * unit, onGround: false, hp: 99,
  });
  explode();
  assert.equal(dummy.hp, 88);
  assert.ok(Math.abs(dummy.vx / unit - 1.25 / 9) < 1e-10);
  assert.ok(Math.abs(dummy.vy / unit + 1.20 / 9) < 1e-10);
});

test('explosion triggers the measured Medium camera shake', () => {
  const s = CONFIG.bomb.explosionShake;
  const { game, explode } = scene(18.5, 14.5);
  explode();
  let frames = 0;
  let sawOffset = false;
  let maxOff = 0;
  const ampPx = s.amplitudeTiles * TILE;
  while (frames < s.durationFrames + 4) {
    game.update(FIXED_DT);
    frames++;
    const mag = Math.hypot(game.shakeX, game.shakeY);
    if (mag > 0) sawOffset = true;
    maxOff = Math.max(maxOff, mag);
    if (frames === s.durationFrames) {
      // Still inside the window: at most one step may remain.
    }
  }
  assert.ok(sawOffset, 'shake offsets never became nonzero');
  assert.ok(maxOff <= ampPx + 1e-6, `offset ${maxOff} exceeds amplitude ${ampPx}`);
  assert.equal(game.shakeX, 0);
  assert.equal(game.shakeY, 0);
});
