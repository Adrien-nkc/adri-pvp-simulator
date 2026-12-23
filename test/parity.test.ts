// Parity tests: caveman and dummy share the exact same whip-hit handler and body physics
// while knocked back, stunned, or dead. Also verifies dead dummy stays on one still frame.
// Run: npx rolldown test/parity.test.ts --platform node -o test/.build/parity.test.mjs && node test/.build/parity.test.mjs

import { Engine } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';

const DT = 1 / 60;
const FLOOR_Y = CONFIG.groundTopRow * TILE;
const WALL_X = 42 * TILE; // left face of 2-block pillar (x = 42..45, rows 30..31)

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

type Target = {
  x: number; y: number; vx: number; vy: number;
  w: number; h: number; onGround: boolean;
  hp: number; alive: boolean; stunT: number;
};

interface RunResult {
  dx: number;
  rise: number;
  endY: number;
  endRight: number;
  stunT: number;
  hp: number;
  alive: boolean;
  bouncedUp: boolean;
  bloodCount: number;
}

function runScenario(
  which: 'caveman' | 'dummy',
  setup: (eng: Engine, t: Target) => { playerX: number; frames: number },
): RunResult {
  const eng = new Engine();
  const p = eng.players[0];
  const caveman = eng.enemies[0];
  const dummy = eng.players[1];
  // Park the non-tested target far away and disable props.
  for (const prop of eng.props) prop.alive = false;
  if (which === 'caveman') {
    dummy.x = 58 * TILE; dummy.y = FLOOR_Y; dummy.onGround = true;
    caveman.facing = 1; caveman.charging = false;
  } else {
    caveman.x = 58 * TILE; caveman.y = FLOOR_Y; caveman.facing = 1; caveman.charging = false; caveman.onGround = true;
  }
  const t: Target = which === 'caveman' ? caveman : dummy;
  t.vx = 0; t.vy = 0; t.stunT = 0; t.alive = true;

  const { playerX, frames } = setup(eng, t);
  p.x = playerX; p.y = FLOOR_Y; p.vx = 0; p.vy = 0; p.facing = 1; p.onGround = true;
  p.whipT = 0; p.whipCd = 0; p.whipHits.clear();
  eng.blood.length = 0;

  let hitStartX: number | null = null;
  let hitStartY: number | null = null;
  let minY = t.y;
  let bouncedUp = false;
  let sawFallingAfterPeak = false;
  let prevVy = 0;
  let bloodCount = 0;

  eng.setKey('KeyJ', true);
  for (let i = 0; i < frames; i++) {
    eng.update(DT);
    if (i === 0) eng.setKey('KeyJ', false);
    if (hitStartX === null && p.whipHits.size > 0) {
      hitStartX = t.x;
      hitStartY = t.y;
      bloodCount = eng.blood.length;
    }
    if (hitStartX !== null) {
      minY = Math.min(minY, t.y);
      if (t.vy > 0) sawFallingAfterPeak = true;
      if (sawFallingAfterPeak && prevVy > 0 && t.vy < 0) bouncedUp = true;
      prevVy = t.vy;
    }
  }

  return {
    dx: hitStartX === null ? 0 : (t.x - hitStartX) / TILE,
    rise: hitStartY === null ? 0 : (hitStartY - minY) / TILE,
    endY: (FLOOR_Y - t.y) / TILE,
    endRight: (t.x + t.w) / TILE,
    stunT: t.stunT,
    hp: t.hp,
    alive: t.alive,
    bouncedUp,
    bloodCount,
  };
}

