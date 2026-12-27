// The supplied Phase 3 tables use positive up. Exercise the real input and
// collision paths at fixed steps, independently of the engine's conversions.
import assert from 'node:assert/strict';
import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE, type Movable } from '../src/game/types';

const unit = TILE * 60;
const floor = CONFIG.groundTopRow * TILE;
const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
function test(name: string, run: () => void) {
  try { run(); console.log('PASS', name); }
  catch (error) { console.log('FAIL', name, String(error)); process.exitCode = 1; }
}

function arena() {
  const game = new Engine();
  const [p, dummy] = game.players;
  const enemy = game.enemies[0];
  const rock = game.props.find(o => o.kind === 'rock')!;
  for (const prop of game.props) prop.alive = false;
  game.level.solid.fill(0, game.level.w, CONFIG.groundTopRow * game.level.w);
  Object.assign(p, { x: 10 * TILE, y: floor, onGround: true });
  dummy.x = 44 * TILE;
  Object.assign(enemy, { x: 56 * TILE, stunT: 5 });
  const tick = () => game.update(FIXED_DT);
  function press(...keys: string[]) {
    for (const key of keys) game.setKey(key, true);
    tick();
    for (const key of keys) game.setKey(key, false);
  }
  return { game, p, dummy, enemy, rock, tick, press };
}

type Kind = 'rock' | 'dummy' | 'caveman' | 'bomb';
function shot(kind: Kind, vx = 0, vy = 0, aim = 'forward', jump = false, debug = false) {
  const world = arena();
  const { game, p, dummy, enemy, rock, press } = world;
  if (kind === 'bomb') {
    // Phase 3 measures held J throws. A newly created K bomb has its own trajectory.
    press('KeyK');
    p.held = game.props.find(o => o.kind === 'bomb')!;
  } else {
    p.held = kind === 'rock' ? rock : kind === 'dummy' ? dummy : enemy;
    p.held.alive = true;
    if ('hp' in p.held) p.held.stunT = 5;
  }
  Object.assign(p, { vx: vx * unit, vy: -vy * unit, onGround: !vy, y: floor - (vy ? 8 * TILE : 0) });
  const keys = ['KeyJ'];
  if (aim !== 'forward') keys.push(aim === 'up' ? 'KeyW' : 'KeyS');
  if (jump) keys.push('Space');
  if (debug) keys.push('KeyV');
  press(...keys);
  const item: Movable = kind === 'bomb' ? game.props.find(o => o.kind === 'bomb')!
    : kind === 'rock' ? rock : kind === 'dummy' ? dummy : enemy;
  assert.equal(p.held, null);
  assert.equal(item.ownerId, p.id);
  return { ...world, item };
}

// Each row gives thrower velocity, then observed first movement velocities.
for (const [aim, vx, vy, rx, ry, cx, cy] of [
  ['forward', 0, 0, .23, .11, .1725, .08],
  ['forward', .0725, 0, .3025, .11, .245, .08],
  ['forward', .145, 0, .375, .11, .3175, .08],
  ['forward', 0, .13, .23, .24, .1725, .21],
  ['forward', 0, -.16, .23, -.05, .1725, -.08],
  ['forward', .145, .13, .375, .24, .3175, .21],
  ['up', 0, 0, .23, .23, .1725, .17],
  ['up', .145, 0, .375, .23, .3175, .17],
  ['up', 0, .11, .23, .34, .1725, .28],
  ['up', 0, -.17, .23, .06, .1725, 0],
  ['down', 0, .11, .23, -.02, .1725, .01],
  ['down', 0, -.17, .23, -.30, .1725, -.27],
  ['down', -.145, -.17, .085, -.30, .0275, -.27],
] as const) {
  for (const kind of ['rock', 'caveman', 'dummy', 'bomb'] as const) {
    test(`${kind} ${aim} from (${vx}, ${vy})`, () => {
      const { item, tick } = shot(kind, vx, vy, aim);
      const x = kind === 'dummy' ? .23 : kind === 'caveman' ? cx : rx;
      const y = kind === 'dummy' ? (aim === 'forward' ? .11 : aim === 'up' ? .23 : -.13)
        : kind === 'caveman' ? cy : ry;
      close(item.vx / unit, x);
      close(-item.vy / unit, y + .01);
      const start = { x: item.x, y: item.y };
      tick();
      close(item.vx / unit, x);
      close(-item.vy / unit, y);
      close((item.x - start.x) / TILE, x);
      close((start.y - item.y) / TILE, y);
    });
  }
}

