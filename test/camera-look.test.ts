// Camera tests: crouch must not move the camera; W look-pan must travel the
// same distance at every height and only shorten at the level's top rock.
// Run: npx rolldown test/camera-look.test.ts --platform node -o test/.build/camera-look.test.mjs && node test/.build/camera-look.test.mjs

import { Engine } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';

const DT = 1 / 60;
const FLOOR_Y = CONFIG.groundTopRow * TILE;
const VIEW_H = CONFIG.viewTilesY * TILE;
const LEVEL_H = CONFIG.levelTilesY * TILE;
const MAX_CAM_Y = LEVEL_H - VIEW_H;
const PAN_PX = CONFIG.lookPanTiles * TILE;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function placePlayer(eng: Engine, tileX: number, feetY: number) {
  const p = eng.players[0];
  p.x = tileX * TILE;
  p.y = feetY;
  p.vx = 0; p.vy = 0;
  p.onGround = true;
  p.crouching = false;
  p.h = CONFIG.player.heightTiles * TILE;
}

function settle(eng: Engine, frames = 30) {
  for (let i = 0; i < frames; i++) eng.update(DT);
}

// --- Case 1: tapping S never moves the camera (floor + platform) ---
{
  console.log('Case 1: crouch tap does not move the camera');
  for (const [label, tx, fy] of [
    ['lowest floor', 8, FLOOR_Y],
    ['platform', 30, 24 * TILE],
  ] as const) {
    const eng = new Engine();
    placePlayer(eng, tx, fy);
    settle(eng);
    const camY0 = eng.camY;
    const camX0 = eng.camX;

    eng.setKey('KeyS', true);
    let maxDrift = 0;
    for (let i = 0; i < Math.round(0.3 / DT); i++) { // short crouch, under lookDelay
      eng.update(DT);
      maxDrift = Math.max(maxDrift, Math.abs(eng.camY - camY0), Math.abs(eng.camX - camX0));
    }
    eng.setKey('KeyS', false);
    for (let i = 0; i < 10; i++) eng.update(DT);
    check(`${label}: camY unchanged during crouch tap`, maxDrift === 0,
      `drift=${maxDrift} camY0=${camY0} camY=${eng.camY}`);
  }
}

// --- Case 2: holding S still pans down after the delay (on the platform) ---
{
  console.log('Case 2: holding S pans down after delay');
  const eng = new Engine();
  placePlayer(eng, 30, 24 * TILE);
  settle(eng);
  const camY0 = eng.camY;
  eng.setKey('KeyS', true);
  for (let i = 0; i < Math.round(1.2 / DT); i++) eng.update(DT);
  eng.setKey('KeyS', false);
  const pan = eng.camY - camY0;
  check('look-down pan travels full lookPanTiles', Math.abs(pan - PAN_PX) < 1,
    `pan=${pan.toFixed(2)} expected=${PAN_PX}`);
  check('still inside level bottom', eng.camY <= MAX_CAM_Y + 1e-6, `camY=${eng.camY}`);
}

// --- Case 3: W look-pan distance is the same at every height ---
{
  console.log('Case 3: W pan distance identical on floor and platform');
  const pans: number[] = [];
  for (const [tx, fy] of [[8, FLOOR_Y], [30, 24 * TILE]] as const) {
    const eng = new Engine();
    placePlayer(eng, tx, fy);
    settle(eng);
    const camY0 = eng.camY;
    eng.setKey('KeyW', true);
    for (let i = 0; i < Math.round(1.2 / DT); i++) eng.update(DT);
    eng.setKey('KeyW', false);
    pans.push(camY0 - eng.camY); // upward pan = camY decrease
  }
  check('floor and platform pan the same distance', Math.abs(pans[0] - pans[1]) < 1,
    `floor=${pans[0].toFixed(2)} platform=${pans[1].toFixed(2)}`);
  check('pan equals lookPanTiles', Math.abs(pans[0] - PAN_PX) < 1 && Math.abs(pans[1] - PAN_PX) < 1,
    `pans=${pans.map((v) => v.toFixed(2)).join(',')} expected=${PAN_PX}`);
}

// --- Case 4: near the top rock the pan only gets shorter at the clamp ---
{
  console.log('Case 4: pan shortens only at the top rock');
  const eng = new Engine();
  // Build a high floor at row 8 so the player can stand near the ceiling.
  const w = eng.level.w;
  for (let tx = 20; tx <= 40; tx++) eng.level.solid[tx + 8 * w] = 1;
  placePlayer(eng, 30, 8 * TILE);
  settle(eng);
  const camY0 = eng.camY;
  eng.setKey('KeyW', true);
  for (let i = 0; i < Math.round(1.2 / DT); i++) eng.update(DT);
  eng.setKey('KeyW', false);
  const pan = camY0 - eng.camY;
  check('camera reaches the top rock (camY = 0)', eng.camY === 0, `camY=${eng.camY}`);
  check('pan shortened by the top clamp', pan < PAN_PX - 1, `pan=${pan.toFixed(2)} full=${PAN_PX}`);
  check('camera never above level top', eng.camY >= 0, `camY=${eng.camY}`);
}

// --- Case 5: camera still never shows below the bottom rock while panning ---
{
  console.log('Case 5: no view below bottom rock in any pan state');
  const eng = new Engine();
  placePlayer(eng, 8, FLOOR_Y);
  settle(eng);
  let maxCamY = eng.camY;
  for (const key of ['KeyW', 'KeyS'] as const) {
    eng.setKey(key, true);
    for (let i = 0; i < Math.round(1.2 / DT); i++) {
      eng.update(DT);
      if (eng.camY > maxCamY) maxCamY = eng.camY;
    }
    eng.setKey(key, false);
    for (let i = 0; i < 30; i++) eng.update(DT);
  }
  check('camY never exceeded MAX_CAM_Y', maxCamY <= MAX_CAM_Y + 1e-6, `max=${maxCamY} limit=${MAX_CAM_Y}`);
  check('view bottom never below level bottom', maxCamY + VIEW_H <= LEVEL_H + 1e-6,
    `bottom=${(maxCamY + VIEW_H).toFixed(2)} levelH=${LEVEL_H}`);
}

// --- Case 6: hanging player looks up/down with the same camera pan ---
{
  console.log('Case 6: hanging look pans camera');
  for (const [key, dir] of [['KeyW', -1], ['KeyS', 1]] as const) {
    const eng = new Engine();
    const p = eng.players[0];
    // Mid-level hang: far enough from top/bottom clamps for a full pan.
    p.x = 20 * TILE;
    p.y = 20 * TILE;
    p.vx = 0; p.vy = 0;
    p.onGround = false;
    p.hanging = true;
    p.hangDir = 1;
    p.facing = 1;
    p.crouching = false;
    eng.enemies.length = 0;
    for (const prop of eng.props) prop.alive = false;
    settle(eng);
    const camY0 = eng.camY;
    eng.setKey(key, true);
    for (let i = 0; i < Math.round(1.2 / DT); i++) eng.update(DT);
    eng.setKey(key, false);
    const pan = eng.camY - camY0;
    check(`hanging ${key}: still hanging`, p.hanging === true);
    check(`hanging ${key}: lookUp flag`, p.lookUp === (key === 'KeyW'), `lookUp=${p.lookUp}`);
    check(`hanging ${key}: pan distance`, Math.abs(Math.abs(pan) - PAN_PX) < 1,
      `pan=${pan.toFixed(2)} expected=${dir * PAN_PX}`);
    check(`hanging ${key}: pan direction`, Math.sign(pan) === dir, `pan=${pan.toFixed(2)}`);
  }
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
