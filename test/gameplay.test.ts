// Gameplay lab tests for rope climbing + movement speeds.
// Run: bundle with rolldown, then `node test/.build/gameplay.test.mjs`
// (see AGENTS.md — lint only, no dev server/build of the app itself).

// --- Minimal DOM stub so Terrain can create canvases under Node ---
const ctxStub = new Proxy(
  {},
  {
    get: (_t, prop) => (prop === 'canvas' ? {} : () => {}),
    set: () => true,
  },
);
(globalThis as { document?: unknown }).document = {
  createElement: () => ({
    width: 0,
    height: 0,
    getContext: () => ctxStub,
  }),
};

import { Engine } from '../src/game/engine';
import { TILE, PLAYER_H } from '../src/game/types';
import type { PlayerState } from '../src/game/types';

const DT = 1 / 60;
const GROUND_Y = 34 * TILE; // front-layer ground surface (feet y)

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function place(p: PlayerState, x: number, y: number) {
  p.x = x;
  p.y = y;
  p.vx = 0;
  p.vy = 0;
  p.facing = 1;
  p.alive = true;
  p.hp = p.maxHp;
  p.layer = 0;
  p.crouching = false;
  p.wantsCrouch = false;
  p.walking = false;
  p.onGround = false;
  p.coyoteT = 0;
  p.onRope = null;
  p.ropeLockT = 0;
  p.heldId = null;
  p.hurtT = 0;
  p.stunT = 0;
}

function arena() {
  const eng = new Engine();
  eng.enemies = [];
  eng.items = [];
  eng.particles = [];
  eng.texts = [];
  const p = eng.players[0];
  // Tall test rope at x=500 spanning almost the whole level.
  eng.ropes.push({
    id: 99999, x: 500, top: 100, bottom: 1150,
    minY: 140, maxY: GROUND_Y - 10, layer: 0, dead: false,
  });
  return { eng, p };
}

function run(eng: Engine, seconds: number, onFrame?: (frame: number) => void) {
  const frames = Math.round(seconds / DT);
  for (let i = 0; i < frames; i++) {
    onFrame?.(i);
    eng.update(DT);
  }
}

// --- Test 1: touching a rope without W/S never grabs ---
{
  console.log('Test 1: no grab without W/S');
  const { eng, p } = arena();

  // 1a: run straight through the rope line.
  place(p, 380, GROUND_Y - 1);
  eng.setKey('KeyD', true);
  let grabbed = false;
  run(eng, 2.5, () => { if (p.onRope != null) grabbed = true; });
  check('running through rope does not grab', !grabbed && p.onRope == null, `onRope=${p.onRope} x=${p.x.toFixed(0)}`);
  eng.setKey('KeyD', false);

  // 1b: jump while crossing the rope line.
  place(p, 430, GROUND_Y - 1);
  eng.setKey('KeyD', true);
  grabbed = false;
  run(eng, 2.0, (i) => {
    if (i === 20) eng.setKey('Space', true);
    if (i === 22) eng.setKey('Space', false);
    if (p.onRope != null) grabbed = true;
  });
  check('jumping through rope does not grab', !grabbed && p.onRope == null, `onRope=${p.onRope}`);
  eng.setKey('KeyD', false);

  // 1c: fall vertically through the rope line.
  place(p, 500, 300);
  grabbed = false;
  run(eng, 2.0, () => { if (p.onRope != null) grabbed = true; });
  check('falling through rope does not grab', !grabbed && p.onRope == null, `onRope=${p.onRope} y=${p.y.toFixed(0)}`);
  check('player landed on ground', p.onGround === true, `y=${p.y.toFixed(0)}`);
}

// --- Test 2: holding W while overlapping grabs and climbs up ---
{
  console.log('Test 2: W grabs rope and climbs');
  const { eng, p } = arena();
  place(p, 500, GROUND_Y - 1);
  p.onGround = true;
  eng.setKey('KeyW', true);
  run(eng, 0.5);
  check('W overlapping rope grabs it', p.onRope === 99999, `onRope=${p.onRope}`);
  const yAtGrab = p.y;
  run(eng, 1.0);
  check('climbing up reduces y', p.onRope === 99999 && p.y < yAtGrab - 50,
    `onRope=${p.onRope} y ${yAtGrab.toFixed(0)} -> ${p.y.toFixed(0)}`);
  eng.setKey('KeyW', false);
}

