import assert from 'node:assert/strict';
import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { renderScene, type RenderImages } from '../src/game/render';
import { TILE, projectileProfile } from '../src/game/types';

const unit = TILE / FIXED_DT;
const floor = CONFIG.groundTopRow;
const cases = [
  // Kind, weight, full hitbox width/height, Y offset, standing X/Y attachment.
  ['rock', 1, .32, .28, -.020, .25, -.25],
  ['pot', 1, .40, .65, -.025, .35, -.15],
  ['skull', 1, .50, .45, .025, .35, -.25],
  ['crate', .75, .80, .80, -.040, .40, -.05],
  ['idol', .75, .46, .78, -.050, .40, -.05],
  ['ushabti', .50, .50, .775, -.0375, .40, -.05],
  ['key', 1, .60, .34, 0, .30, -.25],
  ['chestKey', .75, .60, .34, 0, .30, -.25],
  ['chest', .75, .80, .70, -.050, .40, -.05],
  ['lockedChest', .50, .70, .65, -.125, .40, -.05],
  ['present', .75, .60, .70, -.050, .40, -.05],
  ['eggplant', 1, .36, .50, -.050, .35, -.15],
  ['die', .75, .62, .53, -.005, .28, -.18],
] as const;
type Kind = typeof cases[number][0];

function near(actual: number, expected: number, label = '') {
  assert.ok(Math.abs(actual - expected) < 1e-8, label + ' ' + actual + ' != ' + expected);
}

// The playable layout no longer spawns a locked chest. Keep exercising its
// full physics and rendering here with an explicit test-only instance.
function catalogue(seed: number) {
  const game = Engine.createMatch(seed);
  assert.ok(!game.props.some(item => item.kind === 'lockedChest'));
  game.spawnProp('lockedChest', 40 * TILE, CONFIG.platformItems.row * TILE);
  return game;
}

function arena(dir: -1 | 1, height: number, carrier = 0) {
  const game = catalogue(8);
  const p = game.players[carrier];
  const other = game.players[1 - carrier];
  game.enemies.length = 0;
  const { solid, w } = game.level;
  solid.fill(0, w, floor * w);
  for (const prop of game.props) prop.alive = false;
  const top = floor - height;
  const edge = dir === 1 ? 21 : 20;
  solid[20 + top * w] = 1;
  Object.assign(p, { human: true, facing: dir, x: (edge + dir * .15296) * TILE - p.w / 2,
    y: top * TILE, onGround: true });
  const key = (code: string, down = true) => game.setKey(code, down, p.id);
  const tick = () => game.update(FIXED_DT);
  const item = (kind: Kind) => {
    const prop = game.props.find(o => o.kind === kind)!;
    prop.alive = true;
    return prop;
  };
  const move = dir === 1 ? 'KeyD' : 'KeyA';
  return { game, p, other, tick, key, item, move, edge };
}

