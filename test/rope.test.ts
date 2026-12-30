import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { TILE, type PlayerState } from '../src/game/types';

const unit = TILE / FIXED_DT;
const floor = CONFIG.groundTopRow;
function test(name: string, run: () => void) {
  try { run(); console.log('PASS', name); }
  catch (error) { console.log('FAIL', name, error); process.exitCode = 1; }
}
function near(actual: number, expected: number, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);
}
function place(p: PlayerState, cx: number, feet: number) {
  Object.assign(p, { x: cx * TILE - p.w / 2, y: feet * TILE, vx: 0, vy: 0, onGround: feet === floor });
}
function arena(cx = 20.5) {
  const game = new Engine();
  const [p, dummy] = game.players;
  const caveman = game.enemies[0];
  const { w, solid } = game.level;
  game.props.length = game.enemies.length = 0;
  for (let i = 1; i < floor; i++) solid.fill(0, i * w + 1, (i + 1) * w - 1);
  place(p, cx, floor);
  place(dummy, 45, floor);
  function tick(n = 1) {
    for (let i = 0; i < n; i++) game.update(FIXED_DT);
  }
  function press(key: string) {
    game.setKey(key, true);
    tick();
    game.setKey(key, false);
  }
  return { game, p, dummy, caveman, tick, press, solid, w };
}
function deployed() {
  const a = arena();
  a.press('KeyL');
  a.tick(55);
  assert.equal(a.game.ropes[0].segments, 7);
  return a;
}

test('standing launch follows the unsnapped gravity arc, then 1/4-frame deployment cadence', () => {
  const { game, press, tick } = arena(22.23);
  press('KeyL');
  const shot = game.ropeProjectiles[0];
  const y = shot.y;
  near(shot.w / TILE, .2);
  near(shot.h / TILE, .62);
  for (let n = 0; n <= 33; n++) {
    assert.equal(game.ropes.length, 0);
    near((shot.x + shot.w / 2) / TILE, 22.23);
    near(-shot.vy / unit, .34 - .01 * n);
    near((y - shot.y) / TILE, .34 * n - .005 * n * (n + 1));
    tick();
  }
  near((y - shot.y) / TILE, 5.61);
  assert.equal(game.ropeProjectiles.length, 0);
  const rope = game.ropes[0];
  near(rope.x / TILE, 22.5);
  for (let i = 0; i < 40; i++) {
    const segments = Math.min(7, 1 + Math.ceil(i / 4));
    assert.equal(rope.segments, segments);
    near((rope.bottom - rope.top) / TILE, segments);
    tick();
  }
});

for (const [name, vx, vy, jump] of [
  ['running', .145, 0, false], ['jumping', .145, 0, true],
  ['rising', -.145, .13, false], ['falling', .145, -.16, false],
] as const) {
  test(name + ' uses resolved position and no momentum', () => {
    const { game, p, press, tick } = arena(23.96);
    if (vy) place(p, 23.96, 26);
    p.vx = vx * unit;
    p.vy = -vy * unit;
    game.setKey(vx < 0 ? 'KeyA' : 'KeyD', true);
    if (jump) game.setKey('Space', true);
    press('KeyL');
    const shot = game.ropeProjectiles[0];
    const cx = p.x + p.w / 2;
    near(shot.x + shot.w / 2, cx);
    near(shot.vx, 0);
    near(-shot.vy / unit, .34);
    tick(34);
    near(game.ropes[0].x / TILE, Math.floor(cx / TILE) + .5);
  });
}

test('ceiling stops ascent and a lower obstruction stops deployment', () => {
  const { game, solid, w, tick, press } = arena();
  solid[20 + (floor - 4) * w] = 1;
  press('KeyL');
  tick(8);
  near(game.ropes[0].top / TILE, floor - 3);
  tick(30);
  assert.equal(game.ropes[0].segments, 3);
  near(game.ropes[0].bottom / TILE, floor);
  const b = arena();
  b.press('KeyL');
  b.tick(34);
  b.solid[20 + (floor - 5) * b.w] = 1;
  b.tick(30);
  assert.equal(b.game.ropes[0].segments, 2);
});

