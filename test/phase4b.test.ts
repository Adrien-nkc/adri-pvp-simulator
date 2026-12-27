import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { TILE, type Movable } from '../src/game/types';

const unit = TILE * 60;
const floor = CONFIG.groundTopRow * TILE;
function close(value: number, expected: number) {
  assert.ok(Math.abs(value - expected) < 1e-8, `${value} != ${expected}`);
}
function test(label: string, run: () => void) {
  try { run(); console.log('PASS', label); }
  catch (e) { console.log('FAIL', label, String(e)); process.exitCode = 1; }
}
function arena() {
  const game = new Engine();
  const [p, dummy] = game.players;
  const enemy = game.enemies[0];
  const rock = game.props.find(o => o.kind === 'rock')!;
  for (const prop of game.props) prop.alive = false;
  for (let row = 1; row < CONFIG.groundTopRow; row++) {
    game.level.solid.fill(0, row * game.level.w + 1, (row + 1) * game.level.w - 1);
  }
  Object.assign(p, { x: 20 * TILE, y: floor, onGround: true, facing: 1 });
  dummy.x = 40 * TILE;
  Object.assign(enemy, { x: 50 * TILE, stunT: 10 });
  const tick = () => game.update(FIXED_DT);
  function press(key: string) {
    game.setKey(key, true);
    tick();
    game.setKey(key, false);
  }
  function launchBomb() {
    press('KeyK');
    return game.props.find(o => o.kind === 'bomb')!;
  }
  return { game, p, dummy, enemy, rock, tick, press, launchBomb };
}

// Compare the actual sheet frames rendered while running free and into a wall.
function playerCell(game: Engine) {
  const player = { naturalWidth: 2048 };
  const other = { naturalWidth: 1024 };
  const images = { player, floor: other, border: other, items: other, blood: other,
    bg: other, caveman: other } as RenderImages;
  let cell = -1;
  const ctx = {
    save() {}, restore() {}, translate() {}, scale() {}, setTransform() {}, fillRect() {},
    beginPath() {}, rect() {}, clip() {}, strokeRect() {},
    drawImage(img: unknown, sx: number, sy: number, _sw: number, _sh: number, dx: number) {
      // Stun birds also use the character sheet, so identify the player's draw position.
      const p = game.players[0];
      const left = p.x + (p.w - TILE * CONFIG.player.spriteBoxTiles) / 2;
      if (img === player && cell === -1 && Math.abs(dx - left) < 1e-8) cell = (sx + 16 * sy) / 128;
    },
  } as unknown as CanvasRenderingContext2D;
  renderScene(ctx, game, images, 1280, 720, 1);
  return cell;
}

for (const side of [-1, 1]) {
  for (const mode of ['standing', 'running', 'blocked']) {
    test('upward caveman ' + mode + ' ' + side, () => {
      const { game, p, enemy, tick, press } = arena();
      p.held = enemy;
      p.facing = side as 1 | -1;
      if (mode === 'blocked') p.x = side < 0 ? TILE : (game.level.w - 1) * TILE - p.w;
      const start = p.x;
      if (mode !== 'standing') game.setKey(side < 0 ? 'KeyA' : 'KeyD', true);
      const frames = new Set<number>();
      for (let i = 0; i < 12; i++) {
        tick();
        if (mode !== 'standing') {
          const cell = playerCell(game);
          assert.ok(cell >= 1 && cell <= 8, 'expected run frame, got ' + cell);
          frames.add(cell);
        }
      }
      if (mode !== 'standing') assert.ok(frames.size > 1);
      const run = mode === 'running' ? .145 : 0;
      close((p.x - start) / TILE, side * run * 12);
      close(p.vx / unit, side * run);
      game.setKey('KeyW', true);
      press('KeyJ');
      assert.equal(p.held, null);
      close(enemy.vx / unit, side * (.1725 + run));
      close(-enemy.vy / unit, .18);
      if (mode === 'blocked') {
        const cell = playerCell(game);
        assert.ok(cell >= 1 && cell <= 8);
      }
    });
  }
}
for (const up of [.13, -.16]) {
  test('wall preserves airborne Y ' + up, () => {
    const { game, p, rock, tick, press } = arena();
    rock.alive = true;
    Object.assign(p, { held: rock, x: TILE, y: floor - 5 * TILE, onGround: false, vy: -(up + .01) * unit });
    game.setKey('KeyA', true);
    tick();
    close(p.vx, 0);
    close(-p.vy / unit, up);
    press('KeyJ');
    close(rock.vx / unit, -.23);
    close(-rock.vy / unit, .12 + up);
  });
}

