// Fixed-timestep tests: engine.update runs at a fixed 1/60 s via an
// accumulator (stepFixed in engine.ts, driven per rendered frame in
// GameCanvas.tsx). The same input script must produce identical positions
// whether the display renders at 30, 60 or 144 FPS.
// Run: npx rolldown test/fixed-step.test.ts --platform node -o test/.build/fixed-step.test.mjs && node test/.build/fixed-step.test.mjs

import { Engine, stepFixed, FIXED_DT, MAX_FRAME_ELAPSED } from '../src/game/engine';
import { TILE, PLAYER_H } from '../src/game/types';

const FLOOR_Y = 32 * TILE;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

// Input script: key changes applied at exact physics-substep indices, so the
// substep stream is identical no matter how many rendered frames it is split
// across — the same thing real key events become once they reach setKey.
const SCRIPT: Array<{ substep: number; code: string; down: boolean }> = [
  { substep: 30, code: 'KeyD', down: true },   // start walking right
  { substep: 75, code: 'KeyD', down: false },
  { substep: 90, code: 'KeyS', down: true },   // crouch
  { substep: 120, code: 'KeyS', down: false }, // stand
  { substep: 150, code: 'Space', down: true }, // jump
  { substep: 156, code: 'Space', down: false },// cut the jump
];
const TOTAL_SUBSTEPS = 180; // 3 simulated seconds at 60 Hz physics

interface Snapshot {
  x: number; y: number; vx: number; vy: number;
  onGround: boolean; crouching: boolean; facing: number; hanging: boolean;
  camX: number; camY: number; substeps: number;
}

// Simulates `fps` rendered frames per second for TOTAL_SUBSTEPS physics steps,
// applying SCRIPT inside engine.update so inputs land on exact substeps.
function runAtFps(fps: number): Snapshot {
  const eng = new Engine();
  eng.enemies.length = 0;
  for (const prop of eng.props) prop.alive = false;
  eng.players[1].x = 58 * TILE; // park the dummy
  eng.players[1].y = FLOOR_Y; eng.players[1].onGround = true;
  const p = eng.players[0];
  p.x = 50 * TILE; p.y = FLOOR_Y; p.vx = 0; p.vy = 0;
  p.onGround = true; p.facing = 1; p.crouching = false; p.h = PLAYER_H;

  let substep = 0;
  const origUpdate = eng.update.bind(eng);
  eng.update = (dt: number) => {
    for (const s of SCRIPT) {
      if (s.substep === substep) eng.setKey(s.code, s.down);
    }
    origUpdate(dt);
    substep++;
  };

  const seconds = TOTAL_SUBSTEPS * FIXED_DT;
  const frames = Math.round(seconds * fps);
  let acc = 0;
  for (let f = 0; f < frames; f++) {
    acc = stepFixed(eng, acc, 1 / fps);
  }
  return {
    x: p.x, y: p.y, vx: p.vx, vy: p.vy,
    onGround: p.onGround, crouching: p.crouching,
    facing: p.facing, hanging: p.hanging,
    camX: eng.camX, camY: eng.camY, substeps: substep,
  };
}

console.log('Case 1: same inputs -> same positions at 30/60/144 FPS');
const runs = [30, 60, 144].map(fps => ({ fps, s: runAtFps(fps) }));
for (const { fps, s } of runs) {
  check(`${fps} FPS ran exactly ${TOTAL_SUBSTEPS} physics steps`, s.substeps === TOTAL_SUBSTEPS, `substeps=${s.substeps}`);
}
const ref = runs[1].s; // 60 FPS reference
for (const { fps, s } of runs) {
  const same =
    s.x === ref.x && s.y === ref.y && s.vx === ref.vx && s.vy === ref.vy &&
    s.onGround === ref.onGround && s.crouching === ref.crouching &&
    s.facing === ref.facing && s.hanging === ref.hanging &&
    s.camX === ref.camX && s.camY === ref.camY;
  check(`${fps} FPS matches 60 FPS positions exactly`, same,
    `x=${s.x.toFixed(2)} y=${s.y.toFixed(2)} vx=${s.vx.toFixed(2)} vy=${s.vy.toFixed(2)} ground=${s.onGround} crouch=${s.crouching} cam=(${s.camX.toFixed(1)},${s.camY.toFixed(1)})`);
}
// Sanity: the script actually moved the player (walk + jump + crouch happened).
check('script exercised movement', ref.x > 50 * TILE + 50 && ref.x < 58 * TILE,
  `x=${ref.x.toFixed(1)} y=${ref.y.toFixed(1)}`);

console.log('Case 2: elapsed time is capped at 0.1 s per frame');
{
  const eng = new Engine();
  eng.enemies.length = 0;
  for (const prop of eng.props) prop.alive = false;
  eng.players[1].x = 58 * TILE;
  let steps = 0;
  const orig = eng.update.bind(eng);
  eng.update = (dt: number) => { steps++; orig(dt); };
  // One rendered frame after a 0.5 s stall: capped to MAX_FRAME_ELAPSED.
  let acc = stepFixed(eng, 0, 0.5);
  const cappedSteps = Math.round(MAX_FRAME_ELAPSED / FIXED_DT); // 6
  check('0.5 s stall runs only the capped steps', steps === cappedSteps, `steps=${steps} expected=${cappedSteps}`);
  // A normal 60 FPS frame still runs exactly one step.
  steps = 0;
  acc = stepFixed(eng, acc, 1 / 60);
  check('60 FPS frame runs one step', steps === 1, `steps=${steps}`);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
