// Phase 2 integration checks. Use fixed steps and the public input path.
import assert from 'node:assert/strict';
import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE, atRest, isImpactBody, type Movable } from '../src/game/types';

const floor = CONFIG.groundTopRow * TILE;
const unit = TILE * 60;
function close(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);
}
function test(name: string, run: () => void) {
  try {
    run();
    console.log('PASS', name);
  } catch (error) {
    console.log('FAIL', name, String(error));
    process.exitCode = 1;
  }
}

function arena() {
  const game = new Engine();
  const [p, other] = game.players;
  const enemy = game.enemies[0];
  const rock = game.props.find(o => o.kind === 'rock')!;
  const pot = game.props.find(o => o.kind === 'pot')!;
  for (const prop of game.props) prop.alive = false;
  game.level.solid.fill(0, game.level.w, CONFIG.groundTopRow * game.level.w);
  Object.assign(p, { x: 10 * TILE, y: floor, onGround: true });
  other.x = 40 * TILE;
  Object.assign(enemy, { x: 55 * TILE, y: floor, onGround: true, facing: 1 });
  function tick(n = 1) {
    for (let i = 0; i < n; i++) game.update(FIXED_DT);
  }
  function press(...keys: string[]) {
    for (const key of keys) game.setKey(key, true);
    tick();
    for (const key of keys) game.setKey(key, false);
  }
  function wall(x: number, row = CONFIG.groundTopRow - 1) {
    game.level.solid[x + row * game.level.w] = 1;
  }
  function equip(body: Movable) {
    Object.assign(body, { x: p.x, y: p.y, onGround: true });
    press('KeyS', 'KeyJ');
    if (!('hp' in body)) tick(5); // Item attachment occurs on frame six.
    assert.equal(p.held?.id, body.id);
    tick();
  }
  return { game, p, other, enemy, rock, pot, tick, press, wall, equip };
}

test('spawn, pickup, held still, throw and eventual rest', () => {
  const { game, p, enemy, tick, press, equip } = arena();
  for (const entity of [...game.players, ...game.enemies, ...game.props]) assert.equal(entity.ownerId, null);
  enemy.stunT = 5;
  equip(enemy);
  tick(10);
  assert.equal(enemy.ownerId, p.id);
  press('KeyJ');
  assert.equal(p.held, null);
  assert.equal(enemy.ownerId, p.id);
  for (let i = 0; i < 180 && !atRest(enemy); i++) {
    assert.equal(enemy.ownerId, p.id);
    tick();
  }
  assert.ok(atRest(enemy));
  assert.equal(enemy.ownerId, null);
});

test('safe cliff put-down retains ownership throughout a long fall', () => {
  const { p, enemy, tick, press, equip, wall } = arena();
  wall(10, 12);
  Object.assign(p, { x: 10.44 * TILE, y: 12 * TILE });
  Object.assign(enemy, { alive: false, hp: 0 });
  equip(enemy);
  press('KeyS', 'KeyJ');
  assert.equal(p.held, null);
  let falling = 0;
  for (let i = 0; i < 250 && !atRest(enemy); i++) {
    assert.equal(enemy.ownerId, p.id);
    if (enemy.vy > 0.15 * unit) falling++;
    tick();
  }
  assert.ok(falling > 30 && atRest(enemy));
  close(enemy.y, floor);
  assert.equal(enemy.ownerId, null);
});

test('whip transfers an existing body owner', () => {
  const { p, other, enemy, tick, press } = arena();
  Object.assign(enemy, { x: p.x + TILE, ownerId: other.id, stunT: 3 });
  press('KeyJ');
  for (let i = 0; i < 30 && enemy.ownerId !== p.id; i++) tick();
  assert.equal(enemy.ownerId, p.id);
  assert.ok(enemy.vx > 0);
});