for (const facing of [-1, 1] as const) {
  test('crouched placement on flat ground and over a drop ' + facing, () => {
    for (const cliff of [false, true]) {
      const { game, p, tick, press, solid, w } = arena();
      const row = cliff ? floor - 8 : floor;
      if (cliff) {
        solid[20 + row * w] = 1;
        place(p, 20.5, row);
        p.onGround = true;
      }
      p.facing = facing;
      game.setKey('KeyS', true);
      tick();
      press('KeyL');
      assert.equal(game.ropeProjectiles.length, 0);
      const rope = game.ropes[0];
      near(rope.x / TILE, 20.5 + facing);
      near(rope.top / TILE, row - 1);
      assert.equal(rope.segments, 1);
      tick(30);
      assert.equal(rope.segments, cliff ? 7 : 1);
    }
  });
}

test('walking through is passive, W centers without changing height and A/D only turn', () => {
  const { p, game, tick } = deployed();
  place(p, 19.5, floor);
  game.setKey('KeyD', true);
  tick(16);
  assert.equal(p.onRope, null);
  assert.ok(p.x > game.ropes[0].x);
  place(p, 20.94, floor);
  game.setKey('KeyW', true);
  tick();
  assert.equal(p.onRope, game.ropes[0].id);
  near(p.x + p.w / 2, game.ropes[0].x);
  near(p.y, floor * TILE);
  game.setKey('KeyW', false);
  game.setKey('KeyD', false);
  for (const key of ['KeyA', 'KeyD']) {
    game.setKey(key, true);
    tick(10);
    assert.equal(p.facing, key === 'KeyA' ? -1 : 1);
    near(p.x + p.w / 2, game.ropes[0].x);
    near(p.y, floor * TILE);
    assert.equal(p.onRope, game.ropes[0].id);
    game.setKey(key, false);
  }
});

for (const feet of [floor, floor - 2]) {
  test('W alone grabs within inclusive half-tile range at feet ' + feet, () => {
    for (const side of [-1, 1]) {
      const { game, p, tick } = deployed();
      const rope = game.ropes[0];
      place(p, 20.5 + side * .5, feet);
      game.setKey('KeyS', true);
      tick();
      assert.equal(p.onRope, null);
      game.setKey('KeyS', false);
      place(p, 20.5 + side * .501, feet);
      game.setKey('KeyW', true);
      tick();
      assert.equal(p.onRope, null);
      place(p, 20.5 + side * .5, feet);
      tick();
      assert.equal(p.onRope, rope.id);
      near(p.x + p.w / 2, rope.x);
      near(p.y, feet * TILE);
    }
  });
}

test('a falling player can catch at half a tile above the top segment center', () => {
  const { game, p, tick } = deployed();
  const rope = game.ropes[0];
  place(p, 20.5, rope.top / TILE + .55 - .02);
  p.vy = .01 * unit;
  game.setKey('KeyW', true);
  tick();
  assert.equal(p.onRope, null);
  near((p.y - rope.top) / TILE - .55, 0);
  tick();
  assert.equal(p.onRope, rope.id);
  near(p.vy, 0);
});

test('floor jumps block W for frames 1–6 and allow rising or late falling grabs', () => {
  for (const grab of [7, 9, 22]) {
    const { game, p, tick } = deployed();
    game.setKey('Space', true);
    for (let frame = 1; frame < grab; frame++) {
      if (frame === 1 && grab === 7) game.setKey('KeyW', true);
      tick();
      assert.equal(p.onRope, null);
      assert.ok(!p.ropeJumping);
    }
    assert.equal(p.vy < 0, grab < 22);
    game.setKey('KeyW', true);
    tick();
    assert.equal(p.onRope, game.ropes[0].id);
  }
});

for (const dir of [-1, 1]) {
  test('floor jump catches on frame 7 on either side ' + dir, () => {
    const { game, p, tick } = deployed();
    const rope = game.ropes[0];
    // Walk across the centre so every blocked frame stays inside the .45 range.
    place(p, rope.x / TILE - dir * .1, floor);
    game.setKey('KeyW', true);
    game.setKey('Space', true);
    game.setKey(dir < 0 ? 'KeyA' : 'KeyD', true);
    game.setKey('ShiftLeft', true);
    for (let frame = 1; frame <= 6; frame++) {
      tick();
      assert.ok(p.vy < 0 && p.onRope == null);
      assert.ok(Math.abs(p.x + p.w / 2 - rope.x) <= .45 * TILE);
    }
    tick();
    assert.equal(p.onRope, rope.id);
    near(p.x + p.w / 2, rope.x);
  });
}

