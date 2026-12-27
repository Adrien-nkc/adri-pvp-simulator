import assert from 'node:assert/strict';
import { Engine, FIXED_DT } from '../src/game/engine';
import { TILE } from '../src/game/types';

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

test('diagonal actor contact still uses the existing blast area and impulse', () => {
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
  assert.equal(dummy.hp, 88);
  assert.ok(Math.abs(dummy.vx / unit - 1.25 / 9) < 1e-10);
  assert.ok(Math.abs(dummy.vy / unit + .45 / 9) < 1e-10);
});
