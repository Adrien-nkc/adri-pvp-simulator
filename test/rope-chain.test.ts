// Regression tests for continuous climbing across overlapping/touching rope chains.
// Run: npx rolldown test/rope-chain.test.ts --platform node -o test/.build/rope-chain.test.mjs && node test/.build/rope-chain.test.mjs

import { Engine } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE, type RopeState } from '../src/game/types';

const DT = 1 / 60;
const SEG = CONFIG.rope.segmentHeight * TILE;
const MAX_CLIMB_VY = CONFIG.rope.climbMax * TILE * 60;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function makeRoom() {
  const eng = new Engine();
  eng.enemies.length = 0;
  for (const prop of eng.props) prop.alive = false;
  // Clear upper platform so the shaft at col 30 is completely open.
  for (let y = 1; y < CONFIG.groundTopRow; y++) {
    for (let x = 1; x < CONFIG.levelTilesX - 1; x++) {
      eng.level.solid[x + y * eng.level.w] = 0;
    }
  }
  eng.players[1].x = 58 * TILE;
  eng.players[1].y = CONFIG.groundTopRow * TILE;
  eng.players[1].onGround = true;
  return eng;
}

function addRope(eng: Engine, id: number, col: number, topRow: number, segments: number): RopeState {
  const rope: RopeState = {
    id,
    x: (col + 0.5) * TILE,
    top: topRow * TILE,
    bottom: (topRow + segments) * TILE,
    segments,
    ageFrames: 100,
    complete: true,
  };
  eng.ropes.push(rope);
  return rope;
}

function attach(eng: Engine, rope: RopeState, yTiles: number) {
  const p = eng.players[0];
  p.x = rope.x - p.w / 2;
  p.y = yTiles * TILE;
  p.prevX = p.x;
  p.prevY = p.y;
  p.vx = 0;
  p.vy = 0;
  p.onGround = false;
  p.hanging = false;
  p.onRope = rope.id;
  return p;
}

function climbDirection(eng: Engine, key: 'KeyW' | 'KeyS', maxFrames: number) {
  const p = eng.players[0];
  const seenRopes = new Set<number>([p.onRope!]);
  let minAbsVyAfterRamp = Infinity;
  let detached = false;
  eng.setKey(key, true);
  for (let f = 1; f <= maxFrames; f++) {
    const prevY = p.y;
    eng.update(DT);
    // Record the first release, so a premature drop at a joint fails the
    // exact endpoint check even if the player falls past the bottom later.
    if (p.onRope == null) {
      detached = true;
      break;
    }
    seenRopes.add(p.onRope);
    if (f > 5 && Math.abs(p.y - prevY) > 1e-4 && f < maxFrames) {
      // Track speed only before hitting the very end of the chain.
      if (p.vy !== 0) minAbsVyAfterRamp = Math.min(minAbsVyAfterRamp, Math.abs(p.vy));
    }
  }
  eng.setKey(key, false);
  return { seenRopes, minAbsVyAfterRamp, detached, y: p.y, vy: p.vy, onRope: p.onRope };
}

// --- 1. Two overlapping ropes (UP and DOWN) ---
{
  console.log('Test 1: overlapping ropes (UP and DOWN)');
  const eng = makeRoom();
  const top = addRope(eng, 100, 30, 10, 7);    // rows 10..17
  const bot = addRope(eng, 101, 30, 15, 7);    // rows 15..22 (overlaps 15..17)
  const p = attach(eng, bot, 20);
  const up = climbDirection(eng, 'KeyW', 200);
  check('UP climbs straight to true chain top (top + 1 segment)',
    !up.detached && Math.abs(up.y - (top.top + SEG)) < 1e-4,
    `y=${up.y / TILE} expected=${(top.top + SEG) / TILE} detached=${up.detached}`);
  check('UP switches onRope to top rope', up.onRope === top.id && up.seenRopes.has(bot.id),
    `onRope=${up.onRope} seen=${[...up.seenRopes].join(',')}`);
  check('UP keeps full climb speed across overlap (no stop)', up.minAbsVyAfterRamp >= MAX_CLIMB_VY - 1e-3,
    `minVy=${up.minAbsVyAfterRamp} max=${MAX_CLIMB_VY}`);
  check('UP stops cleanly at chain top (vy=0)', up.vy === 0, `vy=${up.vy}`);

  const down = climbDirection(eng, 'KeyS', 220);
  // The old feet-at-tip check dropped the player one hitbox height early.
  check('DOWN releases when the player top reaches the true chain bottom',
    down.detached && Math.abs(down.y - p.h - bot.bottom) < 1e-4,
    `top=${(down.y - p.h) / TILE} expected=${bot.bottom / TILE}`);
  check('DOWN switches back to bottom rope before release', down.seenRopes.has(bot.id));
  check('DOWN releases cleanly at chain bottom (vy=0)', down.vy === 0 && p.onRope === null, `vy=${down.vy}`);
  eng.update(DT);
  check('gravity resumes without input after leaving the chain',
    p.onRope === null && Math.abs(p.y - p.h - bot.bottom - .01 * TILE) < 1e-4);
}