for (const [kind, weight, width, height, offset, holdX, holdY] of cases) {
  const fragile = ['pot', 'skull', 'eggplant'].includes(kind);
  for (const dir of [-1, 1] as const) for (const drop of [1, 2]) {
    const { game, p, key, tick, item, move, edge } = arena(dir, drop);
    const prop = item(kind);
    const label = [kind, dir, drop].join(' ');
    const spec = projectileProfile(prop);
    near(prop.w / TILE, width);
    near(prop.h / TILE, height);
    near(CONFIG.itemMetrics[kind].centerOffsetY, offset);
    near(spec.weight, weight);
    near(spec.friction, .04);
    near(spec.elasticity, 1);
    assert.equal(spec.breakOnImpact, fragile);
    const { bombCount, ropeCount } = p;
    const contents = prop.crateContents;
    p.held = prop;
    prop.ownerId = p.id;
    key('KeyS');
    tick();
    assert.equal(p.held, prop);
    key(move);
    tick();
    assert.equal(p.crawlOff?.frame, 0, label);
    assert.equal(p.held, null);
    assert.equal(prop.ownerId, p.id);
    assert.ok(prop.alive && !game.isThrown(prop));
    near((prop.prevX + prop.w / 2) / TILE, edge + dir * (.28 + holdX), label);
    near((p.y - prop.prevY + prop.h / 2) / TILE - .55 - offset, holdY, label);
    near(prop.vx / unit, dir * .10 * weight, label);
    near(prop.vy / unit, .01, label);
    near((prop.x - prop.prevX) / TILE, dir * .10 * weight);
    near((prop.y - prop.prevY) / TILE, .01);
    // A fragment must survive every flight tick before the first actual floor contact.
    for (let n = 0; n < 30 && prop.y < floor * TILE; n++) {
      assert.ok(prop.alive, label);
      near(prop.vx / unit, dir * .10 * weight);
      tick();
    }
    near(prop.y / TILE, floor, label);
    assert.equal(prop.alive, !fragile, label);
    if (!fragile) {
      assert.ok(prop.vy < 0, label);
      for (let n = 0; n < 100 && (!prop.onGround || prop.vx); n++) tick();
      assert.ok(prop.alive && prop.onGround && !prop.vx && !prop.vy);
      assert.equal(prop.crateContents, contents);
    }
    assert.equal(game.props.filter(o => o.id === prop.id).length, 1);
    assert.equal(game.drainSounds().filter(s => s === 'dropItem').length, 1);
    assert.equal(p.bombCount, bombCount);
    assert.equal(p.ropeCount, ropeCount);
    assert.equal(game.ropes.length + game.ropeProjectiles.length, 0);
    assert.ok(!game.props.some(o => o.kind === 'bomb'));
  }

  // Exercise the actual delayed pickup, normal throw and stun paths.
  for (const action of ['throw', 'stun']) {
    const { game, p, key, tick, item } = arena(1, 0);
    const prop = item(kind);
    Object.assign(prop, { x: p.x, y: p.y, onGround: true });
    key('KeyS');
    key('KeyJ');
    for (let n = 0; n < 6; n++) tick();
    assert.equal(p.held, prop, kind);
    key('KeyS', false);
    key('KeyJ', false);
    tick();
    if (action === 'stun') {
      game.applyStun(p, 1);
      game.applyStun(p, 1);
      near(prop.vx / unit, .1 * weight);
      near(prop.vy / unit, -.1 * weight);
      assert.equal(game.drainSounds().filter(s => s === 'dropItem').length, 1);
    } else {
      key('KeyJ');
      for (let n = 0; n < 4 && p.held; n++) tick();
      assert.ok(game.isThrown(prop), kind);
      near(prop.vx / unit, .23 * weight);
      near(prop.vy / unit, -.12 * weight + (kind === 'crate' ? .01 : 0));
    }
    assert.equal(p.held, null);
    assert.equal(prop.ownerId, p.id);
  }

  // Ordinary gravity and the loose-item impact path also work without a carrier.
  {
    const { item, tick } = arena(1, 0);
    const prop = item(kind);
    Object.assign(prop, { x: 30 * TILE, y: (floor - 1) * TILE, onGround: false });
    tick();
    near(prop.vy / unit, .01);
    assert.ok(prop.alive);
    for (let n = 0; n < 20 && prop.y < floor * TILE; n++) tick();
    near(prop.y / TILE, floor);
    assert.equal(prop.alive, !fragile);
    if (!fragile) near(prop.vy / unit, -.14 * .5 * weight);
  }

  if (kind !== 'crate') {
    const { p, key, item, tick } = arena(1, 0);
    const prop = item(kind);
    Object.assign(prop, { x: p.x + .8 * TILE, y: p.y, onGround: true });
    key('KeyJ');
    for (let n = 0; n < 20 && prop.alive && prop.ownerId == null; n++) tick();
    assert.equal(prop.alive, !fragile, kind);
    if (!fragile) {
      assert.equal(prop.ownerId, p.id);
      near(prop.vx / unit, .1 * weight);
      near(prop.vy / unit, -.1 * weight);
    }
  }
}