test('a rope jump can catch later in descent without landing or releasing Space', () => {
  const { game, p, tick, press } = deployed();
  place(p, 20.5, floor - 2);
  press('KeyW');
  game.setKey('Space', true);
  tick(24);
  assert.ok(!p.onGround && p.vy > 0 && p.onRope == null);
  game.setKey('KeyW', true);
  tick();
  assert.equal(p.onRope, game.ropes[0].id);
  near(p.vy, 0);
});

// The old lateral checks assumed instant full speed and a catch on the
// neutral catch frame. With the existing .032 acceleration and .45 reach,
// a descending player can spend a frame between the two grab windows.
// Space held, neutral catch, walk catch, run catch, run destination.
for (const [hold, catchFrame, walkFrame, runFrame, runIndex] of [
  [1, 10, 11, 10, 1], [3, 12, 12, 12, 1], [6, 14, 14, 15, 2],
  [12, 18, 18, 18, 2], [60, 21, 21, 22, 3],
]) {
  test('rope jump with Space held ' + hold + ' frames blocks every rope through ascent', () => {
    for (const mode of ['still', 'walk', 'run']) for (const dir of [-1, 1]) {
      const { game, p, tick } = deployed();
      const first = game.ropes[0];
      for (let i = 1; i <= 3; i++) {
        game.ropes.push({ ...first, id: first.id + i, x: first.x + dir * i * TILE });
      }
      place(p, 20.5, floor - 2);
      game.setKey('KeyW', true);
      tick();
      assert.equal(p.onRope, first.id);
      game.setKey(dir < 0 ? 'KeyA' : 'KeyD', mode !== 'still');
      game.setKey('ShiftLeft', mode === 'walk');
      const attach = mode === 'still' ? catchFrame : mode === 'walk' ? walkFrame : runFrame;
      const speed = mode === 'still' ? 0 : mode === 'walk' ? .0725 : .145;
      let dx = 0;
      for (let frame = 1; frame < attach; frame++) {
        game.setKey('Space', frame <= hold);
        tick();
        assert.equal(p.onRope, null, mode + ' frame ' + frame);
        assert.equal(p.vy > 0, frame >= catchFrame - 1);
        assert.ok(!p.onGround);
        dx += dir * Math.min(speed, .032 * (frame - 1));
        near((p.x + p.w / 2 - first.x) / TILE, dx);
      }
      tick();
      const target = game.ropes[mode === 'still' ? 0 : mode === 'walk' ? 1 : runIndex];
      assert.equal(p.onRope, target.id);
      near(p.x + p.w / 2, target.x);
      near(p.vx, 0);
      near(p.vy, 0);
    }
  });
}

test('W can grab on the first tick after a rope drop or walking off an edge', () => {
  for (const drop of [true, false]) {
    const { game, p, tick, solid, w } = deployed();
    place(p, 20.5, floor - 3);
    if (drop) {
      game.setKey('KeyW', true);
      tick();
      game.setKey('KeyW', false);
      game.setKey('KeyS', true);
      game.setKey('Space', true);
      tick();
      game.setKey('KeyS', false);
      game.setKey('Space', false);
    } else {
      solid[(floor - 3) * w + 19] = 1;
      place(p, 20.25, floor - 3);
      p.onGround = true;
      game.setKey('KeyD', true);
      tick();
    }
    assert.ok(!p.onGround && p.vy > 0 && p.onRope == null);
    game.setKey('KeyW', true);
    tick();
    assert.equal(p.onRope, game.ropes[0].id);
  }
});

