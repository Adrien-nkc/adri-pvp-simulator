import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { TILE } from '../src/game/types';

const unit = TILE / FIXED_DT;
const config = CONFIG.explosionEffects;
const tick = (game: Engine, frames = 1) => {
  for (let i = 0; i < frames; i++) game.update(FIXED_DT);
};
function near(value: number, expected: number) {
  assert.ok(Math.abs(value - expected) < 1e-8, `${value} != ${expected}`);
}
function test(name: string, run: () => void) {
  try { run(); console.log('PASS', name); }
  catch (error) { console.log('FAIL', name, error); process.exitCode = 1; }
}

function scene(x = 20.5, y = 14.5) {
  const game = new Engine();
  game.setKey('KeyK', true);
  tick(game);
  game.setKey('KeyK', false);
  const bomb = game.props.find(p => p.kind === 'bomb')!;
  Object.assign(bomb, { x: x * TILE - bomb.w / 2, y: y * TILE + bomb.h / 2, fuseT: FIXED_DT });
  const tile = (tx: number, ty: number, material: 'green' | 'brown' = 'brown') => {
    const i = tx + ty * game.level.w;
    game.level.solid[i] = 1;
    game.level.material[i] = material;
    return i;
  };
  const { smoke, debris } = game.explosionEffects;
  return { game, bomb, tile, smoke, debris };
}

// Capture sprite source rectangles, dimensions and opacity through the real render path.
function sprites(game: Engine) {
  const img = () => ({ naturalWidth: 1024 } as HTMLImageElement);
  const images: RenderImages = {
    floor: img(), border: img(), bg: img(), blood: img(), items: img(), caveman: img(),
    player: img(), fxExplosion: img(), rubble: img(),
  };
  const draws: { sheet: string; col: number; row: number; x: number; y: number; w: number; h: number; alpha: number }[] = [];
  const ctx = {
    globalAlpha: 1, save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
    setTransform() {}, fillRect() {}, beginPath() {}, rect() {}, clip() {},
    drawImage(image: HTMLImageElement, sx: number, sy: number, sw: number, sh: number,
      x: number, y: number, w: number, h: number) {
      const sheet = image === images.fxExplosion ? 'blast' :
        image === images.rubble ? 'rubble' : image === images.blood ? 'small' : '';
      if (sheet) draws.push({ sheet, col: sx / sw, row: sy / sh, x, y, w, h, alpha: this.globalAlpha });
    },
  };
  renderScene(ctx as unknown as CanvasRenderingContext2D, game, images, 1280, 720, 1, 0, 1);
  return draws;
}

test('empty airborne blast stays centered for exactly 3 + 15 × 2 ticks', () => {
  const { game, smoke, debris } = scene(20.23, 14.78);
  tick(game);
  assert.ok(smoke.length > 0);
  assert.equal(debris.length, 0);
  for (let frame = 0; frame < 33; frame++) {
    const draw = sprites(game).find(s => s.sheet === 'blast')!;
    assert.equal(draw.row * 4 + draw.col, frame < 3 ? 0 : 1 + Math.floor((frame - 3) / 2));
    near(draw.w, 4 * TILE);
    near(draw.h, 4 * TILE);
    near(draw.x + draw.w / 2, 20.23 * TILE);
    near(draw.y + draw.h / 2, 14.78 * TILE);
    tick(game);
  }
  near(33 * FIXED_DT, .55);
  assert.equal(game.explosions.length, 0);
  assert.ok(!sprites(game).some(s => s.sheet === 'blast'));
});

test('bedrock and intact diagonal tile produce no debris', () => {
  const { game, tile, debris } = scene(1.25, 1.25);
  const outside = tile(3, 3);
  tick(game);
  assert.equal(game.level.solid[outside], 1);
  assert.equal(game.level.solid[1], 1);
  assert.equal(debris.length, 0);
});

test('one tile makes four primaries with independent dimensions and ballistic rotation', () => {
  const { game, tile, debris } = scene();
  const index = tile(20, 15);
  tick(game);
  assert.equal(game.level.solid[index], 0);
  assert.equal(debris.length, 4);
  const initial = debris.map(p => ({ ...p }));
  assert.ok(initial.some(p => p.w !== p.h));
  assert.ok(initial.some(p => p.vx > 0) && initial.some(p => p.vx < 0));
  for (const p of initial) {
    assert.ok(p.primary && p.ageFrames === 0);
    assert.ok(Math.abs(p.x / TILE - 20.5) <= .4 && Math.abs(p.y / TILE - 15.5) <= .4);
    assert.ok(Math.abs(p.vx / unit) <= .2 && -p.vy / unit >= .1 && -p.vy / unit <= .3);
    assert.ok(Math.abs(p.spin) <= .2);
    for (const size of [p.w, p.h]) assert.ok(size >= .3 * TILE && size <= .6 * TILE);
  }
  for (let n = 1; n <= 12; n++) {
    tick(game);
    initial.forEach((p, i) => {
      const current = debris[i];
      near(current.vx, p.vx);
      near(current.vy, p.vy + n * .01 * unit);
      near(current.x, p.x + p.vx * n * FIXED_DT);
      near(current.y, p.y + p.vy * n * FIXED_DT + .005 * TILE * n * (n + 1));
      near(current.angle, p.angle + n * p.spin);
    });
  }
});

