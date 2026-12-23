// Whip wall parity: player flush against the under-platform block whips a
// target that overlaps, sits near, or sits far on the open side. The caveman
// and the dummy must get the same knockback (direction, distance, height, stun)
// for every combination of wall side, facing, and target spot.
// Run: npx rolldown test/whip-wall-parity.test.ts --platform node -o test/.build/whip-wall-parity.test.mjs && node test/.build/whip-wall-parity.test.mjs

import { Engine, getWhipPhase } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE, PLAYER_W } from '../src/game/types';

const DT = 1 / 60;
const FLOOR_Y = CONFIG.groundTopRow * TILE;
const BLOCK_L = 42 * TILE; // left face of the 2-block pillar (x = 42..45, rows 30..31)
const BLOCK_R = 46 * TILE; // right face

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

type Which = 'caveman' | 'dummy';
type WallSide = 'left' | 'right';
type Spot = 'overlap' | 'near' | 'far';

interface RunResult {
  hitVX: number;
  hitVY: number;
  phase: string;
  dx: number;   // tiles traveled from the hit frame
  rise: number; // tiles popped up
  endY: number;
  stunT: number;
  hp: number;
  alive: boolean;
}

function runScenario(which: Which, wall: WallSide, facing: 1 | -1, spot: Spot): RunResult {
  const eng = new Engine();
  const p = eng.players[0];
  const caveman = eng.enemies[0];
  const dummy = eng.players[1];
  for (const prop of eng.props) prop.alive = false;
  const t: any = which === 'caveman' ? caveman : dummy;
  const other: any = which === 'caveman' ? dummy : caveman;
  other.x = 58 * TILE; other.y = FLOOR_Y; other.onGround = true; other.vx = 0; other.vy = 0;
  if (which === 'caveman') { caveman.facing = 1; caveman.charging = false; }

  // Player flush against the block: wall on the left -> right face, on the right -> left face.
  p.x = wall === 'left' ? BLOCK_R : BLOCK_L - PLAYER_W;
  p.y = FLOOR_Y; p.vx = 0; p.vy = 0; p.onGround = true;
  p.facing = facing; p.whipT = 0; p.whipCd = 0; p.whipHits.clear(); p.crouching = false;

  // Target's wall-side edge aligns with the
  // player's for 'overlap'; near/far sit on the open floor with a gap.
  if (spot === 'overlap') {
    t.x = wall === 'left' ? p.x : p.x + p.w - t.w;
  } else {
    const gap = (spot === 'near' ? 0.4 : 0.6) * TILE;
    t.x = wall === 'left' ? p.x + p.w + gap : p.x - t.w - gap;
  }
  t.y = FLOOR_Y; t.vx = 0; t.vy = 0; t.onGround = true; t.hp = 3; t.alive = true;
  // Freeze both targets so the caveman's patrol AI can't drift into a different
  // whip phase before contact; the already-stunned path still runs applyKnockback.
  t.stunT = 6;
  eng.blood.length = 0;

  let hitX: number | null = null;
  let hitY: number | null = null;
  let minY = t.y;
  const res: RunResult = { hitVX: 0, hitVY: 0, phase: '?', dx: 0, rise: 0, endY: 0, stunT: 0, hp: 0, alive: true };

  eng.setKey('KeyJ', true);
  for (let i = 0; i < 180; i++) {
    eng.update(DT);
    if (i === 0) eng.setKey('KeyJ', false);
    if (hitX === null && p.whipHits.size > 0) {
      hitX = t.x; hitY = t.y;
      res.hitVX = t.vx; res.hitVY = t.vy; res.phase = getWhipPhase(p);
    }
    if (hitX !== null) minY = Math.min(minY, t.y);
  }
  res.dx = hitX === null ? 0 : (t.x - hitX) / TILE;
  res.rise = hitY === null ? 0 : (hitY - minY) / TILE;
  res.endY = (FLOOR_Y - t.y) / TILE;
  res.stunT = t.stunT; res.hp = t.hp; res.alive = t.alive;
  return res;
}

function assertParity(label: string, c: RunResult, d: RunResult) {
  check(`${label}: was hit`, c.hitVX !== 0 || c.hitVY !== 0, `c vx=${c.hitVX} vy=${c.hitVY}`);
  check(`${label}: hit vx matches (caveman=${c.hitVX.toFixed(0)}, dummy=${d.hitVX.toFixed(0)})`,
    Math.abs(c.hitVX - d.hitVX) < 1e-4, `c=${c.hitVX} d=${d.hitVX}`);
  check(`${label}: hit vy matches`, Math.abs(c.hitVY - d.hitVY) < 1e-4, `c=${c.hitVY} d=${d.hitVY}`);
  check(`${label}: dx matches (caveman=${c.dx.toFixed(3)}, dummy=${d.dx.toFixed(3)})`,
    Math.abs(c.dx - d.dx) < 1e-4, `c=${c.dx.toFixed(4)} d=${d.dx.toFixed(4)}`);
  check(`${label}: rise matches`, Math.abs(c.rise - d.rise) < 1e-4, `c=${c.rise.toFixed(4)} d=${d.rise.toFixed(4)}`);
  check(`${label}: endY matches`, Math.abs(c.endY - d.endY) < 1e-4, `c=${c.endY.toFixed(4)} d=${d.endY.toFixed(4)}`);
  check(`${label}: stunT matches`, Math.abs(c.stunT - d.stunT) < 1e-4, `c=${c.stunT.toFixed(4)} d=${d.stunT.toFixed(4)}`);
  check(`${label}: hp/alive match`, c.hp === d.hp && c.alive === d.alive, `c=${c.hp}/${c.alive} d=${d.hp}/${d.alive}`);
}

const walls: WallSide[] = ['left', 'right'];
const spots: Spot[] = ['overlap', 'near', 'far'];

// facing: 'toward' = looking at the wall, 'away' = looking into open floor.
for (const wall of walls) {
  for (const mode of ['toward', 'away'] as const) {
    const facing: 1 | -1 = (wall === 'left') === (mode === 'toward') ? -1 : 1;
    for (const spot of spots) {
      const label = `wall=${wall} ${mode} ${spot}`;
      const c = runScenario('caveman', wall, facing, spot);
      const d = runScenario('dummy', wall, facing, spot);
      assertParity(label, c, d);
      // Sanity: the target must actually have been launched (hit registered).
      check(`${label}: launched airborne`, c.rise >= 0.4, `rise=${c.rise.toFixed(2)}`);
    }
  }
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