for (const kind of ['rock', 'bomb']) {
  for (const [vx, vy, damage] of [[.12, 0, 0], [.15, 0, 0], [.151, 0, 1], [.16, 0, 1],
    [0, -.16, 1], [.12, -.12, 0]]) {
    test(kind + ' component threshold ' + [vx, vy], () => {
      const { dummy, rock, tick, launchBomb } = arena();
      const item = kind === 'rock' ? rock : launchBomb();
      Object.assign(item, { alive: true, x: dummy.x, y: floor - .4 * TILE, onGround: false,
        vx: vx * unit, vy: -(vy + .01) * unit });
      dummy.vx = -.1 * unit;
      tick();
      assert.equal(dummy.hp, dummy.maxHp - damage);
      assert.equal(dummy.impactInvincibilityFrames, 0);
      assert.equal(dummy.stunT, damage * 120 * FIXED_DT);
      close(item.vx / unit, vx);
      close(-item.vy / unit, vy);
      if (damage) {
        close(dummy.vx / unit, vx * .8);
        close(-dummy.vy / unit, .10);
      }
    });
  }

  for (const interval of [2, 16]) {
    test(kind + ' separated impacts ' + interval + ' frames apart', () => {
      const { dummy, rock, tick, launchBomb } = arena();
      const item = kind === 'rock' ? rock : launchBomb();
      function hit() {
        Object.assign(item, { alive: true, x: dummy.x, y: dummy.y, vx: .18 * unit, vy: -.01 * unit, onGround: false });
        tick();
      }
      hit();
      assert.equal(dummy.hp, dummy.maxHp - 1);
      assert.equal(dummy.impactInvincibilityFrames, 0);
      item.x = 15 * TILE;
      for (let i = 1; i < interval; i++) tick();
      // Shorten the remaining stun to distinguish replacement from addition.
      dummy.stunT = 40 * FIXED_DT;
      hit();
      assert.equal(dummy.hp, dummy.maxHp - 2);
      assert.equal(dummy.stunT, 120 * FIXED_DT);
      assert.equal(dummy.impactInvincibilityFrames, 0);
      hit();
      assert.equal(dummy.hp, dummy.maxHp - 2);
    });
  }

  test(kind + ' damaging ceiling rebound', () => {
    const { game, dummy, rock, tick, launchBomb } = arena();
    const item = kind === 'rock' ? rock : launchBomb();
    game.level.solid[30 + 24 * game.level.w] = 1;
    Object.assign(item, { alive: true, x: 30 * TILE, y: 25 * TILE + item.h + 1,
      vx: 0, vy: -.35 * unit, onGround: false });
    tick();
    close(item.vy / unit, .17);
    Object.assign(dummy, { x: item.x, y: item.y + dummy.h + .05 * TILE, onGround: false });
    tick();
    close(item.vy / unit, .18);
    assert.equal(dummy.hp, dummy.maxHp - 1);
    close(dummy.vy / unit, -.10);
  });
}

test('TERRAIN_TESTS.md:1 native wall return at age 32', () => {
  const { game, p, tick, launchBomb } = arena();
  for (let row = 24; row < CONFIG.groundTopRow; row++) game.level.solid[24 + row * game.level.w] = 1;
  // Translate the lab's wall and thrower together. Center-to-wall gap at release is 2.034.
  p.x = (24 - 2.034 - 6 * .145) * TILE - p.w / 2;
  game.setKey('Space', true);
  game.setKey('KeyD', true);
  for (let i = 0; i < 5; i++) tick();
  const b = launchBomb();
  game.setKey('Space', false);
  game.setKey('KeyD', false);
  for (let age = 1; age <= 32; age++) {
    tick();
    close(b.vx / unit, age < 8 ? .23 : -.0575);
    assert.equal(p.hp, p.maxHp - Number(age === 32), 'HP at age ' + age);
  }
  close(-b.vy / unit, -.17);
  close(p.vx / unit, -.046);
  close(-p.vy / unit, .1);
  assert.equal(p.stunT / FIXED_DT, 120);
  assert.equal(p.impactInvincibilityFrames, 0);
});

