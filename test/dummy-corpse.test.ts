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

// Kill the dummy directly (the whip no longer damages players), then let the
// corpse rest for 2 seconds.
{
  console.log('Case 1: dead dummy holds a single still frame after 2s rest');
  const eng = new Engine();
  const dummy = eng.players[1];
  dummy.x = 40 * TILE;
  dummy.y = FLOOR_Y;
  dummy.vx = 0; dummy.vy = 0;
  dummy.onGround = true;
  dummy.alive = false;
  dummy.hp = 0;
  dummy.stunT = 0;

  // Let the corpse finish any residual motion, then rest 2 seconds. Frame times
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

// Compare physical motion against the living dummy, independently of HP,
// stun and the death sprite. Use real pickup and release inputs.
function scenario(dead: boolean, action: string) {
  const eng = new Engine();
  const [p, dummy] = eng.players;
  eng.level.solid.fill(0, eng.level.w, CONFIG.groundTopRow * eng.level.w);
  eng.enemies[0].x = 56 * TILE;
  for (const prop of eng.props) prop.alive = false;
  Object.assign(p, { x: 10 * TILE, y: FLOOR_Y, onGround: true });
  Object.assign(dummy, { x: p.x, y: FLOOR_Y, onGround: true, stunT: dead ? 0 : 5 });
  if (dead) eng.damagePlayer(dummy, dummy.hp);
  function press(...keys: string[]) {
    for (const key of keys) eng.setKey(key, true);
    eng.update(DT);
    for (const key of keys) eng.setKey(key, false);
  }
  if (action === 'rock hit') {
    dummy.x = 16 * TILE;
    const rock = eng.props.find(item => item.kind === 'rock')!;
    Object.assign(rock, { alive: true, x: dummy.x - .5 * TILE, y: FLOOR_Y - 1,
      vx: .2 * TILE / DT, vy: -.01 * TILE / DT, onGround: false, ownerId: p.id });
    eng.update(DT);
    check('rock applied player knockback', Math.abs(dummy.vx * DT / TILE - .16) < 1e-8 &&
      Math.abs(dummy.vy * DT / TILE + .1) < 1e-8);
  } else {
    press('KeyS', 'KeyJ');
    check('dummy picked up', p.held === dummy);
    eng.update(DT);
    if (action === 'wall') eng.level.solid[12 + (CONFIG.groundTopRow - 1) * eng.level.w] = 1;
    if (action === 'up' || action === 'down') {
      Object.assign(p, { y: FLOOR_Y - 4 * TILE, onGround: false, jumping: true,
        vx: .145 * TILE / DT, vy: -.11 * TILE / DT });
    }
    press('KeyJ', ...(action === 'up' ? ['KeyW'] : action === 'down' || action === 'put down' ? ['KeyS'] : []));
    check('dummy released', !p.held && dummy.ownerId === p.id);
  }
  return { eng, dummy };
}

for (const action of ['forward', 'up', 'down', 'wall', 'put down', 'rock hit']) {
  const live = scenario(false, action);
  const dead = scenario(true, action);
  let divergence = -1;
  for (let frame = 0; frame < 150; frame++) {
    if ((['x', 'y', 'vx', 'vy', 'onGround', 'ownerId'] as const).some(key =>
      live.dummy[key] !== dead.dummy[key])) {
      divergence = frame;
      break;
    }
    live.eng.update(DT);
    dead.eng.update(DT);
  }
  check(action + ' matches living motion through rest', divergence === -1 && dead.dummy.onGround &&
    dead.dummy.vx === 0 && dead.dummy.ownerId === null, 'first difference at frame ' + divergence);
  check(action + ' preserves death', !dead.dummy.alive && dead.dummy.hp === 0 && dead.dummy.stunT === 0);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
