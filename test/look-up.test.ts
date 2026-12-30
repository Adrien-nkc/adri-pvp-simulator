// Look-up (W) must tilt once through frames 129-132 then hold frame 132;
// releasing W returns to normal; pressing W again tilts once and holds.
// Run: npx rolldown test/look-up.test.ts --platform node -o test/.build/look-up.test.mjs && node test/.build/look-up.test.mjs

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

const imgs: RenderImages = {
  player: { naturalWidth: 2048 } as HTMLImageElement,
  floor: { naturalWidth: 1536 } as HTMLImageElement,
  border: { naturalWidth: 1024 } as HTMLImageElement,
  caveman: { naturalWidth: 1024 } as HTMLImageElement,
  items: { naturalWidth: 2048 } as HTMLImageElement,
  blood: { naturalWidth: 1024 } as HTMLImageElement,
  bg: { naturalWidth: 512 } as HTMLImageElement,
};

// Returns the sheet cell (col,row) drawn for players[0] (the human, leftmost).
function playerCell(eng: Engine, nowSec: number): string {
  const calls: Array<{ img: unknown; sx: number; sy: number; dx: number }> = [];
  const ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    setTransform() {}, fillRect() {}, strokeRect() {},
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
    translate() {}, scale() {},
    drawImage(img: unknown, sx: number, sy: number, _sw: number, _sh: number, dx: number) {
      calls.push({ img, sx, sy, dx });
    },
  } as unknown as CanvasRenderingContext2D;
  renderScene(ctx, eng, imgs, 1280, 720, 1, nowSec);
  const p = eng.players[0];
  const box = TILE * CONFIG.player.spriteBoxTiles;
  const expectedDx = p.x + p.w / 2 - box / 2;
  for (const c of calls) {
    if (c.img === imgs.player && Math.abs(c.dx - expectedDx) < 1) {
      return `${c.sx / 128},${c.sy / 128}`;
    }
  }
  return 'none';
}

function setup(): Engine {
  const eng = new Engine();
  const p = eng.players[0];
  p.x = CONFIG.spawnTileX * TILE;
  p.y = FLOOR_Y;
  p.vx = 0; p.vy = 0;
  p.onGround = true;
  eng.enemies.length = 0; // keep the scene quiet
  for (const prop of eng.props) prop.alive = false;
  return eng;
}

// Case 1: hold W for 3s — tilts once, then the frame never changes.
{
  console.log('Case 1: hold W for 3 seconds');
  const eng = setup();
  eng.setKey('KeyW', true);
  const cells: string[] = [];
  for (let i = 0; i < Math.round(3 / DT); i++) {
    eng.update(DT);
    cells.push(playerCell(eng, i * DT));
  }
  eng.setKey('KeyW', false);

  const distinct = [...new Set(cells)];
  // Look-up cells live on row 8; the held frame is the last look-up column.
  const lastCol = (CONFIG.player.lookUpStartFrame + CONFIG.player.lookUpFrameCount - 1) % 16;
  const heldCell = `${lastCol},8`;
  const tail = cells.slice(Math.round(1 / DT)); // after the ~0.13s tilt
  check('tilt plays more than one frame', distinct.filter((c) => c.endsWith(',8')).length >= 2,
    `cells=${distinct.join(' ')}`);
  check('frame never changes after the tilt', tail.every((c) => c === heldCell),
    `held=${heldCell} tailCells=${[...new Set(tail)].join(' ')}`);
}

// Case 2: release W — head returns to normal.
{
  console.log('Case 2: release W returns to normal');
  const eng = setup();
  eng.setKey('KeyW', true);
  for (let i = 0; i < Math.round(1 / DT); i++) eng.update(DT);
  eng.setKey('KeyW', false);
  for (let i = 0; i < 10; i++) eng.update(DT);
  const cell = playerCell(eng, 1);
  check('standing frame after release', cell === '0,0', `cell=${cell}`);
}

// Case 3: press W again — tilts up once and holds.
{
  console.log('Case 3: press W again tilts once and holds');
  const eng = setup();
  eng.setKey('KeyW', true);
  for (let i = 0; i < Math.round(1 / DT); i++) eng.update(DT);
  eng.setKey('KeyW', false);
  for (let i = 0; i < 10; i++) eng.update(DT);
  eng.setKey('KeyW', true);
  const cells: string[] = [];
  for (let i = 0; i < Math.round(1 / DT); i++) {
    eng.update(DT);
    cells.push(playerCell(eng, i * DT));
  }
  eng.setKey('KeyW', false);
  const lastCol = (CONFIG.player.lookUpStartFrame + CONFIG.player.lookUpFrameCount - 1) % 16;
  const heldCell = `${lastCol},8`;
  const tiltCells = [...new Set(cells.filter((c) => c.endsWith(',8')))];
  const tail = cells.slice(Math.round(0.5 / DT));
  check('second press tilts through multiple frames', tiltCells.length >= 2,
    `cells=${tiltCells.join(' ')}`);
  check('second press holds the fully up frame', tail.every((c) => c === heldCell),
    `held=${heldCell} tailCells=${[...new Set(tail)].join(' ')}`);
}

// Case 4: hanging + W looks (camera pan state) but never plays the look-up anim.
{
  console.log('Case 4: hanging look shows no look-up animation');
  const eng = setup();
  const p = eng.players[0];
  p.x = 20 * TILE;
  p.y = 20 * TILE;
  p.vx = 0; p.vy = 0;
  p.onGround = false;
  p.hanging = true;
  p.hangDir = 1;
  p.facing = 1;
  p.crouching = false;
  eng.setKey('KeyW', true);
  const cells: string[] = [];
  for (let i = 0; i < Math.round(1 / DT); i++) {
    eng.update(DT);
    cells.push(playerCell(eng, i * DT));
  }
  eng.setKey('KeyW', false);
  // Hang pose is flat cell 59 -> col 11, row 3. Look-up cells live on row 8.
  check('lookUp state is active while hanging', p.lookUp === true, `lookUp=${p.lookUp}`);
  check('hang frame never changes during W', cells.every((c) => c === '11,3'),
    `cells=${[...new Set(cells)].join(' ')}`);
  check('no look-up row-8 cell appears', cells.every((c) => !c.endsWith(',8')),
    `cells=${[...new Set(cells)].join(' ')}`);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
