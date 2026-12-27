// Acceptance tests for player gravity, jump arcs, walk-off hold, coyote time,
// jump buffer, terminal velocity, and knockback clearing the jumping flag.
// Run: npx rolldown test/player-gravity.test.ts --platform node -o test/.build/player-gravity.test.mjs && node test/.build/player-gravity.test.mjs

import { Engine } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';

const DT = 1 / 60;
const TOL = 0.005;
const FLOOR_Y = CONFIG.groundTopRow * TILE;
const NEAR = (a: number, b: number, tol = TOL) => Math.abs(a - b) <= tol;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function makeFlatEngine() {
  const eng = new Engine();
  eng.enemies.length = 0;
  for (const prop of eng.props) prop.alive = false;
  eng.players[1].x = 58 * TILE;
  eng.players[1].y = FLOOR_Y;
  eng.players[1].onGround = true;
  const p = eng.players[0];
  p.x = 30 * TILE;
  p.y = FLOOR_Y;
  p.vx = 0;
  p.vy = 0;
  p.facing = 1;
  p.onGround = true;
  p.crouching = false;
  p.hanging = false;
  p.jumping = false;
  p.walkOff = false;
  p.airFrames = 0;
  p.jumpBufferFrames = 0;
  p.stunT = 0;
  p.h = CONFIG.player.heightTiles * TILE;
  return { eng, p };
}

// Builds a high ledge in open air so the player can walk off and fall >= 12 tiles.
function makeHighLedgeEngine(ledgeTopRow = 10) {
  const eng = new Engine();
  eng.enemies.length = 0;
  for (const prop of eng.props) prop.alive = false;
  eng.players[1].x = 58 * TILE;
  eng.players[1].y = FLOOR_Y;
  eng.players[1].onGround = true;
  // Clear existing upper platform and under-platform block for clean tall drop.
  for (let y = 1; y < CONFIG.groundTopRow; y++) {
    for (let x = 1; x < CONFIG.levelTilesX - 1; x++) {
      eng.level.solid[x + y * eng.level.w] = 0;
    }
  }
  // Ledge at x = 20..25, row ledgeTopRow.
  for (let x = 20; x <= 25; x++) {
    eng.level.solid[x + ledgeTopRow * eng.level.w] = 1;
  }
  const ledgeY = ledgeTopRow * TILE;
  const p = eng.players[0];
  p.x = 26 * TILE - 1; // 1px of trailing edge left on col 25 so holding D steps off on frame 1
  p.y = ledgeY;
  p.vx = 0;
  p.vy = 0;
  p.facing = 1;
  p.onGround = true;
  p.crouching = false;
  p.hanging = false;
  p.jumping = false;
  p.walkOff = false;
  p.airFrames = 0;
  p.jumpBufferFrames = 0;
  p.stunT = 0;
  p.h = CONFIG.player.heightTiles * TILE;
  return { eng, p, ledgeY };
}

// --- 1. Ground jump held ---
{
  console.log('Test 1: ground jump held');
  const { eng, p } = makeFlatEngine();
  eng.setKey('Space', true);
  eng.update(DT); // press frame
  check('press frame sets vy = 0.1803 tiles/frame (+y up)',
    NEAR(-p.vy / (TILE * 60), 0.1803, 0.0005), `vy=${(-p.vy / (TILE * 60)).toFixed(5)}`);
  check('press frame does not change y', p.y === FLOOR_Y, `y=${p.y}`);

  let apex = 0;
  let apexFrame = 0;
  let landFrame = 0;
  for (let f = 1; f <= 60; f++) {
    eng.update(DT);
    const h = (FLOOR_Y - p.y) / TILE;
    if (h > apex) {
      apex = h;
      apexFrame = f;
    }
    if (p.onGround && landFrame === 0) {
      landFrame = f;
      break;
    }
  }
  check('apex is 1.535 tiles (tol 0.005)', NEAR(apex, 1.535), `apex=${apex.toFixed(4)}`);
  check('apex reached on air frame 18', apexFrame === 18, `apexFrame=${apexFrame}`);
  check('lands back on flat ground 36 frames after press', landFrame === 36, `landFrame=${landFrame}`);
}

// --- 2. Ground jump held 10 air frames, then released ---
{
  console.log('Test 2: ground jump held 10 air frames, then released');
  const { eng, p } = makeFlatEngine();
  eng.setKey('Space', true);
  eng.update(DT); // press frame
  let apex = 0;
  for (let f = 1; f <= 10; f++) {
    eng.update(DT);
    apex = Math.max(apex, (FLOOR_Y - p.y) / TILE);
  }
  eng.setKey('Space', false);
  for (let f = 11; f <= 60 && !p.onGround; f++) {
    eng.update(DT);
    apex = Math.max(apex, (FLOOR_Y - p.y) / TILE);
  }
  check('apex is 1.408 tiles (tol 0.005)', NEAR(apex, 1.408), `apex=${apex.toFixed(4)}`);
}