for (const path of ['wall', 'ceiling']) {
  test('uninterrupted fuse through ' + path + ' rebound', () => {
    const { game, p, launchBomb, tick } = arena();
    if (path === 'ceiling') {
      game.setKey('KeyW', true);
      for (let x = 20; x < 30; x++) game.level.solid[x + (CONFIG.groundTopRow - 3) * game.level.w] = 1;
    } else {
      for (let row = 25; row < CONFIG.groundTopRow; row++) game.level.solid[23 + row * game.level.w] = 1;
    }
    const b = launchBomb();
    p.x = 4 * TILE;
    let bounced = false;
    for (let age = 1; age <= 150; age++) {
      const vx = b.vx, vy = b.vy;
      tick();
      if (path === 'wall' && vx > 0 && b.vx < 0) {
        close(b.vx, -.25 * vx);
        bounced = true;
      }
      if (path === 'ceiling' && vy < -.11 * unit && b.vy > 0) {
        close(b.vy / unit, -.5 * (vy / unit + .01));
        bounced = true;
      }
      assert.ok(b.alive && !game.explosions.length);
      close(b.fuseT!, (151 - age) / 60);
    }
    assert.ok(bounced);
    tick();
    assert.ok(!b.alive && game.explosions.length === 1);
  });
}

for (const side of [-1, 1]) {
  for (const kind of ['rock', 'dummy', 'caveman', 'player']) {
    for (const state of kind === 'rock' ? ['loose'] : ['living', 'stunned', 'dead', 'survivor']) {
      test('blast against bedrock ' + [side, kind, state], () => {
        const { game, p, dummy, enemy, rock, tick, launchBomb } = arena();
        const b = launchBomb();
        const body: Movable = kind === 'rock' ? rock : kind === 'caveman' ? enemy : kind === 'dummy' ? dummy : p;
        const x = side < 0 ? TILE : (game.level.w - 1) * TILE - body.w;
        // Bottom border and side walls survive the blast. Set a common floor.
        const y = (game.level.h - 1) * TILE;
        const row = (game.level.h - 2) * game.level.w;
        game.level.solid.fill(0, row + 1, row + game.level.w - 1);
        Object.assign(body, { x, y, onGround: true, vx: 0, vy: 0, alive: state !== 'dead' });
        if ('hp' in body) {
          // Extra fixture HP lets us check non-lethal movement without changing blast damage.
          body.hp = state === 'dead' ? 0 : state === 'survivor' ? CONFIG.bomb.blastDamage + 1 : body.maxHp;
          body.stunT = state === 'stunned' ? 1 : 0;
          if (body.kind === 'caveman') body.facing = side as 1 | -1;
        }
        Object.assign(b, { x: x + (body.w - b.w) / 2 - side * TILE, y, vx: 0, vy: 0, onGround: true, fuseT: FIXED_DT });
        tick();
        // Phase 5 gives exact axis forces in place of the .249/.206 samples.
        const up = kind === 'rock' ? 2.24 / 9 : 1.85 / 9;
        close(side * body.vx / unit, 2 / 9);
        close(-body.vy / unit, up);
        assert.equal(body.ownerId, p.id);
        if ('hp' in body) {
          assert.equal(body.alive, state === 'survivor');
          assert.equal(body.hp, state === 'survivor' ? 1 : 0);
        }
        tick();
        close(body.x, x);
        // A first-step player wall contact stops instead of the old 25% return.
        const stops = (kind === 'player' || kind === 'dummy') && state !== 'dead';
        close(side * body.vx / unit, stops ? 0 : -(2 / 9) * (kind === 'caveman' ? .125 : .25));
        close((y - body.y) / TILE, up - .01);
        close(-body.vy / unit, up - .01);
        if ('hp' in body) assert.equal(body.alive, state === 'survivor');
        let landed = false;
        for (let frame = 2; frame <= 65; frame++) {
          const vy = body.vy;
          tick();
          if (body.y !== y) continue;
          landed = true;
          assert.equal(body.ownerId, p.id);
          close(-body.vy / unit, (vy / unit + .01) * (kind === 'caveman' ? .1875 : .5));
          const vx = Math.abs(body.vx / unit);
          tick();
          close(Math.abs(body.vx / unit), stops ? 0 : vx - (kind === 'rock' ? .04 : .015));
          break;
        }
        assert.ok(landed);
        for (let frame = 0; frame < 100 && body.ownerId !== null; frame++) tick();
        assert.ok(body.onGround && body.vx === 0 && body.vy === 0);
        assert.equal(body.ownerId, null);
      });
    }
  }
}
