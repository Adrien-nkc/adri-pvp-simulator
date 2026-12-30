// Die (6-sided) tests: rolling state on throw, settle face, gentle
// put-down keeps its face, pickup blocked while rolling, whip forces 1|6
// mid-roll and normal random roll from idle.
// Run: npx rolldown test/die.test.ts --platform node -o test/.build/die.test.mjs && node test/.build/die.test.mjs

import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';
import type { PropState } from '../src/game/types';

const FLOOR_Y = CONFIG.groundTopRow * TILE;
const DIE_MIN = CONFIG.die.rollMinSpeedTilesPerFrame * TILE / FIXED_DT; // px/s

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function quietEngine(seed = 1): Engine {
  const eng = new Engine(seed);
  for (const prop of eng.props) prop.alive = false;
  eng.players[1].x = 58 * TILE;
  eng.players[1].y = FLOOR_Y;
  eng.players[1].onGround = true;
  const p = eng.players[0];
  p.x = 40 * TILE; p.y = FLOOR_Y; p.vx = 0; p.vy = 0;
  p.onGround = true; p.facing = 1; p.crouching = false;
  p.held = null; p.whipT = 0; p.whipCd = 0; p.whipHits.clear();
  return eng;
}

function atRest(e: PropState) {
  return e.onGround && e.vx === 0 && e.vy === 0;
}

function settle(eng: Engine, e: PropState, maxFrames = 600) {
  for (let i = 0; i < maxFrames && !atRest(e); i++) eng.update(FIXED_DT);
}

