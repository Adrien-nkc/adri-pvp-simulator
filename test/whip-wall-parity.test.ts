// Formerly equal launches and arcs. Phase 3 measures 0.075 for the
// caveman and 0.100 for the dummy, directed away from the attacker's centre.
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
  rebound?: number;
  hitVX: number;
  hitVY: number;
  phase: string;
  dx: number;   // tiles traveled from the hit frame
  rise: number; // tiles popped up
  endY: number;
  stunT: number;
  grounded: number;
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
  // whip phase before contact. Already-stunned targets still receive the impulse.
  t.stunT = 6;
  eng.blood.length = 0;

  let hitX: number | null = null;
  let hitY: number | null = null;
  let minY = t.y;
  const res: RunResult = { hitVX: 0, hitVY: 0, phase: '?', dx: 0, rise: 0, endY: 0, stunT: 0, grounded: 0, hp: 0, alive: true };

  eng.setKey('KeyJ', true);
  for (let i = 0; i < 180; i++) {
    const incoming = t.vx;
    // Stun only counts down on grounded physics frames; count them pre-update
    // because tickStun reads the onGround left over from the previous step.
    if (t.onGround) res.grounded++;
    eng.update(DT);
    if (hitX !== null && incoming * t.vx < 0) res.rebound = -t.vx / incoming;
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
  const away = label.startsWith('wall=left') ? 1 : -1;
  // In flush overlap the wider caveman's centre is on the open side.
  // The dummy's centre coincides with the player, so facing breaks the tie.
  const intoWall = label.endsWith('toward overlap');
  check(`${label}: weighted horizontal impulse`,
    Math.abs(c.hitVX * DT / TILE - away * .075) < 1e-8 &&
    Math.abs(d.hitVX * DT / TILE - (intoWall ? -away : away) * .1) < 1e-8);
  check(`${label}: weighted vertical impulse`,
    Math.abs(c.hitVY * DT / TILE + .075) < 1e-8 && Math.abs(d.hitVY * DT / TILE + .1) < 1e-8);
  check(`${label}: weighted travel and rebound`, Math.abs(c.dx * away - 1.2) < 1e-4 &&
    Math.abs(d.dx * away - (intoWall ? .46 : 2.185)) < 1e-4 &&
    c.rebound === undefined && d.rebound === (intoWall ? .25 : undefined));
  check(`${label}: weighted rise`, Math.abs(c.rise - .245) < 1e-4 && Math.abs(d.rise - .45) < 1e-4);
  check(`${label}: endY matches`, Math.abs(c.endY - d.endY) < 1e-4, `c=${c.endY.toFixed(4)} d=${d.endY.toFixed(4)}`);
  // Measured S2 rule: stun_timer freezes while airborne, so the two bodies
  // keep different remainders after different arcs. Both started at 6s and
  // only lose one frame per grounded step.
  check(`${label}: stunT frozen while airborne`,
    Math.abs(c.stunT - (6 - c.grounded * DT)) < 1e-6 &&
    Math.abs(d.stunT - (6 - d.grounded * DT)) < 1e-6,
    `c=${c.stunT.toFixed(4)}/${c.grounded}g d=${d.stunT.toFixed(4)}/${d.grounded}g`);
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
      check(`${label}: launched airborne`, c.rise >= 0.245 - 1e-8 && d.rise >= .45 - 1e-8, `rise=${c.rise.toFixed(2)}`);
    }
  }
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