// --- 3. Ledge-hang jump & drop ---
{
  console.log('Test 3: ledge-hang jump (0.1603) and drop (0)');
  const { eng, p, ledgeY } = makeHighLedgeEngine(15);
  p.hanging = true;
  p.hangDir = -1;
  p.onGround = false;
  p.x = 26 * TILE;
  p.y = ledgeY + CONFIG.player.ledgeHangDepthTiles * TILE;
  const hangY = p.y;
  eng.setKey('Space', true);
  eng.update(DT);
  check('ledge jump sets vy = 0.1603 tiles/frame',
    NEAR(-p.vy / (TILE * 60), 0.1603, 0.0005), `vy=${(-p.vy / (TILE * 60)).toFixed(5)}`);
  check('ledge jump does not move y on press frame', p.y === hangY, `y=${p.y} hangY=${hangY}`);

  const d = makeHighLedgeEngine(15);
  d.p.hanging = true;
  d.p.hangDir = -1;
  d.p.onGround = false;
  d.p.x = 26 * TILE;
  d.p.y = d.ledgeY + CONFIG.player.ledgeHangDepthTiles * TILE;
  d.eng.setKey('KeyS', true);
  d.eng.setKey('Space', true);
  d.eng.update(DT);
  check('ledge drop sets vy = 0', d.p.vy === 0 && !d.p.hanging && !d.p.walkOff, `vy=${d.p.vy}`);
}

// --- 4. Walk off a ledge: frames 1-6, frame 43, 12 tiles down on frame 53, terminal vy 0.4 ---
{
  console.log('Test 4: walk off a ledge');
  const { eng, p, ledgeY } = makeHighLedgeEngine(10);
  eng.setKey('KeyD', true);
  const ys: number[] = [];
  let y43 = 0;
  let frame12 = 0;
  let maxDownVy = 0;
  for (let f = 1; f <= 60; f++) {
    eng.update(DT);
    const relY = (ledgeY - p.y) / TILE; // +y up
    if (f <= 6) ys.push(relY);
    if (f === 43) y43 = relY;
    if (frame12 === 0 && relY <= -12) frame12 = f;
    maxDownVy = Math.max(maxDownVy, p.vy / (TILE * 60));
  }
  const expected = [-0.01, -0.02, -0.03, -0.04, -0.06, -0.09];
  for (let i = 0; i < 6; i++) {
    check(`walk-off frame ${i + 1} y = ${expected[i]}`,
      NEAR(ys[i], expected[i]), `got=${ys[i].toFixed(4)}`);
  }
  check('walk-off frame 43 y = -8.23', NEAR(y43, -8.23), `got=${y43.toFixed(4)}`);
  check('walk-off reaches 12 tiles down on air frame 53', frame12 === 53, `got=${frame12}`);
  check('player terminal fall velocity capped at 0.4 tiles/frame',
    NEAR(maxDownVy, 0.4, 0.0005), `maxDownVy=${maxDownVy.toFixed(5)}`);
}

// --- 5. Coyote time: accepted on air frames 1-4, rejected on 5+ ---
{
  console.log('Test 5: coyote time (frames 1-4 accepted, frame 5 rejected)');
  for (let airFrame = 1; airFrame <= 5; airFrame++) {
    const { eng, p } = makeHighLedgeEngine(10);
    eng.setKey('KeyD', true);
    for (let i = 0; i < airFrame; i++) eng.update(DT);
    const yBefore = p.y;
    eng.setKey('Space', true);
    eng.update(DT);
    const jumped = NEAR(-p.vy / (TILE * 60), 0.1803, 0.0005) && p.y === yBefore;
    if (airFrame <= 4) {
      check(`coyote jump accepted on air frame ${airFrame}`, jumped,
        `vy=${(-p.vy / (TILE * 60)).toFixed(5)} dy=${((p.y - yBefore) / TILE).toFixed(4)}`);
    } else {
      check(`coyote jump rejected on air frame ${airFrame}`, !jumped && p.vy > 0,
        `vy=${(-p.vy / (TILE * 60)).toFixed(5)}`);
    }
  }
}

