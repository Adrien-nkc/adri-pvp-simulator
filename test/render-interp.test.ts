// Render interpolation tests: renderScene blends prev->current positions by
// alpha for drawing only. Physics state must be bit-for-bit unchanged after
// rendering, and drawn coordinates must equal prev + (curr - prev) * alpha.
// Run: npx rolldown test/render-interp.test.ts --platform node -o test/.build/render-interp.test.mjs && node test/.build/render-interp.test.mjs

import { Engine } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';

const DT = 1 / 60;
const FLOOR_Y = CONFIG.groundTopRow * TILE;
const ALPHA = 0.5;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

const IMGS: RenderImages = {
  player: { naturalWidth: 2048 } as HTMLImageElement,
  floor: { naturalWidth: 1536 } as HTMLImageElement,
  border: { naturalWidth: 1024 } as HTMLImageElement,
  caveman: { naturalWidth: 1024 } as HTMLImageElement,
  items: { naturalWidth: 2048 } as HTMLImageElement,
  blood: { naturalWidth: 1024 } as HTMLImageElement,
  bg: { naturalWidth: 512 } as HTMLImageElement,
};

interface DrawCall { img: unknown; dx: number; dy: number }
interface TranslateCall { x: number; y: number }

// Recording ctx: drawImage args are world coords (transform ignored), and
// translate() calls are captured so the camera offset can be checked.
function render(eng: Engine, alpha: number): { draws: DrawCall[]; translates: TranslateCall[] } {
  const draws: DrawCall[] = [];
  const translates: TranslateCall[] = [];
  const ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    setTransform() {}, fillRect() {}, strokeRect() {},
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
    translate(x: number, y: number) { translates.push({ x, y }); },
    scale() {},
    drawImage(img: unknown, _sx: number, _sy: number, _sw: number, _sh: number, dx: number, dy: number) {
      draws.push({ img, dx, dy });
    },
  } as unknown as CanvasRenderingContext2D;
  renderScene(ctx, eng, IMGS, 1280, 720, 1, 0, alpha);
  return { draws, translates };
}

function snapshot(eng: Engine) {
  return {
    players: eng.players.map(p => [p.x, p.y, p.prevX, p.prevY]),
    enemies: eng.enemies.map(e => [e.x, e.y, e.prevX, e.prevY]),
    props: eng.props.map(r => [r.x, r.y, r.prevX, r.prevY]),
    blood: eng.blood.map(b => [b.x, b.y, b.prevX, b.prevY]),
    cam: [eng.camX, eng.camY, eng.prevCamX, eng.prevCamY],
  };
}

function sameSnapshot(a: ReturnType<typeof snapshot>, b: ReturnType<typeof snapshot>): boolean {
  const eq = (u: number[][], v: number[][]) =>
    u.length === v.length && u.every((r, i) => r.every((n, j) => n === v[i][j]));
  return eq(a.players, b.players) && eq(a.enemies, b.enemies) &&
    eq(a.props, b.props) && eq(a.blood, b.blood) &&
    a.cam.every((n, i) => n === b.cam[i]);
}

const blend = (curr: number, prev: number, a: number) => prev + (curr - prev) * a;

// Find the drawImage call for a sprite box of `boxTiles` near expected world pos.
function findSprite(draws: DrawCall[], img: HTMLImageElement, expCx: number, expBottom: number, boxTiles: number): DrawCall | undefined {
  const box = TILE * boxTiles;
  const expDx = expCx - box / 2;
  const expDy = expBottom - box;
  return draws.find(c => c.img === img && Math.abs(c.dx - expDx) < 0.01 && Math.abs(c.dy - expDy) < 0.01);
}

console.log('Case 1: rendering does not change any physics position');
{
  const eng = new Engine();
  eng.players[1].x = 58 * TILE; eng.players[1].y = FLOOR_Y; eng.players[1].onGround = true;
  const p = eng.players[0];
  p.x = 50 * TILE; p.y = FLOOR_Y; p.onGround = true;
  // Walk right a few steps so prev != curr, then render mid-step.
  eng.setKey('KeyD', true);
  for (let i = 0; i < 5; i++) eng.update(DT);
  eng.setKey('KeyD', false);
  const before = snapshot(eng);
  render(eng, ALPHA);
  render(eng, 0);
  render(eng, 1);
  check('all positions identical after renders at alpha 0/0.5/1',
    sameSnapshot(before, snapshot(eng)));
}