test('planted source survives rest and blast launches a rock which launches a corpse', () => {
  const { game, p, rock, enemy, wall, press, tick } = arena();
  for (let x = 10; x <= 12; x++) wall(x, 20);
  p.y = 20 * TILE;
  press('KeyS');
  press('KeyS', 'KeyK');
  const bomb = game.props.find(o => o.kind === 'bomb')!;
  p.x = 4 * TILE;
  p.y = floor;
  tick(12);
  assert.ok(atRest(bomb));
  assert.equal(bomb.ownerId, null);
  assert.equal(bomb.damageSourceId, p.id);
  Object.assign(rock, { alive: true, onGround: true, x: 12 * TILE, y: 20 * TILE });
  // The Phase 5 vertical force replaces the .10 fallback. The higher arc
  // reaches the corpse's height at x=30 on step 80, well outside the blast.
  Object.assign(enemy, { alive: false, hp: 0, x: 30 * TILE, vx: 0 });
  bomb.fuseT = FIXED_DT;
  tick();
  assert.equal(game.explosions.length, 1);
  assert.equal(rock.ownerId, p.id);
  assert.equal(enemy.ownerId, null);
  for (let i = 0; i < 80 && enemy.ownerId === null; i++) tick();
  assert.equal(enemy.ownerId, p.id);
  assert.ok(enemy.vy < 0);
  tick(150);
  assert.equal(rock.ownerId, null);
  assert.equal(enemy.ownerId, null);
});

test('blast credit applies directly to bodies and does not protect planter from explosion', () => {
  const { game, p, enemy, press, tick } = arena();
  press('KeyS', 'KeyK');
  const bomb = game.props.find(o => o.kind === 'bomb')!;
  Object.assign(enemy, { x: bomb.x, stunT: 3 });
  bomb.fuseT = FIXED_DT;
  tick();
  assert.ok(!enemy.alive && enemy.vy < 0);
  assert.equal(enemy.ownerId, p.id);
  assert.ok(p.hp < p.maxHp);
});

test('zero vx, apex, floor bounce, sliding and exact rest', () => {
  const { p, enemy, tick } = arena();
  Object.assign(enemy, { alive: false, ownerId: p.id, y: floor - TILE, onGround: false,
    vy: -CONFIG.gravity * TILE * FIXED_DT });
  tick();
  close(enemy.vy, 0);
  assert.equal(enemy.ownerId, p.id);
  Object.assign(enemy, { y: floor - 1, vy: 0.2 * unit });
  tick();
  assert.ok(enemy.vy < 0 && !enemy.onGround);
  assert.equal(enemy.ownerId, p.id);
  Object.assign(enemy, { y: floor, onGround: true, vx: 0.01 * unit, vy: 0 });
  tick();
  assert.ok(enemy.onGround && enemy.vx > 0);
  assert.equal(enemy.ownerId, p.id);
  tick();
  assert.ok(atRest(enemy));
  assert.equal(enemy.ownerId, null);
});

for (const kind of ['rock', 'dummy', 'caveman'] as const) {
  test(kind + ' wall rebound and ownership', () => {
    const { p, enemy, other, rock, wall, tick } = arena();
    const item = kind === 'rock' ? rock : kind === 'dummy' ? other : enemy;
    wall(20);
    Object.assign(item, { alive: true, x: 20 * TILE - item.w - 1, y: floor - 2,
      onGround: false, vx: 0.24 * unit, ownerId: p.id });
    if ('hp' in item) item.stunT = 5;
    tick();
    close(item.vx / unit, kind === 'caveman' ? -0.03 : -0.06);
    assert.equal(item.ownerId, p.id);
  });
}

test('rock ceiling and floor responses retain attribution', () => {
  const { rock, p, equip, wall, press, tick } = arena();
  rock.alive = true;
  equip(rock);
  press('KeyJ');
  wall(20, 25);
  Object.assign(rock, { x: 20 * TILE, y: 26 * TILE + rock.h + 1, vx: 0, vy: -0.21 * unit });
  tick();
  close(rock.vy / unit, 0.1);
  assert.equal(rock.ownerId, p.id);
  Object.assign(rock, { y: floor - 1, vy: 0.19 * unit });
  tick();
  close(rock.vy / unit, -0.1);
  assert.equal(rock.ownerId, p.id);
});