// --- 2. Two exactly touching ropes (UP and DOWN) ---
{
  console.log('Test 2: exactly touching ropes (no overlap, no gap)');
  const eng = makeRoom();
  const top = addRope(eng, 200, 30, 10, 5);    // rows 10..15
  const bot = addRope(eng, 201, 30, 15, 5);    // rows 15..20 (touches at 15)
  const p = attach(eng, bot, 19);
  const up = climbDirection(eng, 'KeyW', 180);
  check('UP crosses exact touching joint to chain top',
    !up.detached && Math.abs(up.y - (top.top + SEG)) < 1e-4 && up.onRope === top.id,
    `y=${up.y / TILE} expected=${(top.top + SEG) / TILE} onRope=${up.onRope}`);

  const down = climbDirection(eng, 'KeyS', 180);
  check('DOWN crosses exact touching joint to chain bottom',
    down.detached && Math.abs(down.y - p.h - bot.bottom) < 1e-4 && down.onRope === null && down.seenRopes.has(bot.id),
    `top=${(down.y - p.h) / TILE} expected=${bot.bottom / TILE} onRope=${down.onRope}`);
}

// --- 3. Three-rope chain added out of order (bottom, top, middle) ---
{
  console.log('Test 3: 3-rope chain in scrambled throw order');
  const eng = makeRoom();
  const bot = addRope(eng, 300, 30, 20, 4);    // rows 20..24
  const top = addRope(eng, 301, 30, 8, 6);     // rows 8..14
  const mid = addRope(eng, 302, 30, 14, 6);    // rows 14..20 (bridges top & bot)
  const p = attach(eng, bot, 23);
  const up = climbDirection(eng, 'KeyW', 300);
  check('UP crosses all 3 ropes to true top',
    !up.detached && Math.abs(up.y - (top.top + SEG)) < 1e-4,
    `y=${up.y / TILE} expected=${(top.top + SEG) / TILE}`);
  check('UP visited all 3 rope IDs',
    up.seenRopes.has(bot.id) && up.seenRopes.has(mid.id) && up.seenRopes.has(top.id),
    `seen=${[...up.seenRopes].join(',')}`);

  const down = climbDirection(eng, 'KeyS', 300);
  check('DOWN crosses all 3 ropes to true bottom',
    down.detached && Math.abs(down.y - p.h - bot.bottom) < 1e-4 && down.onRope === null,
    `top=${(down.y - p.h) / TILE} expected=${bot.bottom / TILE}`);
  check('DOWN visited all 3 rope IDs',
    down.seenRopes.has(top.id) && down.seenRopes.has(mid.id) && down.seenRopes.has(bot.id),
    `seen=${[...down.seenRopes].join(',')}`);
}

// --- 4. Real vertical gap must NOT connect ---
{
  console.log('Test 4: real vertical gap does NOT connect');
  const eng = makeRoom();
  addRope(eng, 400, 30, 8, 5);                 // rows 8..13
  const bot = addRope(eng, 401, 30, 14, 5);    // rows 14..19 (1-tile gap 13..14)
  attach(eng, bot, 18);
  const up = climbDirection(eng, 'KeyW', 150);
  check('UP stops at bottom rope top (does not cross gap)',
    Math.abs(up.y - (bot.top + SEG)) < 1e-4 && up.onRope === bot.id,
    `y=${up.y / TILE} expected=${(bot.top + SEG) / TILE} onRope=${up.onRope}`);
}

// --- 5. Side-by-side ropes in different columns must NOT connect ---
{
  console.log('Test 5: different columns do NOT connect');
  const eng = makeRoom();
  addRope(eng, 500, 29, 8, 10);                // col 29, rows 8..18
  const right = addRope(eng, 501, 30, 15, 7);  // col 30, rows 15..22
  attach(eng, right, 20);
  const up = climbDirection(eng, 'KeyW', 150);
  check('UP stops at right rope top (does not jump columns)',
    Math.abs(up.y - (right.top + SEG)) < 1e-4 && up.onRope === right.id,
    `y=${up.y / TILE} expected=${(right.top + SEG) / TILE} onRope=${up.onRope}`);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
