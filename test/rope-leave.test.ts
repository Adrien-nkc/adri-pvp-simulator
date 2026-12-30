// Regression tests for leaving a rope, climb up speed, jump-off vy & air accel,
// ascent-only re-grab block, top attachment and automatic bottom release.
// Run: npx rolldown test/rope-leave.test.ts --platform node -o test/.build/rope-leave.test.mjs && node test/.build/rope-leave.test.mjs

import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';

const UNIT = TILE * 60;
const NEAR = (a: number, b: number, tol = 1e-2) => Math.abs(a - b) <= tol;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function setupOnRope() {
  const eng = new Engine();
  const p = eng.players[0];
  // Clear obstacles around column 20.
  for (let row = 1; row < CONFIG.groundTopRow; row++) {
    eng.level.solid.fill(0, row * eng.level.w + 1, (row + 1) * eng.level.w - 1);
  }
  const ropeX = 20.5 * TILE;
  eng.ropes.push({
    id: 9001,
    x: ropeX,
    top: 10 * TILE,
    bottom: CONFIG.groundTopRow * TILE,
    segments: CONFIG.groundTopRow - 10,
    ageFrames: 100,
    complete: true,
  });
  p.x = ropeX - p.w / 2;
  p.y = 26 * TILE;
  p.vx = 0;
  p.vy = 0;
  p.onGround = false;
  p.onRope = 9001;
  p.ropeJumping = false;
  p.jumping = false;
  p.hanging = false;
  p.crouching = false;
  return { eng, p, rope: eng.ropes[0] };
}

// --- 1. Below the top, left/right (with or without W) does NOT leave the rope ---
{
  console.log('Test 1: left/right with or without W stays on rope');
  for (const holdW of [false, true]) {
    for (const dirKey of ['KeyA', 'KeyD'] as const) {
      const { eng, p, rope } = setupOnRope();
      eng.setKey('KeyW', holdW);
      eng.setKey(dirKey, true);
      for (let f = 0; f < 10; f++) eng.update(FIXED_DT);
      check(`holdW=${holdW} dir=${dirKey} stays on rope`,
        p.onRope === rope.id && Math.abs(p.x + p.w / 2 - rope.x) < 1e-6,
        `onRope=${p.onRope} dx=${((p.x + p.w / 2 - rope.x) / TILE).toFixed(4)}`);
    }
  }
}

// --- 2. Climbing speed up is 0.0725 tiles/frame ---
{
  console.log('Test 2: climb up speed is 0.0725 tiles/frame');
  const { eng, p } = setupOnRope();
  const y0 = p.y;
  eng.setKey('KeyW', true);
  eng.update(FIXED_DT);
  check('first climb-up frame moves at 0.0725 tiles/frame',
    NEAR(-p.vy / UNIT, 0.0725, 1e-4) && NEAR((y0 - p.y) / TILE, 0.0725, 1e-4),
    `vy=${(-p.vy / UNIT).toFixed(4)} dy=${((y0 - p.y) / TILE).toFixed(4)}`);
}

// --- 3. Jump off: vy = 0.18, early-release cut ---
{
  console.log('Test 3: rope jump-off vy=0.18 and grab reach config');
  const { eng, p, rope } = setupOnRope();
  check('grabRangeTiles default is 0.45', CONFIG.rope.grabRangeTiles === 0.45);
  eng.setKey('Space', true);
  eng.update(FIXED_DT); // press frame (frame 0)
  check('jump-off frame 0 leaves rope with vy=0.18',
    p.onRope === null && NEAR(-p.vy / UNIT, 0.18, 1e-4),
    `onRope=${p.onRope} vy=${(-p.vy / UNIT).toFixed(4)}`);

  // Early release cut works normally on next frame.
  eng.setKey('Space', false);
  eng.update(FIXED_DT); // frame 1
  check('early release applies gravity then jumpCut (0.8)',
    NEAR(-p.vy / UNIT, (0.18 - 0.01) * CONFIG.player.jumpCutPerFrame, 1e-4),
    `vy=${(-p.vy / UNIT).toFixed(4)}`);
  void rope;
}

// --- 4. The old sixth-update catch was still rising, even within reach. ---
{
  console.log('Test 4: holding W + direction + jump (walking)');
  const { eng, p, rope } = setupOnRope();
  eng.setKey('KeyW', true);
  eng.setKey('KeyD', true);
  eng.setKey('ShiftLeft', true);
  eng.setKey('Space', true);
  eng.update(FIXED_DT); // frame 0 (jump off)
  for (let f = 1; f <= 5; f++) {
    eng.update(FIXED_DT);
    check(`walking frame ${f}: not grabbed yet`, p.onRope === null, `onRope=${p.onRope}`);
  }
  const offset5 = (p.x + p.w / 2 - rope.x) / TILE;
  check('walking offset after 5 frames is ~0.31', NEAR(offset5, 0.3135, 0.01), `got=${offset5.toFixed(4)}`);
  eng.update(FIXED_DT); // frame 6
  check('walking continues through the old sixth-update catch while rising',
    p.onRope === null && NEAR((p.x + p.w / 2 - rope.x) / TILE, .386, 1e-8) &&
    NEAR(p.vx / UNIT, .0725, 1e-8) && NEAR(p.vy / UNIT, -.12, 1e-8),
    `onRope=${p.onRope} dx=${((p.x + p.w / 2 - rope.x) / TILE).toFixed(4)} vx=${p.vx} vy=${p.vy}`);
}

