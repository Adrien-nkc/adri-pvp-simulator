// Regression tests for camera bottom clamp and viewport clipping.
// Run: npx rolldown test/camera-bottom.test.ts --platform node -o test/.build/camera-bottom.test.mjs && node test/.build/camera-bottom.test.mjs

import { Engine } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';
import { renderScene, type RenderImages } from '../src/game/render';

const DT = 1 / 60;
const LEVEL_H = CONFIG.levelTilesY * TILE;
const MAX_CAM_Y = LEVEL_H - CONFIG.viewTilesY * TILE;
const FLOOR_Y = CONFIG.groundTopRow * TILE;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

interface Rect { x: number; y: number; w: number; h: number }
interface DrawRecord { img: unknown; screenRect: Rect; clipped: boolean }

function makeImages(): RenderImages {
  return {
    player: { naturalWidth: 2048 } as HTMLImageElement,
    floor: { naturalWidth: 1536 } as HTMLImageElement,
    border: { naturalWidth: 1024 } as HTMLImageElement,
    caveman: { naturalWidth: 1024 } as HTMLImageElement,
    items: { naturalWidth: 2048 } as HTMLImageElement,
    blood: { naturalWidth: 1024 } as HTMLImageElement,
    bg: { naturalWidth: 512 } as HTMLImageElement,
  };
}

function makeRecordingCtx() {
  let tx = 0;
  let ty = 0;
  let sx = 1;
  let sy = 1;
  let pendingRect: Rect | null = null;
  let activeClip: Rect | null = null;
  const stack: Array<{ tx: number; ty: number; sx: number; sy: number; clip: Rect | null }> = [];
  const draws: DrawRecord[] = [];
  const clips: Rect[] = [];

  const toScreenRect = (dx: number, dy: number, dw: number, dh: number): Rect => {
    const x1 = tx + dx * sx;
    const x2 = tx + (dx + dw) * sx;
    const y1 = ty + dy * sy;
    const y2 = ty + (dy + dh) * sy;
    return {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      w: Math.abs(x2 - x1),
      h: Math.abs(y2 - y1),
    };
  };

  const ctx = {
    fillStyle: '',
    setTransform(a: number, _b: number, _c: number, d: number, e: number, f: number) {
      sx = a; sy = d; tx = e; ty = f;
    },
    fillRect() {},
    save() {
      stack.push({ tx, ty, sx, sy, clip: activeClip });
    },
    restore() {
      const s = stack.pop();
      if (s) {
        tx = s.tx; ty = s.ty; sx = s.sx; sy = s.sy; activeClip = s.clip;
      }
    },
    beginPath() { pendingRect = null; },
    rect(x: number, y: number, w: number, h: number) {
      pendingRect = toScreenRect(x, y, w, h);
    },
    clip() {
      if (pendingRect) {
        activeClip = pendingRect;
        clips.push(pendingRect);
      }
    },
    translate(x: number, y: number) {
      tx += x * sx;
      ty += y * sy;
    },
    scale(x: number, y: number) {
      sx *= x;
      sy *= y;
    },
    drawImage(img: unknown, ...args: number[]) {
      const [dx, dy, dw, dh] = args.length === 8 ? args.slice(4) : args.slice(0);
      draws.push({ img, screenRect: toScreenRect(dx, dy, dw, dh), clipped: activeClip !== null });
    },
  };

  return { ctx: ctx as unknown as CanvasRenderingContext2D, draws, clips };
}

function checkNoBleedBelowRock(
  label: string,
  eng: Engine,
  cw: number,
  ch: number,
  dpr = 1,
) {
  const images = makeImages();
  const { ctx, draws, clips } = makeRecordingCtx();
  renderScene(ctx, eng, images, cw, ch, dpr);

  const scale = Math.min(cw / eng.viewW, ch / eng.viewH);
  const expectedOy = (ch - eng.viewH * scale) / 2;
  const expectedBottom = (expectedOy + eng.viewH * scale) * dpr;
  const expectedRockBottom = (expectedOy + (LEVEL_H - eng.camY) * scale) * dpr;

  check(
    `${label}: viewport clip matches 16:9 box`,
    clips.length === 1 &&
      Math.abs(clips[0].y - expectedOy * dpr) < 1e-6 &&
      Math.abs(clips[0].y + clips[0].h - expectedBottom) < 1e-6,
    `clips=${JSON.stringify(clips)} expectedY=${expectedOy * dpr} expectedBottom=${expectedBottom}`,
  );

  // Every draw that would extend below the rock bottom must be clipped by the viewport rect.
  const overflowing = draws.filter((d) => d.screenRect.y + d.screenRect.h > expectedRockBottom + 1e-6);
  const unclippedOverflow = overflowing.filter((d) => !d.clipped);
  check(
    `${label}: no unclipped draw below rock bottom`,
    unclippedOverflow.length === 0,
    `unclippedOverflow=${unclippedOverflow.length}`,
  );
  // Clip rect itself must stop at or above the bottom edge of the solid rock.
  check(
    `${label}: clip bottom <= solid rock bottom`,
    clips.length === 1 && clips[0].y + clips[0].h <= expectedRockBottom + 1e-6,
    `clipBottom=${clips[0] ? clips[0].y + clips[0].h : 'none'} rockBottom=${expectedRockBottom}`,
  );
}