for (const kind of ['dummy', 'rock', 'caveman'] as const) {
  test(kind + ' running jump through pickup, carry and throw input', () => {
    const { game, p, dummy, rock, enemy, press, tick } = arena();
    const item = kind === 'rock' ? rock : kind === 'dummy' ? dummy : enemy;
    Object.assign(item, { alive: true, onGround: true, x: p.x, y: p.y });
    press('KeyS', 'KeyJ');
    if (kind === 'rock') for (let frame = 2; frame <= 6; frame++) tick();
    assert.equal(p.held, item);
    game.setKey('KeyD', true);
    tick();
    game.setKey('Space', true);
    tick();
    tick();
    close(p.vx / unit, .145);
    close(-p.vy / unit, .1703);
    press('KeyJ');
    assert.equal(p.held, null);
    tick();
    close(item.vx / unit, kind === 'dummy' ? .23 : kind === 'rock' ? .375 : .3175);
    close(-item.vy / unit, kind === 'dummy' ? .11 : kind === 'rock' ? .2803 : .2503);
  });
}

test('stunned player moves one frame after release even with an earlier ID', () => {
  const { p, dummy, press, tick } = arena();
  Object.assign(p, { stunT: 5, x: dummy.x });
  Object.assign(dummy, { human: true, held: p, vx: .145 * unit, vy: -.11 * unit, onGround: false, y: floor - 4 * TILE });
  press('KeyJ');
  assert.equal(dummy.held, null);
  const { x, y } = p;
  close(-p.vy / unit, .12);
  tick();
  close((p.x - x) / TILE, .23);
  close((y - p.y) / TILE, .11);
});

test('V captures actual release and first gravity separately, positive up', () => {
  for (const kind of ['dummy', 'caveman'] as const) {
    const { game, tick } = shot(kind, .145, .11, 'up', false, true);
    const read = () => {
      const rows: string[] = [];
      const ctx = { save() {}, restore() {}, translate() {}, scale() {}, fillRect() {},
        fillText(line: string) { rows.push(line); } } as unknown as CanvasRenderingContext2D;
      game.impactDebug.draw(ctx, 1280, 720, FIXED_DT, [...game.players, ...game.enemies]);
      return rows.join('\n');
    };
    assert.match(read(), /after first gravity pending/);
    tick();
    tick();
    const lines = read();
    assert.match(lines, /Weight.*Friction.*Elasticity/);
    assert.match(lines, /base \(0.2300, 0.2400\)/);
    if (kind === 'dummy') {
      assert.ok(lines.includes('inherited (0.0000, 0.0000)'));
      assert.ok(lines.includes('Release (0.2300, 0.2400)  after first gravity (0.2300, 0.2300)'));
    } else {
      assert.ok(lines.includes('weighted (0.1725, 0.1800)  inherited (0.1450, 0.1100)'));
      assert.ok(lines.includes('Release (0.3175, 0.2900)  after first gravity (0.3175, 0.2800)'));
    }
  }
});
test('soft landing ends direct bomb hits even when there is no bounce', () => {
  const { dummy, item, tick } = shot('bomb');
  Object.assign(item, { x: dummy.x, y: floor - 1, vx: .02 * unit, vy: .04 * unit });
  tick();
  assert.ok(item.onGround && item.vx > 0);
  tick();
  assert.equal(dummy.hp, dummy.maxHp);
  assert.equal(dummy.stunT, 0);
});