function assertParity(label: string, c: RunResult, d: RunResult, opts?: { checkRight?: boolean }) {
  check(`${label}: dx matches (caveman=${c.dx.toFixed(3)}, dummy=${d.dx.toFixed(3)})`,
    Math.abs(c.dx - d.dx) < 1e-4, `c=${c.dx.toFixed(4)} d=${d.dx.toFixed(4)}`);
  check(`${label}: rise matches (caveman=${c.rise.toFixed(3)}, dummy=${d.rise.toFixed(3)})`,
    Math.abs(c.rise - d.rise) < 1e-4, `c=${c.rise.toFixed(4)} d=${d.rise.toFixed(4)}`);
  check(`${label}: endY matches`, Math.abs(c.endY - d.endY) < 1e-4, `c=${c.endY.toFixed(4)} d=${d.endY.toFixed(4)}`);
  check(`${label}: stunT matches`, Math.abs(c.stunT - d.stunT) < 1e-4, `c=${c.stunT.toFixed(4)} d=${d.stunT.toFixed(4)}`);
  check(`${label}: alive matches`, c.alive === d.alive, `c=${c.alive} d=${d.alive}`);
  check(`${label}: floor bounce matches`, c.bouncedUp === d.bouncedUp, `c=${c.bouncedUp} d=${d.bouncedUp}`);
  check(`${label}: blood count matches`, c.bloodCount === d.bloodCount, `c=${c.bloodCount} d=${d.bloodCount}`);
  if (opts?.checkRight) {
    check(`${label}: both stopped at wall`, Math.abs(c.endRight - 42) < 1e-4 && Math.abs(d.endRight - 42) < 1e-4,
      `cRight=${c.endRight.toFixed(4)} dRight=${d.endRight.toFixed(4)}`);
  }
}

// --- Case 1: Open ground ---
{
  console.log('Case 1: open ground parity');
  const setup = (_eng: Engine, t: Target) => {
    t.x = 32 * TILE; t.y = FLOOR_Y; t.onGround = true; t.hp = 3;
    return { playerX: 30.8 * TILE, frames: 120 };
  };
  const c = runScenario('caveman', setup);
  const d = runScenario('dummy', setup);
  assertParity('open ground', c, d);
  check('open ground: rises ~0.5 block and moves ~3 blocks', c.rise >= 0.4 && c.rise <= 0.55 && c.dx >= 2.6 && c.dx <= 3.4,
    `rise=${c.rise.toFixed(2)} dx=${c.dx.toFixed(2)}`);
}

// --- Case 2: Wall behind ---
{
  console.log('Case 2: wall behind parity');
  const setup = (_eng: Engine, t: Target) => {
    t.x = WALL_X - t.w; t.y = FLOOR_Y; t.onGround = true; t.hp = 3;
    return { playerX: WALL_X - t.w - 1.2 * TILE, frames: 90 };
  };
  const c = runScenario('caveman', setup);
  const d = runScenario('dummy', setup);
  assertParity('wall behind', c, d, { checkRight: true });
  check('wall behind: both pop up ~0.5 block and do not pass wall',
    c.rise >= 0.4 && c.rise <= 0.55 && d.rise >= 0.4 && d.rise <= 0.55 && c.endRight <= 42 + 1e-4 && d.endRight <= 42 + 1e-4,
    `cRise=${c.rise.toFixed(2)} dRise=${d.rise.toFixed(2)} cRight=${c.endRight.toFixed(3)} dRight=${d.endRight.toFixed(3)}`);
}

// --- Case 3: Midair ---
{
  console.log('Case 3: midair parity');
  const setup = (_eng: Engine, t: Target) => {
    t.x = 32 * TILE; t.y = FLOOR_Y - 1.0 * TILE; t.onGround = false; t.hp = 3;
    return { playerX: 30.8 * TILE, frames: 140 };
  };
  const c = runScenario('caveman', setup);
  const d = runScenario('dummy', setup);
  assertParity('midair', c, d);
  check('midair: travels ~5 blocks', c.dx >= 4.5 && c.dx <= 5.5, `dx=${c.dx.toFixed(2)}`);
}

// --- Case 4: Already stunned ---
{
  console.log('Case 4: already stunned parity');
  const setup = (_eng: Engine, t: Target) => {
    t.x = 32 * TILE; t.y = FLOOR_Y; t.onGround = true; t.hp = 2; t.stunT = 3.0;
    return { playerX: 30.8 * TILE, frames: 90 };
  };
  const c = runScenario('caveman', setup);
  const d = runScenario('dummy', setup);
  assertParity('already stunned', c, d);
  check('already stunned: no damage and no blood', c.hp === 2 && d.hp === 2 && c.bloodCount === 0 && d.bloodCount === 0);
}

