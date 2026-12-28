import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import { TILE } from '../src/game/types';

const unit = TILE / FIXED_DT;
const top = 20;
const col = 20;
function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-9, actual + ' != ' + expected);
}

function arena(dir: 1 | -1, past = .15296, index = 0) {
  const game = new Engine(42);
  const p = game.players[index];
  game.enemies.length = 0;
  for (const item of game.props) item.alive = false;
  const { solid, w } = game.level;
  solid.fill(0, w, CONFIG.groundTopRow * w);
  solid[col + top * w] = 1;
  const edge = dir > 0 ? col + 1 : col;
  Object.assign(p, { human: true, onGround: true, facing: dir,
    x: (edge + dir * past) * TILE - p.w / 2, y: top * TILE });
  const key = (code: string, down = true) => game.setKey(code, down, p.id);
  const move = dir > 0 ? 'KeyD' : 'KeyA';
  const tick = () => game.update(FIXED_DT);
  const carry = (kind: 'rock' | 'crate' | 'bomb') => {
    const item = game.props.find(o => o.kind === kind)!;
    item.alive = true;
    item.ownerId = p.id;
    p.held = item;
    return item;
  };
  return { game, p, edge, key, move, tick, carry };
}

for (const dir of [-1, 1] as const) {
  for (const releaseInput of [false, true]) {
    const { p, edge, key, move, tick } = arena(dir, -.5, Number(releaseInput));
    key('KeyS');
    key(move);
    for (let i = 0; i < 21 && !p.crawlOff; i++) {
      const x = p.x;
      tick();
      if (!p.crawlOff) near((p.x - x) / TILE, dir * 2 / 60);
    }
    assert.ok(p.crawlOff);
    if (releaseInput) {
      key(move, false);
      key('KeyS', false);
    }
    for (let frame = 0; frame <= 29; frame++) {
      if (frame) tick();
      near((p.x + p.w / 2) / TILE, edge + dir * .28);
      near(p.vx, 0);
      near(p.y / TILE, top + (frame === 29 ? .70 : frame * .02302));
      near(p.fallDistance, 0);
      assert.equal(p.hanging, frame === 29);
      assert.equal(p.facing, frame === 29 ? -dir : dir);
      assert.equal(!!p.crawlOff, frame < 29);
    }
    near(p.vy, 0);
    assert.equal(p.hangDir, -dir);
    key('Space');
    tick();
    assert.equal(p.hanging, false);
    near(-p.vy / unit, releaseInput ? .1603 : 0);
  }

  for (const [kind, weight, dx, dy] of [
    ['rock', 1, .350, -.260], ['crate', .75, .475, -.060], ['crate', .50, .450, -.060],
  ] as const) {
    // No native half-weight item yet. Give a crate this test weight and keep its attachment.
    const profile = CONFIG.objectPhysics[kind];
    const original = profile.weight;
    try {
      if (weight === .5) Object.assign(profile, { weight });
      const { game, p, edge, key, move, tick, carry } = arena(dir);
      const item = carry(kind);
      const { bombCount, ropeCount } = p;
      key('KeyS');
      tick();
      assert.equal(p.held, item);
      key(move);
      for (const button of ['KeyJ', 'KeyK', 'KeyL']) key(button);
      const step = game['stepProp'].bind(game);
      let integrations = 0;
      game['stepProp'] = (prop, dt, expired) => {
        if (prop === item) {
          integrations++;
          assert.equal(p.crawlOff?.frame, 0);
          assert.equal(p.held, null);
          assert.equal(prop.ownerId, p.id);
          near(prop.vx / unit, dir * .1 * weight);
          near(prop.vy, 0);
          near((prop.x + prop.w / 2) / TILE, edge + dir * (.28 + dx - .1 * weight));
          near((prop.y - prop.h / 2) / TILE + CONFIG.itemMetrics[kind].centerOffsetY,
            top - .55 - (dy + .01));
        }
        step(prop, dt, expired);
      };
      tick();
      game['stepProp'] = step;
      assert.equal(integrations, 1);
      assert.equal(p.bombCount, bombCount);
      assert.equal(p.ropeCount, ropeCount);
      assert.equal(game.ropes.length + game.ropeProjectiles.length, 0);
      assert.ok(!game.props.some(o => o.kind === 'bomb' && o.alive));
      near(item.vx / unit, dir * .1 * weight);
      near(-item.vy / unit, -.01);
      near((item.x + item.w / 2 - p.x - p.w / 2) / TILE, dir * dx);
      near((p.y - item.y + item.h / 2) / TILE - .55 - CONFIG.itemMetrics[kind].centerOffsetY, dy);
      tick();
      near(-item.vy / unit, -.02);
      assert.equal(game.drainSounds().filter(s => s === 'dropItem').length, 1);
    } finally {
      Object.assign(profile, { weight: original });
    }
  }

  for (const walking of [true, false]) {
    const { p, key, move, tick, carry } = arena(dir);
    const item = carry('rock');
    key(move);
    if (walking) key('ShiftLeft');
    for (let i = 0; i < 6; i++) tick();
    assert.ok(!p.onGround && !p.hanging && !p.crawlOff);
    assert.equal(p.held, item);
  }

  {
    const { p, key, move, tick, carry } = arena(dir);
    const item = carry('rock');
    key('KeyS');
    key(move);
    key('Space');
    tick();
    assert.ok(!p.crawlOff && p.jumping && p.vy < 0);
    assert.equal(p.held, item);
  }

  {
    const { game, p, key, move, tick } = arena(dir);
    key('KeyS');
    key(move);
    tick();
    assert.ok(p.crawlOff);
    game.applyStun(p, 1);
    p.vy = -.1 * unit;
    tick();
    assert.ok(!p.crawlOff && !p.hanging);
    near(p.vy / unit, -.09);
  }

  // A carried player may have had their turn already, depending on carrier ID.
  for (const carrier of [0, 1]) {
    const { game, p, key, move, tick } = arena(dir, .15296, carrier);
    const body = game.players[1 - carrier];
    Object.assign(body, { stunT: 1, ownerId: p.id });
    p.held = body;
    key(move);
    key('KeyS');
    tick();
    assert.equal(p.held, null);
    near(body.vx / unit, dir * .1);
    near(body.vy / unit, .01);
    near((body.x - body.prevX) / TILE, dir * .1);
    near((body.y - body.prevY) / TILE, .01);
  }

  for (const row of [top - 1, top]) {
    const { game, p, key, move, carry, tick } = arena(dir, -.31);
    game.level.solid[col + dir + row * game.level.w] = 1;
    const item = carry('rock');
    key(move);
    key('KeyS');
    for (let i = 0; i < 20; i++) tick();
    assert.ok(!p.crawlOff && !p.hanging && p.onGround);
    assert.equal(p.held, item);
  }
}

{
  const { game, p, key, move, tick, carry } = arena(1);
  key('KeyK');
  tick();
  key('KeyK', false);
  const bomb = carry('bomb');
  const fuse = bomb.fuseT!;
  const inventory = p.bombCount;
  key(move);
  key('KeyS');
  tick();
  assert.ok(p.crawlOff && !p.held && bomb.alive);
  near(bomb.fuseT!, fuse - FIXED_DT);
  near(bomb.vx / unit, .1);
  near(bomb.vy / unit, .01);
  assert.equal(p.bombCount, inventory);
  game.level.solid[col + top * game.level.w] = 0;
  tick();
  assert.ok(!p.crawlOff && !p.hanging && p.vy > 0);
}
console.log('Crawl-off ledge checks passed');