console.log('Case 2: drawn positions are blended by alpha');
{
  const eng = new Engine();
  eng.players[1].x = 58 * TILE; eng.players[1].y = FLOOR_Y; eng.players[1].onGround = true;
  const p = eng.players[0];
  p.x = 50 * TILE; p.y = FLOOR_Y; p.onGround = true;
  eng.setKey('KeyD', true);
  for (let i = 0; i < 5; i++) eng.update(DT);
  eng.setKey('KeyD', false);

  // Give the caveman, a prop and a blood drop known prev offsets.
  const e = eng.enemies[0];
  e.prevX = e.x - 30; e.prevY = e.y - 12;
  const prop = eng.props.find(r => r.alive)!;
  prop.prevX = prop.x - 20; prop.prevY = prop.y - 8;
  eng.blood.push({ x: 100, y: 200, prevX: 60, prevY: 160, vx: 0, vy: 0, size: 14, life: 1, maxLife: 1, landed: false });

  const { draws, translates } = render(eng, ALPHA);

  // Player sprite: box = spriteBoxTiles, bottom = blended y.
  const pBox = TILE * CONFIG.player.spriteBoxTiles;
  const pCx = blend(p.x + p.w / 2, p.prevX + p.w / 2, ALPHA);
  const pBot = blend(p.y, p.prevY, ALPHA);
  check('player sprite at blended position',
    !!findSprite(draws, IMGS.player, pCx, pBot, CONFIG.player.spriteBoxTiles),
    `expected cx=${pCx.toFixed(2)} bot=${pBot.toFixed(2)}`);

  // Caveman sprite: square box = cavemanBoxTiles, bottom = blended y.
  const eCx = blend(e.x + e.w / 2, e.prevX + e.w / 2, ALPHA);
  const eBot = blend(e.y, e.prevY, ALPHA);
  check('caveman sprite at blended position',
    !!findSprite(draws, IMGS.caveman, eCx, eBot, CONFIG.cavemanBoxTiles),
    `expected cx=${eCx.toFixed(2)} bot=${eBot.toFixed(2)}`);

  // Prop sprite: bottom = blended y (item cell anchored to feet).
  const propCx = blend(prop.x + prop.w / 2, prop.prevX + prop.w / 2, ALPHA);
  const propBot = blend(prop.y, prop.prevY, ALPHA);
  const item = prop.kind === 'pot' ? CONFIG.potItem : prop.kind === 'crate' ? CONFIG.crateItem : CONFIG.rockItem;
  const propBox = item.opaqueH > 0 ? prop.h / item.opaqueH * CONFIG.itemsCellPx : prop.h;
  const propDrawFound = draws.some(c => c.img === IMGS.items &&
    Math.abs(c.dx - (propCx - propBox / 2)) < 0.5 &&
    Math.abs(c.dy - (propBot - (CONFIG.itemsCellPx - item.bottomPadPx) * (propBox / CONFIG.itemsCellPx))) < 0.5);
  check('prop sprite at blended position', propDrawFound,
    `expected cx=${propCx.toFixed(2)} bot=${propBot.toFixed(2)}`);

  // Blood drop: center at blended x/y, size square.
  const bCx = blend(100, 60, ALPHA);
  const bCy = blend(200, 160, ALPHA);
  check('blood drop at blended position',
    draws.some(c => c.img === IMGS.blood &&
      Math.abs(c.dx - (bCx - eng.blood[eng.blood.length - 1].size / 2)) < 0.01 &&
      Math.abs(c.dy - (bCy - eng.blood[eng.blood.length - 1].size / 2)) < 0.01),
    `expected center=(${bCx},${bCy})`);

  // Camera: the world->screen translate must use blended camX/camY.
  const expCamX = blend(eng.camX, eng.prevCamX, ALPHA);
  const expCamY = blend(eng.camY, eng.prevCamY, ALPHA);
  const camTranslate = translates.find(t => Math.abs(t.x + expCamX) < 0.01 && Math.abs(t.y + expCamY) < 0.01);
  check('camera translate at blended position', !!camTranslate,
    `expected translate=(${-expCamX},${-expCamY}) got last=(${translates.at(-1)?.x},${translates.at(-1)?.y})`);
}

console.log('Case 3: alpha = 1 draws the latest physics state (old behaviour)');
{
  const eng = new Engine();
  eng.players[1].x = 58 * TILE; eng.players[1].y = FLOOR_Y; eng.players[1].onGround = true;
  const p = eng.players[0];
  p.x = 50 * TILE; p.y = FLOOR_Y; p.onGround = true;
  eng.setKey('KeyD', true);
  for (let i = 0; i < 5; i++) eng.update(DT);
  eng.setKey('KeyD', false);

  const { draws } = render(eng, 1);
  const pCx = p.x + p.w / 2;
  const pBot = p.y;
  check('alpha=1 player sprite at current position',
    !!findSprite(draws, IMGS.player, pCx, pBot, CONFIG.player.spriteBoxTiles));
}

console.log('Case 4: new objects and teleports do not slide (prev = current)');
{
  const eng = new Engine();
  const p = eng.players[0];
  // Before any update prev == curr at spawn: alpha=0 still draws at spawn pos.
  const { draws } = render(eng, 0);
  const pCx = p.x + p.w / 2;
  const pBot = p.y;
  check('fresh engine alpha=0 draws at spawn (no slide)',
    !!findSprite(draws, IMGS.player, pCx, pBot, CONFIG.player.spriteBoxTiles));

  // Ledge-grab teleport syncs prev: jump into the 2-block pillar's left face.
  const eng2 = new Engine();
  const q = eng2.players[0];
  q.x = 42 * TILE - (CONFIG.player.widthTiles * TILE); // touching pillar left face
  q.y = FLOOR_Y; q.vx = 0; q.vy = 0; q.onGround = true;
  q.facing = 1; q.hanging = false; q.noGrabT = 0;
  eng2.setKey('Space', true);
  let grabbed = false;
  for (let i = 0; i < Math.round(0.8 / DT) && !grabbed; i++) {
    eng2.update(DT);
    grabbed = q.hanging;
  }
  eng2.setKey('Space', false);
  if (grabbed) {
    check('ledge grab snap sets prev = current', q.prevX === q.x && q.prevY === q.y,
      `prev=(${q.prevX},${q.prevY}) curr=(${q.x},${q.y})`);
  } else {
    check('ledge grab snap sets prev = current', false, 'grab never triggered');
  }
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
