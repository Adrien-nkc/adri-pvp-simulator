// Dead dummy must hold one still frame on the floor and one in the air.
// Run: npx rolldown test/dummy-corpse.test.ts --platform node -o test/.build/dummy-corpse.test.mjs && node test/.build/dummy-corpse.test.mjs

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

function dummyCell(eng: Engine, imgs: RenderImages, ctx: CanvasRenderingContext2D, nowSec: number): string {
  const calls: Array<{ img: unknown; sx: number; sy: number; dx: number }> = [];
  const rec = {
    ...ctx,
    drawImage(img: unknown, sx: number, sy: number, sw: number, sh: number, dx: number) {
      calls.push({ img, sx, sy, dx });
    },
  } as unknown as CanvasRenderingContext2D;
  renderScene(rec, eng, imgs, 1280, 720, 1, nowSec);
  const dummy = eng.players[1];
  const box = TILE * CONFIG.player.spriteBoxTiles;
  const expectedDx = dummy.x + dummy.w / 2 - box / 2;
  for (const c of calls) {
    if (c.img === imgs.player && Math.abs(c.dx - expectedDx) < 1) {
      return `${c.sx / 128},${c.sy / 128}`;
    }
  }
  return 'none';
}

// Kill the dummy with the real whip, then let the corpse rest for 2 seconds.
{
  console.log('Case 1: dead dummy holds a single still frame after 2s rest');
  const eng = new Engine();
  const p = eng.players[0];
  const dummy = eng.players[1];

  // Whip the dummy until dead. Each non-fatal hit stuns it for stunDuration
  // seconds, during which it takes no damage — wait it out like real play.
  const whipEvery = Math.ceil((CONFIG.whip.duration + CONFIG.whip.cooldown + 0.3) / DT);
  for (let i = 0; i < Math.round(60 / DT) && dummy.alive; i++) {
    if (i % whipEvery === 0 && dummy.stunT <= 0 && p.whipT <= 0 && p.whipCd <= 0) {
      p.x = dummy.x - p.w - 0.6 * TILE;
      p.y = FLOOR_Y;
      p.facing = 1;
      p.onGround = true;
      p.vx = 0; p.vy = 0;
      eng.setKey('KeyJ', true);
      eng.update(DT);
      eng.setKey('KeyJ', false);
      continue;
    }
    eng.update(DT);
  }
  check('dummy is dead', !dummy.alive, `hp=${dummy.hp}`);

  // Let the corpse finish its knockback arc, then rest 2 seconds. Frame times
  // jitter like a real browser (hitches up to the 0.1s clamp) — a resting
  // corpse must not turn that into a bounce.
  for (let i = 0; i < 60; i++) eng.update(DT);

  const { ctx, imgs } = makeRecordingCtx();
  const groundCell = `${CONFIG.dummyCorpseGroundCell[0]},${CONFIG.dummyCorpseGroundCell[1]}`;
  const dts = [DT, DT, 0.05, DT, 0.1, DT, DT, 0.033];
  const seenCells = new Set<string>();
  for (let i = 0; i < Math.round(2 / DT); i++) {
    eng.update(dts[i % dts.length]);
    seenCells.add(dummyCell(eng, imgs, ctx, i * DT));
  }
  check('resting corpse frame never changes', seenCells.size === 1 && seenCells.has(groundCell),
    `cells=${[...seenCells].join(' ')}`);
}

// Dead dummy held in midair must also hold a single still frame.
{
  console.log('Case 2: dead dummy in midair holds a single still frame');
  const eng = new Engine();
  const dummy = eng.players[1];
  dummy.alive = false;
  dummy.x = 32 * TILE;
  dummy.y = FLOOR_Y - 3 * TILE; // falling through open air
  dummy.vy = 2 * TILE;
  dummy.onGround = false;

  const { ctx, imgs } = makeRecordingCtx();
  const seenCells = new Set<string>();
  for (let i = 0; i < Math.round(0.5 / DT); i++) {
    eng.update(DT);
    if (dummy.onGround) break; // landed: covered by case 1
    seenCells.add(dummyCell(eng, imgs, ctx, i * DT));
  }
  check('airborne corpse frame never changes', seenCells.size === 1,
    `cells=${[...seenCells].join(' ')}`);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