for (const facing of [-1, 1] as const) {
  for (const kind of ['dummy', 'caveman'] as const) {
    for (const up of [false, true]) {
      test(`${kind} ${up ? 'up' : 'forward'} release facing ${facing}`, () => {
        for (const speed of [0, 0.051, 0.145]) {
          const { p, enemy, other, equip, press, tick } = arena();
          const body = kind === 'dummy' ? other : enemy;
          body.stunT = 5;
          p.facing = facing;
          equip(body);
          p.vx = facing * speed * unit;
          const keys = ['KeyJ'];
          if (up) keys.push('KeyW');
          if (speed) keys.push(facing > 0 ? 'KeyD' : 'KeyA');
          press(...keys);
          const expected = speed === 0.145 ? 0.3175 : speed === 0.051 ? 0.2235 : 0.1725;
          close(body.vx / unit, facing * (kind === 'dummy' ? 0.23 : expected));
          // Phase 2's 0.17/0.08 caveman samples are after gravity.
          close(body.vy / unit, kind === 'dummy' ? (up ? -0.24 : -0.12) : (up ? -0.18 : -0.09));
          tick();
          close(body.vy / unit, kind === 'dummy' ? (up ? -0.23 : -0.11) : (up ? -0.17 : -0.08));
          assert.equal(body.ownerId, p.id);
        }
      });
    }
  }
}

// Two co-located players isolate attribution from distance and relative speed.
for (const owner of ['p', 'other', 'none'] as const) {
  test('falling corpse protects only ' + owner, () => {
    const world = arena();
    const { p, other, enemy, tick } = world;
    other.x = p.x;
    const id = owner === 'none' ? null : world[owner].id;
    Object.assign(enemy, { ownerId: id, alive: false, hp: 0, x: p.x, y: floor - 0.8 * TILE,
      vy: 0.2 * unit, onGround: false });
    tick();
    for (const target of [p, other]) {
      const protectedTarget = target.id === id;
      assert.equal(target.hp, target.maxHp - (protectedTarget ? 0 : 1));
      assert.equal(target.stunT, protectedTarget ? 0 : 120 * FIXED_DT);
      close(target.vx, 0);
      close(target.vy, protectedTarget ? 0 : -0.1 * unit);
      assert.equal(target.impactInvincibilityFrames, protectedTarget ? 0 : 15);
    }
    assert.equal(enemy.ownerId, id);
    close(enemy.vy, 0.21 * unit);
  });
}

for (const kind of ['dummy', 'player'] as const) {
  test(kind + ' can act as a stunned or dead body', () => {
    for (const alive of [true, false]) {
      const { p, other, enemy, tick } = arena();
      const body = kind === 'player' ? p : other;
      const target = kind === 'player' ? other : p;
      // Dead players also lose 0.015 before contact. Start both at 0.235
      // to keep the same 0.22 impact speed and knockback assertions.
      Object.assign(body, { alive, x: target.x - 0.2 * TILE, vx: 0.235 * unit,
        stunT: alive ? 2 : 0, ownerId: enemy.id, onGround: true });
      tick();
      assert.equal(target.hp, target.maxHp - 1);
      assert.equal(target.ownerId, enemy.id);
      close(target.vx / unit, 0.22 * 0.8);
      close(target.vy / unit, -0.1);
      assert.equal(target.stunT, 2);
    }
  });
}

for (const kind of ['rock', 'pot', 'bomb'] as const) {
  test(kind + ' release is safe but owner can be hit on return', () => {
    const { game, p, rock, pot, press, tick, equip } = arena();
    if (kind === 'bomb') press('KeyK');
    else {
      const item = kind === 'rock' ? rock : pot;
      item.alive = true;
      equip(item);
      press('KeyJ');
    }
    const item = game.props.find(o => o.kind === kind && o.alive)!;
    assert.equal(item.ownerId, p.id);
    assert.equal(p.hp, p.maxHp);
    tick(7);
    assert.equal(p.hp, p.maxHp);
    Object.assign(item, { x: p.x + p.w + 1, y: floor - 0.1 * TILE, vx: -0.2 * unit, vy: 0 });
    tick();
    assert.equal(p.hp, p.maxHp - 1);
    assert.ok(p.stunT > 0 && p.vx < 0);
    assert.equal(item.alive, kind !== 'pot');
  });
}

test('loose bomb-attributed rock can hit its owner', () => {
  const { p, rock, tick } = arena();
  Object.assign(rock, { alive: true, ownerId: p.id, x: p.x, y: floor, onGround: true, vx: (0.2 + 0.04) * unit });
  tick();
  assert.equal(p.hp, p.maxHp - 1);
  close(p.vx, 0.16 * unit);
});

