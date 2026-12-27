// Acceptance tests for player and item vertical alignment, resting center heights,
// held item heights from player CENTER, unchanged jump/ledge invariants, and debug hitboxes.
// Run: npx rolldown test/alignment.test.ts --platform node -o test/.build/alignment.test.mjs && node test/.build/alignment.test.mjs

import { Engine } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';

const DT = 1 / 60;
const FLOOR_Y = CONFIG.groundTopRow * TILE;
const NEAR = (a: number, b: number, tol = 1e-4) => Math.abs(a - b) <= tol;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function makeMockImages(): RenderImages {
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

function recordScene(eng: Engine, imgs: RenderImages) {
  const draws: Array<{ img: unknown; dx: number; dy: number; dw: number; dh: number; tx: number; ty: number }> = [];
  const strokeRects: Array<{ x: number; y: number; w: number; h: number; color: string }> = [];
  let tx = 0, ty = 0;
  const stack: Array<{ tx: number; ty: number }> = [];
  const ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, filter: 'none',
    setTransform() { tx = 0; ty = 0; },
    fillRect() {},
    strokeRect(x: number, y: number, w: number, h: number) {
      strokeRects.push({ x, y, w, h, color: this.strokeStyle });
    },
    save() { stack.push({ tx, ty }); },
    restore() { const s = stack.pop(); if (s) { tx = s.tx; ty = s.ty; } },
    beginPath() {}, rect() {}, clip() {}, moveTo() {}, lineTo() {}, arc() {}, stroke() {}, fill() {}, rotate() {},
    translate(x: number, y: number) { tx += x; ty += y; },
    scale() {},
    drawImage(img: unknown, _sx: number, _sy: number, _sw: number, _sh: number, dx: number, dy: number, dw: number, dh: number) {
      draws.push({ img, dx, dy, dw, dh, tx, ty });
    },
  } as unknown as CanvasRenderingContext2D;
  renderScene(ctx, eng, imgs, 1280, 720, 1, 0, 1);
  return { draws, strokeRects };
}

// --- 1. Player center height 0.55, hitbox 0.00..0.70, sprite 1.25x1.25 centered on CENTER ---
{
  console.log('Test 1: player vertical alignment');
  const eng = new Engine();
  eng.enemies.length = 0;
  for (const pr of eng.props) pr.alive = false;
  eng.players[1].x = 58 * TILE;
  eng.players[1].y = FLOOR_Y;
  eng.players[1].onGround = true;
  const p = eng.players[0];
  p.x = 30 * TILE; p.y = FLOOR_Y; p.vx = 0; p.vy = 0; p.onGround = true; p.crouching = false;
  p.prevX = p.x; p.prevY = p.y;

  const halfW = p.w / (2 * TILE);
  const halfH = p.h / (2 * TILE);
  const botAboveFloor = (FLOOR_Y - p.y) / TILE;
  const topAboveFloor = (FLOOR_Y - (p.y - p.h)) / TILE;
  const centerHeight = CONFIG.actorCenterAboveFeetTiles;

  check('player center height is 0.55', NEAR(centerHeight, 0.55));
  check('player hitbox half-size is 0.28 x 0.35', NEAR(halfW, 0.28) && NEAR(halfH, 0.35),
    `half=(${halfW.toFixed(3)},${halfH.toFixed(3)})`);
  check('player hitbox spans 0.00 to 0.70 above floor', NEAR(botAboveFloor, 0) && NEAR(topAboveFloor, 0.70));

  const imgs = makeMockImages();
  const { draws } = recordScene(eng, imgs);
  const pDraw = draws.find(d => d.img === imgs.player)!;
  const drawSize = pDraw.dw / TILE;
  const spriteCyAboveFloor = (FLOOR_Y - (pDraw.dy + pDraw.dh / 2)) / TILE;
  check('player sprite is 1.25 x 1.25 tiles', NEAR(pDraw.dw / TILE, 1.25) && NEAR(pDraw.dh / TILE, 1.25),
    `size=${drawSize.toFixed(3)}`);
  check('player sprite centered on CENTER (0.55), not hitbox (0.35)',
    NEAR(spriteCyAboveFloor, 0.55), `got=${spriteCyAboveFloor.toFixed(4)}`);
}