// Updated expectation: previously tested legacy crate itemMotion (rebound 0.10, friction 0.005 -> 0.3125).
// Per verified crate spec (w 0.75, f 0.04, e 1.0, shared projectileMotion), weighted rebound is 0.20 * 0.5 * 0.75 * 1 = 0.075
// and one grounded friction step reduces vx from 0.3175 by 0.04 to 0.2775.
test('crate uses shared projectileMotion with w=0.75, f=0.04, e=1.0', () => {
  const { game, p, tick, press } = arena();
  const crate = game.props.find(prop => prop.kind === 'crate')!;
  crate.alive = true;
  Object.assign(p, { held: crate, vx: .145 * unit, vy: -.11 * unit, y: floor - 4 * TILE, onGround: false });
  press('KeyJ', 'KeyD');
  close(crate.vx / unit, .3175);
  close(-crate.vy / unit, .20);
  Object.assign(crate, { x: 22 * TILE, y: floor - 2, vy: .19 * unit });
  tick();
  close(-crate.vy / unit, .075);
  Object.assign(crate, { y: floor, vy: 0, onGround: true });
  tick();
  close(crate.vx / unit, .2775);
});

test('same-frame jump does not boost release', () => {
  const { p, item, tick } = shot('rock', .145, 0, 'forward', true);
  assert.ok(p.vy < 0);
  close(item.vx / unit, .375);
  close(-item.vy / unit, .12);
  tick();
  close(-item.vy / unit, .11);
});

for (const kind of ['rock', 'dummy', 'caveman', 'bomb'] as const) {
  const vertical = kind === 'caveman' ? .1875 : .5;
  const wall = kind === 'caveman' ? .125 : .25;
  const friction = kind === 'rock' ? .04 : .015;
  test(kind + ' floor, following-step friction, free flight and ownership', () => {
    const { item, tick, p } = shot(kind);
    Object.assign(item, { x: 20 * TILE, y: floor - 1, vy: .19 * unit, vx: .12 * unit });
    tick();
    close(item.vy / unit, -.20 * vertical);
    close(item.vx / unit, .12);
    assert.equal(item.ownerId, p.id);
    tick();
    close(item.vx / unit, .12 - friction);
    tick();
    close(item.vx / unit, .12 - friction);
    assert.equal(item.ownerId, p.id);
  });
  test(kind + ' ground slide, zero clamp and owner expiry', () => {
    const { item, tick, p } = shot(kind);
    Object.assign(item, { x: 20 * TILE, y: floor, onGround: true, vy: 0, vx: -1.5 * friction * unit });
    tick();
    close(item.vx / unit, -.5 * friction);
    assert.equal(item.ownerId, p.id);
    tick();
    assert.equal(item.vx, 0);
    assert.equal(item.ownerId, null);
  });
  test(kind + ' wall and ceiling response', () => {
    const { item, tick, game, p } = shot(kind);
    game.level.solid[22 + 26 * game.level.w] = 1;
    Object.assign(item, { x: 22 * TILE - item.w - 1, y: 27 * TILE, vx: .20 * unit, vy: -.01 * unit });
    tick();
    close(item.vx / unit, -.2 * wall);
    assert.equal(item.ownerId, p.id);
    Object.assign(item, { x: 22 * TILE, y: 27 * TILE + item.h + 1, vx: 0, vy: -.21 * unit });
    tick();
    close(item.vy / unit, .20 * vertical);
    assert.equal(item.ownerId, p.id);
  });
}
test('vertical cutoff uses post-gravity velocity on every landing', () => {
  for (const speed of [.100, .110]) {
    const { item, tick } = shot('rock');
    for (let i = 0; i < 2; i++) {
      Object.assign(item, { x: 20 * TILE, y: floor - 1, onGround: false, vx: .12 * unit, vy: (speed - .01) * unit });
      tick();
      close(item.vy / unit, speed === .100 ? 0 : -.055);
    }
  }
});
test('independent tuning excludes weight from wall, slide and player knockback', () => {
  const spec = CONFIG.objectPhysics.rock;
  const saved = { ...spec };
  try {
    Object.assign(spec, { weight: .5, elasticity: .8, friction: .02 });
    const { game, item, tick, dummy } = shot('rock', .145, .11);
    close(item.vx / unit, .115 + .145);
    close(-item.vy / unit, .06 + .11);
    game.level.solid[22 + (CONFIG.groundTopRow - 1) * game.level.w] = 1;
    Object.assign(item, { x: 22 * TILE - item.w - 1, y: floor - 1, vx: .2 * unit, vy: .19 * unit });
    tick();
    close(item.vx / unit, -.04);
    close(item.vy / unit, -.04);
    tick();
    close(item.vx / unit, -.02);
    Object.assign(item, { x: dummy.x, y: floor - 2, vx: .2 * unit, vy: -.01 * unit });
    tick();
    close(dummy.vx / unit, .16);
    close(dummy.vy / unit, -.10);
    assert.equal(dummy.hp, dummy.maxHp - 1);
    assert.equal(dummy.stunT, 120 * FIXED_DT);
  } finally { Object.assign(spec, saved); }
});