test('five tiles give twenty pieces, with sprites from each source material', () => {
  const { game, tile, debris } = scene();
  for (let x = 18; x <= 22; x++) tile(x, 15, x % 2 ? 'green' : 'brown');
  tick(game);
  assert.equal(debris.length, 20);
  for (const piece of debris) {
    assert.ok(piece.primary);
    assert.equal(piece.material, Math.floor(piece.x / TILE) % 2 ? 'green' : 'brown');
  }
  const draws = sprites(game);
  assert.equal(draws.filter(d => d.sheet === 'rubble' && d.row === 0).length, 12);
  assert.equal(draws.filter(d => d.sheet === 'rubble' && d.row === 1).length, 8);
  assert.equal(draws.filter(d => d.sheet === 'small' && d.row === 5 && d.col === 2).length, 20);
});

test('a descending primary splits exactly at floor contact and children never split', () => {
  const { game, tile, debris } = scene();
  tile(20, 15, 'green');
  tick(game);
  tile(20, 17);
  const first = debris[0];
  Object.assign(first, {
    x: 20.5 * TILE, y: 16.95 * TILE - first.h / 2, vx: .1 * unit, vy: .09 * unit,
  });
  tick(game);
  assert.ok(!debris.includes(first));
  const children = debris.filter(p => !p.primary);
  assert.equal(children.length, 2);
  for (const p of children) {
    near(p.x, 20.55 * TILE);
    near(p.y, 17 * TILE);
    assert.equal(p.ageFrames, 0);
    assert.equal(p.material, 'green');
    assert.ok(Math.abs(p.vx / unit) <= .07 && -p.vy / unit >= .07 && -p.vy / unit <= .15);
    assert.ok(p.lifeFrames >= 19 && p.lifeFrames <= 33);
    for (const size of [p.w, p.h]) assert.ok(size >= .12 * TILE && size <= .24 * TILE);
    p.vx = 0;
    p.vy = -.07 * unit;
  }
  tick(game, 15);
  assert.ok(children.every(p => p.landed));
  assert.equal(debris.length, 5);
  tick(game, 18);
  assert.ok(children.every(p => !debris.includes(p)));
});

test('both smoke layers expand and outlast the fireball, then fade to cleanup', () => {
  const { game, smoke } = scene();
  tick(game);
  const before = smoke.map(p => ({ ...p }));
  const { ordinary, white } = config.smoke;
  const dark = before.filter(p => p.profile === ordinary);
  const light = before.filter(p => p.profile === white);
  assert.ok(dark.length && light.length);
  assert.ok(Math.min(...light.map(c => c.size)) > Math.max(...dark.map(c => c.size)));
  for (const c of before) {
    assert.ok(c.lifeFrames >= 60 && c.lifeFrames <= 80);
    near(c.opacity, c.profile === white ? 1 : .7);
  }
  tick(game, 45);
  assert.equal(game.explosions.length, 0);
  smoke.forEach((c, i) => {
    near(c.size, before[i].size + 45 * TILE * (c.profile === white ? .02 : .01));
    assert.ok(c.opacity > 0 && c.opacity < before[i].opacity);
  });
  const clouds = sprites(game).filter(d => d.sheet === 'small' && d.row === 2 && d.alpha > 0);
  assert.equal(clouds.length, before.length);
  const original = smoke.slice();
  for (let frame = 46; frame <= 80; frame++) {
    tick(game);
    assert.deepEqual(smoke, original.filter(c => c.lifeFrames > frame));
  }
  assert.equal(smoke.length, 0);
});

test('overlapping bombs share no damage objects and each destroyed tile breaks once', () => {
  const { game, tile, bomb, smoke, debris } = scene();
  tile(21, 15);
  tile(24, 15);
  game.props.push({ ...bomb, id: 1000, x: bomb.x + 2 * TILE });
  tick(game);
  assert.equal(game.explosions.length, 2);
  assert.equal(smoke.length, 2 * (config.smoke.ordinary.count + config.smoke.white.count));
  assert.equal(debris.length, 8);
  let children = 0;
  for (let i = 0; i < config.primary.maxFrames + 33; i++) {
    tick(game);
    children += debris.filter(p => !p.primary && p.ageFrames === 0).length;
  }
  assert.equal(children, 16);
  assert.equal(smoke.length + debris.length + game.explosions.length, 0);
});

test('missed floor cleanup and particle overlap do not alter gameplay or blood randomness', () => {
  // Share a seed so shop_wall%50 (;) tiles and crate contents start identical.
  const game = new Engine(1), control = new Engine(1);
  // Crate contents roll independently at construction. Give the two worlds
  // identical starting contents before comparing the effects of debris.
  control.props.find(o => o.kind === 'crate')!.crateContents =
    game.props.find(o => o.kind === 'crate')!.crateContents;
  const p = game.players[0];
  game.explosionEffects.detonate(p.x, p.y);
  for (const actor of [...game.players, ...game.enemies]) {
    game.explosionEffects.breakTile(Math.floor(actor.x / TILE), Math.floor(actor.y / TILE) - 1, 'brown');
  }
  for (const g of [game, control]) {
    g.damagePlayer(g.players[0], 1);
    tick(g, 24);
  }
  for (const key of ['players', 'enemies', 'props', 'blood', 'level'] as const) assert.deepEqual(game[key], control[key]);
  const fx = game.explosionEffects;
  fx.breakTile(20, game.level.h + 1, 'brown');
  tick(game, config.primary.maxFrames + 33);
  assert.equal(fx.debris.length, 0);
});