// --- Case 5: Killing hit ---
{
  console.log('Case 5: killing hit parity');
  const setup = (_eng: Engine, t: Target) => {
    t.x = 32 * TILE; t.y = FLOOR_Y; t.onGround = true; t.hp = 1;
    return { playerX: 30.8 * TILE, frames: 120 };
  };
  const c = runScenario('caveman', setup);
  const d = runScenario('dummy', setup);
  assertParity('killing hit', c, d);
  check('killing hit: both dead with blood and arc', !c.alive && !d.alive && c.bloodCount > 0 && c.rise >= 0.4);
}

// --- Case 6: Corpse ---
{
  console.log('Case 6: corpse parity');
  const setup = (_eng: Engine, t: Target) => {
    t.x = 32 * TILE; t.y = FLOOR_Y; t.onGround = true; t.hp = 0; t.alive = false; t.stunT = 0;
    return { playerX: 30.8 * TILE, frames: 120 };
  };
  const c = runScenario('caveman', setup);
  const d = runScenario('dummy', setup);
  assertParity('corpse', c, d);
  check('corpse: pushed with bounce and no blood', !c.alive && !d.alive && c.dx >= 2.6 && c.bloodCount === 0);
}

// --- Case 7: Dead dummy stays on ONE still frame over 2 seconds of resting (+ one airborne frame) ---
{
  console.log('Case 7: dead dummy single still frame (resting 2s + airborne)');
  const eng = new Engine();
  const dummy = eng.players[1];
  eng.players[0].x = 8 * TILE; // keep the human left of the dummy so "rightmost draw" is the dummy
  dummy.x = 32 * TILE; dummy.y = FLOOR_Y; dummy.alive = false; dummy.hp = 0; dummy.stunT = 0; dummy.onGround = true;
  const imgs: RenderImages = {
    player: { naturalWidth: 2048 } as HTMLImageElement,
    floor: { naturalWidth: 1536 } as HTMLImageElement,
    border: { naturalWidth: 1024 } as HTMLImageElement,
    caveman: { naturalWidth: 1024 } as HTMLImageElement,
    items: { naturalWidth: 2048 } as HTMLImageElement,
    blood: { naturalWidth: 1024 } as HTMLImageElement,
    bg: { naturalWidth: 512 } as HTMLImageElement,
  };
  const captureDummyFrame = (nowSec: number): string => {
    const playerDraws: Array<{ dx: number; cell: string }> = [];
    const ctx = {
      globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
      setTransform() {}, fillRect() {}, strokeRect() {},
      save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
      translate() {}, scale() {},
      drawImage(img: unknown, sx: number, sy: number, _sw: number, _sh: number, dx: number) {
        if (img === imgs.player) playerDraws.push({ dx, cell: `${sx / 128},${sy / 128}` });
      },
    } as unknown as CanvasRenderingContext2D;
    renderScene(ctx, eng, imgs, 1280, 720, 1, nowSec);
    // Dummy is at x=32*TILE (rightmost of the two characters).
    playerDraws.sort((a, b) => b.dx - a.dx);
    return playerDraws[0]?.cell ?? 'none';
  };

  const groundFrames = new Set<string>();
  for (let i = 0; i <= 120; i++) {
    eng.update(DT);
    groundFrames.add(captureDummyFrame(i * DT));
  }
  check('dead dummy resting 2s stays on exactly one still frame (2,1)',
    groundFrames.size === 1 && groundFrames.has('2,1'),
    `frames=${[...groundFrames].join(' ')}`);

  dummy.onGround = false;
  dummy.y = FLOOR_Y - 3 * TILE;
  const airFrames = new Set<string>();
  for (let i = 0; i < 6; i++) {
    airFrames.add(captureDummyFrame(i * 0.2));
  }
  check('dead dummy airborne stays on exactly one still frame (2,2)',
    airFrames.size === 1 && airFrames.has('2,2'),
    `frames=${[...airFrames].join(' ')}`);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