// The rock overlaps only the left edge of the corpse. The corpse overlaps
// both players on its right. The old owner must lose immunity this very step.
function transfer(reverse: boolean) {
  const { game, p, other, enemy, rock, tick } = arena();
  Object.assign(enemy, { x: 20 * TILE, alive: false, hp: 0, ownerId: p.id });
  // The .32-wide rock formerly ended .03 tiles short. Ensure .02 overlap.
  Object.assign(rock, { alive: true, x: enemy.x - rock.w - .23 * TILE, vx: (0.25 + 0.04) * unit,
    onGround: true, ownerId: other.id });
  p.x = other.x = enemy.x + 0.4 * TILE;
  if (reverse) {
    game.players.reverse();
    game.props.reverse();
    game.enemies.reverse();
  }
  tick();
  assert.equal(enemy.ownerId, other.id);
  assert.equal(other.hp, other.maxHp);
  assert.equal(other.stunT, 0);
  assert.equal(p.hp, p.maxHp - 1);
  assert.equal(p.ownerId, other.id);
  close(p.vx / unit, 0.2);
  close(p.vy / unit, -0.1);
  close(enemy.vx / unit, 0.25);
  const snapshot = [p, other, enemy, rock].map(e => [e.id, e.ownerId, e.vx, e.vy]);
  // Changing the source's attribution during uninterrupted overlap must
  // not reapply the launch or overwrite the first transfer.
  rock.ownerId = p.id;
  tick();
  assert.equal(enemy.ownerId, other.id);
  assert.equal(p.hp, p.maxHp - 1);
  return snapshot;
}
test('same-tick transfer, duplicate contacts and array-order independence', () => {
  assert.deepEqual(transfer(false), transfer(true));
});

test('simultaneous projectiles use a stable ID tie break', () => {
  function result(reverse: boolean) {
    const { game, p, other, enemy, tick } = arena();
    Object.assign(enemy, { x: 20 * TILE, stunT: 2 });
    const rocks = game.props.filter(o => o.kind === 'rock');
    for (const [i, rock] of rocks.entries()) {
      Object.assign(rock, { alive: true, ownerId: i ? other.id : p.id, x: enemy.x,
        y: floor, vx: (i ? -1 : 1) * 0.2 * unit, onGround: true });
    }
    if (reverse) game.props.reverse();
    tick();
    assert.equal(enemy.hp, enemy.maxHp - 1);
    assert.equal(enemy.ownerId, p.id);
    return [enemy.vx, enemy.vy, enemy.ownerId];
  }
  assert.deepEqual(result(false), result(true));
});

for (const mode of ['slow', 'invincible', 'unowned'] as const) {
  test(mode + ' projectile ownership semantics', () => {
    const { p, other, enemy, rock, tick } = arena();
    Object.assign(enemy, { x: 20 * TILE, ownerId: p.id, stunT: 2, onGround: false,
      y: floor - TILE, impactInvincibilityFrames: mode === 'invincible' ? 5 : 0 });
    Object.assign(rock, { alive: true, x: enemy.x, y: enemy.y,
      vx: (mode === 'slow' ? 0.15 : 0.2) * unit, ownerId: mode === 'unowned' ? null : other.id });
    tick();
    assert.equal(enemy.ownerId, mode === 'unowned' ? null : p.id);
    assert.equal(enemy.hp, enemy.maxHp - (mode === 'unowned' ? 1 : 0));
  });
}

for (const side of [-1, 1]) {
  test('recovered caveman contact ' + side + ' bypasses former owner protection', () => {
    const { enemy, p, tick } = arena();
    Object.assign(enemy, { ownerId: p.id, x: p.x - side * 0.25 * TILE, stunT: 2 * FIXED_DT });
    tick();
    assert.equal(p.hp, p.maxHp);
    tick();
    assert.equal(enemy.stunT, 0);
    assert.ok(!isImpactBody(enemy));
    assert.equal(p.hp, p.maxHp - 1);
    assert.equal(p.stunT, 0);
    assert.equal(p.impactInvincibilityFrames, 80);
    close(p.vx / unit, side * 0.2);
    close(p.vy / unit, -0.1);
    for (let i = 1; i <= 80; i++) {
      Object.assign(enemy, { x: p.x - side * 0.25 * TILE, y: floor, vx: 0, vy: 0, onGround: false });
      Object.assign(p, { y: floor, vx: 0, vy: 0, onGround: true });
      tick();
      assert.equal(p.hp, p.maxHp - (i < 80 ? 1 : 2));
    }
  });
}