// --- 2. Items at rest center heights & centered sprites ---
{
  console.log('Test 2: resting item center heights and centered sprites');
  const expectedRest: Record<string, number> = {
    crate: 0.44,
    idol: 0.44,
    pot: 0.35,
    skull: 0.20,
    bomb: 0.20,
    shotgun: 0.19,
    rock: 0.16,
  };
  for (const [name, expH] of Object.entries(expectedRest)) {
    if (name === 'bomb') {
      const restH = CONFIG.bomb.heightTiles / 2;
      check('bomb rest center height = 0.20', NEAR(restH, expH), `got=${restH}`);
      continue;
    }
    const m = CONFIG.itemMetrics[name as keyof typeof CONFIG.itemMetrics];
    const restH = m.halfH - m.centerOffsetY;
    check(`${name} rest center height = ${expH}`, NEAR(restH, expH), `got=${restH.toFixed(4)}`);
  }

  // Verify rendered sprite center matches rest center height for spawned props (crate, pot, rock, bomb).
  const eng = new Engine();
  eng.enemies.length = 0;
  for (const pr of eng.props) pr.alive = false;
  eng.players[1].x = 58 * TILE;
  const p = eng.players[0];
  p.x = 20 * TILE; p.y = FLOOR_Y; p.onGround = true;

  for (const kind of ['crate', 'pot', 'rock', 'bomb'] as const) {
    const fresh = new Engine();
    let prop = fresh.props.find(x => x.kind === kind);
    if (!prop && kind === 'bomb') {
      fresh.players[0].x = 30 * TILE; fresh.players[0].y = FLOOR_Y; fresh.players[0].onGround = true;
      fresh.setKey('KeyK', true); fresh.update(DT); fresh.setKey('KeyK', false);
      prop = fresh.props.find(x => x.kind === 'bomb')!;
    }
    prop!.alive = true;
    prop!.x = 30 * TILE;
    prop!.y = FLOOR_Y;
    prop!.prevX = prop!.x;
    prop!.prevY = prop!.y;
    prop!.onGround = true;
    eng.props.length = 0;
    eng.props.push(prop!);

    const imgs = makeMockImages();
    const { draws } = recordScene(eng, imgs);
    const d = draws.find(x => x.img === imgs.items)!;
    // For bomb, drawImage uses translate(itemCx, itemCy) then (-box/2, -box/2).
    const cyWorld = kind === 'bomb'
      ? d.ty - (-eng.camY)
      : d.dy + d.dh / 2;
    const heightTiles = (FLOOR_Y - cyWorld) / TILE;
    check(`rendered ${kind} sprite centered at rest height ${expectedRest[kind]}`,
      NEAR(heightTiles, expectedRest[kind]), `got=${heightTiles.toFixed(4)}`);
  }
}

// --- 3. Held items applied from player CENTER: standing rock=0.30, crate=0.50 ---
{
  console.log('Test 3: held item centers relative to floor while standing');
  for (const [kind, expAboveFloor] of [['rock', 0.30], ['crate', 0.50]] as const) {
    const eng = new Engine();
    eng.enemies.length = 0;
    for (const pr of eng.props) pr.alive = false;
    const p = eng.players[0];
    p.x = 30 * TILE; p.y = FLOOR_Y; p.onGround = true; p.crouching = false; p.facing = 1;
    const fresh = new Engine();
    const pr = fresh.props.find(x => x.kind === kind)!;
    pr.alive = true;
    eng.props.push(pr);
    p.held = pr;
    eng.update(DT);
    const m = CONFIG.itemMetrics[kind];
    const itemCyAboveFloor = (FLOOR_Y - (pr.y - pr.h / 2 + m.centerOffsetY * TILE)) / TILE;
    check(`standing held ${kind} center is ${expAboveFloor} above floor`,
      NEAR(itemCyAboveFloor, expAboveFloor), `got=${itemCyAboveFloor.toFixed(4)}`);
  }
}

// --- 4. Debug view shows ALL hitboxes (players, enemies, items/props) ---
{
  console.log('Test 4: debug view shows player, enemy, and item hitboxes');
  const eng = new Engine();
  eng.setKey('KeyT', true);
  eng.update(DT);
  eng.setKey('KeyT', false);
  const imgs = makeMockImages();
  const { strokeRects } = recordScene(eng, imgs);
  const greenCount = strokeRects.filter(r => r.color === '#7dff8a').length;
  const orangeCount = strokeRects.filter(r => r.color === '#ffb35c').length;
  const yellowCount = strokeRects.filter(r => r.color === '#ffe066').length;
  const aliveProps = eng.props.filter(pr => pr.alive).length;
  check('debug view draws player/dummy hitboxes', greenCount === eng.players.length, `got=${greenCount}`);
  check('debug view draws enemy hitboxes', orangeCount === eng.enemies.length, `got=${orangeCount}`);
  check('debug view draws all alive item/prop hitboxes', yellowCount === aliveProps && aliveProps >= 3,
    `got=${yellowCount} aliveProps=${aliveProps}`);
}

// --- 5. Invariants unchanged: jump apex 1.535, ledge hang depth 0.7 ---
{
  console.log('Test 5: jump height and ledge hang invariants unchanged');
  const eng = new Engine();
  eng.enemies.length = 0;
  for (const pr of eng.props) pr.alive = false;
  eng.players[1].x = 58 * TILE;
  const p = eng.players[0];
  p.x = 30 * TILE; p.y = FLOOR_Y; p.onGround = true;
  eng.setKey('Space', true);
  let apex = 0;
  for (let i = 0; i < 40; i++) {
    eng.update(DT);
    apex = Math.max(apex, (FLOOR_Y - p.y) / TILE);
  }
  check('jump apex unchanged (1.535)', NEAR(apex, 1.535, 0.005), `apex=${apex.toFixed(4)}`);
  check('ledge hang depth unchanged (0.7)', CONFIG.player.ledgeHangDepthTiles === 0.7);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