// --- 5. Running: holding W + D + Space -> offset ~0.47 after 5 frames, ~0.61 after 6, never re-grabbed ---
{
  console.log('Test 5: holding W + direction + jump (running)');
  const { eng, p, rope } = setupOnRope();
  eng.setKey('KeyW', true);
  eng.setKey('KeyD', true);
  eng.setKey('Space', true);
  eng.update(FIXED_DT); // frame 0 (jump off)
  for (let f = 1; f <= 5; f++) {
    eng.update(FIXED_DT);
    check(`running frame ${f}: not grabbed yet`, p.onRope === null);
  }
  const offset5 = (p.x + p.w / 2 - rope.x) / TILE;
  check('running offset after 5 frames is ~0.47', NEAR(offset5, 0.465, 0.01), `got=${offset5.toFixed(4)}`);
  eng.update(FIXED_DT); // frame 6
  const offset6 = (p.x + p.w / 2 - rope.x) / TILE;
  check('running offset after 6 frames is ~0.61 and NOT grabbed',
    p.onRope === null && NEAR(offset6, 0.61, 0.01),
    `onRope=${p.onRope} offset6=${offset6.toFixed(4)}`);
  for (let f = 7; f <= 20; f++) {
    eng.update(FIXED_DT);
    if (p.onRope !== null) {
      check('running never re-grabbed', false, `grabbed on frame ${f}`);
      break;
    }
  }
  check('running still ungrabbed through frame 20', p.onRope === null);
}

// --- 6. Held W + Space: measured descent on 20, catch on 21 (press = 1).
// This supersedes the old unconditional catch six updates after release.
{
  console.log('Test 6: jump with W and no direction');
  const { eng, p, rope } = setupOnRope();
  eng.setKey('KeyW', true);
  eng.setKey('Space', true);
  for (let f = 1; f <= 20; f++) {
    eng.update(FIXED_DT);
    check(`neutral frame ${f}: blocked`, p.onRope === null);
    check(`neutral frame ${f}: unchanged vertical arc`, NEAR(p.vy / UNIT, -.18 + .01 * (f - 1), 1e-8));
  }
  eng.update(FIXED_DT);
  check('neutral re-grabbed on frame 21 with Space still held and vx=vy=0',
    p.onRope === rope.id &&
    Math.abs(p.x + p.w / 2 - rope.x) < 1e-6 &&
    p.vx === 0 && p.vy === 0,
    `onRope=${p.onRope} vx=${p.vx} vy=${p.vy}`);
}

for (const dir of [-1, 1] as const) {
  const key = dir < 0 ? 'KeyA' : 'KeyD';
  for (const walk of [false, true]) {
    const { eng, rope, p } = setupOnRope();
    p.y = rope.top + 1.04 * TILE;
    eng.setKey('KeyW', true);
    eng.setKey(key, true);
    eng.setKey('ShiftLeft', walk);
    eng.update(FIXED_DT);
    // The former sideways top exit was incorrect. W + A/D only turns at the anchor.
    check('finish climb at anchor ' + key, p.onRope === rope.id && p.y === rope.top + TILE);
    for (let f = 1; f <= 10; f++) {
      eng.update(FIXED_DT);
      check(`anchor ${key} walk=${walk} step ${f}`, p.onRope === rope.id && !p.jumping &&
        !p.ropeJumping && p.facing === dir && p.x + p.w / 2 === rope.x &&
        p.y === rope.top + TILE && p.vx === 0 && p.vy === 0);
    }
    eng.setKey('KeyW', false);
    eng.setKey(key, false);
    eng.setKey(dir < 0 ? 'KeyD' : 'KeyA', true);
    eng.update(FIXED_DT);
    check('can turn back without leaving the anchor ' + key,
      p.facing === -dir && p.onRope === rope.id && p.vx === 0 && p.vy === 0);
  }
  {
    const { eng, p, rope } = setupOnRope();
    p.y = rope.top + TILE;
    eng.setKey(key, true);
    eng.update(FIXED_DT);
    check('horizontal input alone at top stays attached ' + key, p.onRope === rope.id);
    eng.setKey('KeyW', true);
    eng.update(FIXED_DT);
    check('adding W keeps the top grip ' + key, p.onRope === rope.id && !p.ropeJumping);
    eng.setKey(key, false);
    eng.update(FIXED_DT);
    check('W alone keeps the top grip ' + key, p.onRope === rope.id);
    check('no hidden detach and re-grab ' + key, !eng.drainSounds().includes('ropeGrab'));
  }
  {
    const { eng, p, rope } = setupOnRope();
    p.y = rope.top + TILE;
    eng.setKey(key, true);
    eng.setKey('KeyW', true);
    eng.update(FIXED_DT);
    // A nearby rope cannot steal the grip while turning.
    const other = { ...rope, id: rope.id + 1, x: rope.x + dir * .4 * TILE, top: rope.top - 2 * TILE };
    eng.ropes.push(other);
    eng.update(FIXED_DT);
    check('no sideways transfer at the anchor ' + key, p.onRope === rope.id && p.x + p.w / 2 === rope.x);
  }
  {
    const { eng, p, rope } = setupOnRope();
    p.y = rope.top + TILE;
    eng.ropes.push({ ...rope, id: rope.id + 1, top: rope.top - 5 * TILE, bottom: rope.top + TILE });
    eng.setKey(key, true);
    eng.setKey('KeyW', true);
    eng.update(FIXED_DT);
    check('connected rope seam does not trigger exit ' + key,
      p.onRope === rope.id + 1 && NEAR(p.vy / UNIT, -.0725, 1e-8));
  }
  {
    const { eng, p, rope } = setupOnRope();
    p.y = rope.top + TILE;
    eng.setKey(key, true);
    eng.setKey('KeyW', true);
    eng.setKey('Space', true);
    eng.update(FIXED_DT);
    check('Space jumps from the anchor ' + key,
      p.onRope === null && p.ropeJumping && NEAR(p.vy / UNIT, -.18, 1e-8));
    eng.update(FIXED_DT);
    check('top jump can move away ' + key, p.onRope === null && NEAR(p.vx / UNIT, dir * .032, 1e-8));
  }
}