test('stunned and dead stationary cavemen cannot attack', () => {
  const { p, enemy, tick } = arena();
  Object.assign(enemy, { x: p.x, stunT: 1 });
  tick(5);
  Object.assign(enemy, { alive: false, hp: 0, stunT: 0 });
  tick(5);
  assert.equal(p.hp, p.maxHp);
  assert.equal(p.impactInvincibilityFrames, 0);
});

test('ordinary contact replaces prior velocity and the kick moves the player without stun', () => {
  const { game, p, enemy, tick } = arena();
  Object.assign(enemy, { x: p.x + 0.3 * TILE, onGround: false });
  game.setKey('KeyD', true);
  tick();
  const hitX = p.x;
  close(p.vx / unit, -0.2);
  tick();
  close(p.x, hitX - 0.2 * TILE);
  assert.equal(p.stunT, 0);
  tick();
  assert.ok(p.vx > 0);
});

test('a recovered caveman can attack the dummy and invincibility blocks a second attacker', () => {
  const { game, enemy, other, tick } = arena();
  Object.assign(enemy, { x: other.x, stunT: FIXED_DT, ownerId: other.id });
  game.enemies.push({ ...enemy, id: 100 });
  tick();
  assert.equal(other.hp, other.maxHp - 1);
  assert.equal(other.impactInvincibilityFrames, 80);
  assert.equal(other.ownerId, enemy.id);
  assert.equal(other.stunT, 0);
});

test('a launch cannot retroactively hit a target crossed before the launch', () => {
  const { p, other, enemy, rock, tick } = arena();
  Object.assign(enemy, { alive: false, hp: 0, ownerId: p.id, vx: 0.3 * unit,
    x: p.x + p.w - 1, y: floor, onGround: true });
  Object.assign(rock, { alive: true, ownerId: other.id, x: p.x + p.w + TILE, vx: -0.24 * unit });
  tick();
  assert.equal(enemy.ownerId, other.id);
  assert.equal(p.hp, p.maxHp);
  assert.ok(enemy.vx < 0);
});

test('projectile stun wins over ordinary caveman contact', () => {
  const { p, rock, enemy, tick } = arena();
  Object.assign(enemy, { x: p.x + p.w - 2 });
  Object.assign(rock, { alive: true, x: enemy.x + enemy.w, vx: -0.18 * unit, ownerId: p.id });
  tick();
  assert.equal(enemy.hp, enemy.maxHp - 1);
  assert.equal(enemy.stunT, 2);
  assert.equal(p.hp, p.maxHp);
});

test('debugger reports owner rejection and persistent source', () => {
  const { game, p, enemy, press, tick } = arena();
  Object.assign(enemy, { ownerId: p.id, alive: false, hp: 0, x: p.x, y: floor - 0.8 * TILE,
    vy: 0.2 * unit, onGround: false });
  press('KeyV', 'KeyS');
  press('KeyS', 'KeyK');
  const lines: string[] = [];
  const ctx = { save() {}, restore() {}, translate() {}, scale() {}, fillRect() {},
    fillText(s: string) { lines.push(s); } } as unknown as CanvasRenderingContext2D;
  game.impactDebug.draw(ctx, 1280, 720, FIXED_DT, [...game.players, ...game.enemies, ...game.props]);
  assert.match(lines.join('\n'), /Owner.*Source.*Guard.*Ground.*Rest/);
  assert.ok(lines.some(s => s.includes('rejected (owner)')));
  // The five-event history can evict the rejection during the slide.
  // Check the persistent source separately once placement finishes.
  tick(12);
  lines.length = 0;
  game.impactDebug.draw(ctx, 1280, 720, FIXED_DT, [...game.players, ...game.enemies, ...game.props]);
  assert.ok(lines.some(s => s.startsWith('bomb#') && /-\s+1\s+-\s+yes\s+yes/.test(s)));
});
