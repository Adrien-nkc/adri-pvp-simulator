// Tests for player fall damage/bounce tiers, ledge-grab cancel, and camera look ease-in.
// Run: npx rolldown test/fall-damage.test.ts --platform node -o test/.build/fall-damage.test.mjs && node test/.build/fall-damage.test.mjs

import { Engine } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';

const DT = 1 / 60;
const TILE_TOL = 0.05;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

// Build a tall open shaft so straight drops up to 34 tiles work cleanly.
function makeTallShaft(floorRow = 40) {
  const eng = new Engine();
  eng.enemies.length = 0;
  for (const prop of eng.props) prop.alive = false;
  // Expand level height in-place for tall falls (32+ tiles) without altering engine level builder.
  const w = eng.level.w;
  const newH = floorRow + 2;
  const solid = new Uint8Array(w * newH);
  for (let x = 0; x < w; x++) {
    solid[x] = 1; // ceiling row 0
    solid[x + floorRow * w] = 1;
    solid[x + (floorRow + 1) * w] = 1;
  }
  for (let y = 0; y < newH; y++) {
    solid[y * w] = 1;
    solid[w - 1 + y * w] = 1;
  }
  (eng.level as { h: number; solid: Uint8Array }).h = newH;
  (eng.level as { h: number; solid: Uint8Array }).solid = solid;
  eng.players[1].x = 58 * TILE;
  eng.players[1].y = floorRow * TILE;
  eng.players[1].onGround = true;
  return { eng, floorY: floorRow * TILE };
}

function runStraightDrop(dropTiles: number, startHp = 10) {
  const { eng, floorY } = makeTallShaft(40);
  const p = eng.players[0];
  p.x = 30 * TILE;
  p.y = floorY - dropTiles * TILE;
  p.prevX = p.x;
  p.prevY = p.y;
  p.vx = 0;
  p.vy = 0;
  p.onGround = false;
  p.walkOff = false;
  p.jumping = false;
  p.airFrames = 1;
  p.fallDistance = 0;
  p.hp = startHp;
  p.maxHp = Math.max(startHp, 10);
  p.alive = true;
  p.stunT = 0;
  eng.blood.length = 0;

  let hitFrame = -1;
  let hpAtHit = startHp;
  let stunAtHit = 0;
  let bounceVyAtHit = 0;
  let bounced = false;
  let minYAfterHit = floorY;
  let bloodAtHit = 0;

  for (let f = 1; f <= 220; f++) {
    eng.update(DT);
    if (hitFrame === -1 && p.y === floorY && (p.onGround || p.vy <= 0)) {
      hitFrame = f;
      hpAtHit = p.hp;
      stunAtHit = Math.round(p.stunT / DT);
      bounceVyAtHit = -p.vy / (TILE * 60);
      bounced = p.vy < 0 && !p.onGround;
      bloodAtHit = eng.blood.length;
    } else if (hitFrame !== -1 && f <= hitFrame + 60) {
      minYAfterHit = Math.min(minYAfterHit, p.y);
      if (p.vy > 0 && minYAfterHit < floorY && f > hitFrame + 2) {
        // Track first bounce apex only (stop before secondary floor bounce).
        if (p.y >= floorY - 1e-6) break;
      }
    }
  }
  return {
    damage: startHp - hpAtHit,
    hpAtHit,
    alive: p.alive,
    stunFrames: stunAtHit,
    bounced,
    bounceVy: bounceVyAtHit,
    riseTiles: (floorY - minYAfterHit) / TILE,
    bloodAtHit,
    fallDistanceLeft: p.fallDistance,
  };
}

// --- 1. Straight drop tiers ---
{
  console.log('Test 1: fall damage and bounce tiers');
  const r7 = runStraightDrop(7);
  check('7 tiles: 0 damage, no bounce, no stun, no blood',
    r7.damage === 0 && !r7.bounced && r7.stunFrames === 0 && r7.bloodAtHit === 0,
    JSON.stringify(r7));

  for (const h of [8, 12]) {
    const r = runStraightDrop(h);
    check(`${h} tiles: 1 damage, 100f stun, blood`, r.damage === 1 && r.stunFrames === 100 && r.bloodAtHit > 0, JSON.stringify(r));
    check(`${h} tiles: bounce vy=0.10 rises ~0.45 tiles`,
      r.bounced && Math.abs(r.bounceVy - 0.10) < 0.005 && Math.abs(r.riseTiles - 0.45) <= TILE_TOL,
      `vy=${r.bounceVy.toFixed(4)} rise=${r.riseTiles.toFixed(3)}`);
  }

  for (const h of [16, 23]) {
    const r = runStraightDrop(h);
    check(`${h} tiles: 2 damage, 100f stun, blood`, r.damage === 2 && r.stunFrames === 100 && r.bloodAtHit > 0, JSON.stringify(r));
    check(`${h} tiles: bounce vy=0.18 rises ~1.53 tiles`,
      r.bounced && Math.abs(r.bounceVy - 0.18) < 0.005 && Math.abs(r.riseTiles - 1.53) <= TILE_TOL,
      `vy=${r.bounceVy.toFixed(4)} rise=${r.riseTiles.toFixed(3)}`);
  }

  for (const h of [24, 31]) {
    // Player with 4 HP (max): lethal fall must hit hp=0 AND still bounce ~3.00 tiles!
    const r = runStraightDrop(h, 4);
    check(`${h} tiles (4 HP): lethal (hp=0, !alive), 4 damage, blood`,
      r.hpAtHit === 0 && !r.alive && r.damage === 4 && r.bloodAtHit > 0, JSON.stringify(r));
    check(`${h} tiles (4 HP): lethal bounce vy=0.25 rises ~3.00 tiles`,
      r.bounced && Math.abs(r.bounceVy - 0.25) < 0.005 && Math.abs(r.riseTiles - 3.00) <= TILE_TOL,
      `vy=${r.bounceVy.toFixed(4)} rise=${r.riseTiles.toFixed(3)}`);
  }

  const r32 = runStraightDrop(32, 99);
  check('32 tiles: 99 damage (kills) and NO bounce',
    r32.damage === 99 && r32.hpAtHit === 0 && !r32.alive && !r32.bounced && r32.bloodAtHit > 0,
    JSON.stringify(r32));
}