// --- 6. Jump buffer: 0, 1, 2 frames before landing jump; 3 frames before or released do not ---
{
  console.log('Test 6: jump buffer');
  const testBuffer = (framesBeforeLanding: number, releaseBeforeLand = false) => {
    const { eng, p } = makeFlatEngine();
    // Drop from 3 tiles above with steady downward speed of 0.4 tiles/frame:
    // Frame 1: y = -2.6, 2: -2.2, 3: -1.8, 4: -1.4, 5: -1.0, 6: -0.6, 7: -0.2, 8: LANDS!
    const fallFrames = 8;
    p.onGround = false;
    p.walkOff = false;
    p.airFrames = 10;
    p.y = FLOOR_Y - 3 * TILE;
    p.vy = 0.4 * TILE * 60;
    const pressFrame = fallFrames - framesBeforeLanding;
    for (let f = 1; f <= fallFrames; f++) {
      if (f === pressFrame) eng.setKey('Space', true);
      if (releaseBeforeLand && f === fallFrames) eng.setKey('Space', false);
      eng.update(DT);
    }
    return { vy: -p.vy / (TILE * 60), onGround: p.onGround };
  };

  for (const fb of [0, 1, 2]) {
    const r = testBuffer(fb);
    check(`buffer ${fb} frame(s) before landing jumps`,
      NEAR(r.vy, 0.1803, 0.0005) && !r.onGround,
      `vy=${r.vy.toFixed(5)} onGround=${r.onGround}`);
  }
  const r3 = testBuffer(3);
  check('buffer 3 frames before landing does NOT jump',
    r3.onGround && r3.vy === 0,
    `vy=${r3.vy.toFixed(5)} onGround=${r3.onGround}`);
  const rRel = testBuffer(1, true);
  check('buffer released before landing does NOT jump',
    rRel.onGround && rRel.vy === 0,
    `vy=${rRel.vy.toFixed(5)} onGround=${rRel.onGround}`);
}

// --- 7. Knockback clears jumping flag; stunned player caps at 0.4 with no jump cut ---
{
  console.log('Test 7: knockback clears jumping flag & stunned terminal velocity');
  // 7a: Caveman contact clears p.jumping
  {
    const eng = new Engine();
    for (const prop of eng.props) prop.alive = false;
    eng.players[1].x = 58 * TILE;
    const p = eng.players[0];
    const e = eng.enemies[0];
    p.x = 32 * TILE; p.y = FLOOR_Y - 0.1 * TILE; p.vy = -0.15 * TILE * 60;
    p.onGround = false; p.jumping = true; p.impactInvincibilityFrames = 0; p.stunT = 0;
    e.x = p.x; e.y = p.y; e.stunT = 0; e.alive = true; e.onGround = true;
    eng.setKey('Space', false);
    eng.update(DT);
    check('caveman contact clears jumping flag', !p.jumping, `jumping=${p.jumping}`);
  }

  // 7b: Whip knockback clears p.jumping
  {
    const eng = new Engine();
    for (const prop of eng.props) prop.alive = false;
    eng.enemies.length = 0;
    const p = eng.players[0];
    const dummy = eng.players[1];
    p.x = 32 * TILE; p.y = FLOOR_Y; p.facing = 1; p.onGround = true;
    dummy.x = 32.8 * TILE; dummy.y = FLOOR_Y - 0.2 * TILE; dummy.onGround = false; dummy.jumping = true;
    eng.setKey('KeyJ', true);
    eng.update(DT);
    eng.setKey('KeyJ', false);
    for (let i = 0; i < 12; i++) eng.update(DT);
    check('whip knockback clears jumping flag on dummy', !dummy.jumping, `jumping=${dummy.jumping}`);
  }

  // 7c: Bomb knockback clears p.jumping
  {
    const eng = new Engine();
    for (const prop of eng.props) prop.alive = false;
    eng.enemies.length = 0;
    eng.players[1].x = 58 * TILE;
    const p = eng.players[0];
    p.x = 32 * TILE; p.y = FLOOR_Y - 0.2 * TILE; p.onGround = false; p.jumping = true;
    eng.setKey('KeyK', true);
    eng.update(DT);
    eng.setKey('KeyK', false);
    const bomb = eng.props.find((pr) => pr.kind === 'bomb');
    if (bomb) {
      bomb.x = p.x;
      bomb.y = p.y;
      bomb.fuseT = DT;
      eng.update(DT);
    }
    check('bomb knockback clears jumping flag', !p.jumping, `jumping=${p.jumping}`);
  }

  // 7d: Stunned player falls with 0.01 gravity, caps at 0.4, no jump-release cut
  {
    const { eng, p } = makeHighLedgeEngine(5);
    p.onGround = false;
    p.y = 8 * TILE;
    p.vy = -0.18 * TILE * 60;
    p.stunT = 5;
    p.jumping = true;
    eng.setKey('Space', false);
    eng.update(DT);
    check('stunned player rising uses 0.01 gravity with no 0.8 jump cut',
      NEAR(-p.vy / (TILE * 60), 0.17, 0.0005), `vy=${(-p.vy / (TILE * 60)).toFixed(5)}`);
    for (let i = 0; i < 65; i++) {
      p.y = 8 * TILE; // keep airborne long enough to hit terminal speed
      eng.update(DT);
    }
    check('stunned player terminal velocity caps at 0.4 tiles/frame',
      NEAR(p.vy / (TILE * 60), 0.4, 0.0005), `vy=${(p.vy / (TILE * 60)).toFixed(5)}`);
  }
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