test('ledge hang takes priority over W/S and S+L spends one rope on the hanging tile', () => {
  const { game, p, dummy, solid, w, tick, press } = arena();
  const row = floor - 9;
  solid[row * w + 21] = 1;
  place(p, 21 - p.w / (2 * TILE), row + .7);
  tick();
  assert.ok(p.hanging);
  const y = p.y;
  game.setKey('KeyS', true);
  press('KeyL');
  assert.equal(game.ropeProjectiles.length, 0);
  assert.equal(p.ropeCount, 3);
  assert.equal(dummy.ropeCount, 4);
  const rope = game.ropes[0];
  near(rope.x / TILE, 20.5);
  near(rope.top / TILE, row);
  assert.equal(rope.segments, 1);
  for (const key of ['KeyS', 'KeyW']) {
    game.setKey(key, true);
    tick(25);
    game.setKey(key, false);
    assert.ok(p.hanging && p.onRope == null);
    near(p.y, y);
  }
  assert.equal(rope.segments, 7);
  near(rope.bottom / TILE, row + 7);
  assert.equal(p.ropeCount, 3);
});

test('an empty rope inventory cannot deploy another rope', () => {
  const { game, p, press } = arena();
  for (let i = 0; i < 5; i++) press('KeyL');
  assert.equal(p.ropeCount, 0);
  assert.equal(game.ropeProjectiles.length, 4);
});

test('climb acceleration is signed and covers 1.6695 tiles in 24 movement frames', () => {
  const { game, p, press, tick } = deployed();
  place(p, 20.5, floor - 3);
  press('KeyW');
  const start = p.y;
  for (const dir of [-1, 1]) {
    const key = dir < 0 ? 'KeyW' : 'KeyS';
    const y = p.y;
    game.setKey(key, true);
    for (let i = 0; i < 24; i++) {
      tick();
      near(p.vy / unit, dir * ([.032, .049, .066][i] ?? .0725));
    }
    near((p.y - y) / TILE, dir * 1.6695);
    game.setKey(key, false);
    tick(8);
    near(p.vy, 0);
  }
  near(p.y, start);
  game.setKey('KeyW', true);
  tick(110);
  // Stop with feet at the base of the anchor instead of aligning the head to its top.
  near(p.y, game.ropes[0].top + TILE);
  near(p.vy, 0);
  game.setKey('KeyW', false);
  game.setKey('KeyS', true);
  tick(110);
  near(p.y, game.ropes[0].bottom);
  near(p.vy, 0);
});

test('a short jump at the anchor cannot latch above it while W stays held', () => {
  const { game, p, tick } = deployed();
  const limit = game.ropes[0].top + TILE;
  game.setKey('KeyW', true);
  tick(120);
  near(p.y, limit);
  game.setKey('Space', true);
  tick(3);
  game.setKey('Space', false);
  assert.ok(p.y < limit && p.onRope == null);
  for (let i = 0; i < 45; i++) {
    tick();
    if (p.onRope != null) assert.ok(p.y >= limit);
  }
  assert.equal(p.onRope, game.ropes[0].id);
  near(p.y, limit);
  near(p.vy, 0);
});

for (const motion of ['idle', 'up', 'down']) {
  test('S + Space releases from ' + motion + ' into gravity and W can catch again', () => {
    const { game, p, press, tick } = deployed();
    place(p, 20.5, floor - 3);
    press('KeyW');
    if (motion !== 'idle') {
      const key = motion === 'up' ? 'KeyW' : 'KeyS';
      game.setKey(key, true);
      tick(5);
      game.setKey(key, false);
    }
    assert.equal(p.onRope, game.ropes[0].id);
    const y = p.y;
    game.drainSounds();
    game.setKey('KeyS', true);
    game.setKey('Space', true);
    for (let n = 1; n <= 10; n++) {
      tick();
      assert.equal(p.onRope, null);
      assert.ok(!p.jumping && !p.ropeJumping);
      near(p.vy / unit, .01 * n);
      near((p.y - y) / TILE, .005 * n * (n + 1));
    }
    assert.ok(!game.drainSounds().includes('jump'));
    game.setKey('Space', false);
    game.setKey('KeyS', false);
    press('KeyW');
    assert.equal(p.onRope, game.ropes[0].id);
    near(p.vy, 0);
    near(p.fallDistance, 0);
  });
}