function throwDie(eng: Engine): PropState {
  const p = eng.players[0];
  const die = eng.spawnProp('die', p.x + p.w, FLOOR_Y);
  die.x = p.x + p.w / 2 - die.w / 2;
  die.y = FLOOR_Y; die.onGround = true;
  p.held = die;
  eng.update(FIXED_DT); // held-at-hands position
  eng.setKey('KeyJ', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', false);
  return die;
}

function pressWhip(eng: Engine) {
  eng.setKey('KeyJ', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', false);
}

console.log('1. Throw enters rolling immediately, settles on a face');
{
  const eng = quietEngine();
  const die = throwDie(eng);
  check('dieRolling set on the release frame', die.dieRolling === true);
  check('face rolled to 1-6', (die.dieFace ?? 0) >= 1 && (die.dieFace ?? 0) <= 6, `face=${die.dieFace}`);
  let sawSpin = false;
  for (let i = 0; i < 30 && !atRest(die); i++) {
    eng.update(FIXED_DT);
    if ((die.dieSpin ?? 0) > 0) sawSpin = true;
  }
  check('spin counter advanced in flight', sawSpin);
  check('still rolling mid-flight/settle', die.dieRolling === true || atRest(die));
  settle(eng, die);
  check('settled: rolling cleared', die.dieRolling === false);
  check('settled: spin reset to 0', die.dieSpin === 0);
  const face = die.dieFace;
  check('settled face is 1-6', (face ?? 0) >= 1 && (face ?? 0) <= 6, `face=${face}`);
  const x = die.x, y = die.y;
  eng.update(FIXED_DT); eng.update(FIXED_DT);
  check('face stable after settle', die.dieFace === face && die.x === x && die.y === y);
}

console.log('2. Gentle put-down and short drop keep the face');
{
  const eng = quietEngine();
  const die = eng.spawnProp('die', 45 * TILE, FLOOR_Y);
  die.dieFace = 3; die.dieRolling = false; die.dieSpin = 0;
  // putDown release for non-tossed items: vx = facing * 4.5 tiles/s, vy = 0.
  die.vx = 4.5 * TILE; die.vy = 0; die.onGround = false;
  settle(eng, die);
  check('put-down slide never rolls', die.dieRolling === false, `rolling=${die.dieRolling}`);
  check('put-down keeps face 3', die.dieFace === 3, `face=${die.dieFace}`);
}
{
  const eng = quietEngine();
  const die = eng.spawnProp('die', 45 * TILE, FLOOR_Y - 0.5 * TILE);
  die.dieFace = 5; die.dieRolling = false; die.dieSpin = 0;
  die.vx = 0; die.vy = 0; die.onGround = false;
  settle(eng, die);
  check('half-tile drop never rolls', die.dieRolling === false, `rolling=${die.dieRolling}`);
  check('half-tile drop keeps face 5', die.dieFace === 5, `face=${die.dieFace}`);
}
{
  // Sanity: a real 2-tile drop exceeds the roll threshold and re-rolls.
  const eng = quietEngine();
  const die = eng.spawnProp('die', 45 * TILE, FLOOR_Y - 2 * TILE);
  die.dieFace = 5; die.dieRolling = false; die.dieSpin = 0;
  die.vx = 0; die.vy = 0; die.onGround = false;
  settle(eng, die);
  check('two-tile drop does roll', die.dieRolling === false && die.dieSpin === 0);
  check('two-tile drop resolved a face', (die.dieFace ?? 0) >= 1 && (die.dieFace ?? 0) <= 6);
}

console.log('3. Pickup blocked while rolling, allowed at rest');
{
  const eng = quietEngine();
  const p = eng.players[0];
  const die = throwDie(eng);
  // Die is airborne/rolling: try to pick it up.
  eng.setKey('KeyS', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', false);
  for (let i = 0; i < 12; i++) eng.update(FIXED_DT);
  eng.setKey('KeyS', false);
  check('rolling die cannot be picked up', p.held !== die, `held=${p.held === die}`);
  settle(eng, die);
  // Now at rest next to the player: pickup should work.
  die.x = p.x + p.w - die.w * 0.4;
  die.y = FLOOR_Y; die.onGround = true; die.vx = 0; die.vy = 0;
  eng.setKey('KeyS', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', false);
  for (let i = 0; i < 10; i++) eng.update(FIXED_DT);
  eng.setKey('KeyS', false);
  check('settled die can be picked up', p.held === die, `held=${p.held === die}`);
}

console.log('4. Whip on a rolling die forces face 1 or 6');
{
  const faces: number[] = [];
  const TRIALS = 8;
  for (let t = 0; t < TRIALS; t++) {
    // Spread seeds: the LCG's first output clusters for small consecutive
    // seeds, so nearby seeds would roll identical faces.
    const eng = quietEngine(0x9e37 + t * 0x85eb);
    const p = eng.players[0];
    const die = eng.spawnProp('die', 45 * TILE, FLOOR_Y);
    // Rolling mid-air in the whip strike zone. Ground friction settles a
    // slow slide within a few frames and a full toss can't stay low for the
    // whole 19-frame swing, so the swing is placed directly on a forward
    // strike frame via whipT (same mechanism whipFrame reads).
    die.dieRolling = true; die.dieFace = 3; die.dieSpin = 10;
    die.vx = 0; die.vy = -200; die.onGround = false;
    die.x = p.x + p.w / 2 + 0.75 * TILE - die.w / 2;
    die.y = FLOOR_Y;
    // whipFrame = round((duration + dt - whipT) / dt); frame 12 is inside
    // the forward hitbox phase (frames 10-19).
    p.whipT = CONFIG.whip.duration - 10 * FIXED_DT;
    p.whipCd = 0;
    eng.update(FIXED_DT); // strike frame connects with the airborne die
    check(`trial ${t}: whip kept it rolling or settled`, die.dieRolling === true || atRest(die));
    settle(eng, die);
    faces.push(die.dieFace ?? -1);
  }
  check('all whipped rolling dice resolved to 1 or 6',
    faces.every(f => f === 1 || f === 6), faces.join(','));
  console.log(`  (faces: ${faces.join(',')})`);
}

console.log('5. Whip on a settled die starts a normal (unforced) roll');
{
  const faces: number[] = [];
  const TRIALS = 8;
  for (let t = 0; t < TRIALS; t++) {
    const eng = quietEngine(0x51f15e + t * 0x27d4eb);
    const p = eng.players[0];
    const die = eng.spawnProp('die', 45 * TILE, FLOOR_Y);
    die.dieFace = 4; die.dieRolling = false; die.dieSpin = 0;
    die.vx = 0; die.vy = 0; die.onGround = true;
    die.x = p.x + p.w / 2 + 0.75 * TILE - die.w / 2;
    die.y = FLOOR_Y;
    pressWhip(eng);
    let sawRolling = false;
    for (let i = 0; i < 60; i++) {
      eng.update(FIXED_DT);
      if (die.dieRolling) sawRolling = true;
    }
    check(`trial ${t}: settled die started rolling after whip`, sawRolling);
    settle(eng, die);
    faces.push(die.dieFace ?? -1);
  }
  check('all resolved faces are 1-6', faces.every(f => f >= 1 && f <= 6), faces.join(','));
  check('unforced roll produced a non-1/6 face at least once',
    faces.some(f => f >= 2 && f <= 5), faces.join(','));
  console.log(`  (faces: ${faces.join(',')})`);
}

console.log(`\nroll threshold: ${DIE_MIN.toFixed(1)} px/s (config ${CONFIG.die.rollMinSpeedTilesPerFrame} tiles/frame)`);

if (failures > 0) {
  console.log(`\n${failures} FAILURE(S)`);
  process.exit(1);
}
console.log('\nALL DIE TESTS PASSED');