// --- Test 2b: S in air grabs rope; S on ground only crouches ---
{
  console.log('Test 2b: S grab rules');
  const { eng, p } = arena();
  // On ground: S should crouch, not grab.
  place(p, 500, GROUND_Y - 1);
  p.onGround = true;
  eng.setKey('KeyS', true);
  run(eng, 0.4);
  check('S on ground does not grab', p.onRope == null, `onRope=${p.onRope} crouching=${p.crouching}`);
  check('S on ground crouches', p.crouching === true);
  eng.setKey('KeyS', false);

  // In air: S overlapping rope grabs it.
  place(p, 500, 500);
  eng.setKey('KeyS', true);
  run(eng, 0.3);
  check('S in air grabs rope', p.onRope === 99999, `onRope=${p.onRope}`);
  const yMid = p.y;
  run(eng, 0.6);
  check('S climbs down', p.y > yMid + 30, `y ${yMid.toFixed(0)} -> ${p.y.toFixed(0)}`);
  eng.setKey('KeyS', false);
}

// --- Test 3: W + spamming Space climbs faster than W alone ---
function climbTest(spamSpace: boolean) {
  const { eng, p } = arena();
  place(p, 500, GROUND_Y - 1);
  p.onGround = true;
  eng.setKey('KeyW', true);
  const y0 = p.y;
  const T = 1.5;
  const frames = Math.round(T / DT);
  for (let i = 0; i < frames; i++) {
    if (spamSpace && i % 6 === 0) eng.setKey('Space', true);
    if (spamSpace && i % 6 === 3) eng.setKey('Space', false);
    eng.update(DT);
  }
  eng.setKey('KeyW', false);
  eng.setKey('Space', false);
  return y0 - p.y;
}
{
  console.log('Test 3: W+Space faster than W alone');
  const wOnly = climbTest(false);
  const wSpace = climbTest(true);
  console.log(`  climb W-only=${wOnly.toFixed(1)}px  W+Space=${wSpace.toFixed(1)}px`);
  check('W+Space climbs noticeably faster', wSpace > wOnly * 1.15,
    `wOnly=${wOnly.toFixed(1)} wSpace=${wSpace.toFixed(1)}`);
}

// --- Test 4: run/walk 10 tiles timing ---
function timeTenTiles(walk: boolean) {
  const eng = new Engine();
  eng.enemies = [];
  eng.items = [];
  const p = eng.players[0];
  place(p, 20 * TILE, GROUND_Y - 1);
  p.onGround = true;
  eng.setKey('KeyD', true);
  if (walk) eng.setKey('ShiftLeft', true);
  const startX = p.x;
  const target = startX + 10 * TILE;
  let frames = 0;
  while (p.x - startX < 10 * TILE && frames < 60 * 6) {
    eng.update(DT);
    frames++;
  }
  eng.setKey('KeyD', false);
  eng.setKey('ShiftLeft', false);
  return { seconds: frames / 60, dist: p.x - startX, ok: p.x - startX >= 10 * TILE - 1 };
}
{
  console.log('Test 4: 10-tile timing');
  const runRes = timeTenTiles(false);
  const walkRes = timeTenTiles(true);
  console.log(`  run: ${runRes.seconds.toFixed(2)}s (${runRes.dist.toFixed(0)}px)  walk: ${walkRes.seconds.toFixed(2)}s (${walkRes.dist.toFixed(0)}px)`);
  check('run 10 tiles ~1.15s', runRes.ok && runRes.seconds > 1.0 && runRes.seconds < 1.3,
    `t=${runRes.seconds.toFixed(2)}`);
  check('walk 10 tiles ~2.3s', walkRes.ok && walkRes.seconds > 2.0 && walkRes.seconds < 2.6,
    `t=${walkRes.seconds.toFixed(2)}`);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