test('S + Space at the foot of a rope does not trigger a landing jump', () => {
  const { game, p, press } = deployed();
  press('KeyW');
  game.setKey('KeyS', true);
  press('Space');
  assert.equal(p.onRope, null);
  assert.ok(p.onGround && !p.jumping);
  near(p.y, floor * TILE);
  near(p.vy, 0);
  press('Space');
  assert.ok(p.jumping && p.vy < 0);
});

test('normal jumping can grab, rope jumping preserves launch and Space release cut before W re-grab', () => {
  const { game, p, tick } = deployed();
  game.setKey('Space', true);
  tick(3);
  assert.ok(p.vy < 0);
  game.setKey('Space', false);
  game.setKey('KeyW', true);
  // The former frame-4 grab is inside the measured six-frame floor lock.
  for (let frame = 4; frame <= 6; frame++) {
    tick();
    assert.equal(p.onRope, null);
  }
  tick();
  assert.equal(p.onRope, game.ropes[0].id);
  const y = p.y;
  game.setKey('Space', true);
  tick();
  assert.equal(p.onRope, null);
  // Previously used the floor launch (.1803). Preserve the separate .18 rope jump.
  near(p.vy / unit, -.18);
  near(p.y, y);
  game.setKey('Space', false);
  tick();
  assert.equal(p.onRope, null);
  near(p.vy / unit, -.17 * CONFIG.player.jumpCutPerFrame);
  tick(12);
  assert.equal(p.onRope, game.ropes[0].id);
  assert.ok(p.y < y);
});

test('catching a fall resets descent without granting health or invincibility', () => {
  const { game, p, tick, press } = deployed();
  place(p, 20.5, 10);
  for (let i = 0; i < 80 && p.y < 26 * TILE; i++) tick();
  assert.ok(p.fallDistance > 15 * TILE);
  const y = p.y, hp = p.hp;
  press('KeyW');
  assert.equal(p.onRope, game.ropes[0].id);
  near(p.y, y);
  near(p.fallDistance, 0);
  assert.equal(p.hp, hp);
  assert.equal(p.impactInvincibilityFrames, 0);
  press('Space');
  tick(14);
  assert.ok(p.fallDistance > 0 && p.fallDistance < 1 * TILE);
});

for (const facing of [-1, 1] as const) {
  test('attached whip freezes for 19 frames then climbs ' + facing, () => {
    const { game, p, dummy, press, tick } = deployed();
    place(p, 20.5, floor - 2);
    press('KeyW');
    place(dummy, 20.5 + facing * .9, floor - 2);
    game.setKey(facing < 0 ? 'KeyA' : 'KeyD', true);
    game.setKey('KeyW', true);
    const { x, y } = p;
    press('KeyJ');
    for (let i = 0; i < 19; i++) {
      assert.ok(p.whipT > 0);
      assert.equal(p.onRope, game.ropes[0].id);
      assert.equal(p.facing, facing);
      near(p.x, x);
      near(p.y, y);
      tick();
    }
    assert.ok(dummy.stunT > 0);
    assert.equal(p.whipT, 0);
    assert.ok(p.y < y);
  });

  test('rope hits once with physical grounded knockback ' + facing, () => {
    const { game, p, dummy, tick, press } = arena();
    p.facing = facing;
    place(dummy, 20.5 - facing * .1, floor);
    const x = dummy.x, hp = dummy.hp;
    press('KeyL');
    assert.equal(dummy.hp, hp - 1);
    assert.equal(dummy.ownerId, p.id);
    near(dummy.stunT / FIXED_DT, 120);
    near(dummy.x, x);
    near(dummy.vx / unit, facing * .09);
    near(-dummy.vy / unit, .1);
    tick(60);
    near((dummy.x - x) / TILE, 2 * facing, .1);
    assert.equal(dummy.hp, hp - 1);
    assert.equal(p.hp, p.maxHp);
    assert.equal(game.ropes[0].segments, 7);
  });
}