{
  // Spawning or resting against the floor must not count as a hard impact.
  const game = catalogue(42);
  const again = catalogue(42);
  assert.deepEqual(game.props, again.props);
  assert.equal(new Set(game.props.map(o => o.id)).size, game.props.length);
  for (let n = 0; n < 60; n++) game.update(FIXED_DT);
  const blank = { naturalWidth: 0 } as HTMLImageElement;
  const images: RenderImages = {
    player: blank, caveman: blank, bg: blank, border: blank, floor: blank, blood: blank,
    items: { naturalWidth: 2048 } as HTMLImageElement,
  };
  const draws: number[][] = [];
  const ctx = {
    setTransform() {}, fillRect() {}, strokeRect() {}, beginPath() {}, rect() {}, clip() {},
    save() {}, restore() {}, translate() {}, scale() {},
    drawImage(image: unknown, ...coords: number[]) {
      if (image === images.items) draws.push(coords);
    },
  } as unknown as CanvasRenderingContext2D;
  renderScene(ctx, game, images, 1280, 720, 1);
  const cells = new Set<string>();
  for (const [kind] of cases) {
    const prop = game.props.find(o => o.kind === kind)!;
    assert.ok(prop.alive && prop.onGround && !prop.vx && !prop.vy, kind);
    assert.equal(prop.ownerId, null);
    const { cell, centerOffsetY, spriteTiles } = CONFIG.itemMetrics[kind];
    cells.add(cell.join(','));
    const draw = draws.find(([x, y]) => x === cell[0] * 128 && y === cell[1] * 128);
    assert.ok(draw, kind);
    near(draw[4] + draw[6] / 2, prop.x + prop.w / 2);
    near(draw[5] + draw[7] / 2, prop.y - prop.h / 2 + centerOffsetY * TILE);
    near(draw[6] / TILE, spriteTiles);
    near(draw[7] / TILE, spriteTiles);
  }
  assert.equal(cells.size, cases.length);
}

{
  const spec = CONFIG.objectPhysics.eggplant;
  try {
    Object.assign(spec, { breakOnImpact: false });
    const { item, tick } = arena(1, 0);
    const prop = item('eggplant');
    Object.assign(prop, { x: 30 * TILE, y: floor * TILE - 1, vy: .2 * unit, onGround: false });
    tick();
    assert.ok(prop.alive && prop.vy < 0);
    assert.equal(projectileProfile(prop).weight, 1);
  } finally {
    Object.assign(spec, { breakOnImpact: true });
  }
}

for (const dir of [-1, 1] as const) for (const carrier of [0, 1]) {
  for (const stunned of [false, true]) for (const human of [false, true]) {
    const { game, p, other, move, key, tick } = arena(dir, 2, carrier);
    p.held = other;
    Object.assign(other, { human, ownerId: p.id, stunT: stunned ? 2 : 0 });
    key('KeyS');
    key(move);
    for (let n = 0; n < 12; n++) {
      tick();
      assert.equal(p.held, null);
      near(other.vx / unit, dir * (stunned ? .1 : Math.max(0, .1 - .015 * n)));
      near(other.vy / unit, .01 * (n + 1));
      assert.equal(other.stunT, stunned ? 2 : 0);
      assert.equal(other.ownerId, p.id);
    }
    for (let n = 0; n < 20 && other.y < floor * TILE; n++) tick();
    near(other.y / TILE, floor);
    assert.equal(other.onGround, !stunned);
    assert.equal(other.vy < 0, stunned);
    assert.equal(game.drainSounds().filter(s => s === 'dropItem').length, 1);
  }
  for (const walking of [false, true]) for (const passenger of [false, true]) {
    const { p, other, move, key, tick, item } = arena(dir, 2, carrier);
    const held = passenger ? other : item('ushabti');
    p.held = held;
    key(move);
    key('ShiftLeft', walking);
    for (let n = 0; n < 7; n++) tick();
    assert.ok(!p.onGround && !p.crawlOff && !p.hanging);
    assert.equal(p.held, held);
  }
}

for (const stunned of [true, false]) {
  const { p, other, key, move, tick } = arena(1, 9);
  p.held = other;
  other.ownerId = p.id;
  other.stunT = stunned ? 2 : 0;
  const hp = other.hp;
  key(move);
  key('KeyS');
  for (let n = 0; n < 90 && other.hp === hp; n++) tick();
  assert.equal(other.hp, hp - 1);
  near(other.vy / unit, -.1);
  near(other.stunT / FIXED_DT, 100);
}
console.log('PASS carryable catalogue, mirrored ledge impacts, release and passenger physics');