for (const grounded of [false, true]) {
  const { eng, p, rope } = setupOnRope();
  if (!grounded) {
    rope.bottom -= 4 * TILE;
    rope.segments -= 4;
  }
  p.y = rope.bottom - .06 * TILE;
  eng.setKey('KeyS', true);
  eng.update(FIXED_DT);
  check('stays attached before reaching the end', p.onRope === rope.id && p.y < rope.bottom);
  eng.update(FIXED_DT);
  // Previously detached at the feet. Even a sliver of overlap must retain the grip.
  check('feet reaching or passing the tip keeps the grip', p.onRope === rope.id &&
    p.onGround === grounded && p.y >= rope.bottom && p.y - p.h < rope.bottom);
  const partial = p.y;
  eng.setKey('KeyS', false);
  for (let f = 0; f < 12; f++) eng.update(FIXED_DT);
  check('idle holds the same partial overlap', p.onRope === rope.id && p.y === partial && p.vy === 0);
  eng.setKey('KeyW', true);
  eng.update(FIXED_DT);
  check('can reverse and climb up from the tip', p.onRope === rope.id &&
    NEAR((partial - p.y) / TILE, .0725, 1e-8));
  eng.setKey('KeyW', false);
  eng.setKey('KeyS', true);
  for (let f = 0; f < 30 && p.onRope !== null; f++) {
    eng.update(FIXED_DT);
    check('attached exactly while overlapping on descent ' + f,
      (p.onRope === rope.id) === (p.y - p.h < rope.bottom));
  }
  if (grounded) {
    check('floor blocks descent before release', p.onGround && p.onRope === rope.id &&
      p.y === rope.bottom && p.vy === 0);
    eng.setKey('Space', true);
    eng.update(FIXED_DT);
    check('deliberate S + Space still drops on the floor', p.onRope === null && p.onGround && !p.jumping);
  } else {
    check('automatic release at exact separation', p.onRope === null && !p.jumping &&
      !p.ropeJumping && !p.onGround && NEAR(p.y - p.h, rope.bottom, 1e-8) && p.vy === 0);
    eng.setKey('KeyS', false);
    eng.setKey('KeyW', true);
    eng.update(FIXED_DT);
    check('W cannot re-grab after separation and gravity resumes', p.onRope === null &&
      NEAR(p.vy / UNIT, .01, 1e-8) && NEAR((p.y - p.h - rope.bottom) / TILE, .01, 1e-8));
  }
  check('bottom release never triggers a jump', !eng.drainSounds().includes('jump'));
}

{
  const { eng, p, rope } = setupOnRope();
  rope.bottom -= 4 * TILE;
  rope.segments -= 4;
  p.onRope = null;
  p.y = rope.bottom + p.h - .001;
  eng.setKey('KeyW', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyW', false);
  eng.update(FIXED_DT);
  check('one thousandth of a pixel is enough to grab and stay attached',
    p.onRope === rope.id && NEAR(p.y - p.h, rope.bottom - .001, 1e-8));
  eng.setKey('KeyS', true);
  eng.update(FIXED_DT);
  check('last sliver clears on next descent step', p.onRope === null && NEAR(p.y - p.h, rope.bottom, 1e-8));
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