for (const facing of [-1, 1] as const) {
  for (const kind of ['dummy', 'player', 'caveman'] as const) {
    test('rope launches dead ' + kind + ' without revival or repeated push ' + facing, () => {
      const { game, p, dummy, caveman, tick, press } = arena();
      const body = kind === 'caveman' ? caveman : dummy;
      if (kind === 'caveman') game.enemies.push(caveman);
      else dummy.kind = kind;
      Object.assign(body, {
        x: 20.5 * TILE - body.w / 2, y: floor * TILE, onGround: true,
        alive: false, hp: 0, stunT: 0, vx: 0, vy: 0,
      });
      p.facing = facing;
      press('KeyL');
      assert.equal(body.ownerId, p.id);
      near(body.vx / unit, facing * .09);
      near(-body.vy / unit, .1);
      const x = body.x;
      tick();
      near((body.x - x) / TILE, facing * .09);
      near(-body.vy / unit, .09);
      tick(55);
      assert.equal(body.hp, 0);
      assert.equal(body.alive, false);
      assert.equal(body.stunT, 0);
      assert.equal(game.ropes[0].segments, 7);
    });
  }
}

for (const stunned of [false, true]) {
  test('rope damages and launches ' + (stunned ? 'stunned' : 'awake') + ' caveman', () => {
    const { game, p, caveman, press, tick } = arena();
    game.enemies.push(caveman);
    Object.assign(caveman, { x: 20.5 * TILE - caveman.w / 2, y: floor * TILE,
      onGround: true, facing: 1, charging: !stunned, stunT: stunned ? 1 : 0 });
    const hp = caveman.hp;
    p.facing = -1;
    press('KeyL');
    assert.equal(caveman.hp, hp - 1);
    assert.equal(caveman.ownerId, p.id);
    assert.equal(caveman.charging, false);
    near(caveman.stunT / FIXED_DT, 120);
    near(caveman.vx / unit, -.09);
    near(-caveman.vy / unit, .1);
    assert.equal(p.hp, p.maxHp);
    tick(55);
    assert.equal(caveman.hp, hp - 1);
    assert.equal(game.ropes[0].segments, 7);
  });
}

test('mid-flight caveman contacts use the stored facing and respect invincibility', () => {
  for (const protectedTarget of [false, true]) {
    const { game, p, caveman, press, tick } = arena();
    game.enemies.push(caveman);
    Object.assign(caveman, { x: 20.5 * TILE - caveman.w / 2, y: (floor - 3) * TILE,
      onGround: false, stunT: 1, impactInvincibilityFrames: protectedTarget ? 30 : 0 });
    const hp = caveman.hp;
    press('KeyL');
    assert.equal(caveman.hp, hp);
    p.facing = -1;
    tick(10);
    assert.equal(caveman.hp, hp - Number(!protectedTarget));
    near(caveman.vx / unit, protectedTarget ? 0 : .09);
    assert.equal(caveman.ownerId, protectedTarget ? null : p.id);
  }
});

test('flight uses original facing, respects actual width and invincibility until separation', () => {
  for (const scenario of ['hit', 'near miss', 'immune']) {
    const { game, p, dummy, tick, press } = arena();
    place(dummy, 20.5 + (scenario === 'near miss' ? .38 : .35), floor - 2);
    dummy.vx = -.01 * unit;
    if (scenario === 'near miss') {
      // Express exact edge contact directly. Reconstructing the left edge
      // from .38 - .28 rounded into the shot after the player width update.
      dummy.x = (20.5 + CONFIG.rope.shotWidth / 2) * TILE;
      dummy.vx = 0;
    }
    if (scenario === 'immune') dummy.impactInvincibilityFrames = 6;
    press('KeyL');
    p.facing = -1;
    tick(10);
    assert.equal(dummy.hp, dummy.maxHp - Number(scenario === 'hit'));
    if (scenario === 'hit') assert.ok(dummy.vx > 0);
    assert.equal(game.ropeProjectiles.length, 1);
  }
});

