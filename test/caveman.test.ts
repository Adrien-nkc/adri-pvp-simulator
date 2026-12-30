// Tests for official caveman physics/AI, whip arm/lash animation, and dummy KO animation.
// Run: npx rolldown test/caveman.test.ts --platform node -o test/.build/caveman.test.mjs && node test/.build/caveman.test.mjs

import { Engine } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';

const DT = 1 / 60;
const FLOOR_Y = CONFIG.groundTopRow * TILE;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function makeRecordingCtx() {
  const calls: Array<{ img: unknown; sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number }> = [];
  const ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    setTransform() {}, fillRect() {}, strokeRect() {},
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
    translate() {}, scale() {},
    drawImage(img: unknown, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) {
      calls.push({ img, sx, sy, sw, sh, dx, dy, dw, dh });
    },
  } as unknown as CanvasRenderingContext2D;
  const imgs: RenderImages = {
    player: { naturalWidth: 2048 } as HTMLImageElement,
    floor: { naturalWidth: 1536 } as HTMLImageElement,
    border: { naturalWidth: 1024 } as HTMLImageElement,
    caveman: { naturalWidth: 1024 } as HTMLImageElement,
    items: { naturalWidth: 2048 } as HTMLImageElement,
    blood: { naturalWidth: 1024 } as HTMLImageElement,
    bg: { naturalWidth: 512 } as HTMLImageElement,
  };
  return { ctx, imgs, calls };
}

// --- Case 1: Patrol speed & wall turnaround ---
{
  console.log('Case 1: caveman patrol speed and wall turnaround');
  const eng = new Engine();
  const p = eng.players[0];
  const e = eng.enemies[0];
  // Put player far away so caveman stays patrolling.
  p.x = 5 * TILE; p.y = FLOOR_Y; p.onGround = true;
  Object.assign(e, { x: 30 * TILE, y: FLOOR_Y, facing: 1, onGround: true, charging: false, stunT: 0 });
  const x0 = e.x;
  for (let i = 0; i < 60; i++) eng.update(DT);
  const dxTiles = (e.x - x0) / TILE;
  check('patrols at ~1.2 tiles/sec', dxTiles >= 1.1 && dxTiles <= 1.3, `dx=${dxTiles.toFixed(2)}`);
  check('not charging when player is behind', !e.charging);

  // Place right next to 2-block pillar left face (x = 42 * TILE) facing right.
  Object.assign(e, { x: 42 * TILE - e.w - 2, facing: 1, charging: false, onGround: true });
  for (let i = 0; i < 10; i++) eng.update(DT);
  check('patrolling caveman turns around at wall', e.facing === -1, `facing=${e.facing}`);
}

// --- Case 2: Aggro sight range, charge speed, and wall calm ---
{
  console.log('Case 2: caveman aggro charge and wall calm');
  const eng = new Engine();
  const p = eng.players[0];
  const e = eng.enemies[0];
  Object.assign(e, { x: 30 * TILE, y: FLOOR_Y, facing: 1, onGround: true, charging: false, stunT: 0 });
  p.x = 34 * TILE; p.y = FLOOR_Y; p.onGround = true; // 4 tiles in front (within 6-tile sight)
  eng.update(DT);
  check('charges when player spotted within 6 tiles in front', e.charging === true);
  const vxTiles = Math.abs(e.vx) / TILE;
  check('charge speed is 4.5 tiles/sec', Math.abs(vxTiles - 4.5) < 0.05, `vx=${vxTiles.toFixed(2)}`);

  // Hits pillar at x = 42 * TILE -> calms down.
  Object.assign(e, { x: 42 * TILE - e.w - 2, facing: 1, charging: true, onGround: true });
  eng.update(DT);
  check('calms down when hitting wall while charging', e.charging === false, `charging=${e.charging}`);
}

// --- Case 3: Amnesia on whip stun ---
{
  console.log('Case 3: stunning a charging caveman clears charging');
  const eng = new Engine();
  const p = eng.players[0];
  const e = eng.enemies[0];
  p.x = 30 * TILE; p.y = FLOOR_Y; p.facing = 1; p.onGround = true;
  e.x = p.x + p.w + 0.5 * TILE; e.y = FLOOR_Y; e.facing = -1; e.charging = true; e.onGround = true;
  eng.setKey('KeyJ', true);
  eng.update(DT);
  eng.setKey('KeyJ', false);
  for (let i = 0; i < 20; i++) eng.update(DT);
  check('whipped caveman is stunned and calmed (charging=false)', e.stunT > 0 && !e.charging,
    `stunT=${e.stunT.toFixed(2)} charging=${e.charging}`);
}