// --- 2. Catching a ledge cancels fall damage ---
{
  console.log('Test 2: catching a ledge cancels fall damage');
  const { eng, floorY } = makeTallShaft(40);
  // Put a ledge at row 34, col 31 (top = 34*TILE).
  eng.level.solid[31 + 34 * eng.level.w] = 1;
  const p = eng.players[0];
  p.x = 31 * TILE - p.w;
  p.y = 4 * TILE; // 30-tile drop down to the ledge
  p.prevX = p.x; p.prevY = p.y;
  p.facing = 1; p.onGround = false; p.hp = 4; p.maxHp = 4; p.alive = true;
  let grabbed = false;
  for (let i = 0; i < 120; i++) {
    eng.update(DT);
    if (p.hanging) { grabbed = true; break; }
  }
  check('caught the ledge after long fall', grabbed, `hanging=${p.hanging} y=${p.y / TILE}`);
  check('fallDistance reset to 0 on ledge grab', p.fallDistance === 0, `fall=${p.fallDistance}`);
  // Now drop off the ledge (S+Space) onto the floor 6 tiles below -> zero damage!
  eng.setKey('KeyS', true);
  eng.setKey('Space', true);
  eng.update(DT);
  eng.setKey('Space', false);
  eng.setKey('KeyS', false);
  for (let i = 0; i < 80; i++) eng.update(DT);
  check('no fall damage after dropping from ledge to floor', p.hp === 4 && p.alive && p.y === floorY,
    `hp=${p.hp} alive=${p.alive} y=${p.y / TILE}`);
}

// --- 3. Camera look pan: 0.2s duration, quadratic ease-in, smooth release ---
{
  console.log('Test 3: camera look pan speed (0.2s), quadratic ease-in, smooth release');
  const eng = new Engine();
  const p = eng.players[0];
  p.x = 30 * TILE; p.y = 24 * TILE; p.vx = 0; p.vy = 0; p.onGround = true;
  for (let i = 0; i < 20; i++) eng.update(DT);
  const camY0 = eng.camY;
  eng.setKey('KeyS', true);
  // Wait through lookDelay (0.5s = 30 frames).
  for (let i = 0; i < 30; i++) eng.update(DT);
  // Capture first 12 pan frames (0.2s = 12 frames at 60 Hz).
  const deltas: number[] = [];
  for (let i = 1; i <= 12; i++) {
    const prev = eng.camY;
    eng.update(DT);
    deltas.push(eng.camY - prev);
  }
  const totalPan = eng.camY - camY0;
  check('CONFIG.lookPanTime is 0.2s (50% faster than 0.3s)', CONFIG.lookPanTime === 0.2);
  check('reaches full lookPanTiles in 0.2s (12 frames)',
    Math.abs(totalPan - CONFIG.lookPanTiles * TILE) < 0.5,
    `pan=${totalPan.toFixed(2)} expected=${CONFIG.lookPanTiles * TILE}`);
  check('uses quadratic ease-in (later frame moves faster than early frame)',
    deltas[deltas.length - 1] > deltas[0] * 5,
    `first=${deltas[0].toFixed(3)} last=${deltas[deltas.length - 1].toFixed(3)}`);

  // Release mid-return / from full pan: verify zero jump and smooth ease-in back to camY0.
  eng.setKey('KeyS', false);
  const beforeRelease = eng.camY;
  eng.update(DT);
  const firstRetStep = Math.abs(eng.camY - beforeRelease);
  check('release has no jump in position (small first step)', firstRetStep < 5, `step=${firstRetStep.toFixed(3)}`);
  for (let i = 0; i < 5; i++) eng.update(DT);
  // Redirect back to holding S mid-return: must not jump!
  const beforeRedirect = eng.camY;
  eng.update(DT);
  const midStep = Math.abs(eng.camY - beforeRedirect);
  check('return eases smoothly toward center', midStep > firstRetStep && midStep < CONFIG.lookPanTiles * TILE * 0.5,
    `first=${firstRetStep.toFixed(3)} mid=${midStep.toFixed(3)}`);
  for (let i = 0; i < 12; i++) eng.update(DT);
  check('returns cleanly to base camY', Math.abs(eng.camY - camY0) < 0.5, `camY=${eng.camY} camY0=${camY0}`);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