test('two players can independently deploy, climb, turn, and knock a climber loose', () => {
  const { game, p, dummy, tick } = arena();
  dummy.human = true;
  for (const player of [p, dummy]) game.setKey('KeyL', true, player.id);
  tick(56);
  assert.equal(game.ropes.length, 2);
  for (const player of [p, dummy]) game.setKey('KeyW', true, player.id);
  game.setKey('KeyA', true, dummy.id);
  tick(15);
  assert.equal(p.onRope, game.ropes[0].id);
  assert.equal(dummy.onRope, game.ropes[1].id);
  assert.equal(p.facing, 1);
  assert.equal(dummy.facing, -1);
  game.setKey('KeyW', false, dummy.id);
  game.setKey('KeyA', false, dummy.id);
  game.setKey('Space', true, p.id);
  game.setKey('KeyW', false, p.id);
  tick();
  place(p, 45.5, floor);
  game.setKey('Space', false, p.id);
  game.setKey('KeyL', false, p.id);
  game.setKey('KeyL', true, p.id);
  tick(5);
  assert.equal(dummy.onRope, null);
  assert.ok(dummy.stunT > 0 && dummy.vx > 0);
  assert.equal(dummy.ownerId, p.id);
});

test('the crouched player can move off the edge and descend on the adjacent rope', () => {
  const { game, p, solid, w, tick, press } = arena();
  const ledge = floor - 9;
  solid[20 + ledge * w] = 1;
  place(p, 20.5, ledge);
  p.onGround = true;
  game.setKey('KeyS', true);
  tick();
  press('KeyL');
  game.setKey('KeyD', true);
  tick(27);
  assert.equal(p.onRope, null);
  assert.ok(!p.onGround && p.vy > 0);
  game.setKey('KeyS', false);
  press('KeyW');
  game.setKey('KeyS', true);
  tick(5);
  assert.equal(p.onRope, game.ropes[0].id);
  near(p.x + p.w / 2, 21.5 * TILE);
  assert.ok(p.y > ledge * TILE);
  near(p.fallDistance, 0);
  game.setKey('KeyS', false);
  const y = p.y;
  tick(10);
  near(p.y, y);
});

test('a normal whip detaches a climber without changing player whip damage', () => {
  const { game, p, dummy, press, tick } = deployed();
  press('KeyW');
  dummy.human = true;
  place(dummy, 21.35, floor);
  dummy.facing = -1;
  game.setKey('KeyJ', true, dummy.id);
  tick(9);
  assert.equal(p.onRope, null);
  assert.equal(p.hp, p.maxHp);
  assert.ok(p.stunT > 0 && p.vx < 0);
  assert.equal(p.ownerId, dummy.id);
});

test('the projectile, deploying span, climbing and whip select the existing sheet cells and T boxes', () => {
  const { game, tick, press } = arena();
  const player = { naturalWidth: 2048 } as HTMLImageElement;
  const other = { naturalWidth: 1024 } as HTMLImageElement;
  const images: RenderImages = {
    player, bg: other, floor: other, border: other, caveman: other, items: other, blood: other,
  };
  const cells: string[] = [];
  const boxes: number[][] = [];
  const ctx = {
    save() {}, restore() {}, translate() {}, scale() {}, setTransform() {},
    fillRect() {}, beginPath() {}, rect() {}, clip() {},
    strokeRect(x: number, y: number, w: number, h: number) { boxes.push([x, y, w, h]); },
    drawImage(img: HTMLImageElement, sx: number, sy: number) {
      if (img === player) cells.push(`${sx / 128},${sy / 128}`);
    },
  } as unknown as CanvasRenderingContext2D;
  function draw() {
    cells.length = boxes.length = 0;
    renderScene(ctx, game, images, 1280, 720, 1, 0, 1);
  }
  press('KeyT');
  press('KeyL');
  draw();
  assert.ok(cells.includes('12,9'));
  assert.ok(boxes.some(([, , w, h]) => w === .20 * TILE && h === .62 * TILE));
  tick(35);
  draw();
  assert.ok(cells.includes('13,9') && cells.includes('4,12'));
  tick(20);
  press('KeyW');
  draw();
  assert.equal(cells.filter(c => c === '0,12').length, 5);
  assert.ok(cells.includes('5,12') && cells.includes('0,7'));
  assert.equal(boxes.filter(([, , w, h]) => w === .5 * TILE && h === TILE).length, 7);
  game.setKey('KeyW', true);
  tick(8);
  draw();
  assert.ok(cells.includes('2,7'));
  game.setKey('KeyW', false);
  press('KeyS');
  draw();
  assert.ok(cells.includes('7,7'));
  press('KeyJ');
  draw();
  assert.ok(cells.includes('0,4'));
});