// --- Case 1: Stand on lowest floor ---
{
  console.log('Case 1: stand on lowest floor');
  const eng = new Engine();
  const p = eng.players[0];
  for (let i = 0; i < 60; i++) eng.update(DT);

  const rowsBelowFeet = (eng.camY + eng.viewH - p.y) / TILE;
  check('player stands on floor row 32', Math.abs(p.y - FLOOR_Y) < 1e-6, `p.y=${p.y} floor=${FLOOR_Y}`);
  check('camera clamped at MAX_CAM_Y', eng.camY === MAX_CAM_Y, `camY=${eng.camY} max=${MAX_CAM_Y}`);
  check('exactly 2 rock rows visible below feet', Math.abs(rowsBelowFeet - 2) < 1e-6, `rows=${rowsBelowFeet}`);
  let allSolidBelow = true;
  for (let ty = CONFIG.groundTopRow; ty < eng.level.h; ty++) {
    for (let tx = 0; tx < eng.level.w; tx++) {
      if (eng.level.solid[tx + ty * eng.level.w] !== 1) allSolidBelow = false;
    }
  }
  check('rows 32-33 are completely solid rock', allSolidBelow);
  checkNoBleedBelowRock('stand 16:10', eng, 1280, 800);
}

// --- Case 2: Jump on lowest floor ---
{
  console.log('Case 2: jump on lowest floor');
  const eng = new Engine();
  eng.update(DT); // settle onto ground
  eng.setKey('Space', true);
  let maxSeenCamY = eng.camY;
  for (let i = 0; i < 90; i++) {
    if (i === 10) eng.setKey('Space', false);
    eng.update(DT);
    if (eng.camY > maxSeenCamY) maxSeenCamY = eng.camY;
  }
  check('camera never exceeded MAX_CAM_Y while jumping', maxSeenCamY <= MAX_CAM_Y, `maxSeen=${maxSeenCamY}`);
  check('camera rests at MAX_CAM_Y after landing', eng.camY === MAX_CAM_Y, `camY=${eng.camY}`);
  checkNoBleedBelowRock('after jump 4:3', eng, 1024, 768);
}

// --- Case 3: Climb higher, then fall back down ---
{
  console.log('Case 3: climb higher then fall back down');
  const eng = new Engine();
  const p = eng.players[0];
  // Place player on high platform (row 24) and let camera follow up.
  p.x = 30 * TILE;
  p.y = 24 * TILE;
  p.vy = 0;
  p.onGround = true;
  for (let i = 0; i < 10; i++) eng.update(DT);
  check('camera scrolled up for high platform', eng.camY < MAX_CAM_Y - 3 * TILE, `camY=${eng.camY} max=${MAX_CAM_Y}`);

  // Run off the left/right edge? Jump straight right off platform to drop back to floor row 32.
  p.x = 25 * TILE;
  p.y = 24 * TILE;
  p.onGround = false;
  let maxSeenCamY = eng.camY;
  for (let i = 0; i < 120; i++) {
    eng.update(DT);
    if (eng.camY > maxSeenCamY) maxSeenCamY = eng.camY;
  }
  // Drop directly above open floor at x=8 to confirm full fall down to lowest floor.
  p.x = 8 * TILE;
  p.y = 20 * TILE;
  p.vy = 0;
  p.onGround = false;
  for (let i = 0; i < 120; i++) {
    eng.update(DT);
    if (eng.camY > maxSeenCamY) maxSeenCamY = eng.camY;
  }
  check('landed back on lowest floor', Math.abs(p.y - FLOOR_Y) < 1e-6, `p.y=${p.y}`);
  check('camera never exceeded MAX_CAM_Y during fall', maxSeenCamY <= MAX_CAM_Y, `maxSeen=${maxSeenCamY}`);
  check('camera stopped cleanly at MAX_CAM_Y', eng.camY === MAX_CAM_Y, `camY=${eng.camY}`);
  checkNoBleedBelowRock('after fall 16:10', eng, 1280, 800);
}

// --- Case 4: Resize across aspect ratios ---
{
  console.log('Case 4: resize across aspect ratios');
  const eng = new Engine();
  for (let i = 0; i < 10; i++) eng.update(DT);
  // Also hold S to trigger look-down pan while at the bottom.
  eng.setKey('KeyS', true);
  for (let i = 0; i < 90; i++) eng.update(DT);
  check('look-down pan still clamped at MAX_CAM_Y', eng.camY === MAX_CAM_Y, `camY=${eng.camY}`);

  const sizes: Array<[string, number, number, number]> = [
    ['16:9', 1280, 720, 1],
    ['16:10', 1280, 800, 1],
    ['4:3', 1024, 768, 2],
    ['tall', 800, 1200, 1.5],
    ['ultrawide', 2560, 720, 1],
  ];
  for (const [name, cw, ch, dpr] of sizes) {
    checkNoBleedBelowRock(`resize ${name} (${cw}x${ch} dpr=${dpr})`, eng, cw, ch, dpr);
  }
}

// --- Sanity: prove bg_cave actually WOULD bleed past bottom rock without clip ---
{
  console.log('Case 5: verify bg_cave tile extends past rock bottom (proves clip is necessary)');
  const eng = new Engine();
  const images = makeImages();
  const { ctx, draws } = makeRecordingCtx();
  renderScene(ctx, eng, images, 1280, 800, 1);
  const bgDraws = draws.filter((d) => d.img === images.bg);
  const maxBgBottom = Math.max(...bgDraws.map((d) => d.screenRect.y + d.screenRect.h));
  const rockBottom = 40 + (LEVEL_H - eng.camY) * 1; // 760
  check(
    'bg_cave draw rect extends past rock bottom (caught by clip)',
    maxBgBottom > rockBottom && bgDraws.every((d) => d.clipped),
    `maxBgBottom=${maxBgBottom} rockBottom=${rockBottom}`,
  );
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