for (const kind of ['rock', 'dummy', 'caveman'] as const) {
  for (const side of [-1, 1]) {
    test(kind + ' whip impulse away from attacker ' + side, () => {
      const { p, rock, dummy, enemy, press, tick } = arena();
      const item = kind === 'rock' ? rock : kind === 'dummy' ? dummy : enemy;
      Object.assign(item, { alive: true, onGround: true, x: p.x + side * .8 * TILE, y: floor });
      if ('hp' in item) item.stunT = 0;
      enemy.facing = 1;
      press('KeyJ');
      for (let i = 0; i < 16 && item.ownerId !== p.id; i++) tick();
      assert.equal(item.ownerId, p.id);
      const speed = kind === 'caveman' ? .075 : .1;
      close(item.vx / unit, side * speed);
      close(item.vy / unit, -speed);
      if (kind === 'dummy') {
        assert.equal(dummy.hp, dummy.maxHp);
        close(dummy.stunT * 60, 25);
        // Measured S2 rule: stun_timer stays frozen at 25 while airborne and
        // only counts down one frame per grounded physics frame after landing.
        let guard = 0;
        while (!dummy.onGround && guard++ < 120) tick();
        close(dummy.stunT * 60, 25);
        let grounded = 0;
        while (dummy.stunT > 0 && grounded < 40) {
          if (dummy.onGround) grounded++;
          tick();
        }
        close(grounded, 25);
        assert.equal(dummy.stunT, 0);
      } else if (kind === 'caveman') {
        assert.equal(enemy.hp, enemy.maxHp - 1);
        close(enemy.stunT, 6);
      }
    });
  }
}
for (const kind of ['rock', 'caveman', 'player', 'dummy'] as const) {
  for (const dx of [-1, 1, 1.5]) {
    test(kind + ' blast at ' + dx, () => {
      const { game, p, rock, dummy, enemy, press, tick } = arena();
      press('KeyS', 'KeyK');
      const bomb = game.props.find(o => o.kind === 'bomb')!;
      Object.assign(bomb, { y: floor, vx: 0, vy: 0, onGround: true });
      p.x = 3 * TILE;
      const item = kind === 'rock' ? rock : kind === 'dummy' ? dummy : kind === 'player' ? p : enemy;
      Object.assign(item, { x: bomb.x + bomb.w / 2 + dx * TILE - item.w / 2, y: floor, onGround: true, alive: true });
      bomb.fuseT = FIXED_DT;
      tick();
      close(item.vx / unit, Math.sign(dx) * (3 - Math.abs(dx)) / 9);
      // GROUND_TESTS.md:1-7 replace the rounded .249/.206 and off-sample
      // .10 fallback. Vertical force is independent of horizontal range.
      close(-item.vy / unit, kind === 'rock' ? 2.24 / 9 : 1.85 / 9);
      assert.equal(item.ownerId, p.id);
      if ('hp' in item) assert.equal(item.hp, 0);
    });
  }
}