// --- Case 4: Floor bounce (elasticity 0.5) ---
{
  console.log('Case 4: caveman floor bounce (elasticity 0.5)');
  const eng = new Engine();
  const e = eng.enemies[0];
  e.x = 32 * TILE; e.y = FLOOR_Y - 4 * TILE; e.vy = 0; e.vx = 0; e.onGround = false; e.stunT = 6;
  let bouncedUp = false;
  for (let i = 0; i < 90; i++) {
    eng.update(DT);
    if (e.vy < -50) bouncedUp = true;
  }
  check('falling caveman bounces upward off the floor', bouncedUp, `bouncedUp=${bouncedUp}`);
}

// --- Case 5: Official full whip hand/arm animation (row 4 cols 0-5) + whip lash (row 12 cols 10-15) ---
{
  console.log('Case 5: official whip arm and lash animations');
  const eng = new Engine();
  const p = eng.players[0];
  p.x = 32 * TILE; p.y = FLOOR_Y; p.facing = 1; p.onGround = true;
  const seenPlayerCols = new Set<number>();
  const seenLashCols = new Set<number>();
  eng.setKey('KeyJ', true);
  for (let i = 0; i < Math.ceil(CONFIG.whip.duration / DT); i++) {
    eng.update(DT);
    if (i === 0) eng.setKey('KeyJ', false);
    const { ctx, imgs, calls } = makeRecordingCtx();
    renderScene(ctx, eng, imgs, 1280, 720, 1, i * DT);
    for (const c of calls) {
      if (c.img !== imgs.player) continue;
      if (c.sy === 4 * 128) seenPlayerCols.add(c.sx / 128);
      if (c.sy === 12 * 128) seenLashCols.add(c.sx / 128);
    }
  }
  check('player body plays whip arm frames (row 4 cols 0..5)', seenPlayerCols.size >= 5,
    `cols=${[...seenPlayerCols].sort((a, b) => a - b).join(',')}`);
  check('whip lash plays full back+forward frames (row 12 cols 10..15)',
    [10, 11, 12, 13, 14, 15].every((col) => seenLashCols.has(col)),
    `cols=${[...seenLashCols].sort((a, b) => a - b).join(',')}`);
}

// --- Case 6: Stunned dummy shows the corpse still frame + birds; dead dummy holds one still frame, no birds ---
{
  console.log('Case 6: stunned dummy corpse frame + stun birds, dead dummy still frame');
  const eng = new Engine();
  const dummy = eng.players[1];
  eng.players[0].x = 8 * TILE; // keep the human left of the dummy so "rightmost draw" is the dummy
  dummy.x = 32 * TILE; dummy.y = FLOOR_Y; dummy.alive = true; dummy.stunT = 6; dummy.onGround = true;

  const fs = 128; // imgs.player naturalWidth 2048 / 16 cols
  const birdSy = CONFIG.stunBirdsRow * fs;
  const sample = (nowSec: number) => {
    const { ctx, imgs, calls } = makeRecordingCtx();
    renderScene(ctx, eng, imgs, 1280, 720, 1, nowSec);
    // Dummy is the rightmost character body draw; birds are the row-13 cells.
    const bodies = calls.filter(c => c.img === imgs.player && c.sy !== birdSy)
      .sort((a, b) => b.dx - a.dx);
    const birds = calls.filter(c => c.img === imgs.player && c.sy === birdSy);
    return {
      body: bodies.length ? `${bodies[0].sx / fs},${bodies[0].sy / fs}` : 'none',
      birdCols: new Set(birds.map(b => b.sx / fs)),
    };
  };

  const groundBodies = new Set<string>();
  const groundBirdCols = new Set<number>();
  for (let i = 0; i < 6; i++) {
    const s = sample(i * 0.15);
    groundBodies.add(s.body);
    s.birdCols.forEach(col => groundBirdCols.add(col));
  }
  check('stunned dummy on ground stays on corpse frame (2,1)',
    groundBodies.size === 1 && groundBodies.has('2,1'), `frames=${[...groundBodies].join(' ')}`);
  check('stun birds circle over the stunned dummy', groundBirdCols.size >= 2,
    `birdCols=${[...groundBirdCols].join(' ')}`);

  dummy.onGround = false;
  const airBodies = new Set<string>();
  const airBirdCols = new Set<number>();
  for (let i = 0; i < 6; i++) {
    const s = sample(i * 0.15);
    airBodies.add(s.body);
    s.birdCols.forEach(col => airBirdCols.add(col));
  }
  check('stunned dummy in air stays on corpse frame (2,2)',
    airBodies.size === 1 && airBodies.has('2,2'), `frames=${[...airBodies].join(' ')}`);
  check('stun birds still circle while airborne', airBirdCols.size >= 2,
    `birdCols=${[...airBirdCols].join(' ')}`);

  dummy.alive = false; dummy.stunT = 0; dummy.onGround = true;
  const dead = sample(0);
  check('dead dummy holds corpse frame with no birds',
    dead.body === '2,1' && dead.birdCols.size === 0, `body=${dead.body} birds=${dead.birdCols.size}`);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
