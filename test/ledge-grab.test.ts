// Regression tests for automatic ledge grab while facing a wall (no A/D required).
// Run: npx rolldown test/ledge-grab.test.ts --platform node -o test/.build/ledge-grab.test.mjs && node test/.build/ledge-grab.test.mjs

import { Engine } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { CONFIG } from '../src/game/config';
import { TILE, PLAYER_H, PLAYER_W } from '../src/game/types';

const DT = 1 / 60;
const FLOOR_Y = CONFIG.groundTopRow * TILE;
// Existing 2-block-tall solid pillar in buildLevel(): x = 42..45, rows 30..31.
const PILLAR_LEFT_X = 42 * TILE;
const PILLAR_RIGHT_X = 46 * TILE;
const PILLAR_TOP_Y = 30 * TILE;
// Existing 8-block-tall staircase wall in buildLevel(): x = 24..25, rows 24..31.
const TALL_WALL_RIGHT_X = 26 * TILE;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function setup(x: number, facing: 1 | -1) {
  const eng = new Engine();
  const p = eng.players[0];
  p.x = x;
  p.y = FLOOR_Y;
  p.vx = 0;
  p.vy = 0;
  p.h = PLAYER_H;
  p.facing = facing;
  p.onGround = true;
  p.crouching = false;
  p.hanging = false;
  p.noGrabT = 0;
  return { eng, p };
}

function jumpAndTrack(
  eng: Engine,
  seconds: number,
  options?: { holdKey?: 'KeyA' | 'KeyD'; releaseAfterFrames?: number },
) {
  const p = eng.players[0];
  let everHung = false;
  let minTop = p.y - p.h;
  if (options?.holdKey) eng.setKey(options.holdKey, true);
  eng.setKey('Space', true);
  const frames = Math.round(seconds / DT);
  for (let i = 0; i < frames; i++) {
    if (options?.releaseAfterFrames !== undefined && i === options.releaseAfterFrames) {
      eng.setKey('Space', false);
    }
    eng.update(DT);
    if (p.hanging) everHung = true;
    minTop = Math.min(minTop, p.y - p.h);
  }
  eng.setKey('Space', false);
  if (options?.holdKey) eng.setKey(options.holdKey, false);
  return { everHung, minTop };
}

// --- Case 1: Touching left side of 2-block pillar, facing it, Space only ---
{
  console.log('Case 1: left side of 2-block pillar, facing right, Space only');
  const { eng, p } = setup(PILLAR_LEFT_X - PLAYER_W, 1);
  const res = jumpAndTrack(eng, 0.8);
  check('hangs automatically without pressing D', res.everHung && p.hanging, `hanging=${p.hanging} y=${p.y.toFixed(1)}`);
  check('hangDir is +1 (right wall)', p.hangDir === 1, `hangDir=${p.hangDir}`);
  check('snapped to ledge height', Math.abs(p.y - (PILLAR_TOP_Y + CONFIG.player.ledgeHangDepthTiles * TILE)) < 1e-6, `y=${p.y}`);
}

// --- Case 2: Touching right side of 2-block pillar, facing it, Space only ---
{
  console.log('Case 2: right side of 2-block pillar, facing left, Space only');
  const { eng, p } = setup(PILLAR_RIGHT_X, -1);
  const res = jumpAndTrack(eng, 0.8);
  check('hangs automatically without pressing A', res.everHung && p.hanging, `hanging=${p.hanging} y=${p.y.toFixed(1)}`);
  check('hangDir is -1 (left wall)', p.hangDir === -1, `hangDir=${p.hangDir}`);
  check('snapped to ledge height', Math.abs(p.y - (PILLAR_TOP_Y + CONFIG.player.ledgeHangDepthTiles * TILE)) < 1e-6, `y=${p.y}`);
}

// --- Case 3: Holding A or D into the wall still hangs ---
{
  console.log('Case 3: holding A/D into the wall');
  const left = setup(PILLAR_LEFT_X - PLAYER_W, 1);
  const leftRes = jumpAndTrack(left.eng, 0.8, { holdKey: 'KeyD' });
  check('holding D into left side hangs', leftRes.everHung && left.p.hanging, `hanging=${left.p.hanging}`);

  const right = setup(PILLAR_RIGHT_X, -1);
  const rightRes = jumpAndTrack(right.eng, 0.8, { holdKey: 'KeyA' });
  check('holding A into right side hangs', rightRes.everHung && right.p.hanging, `hanging=${right.p.hanging}`);
}

// --- Case 4: Facing away from the wall, Space only: no grab ---
{
  console.log('Case 4: facing away from wall, Space only');
  const left = setup(PILLAR_LEFT_X - PLAYER_W, -1);
  const leftRes = jumpAndTrack(left.eng, 0.8);
  check('left side facing away does not grab', !leftRes.everHung && !left.p.hanging, `hanging=${left.p.hanging}`);

  const right = setup(PILLAR_RIGHT_X, 1);
  const rightRes = jumpAndTrack(right.eng, 0.8);
  check('right side facing away does not grab', !rightRes.everHung && !right.p.hanging, `hanging=${right.p.hanging}`);
}

// --- Case 5: Not touching the wall (gap > 2px), Space only: no grab ---
{
  console.log('Case 5: not touching the wall, Space only');
  const left = setup(PILLAR_LEFT_X - PLAYER_W - 4, 1);
  const leftRes = jumpAndTrack(left.eng, 0.8);
  check('4px away from left side does not grab', !leftRes.everHung && !left.p.hanging, `hanging=${left.p.hanging}`);

  const right = setup(PILLAR_RIGHT_X + 4, -1);
  const rightRes = jumpAndTrack(right.eng, 0.8);
  check('4px away from right side does not grab', !rightRes.everHung && !right.p.hanging, `hanging=${right.p.hanging}`);
}

// --- Case 6: Jump too low to reach the top corner: no grab ---
{
  console.log('Case 6: jump too low to reach top corner');
  // 6a: full jump against the 8-block-tall staircase wall.
  const tall = setup(TALL_WALL_RIGHT_X, -1);
  const tallRes = jumpAndTrack(tall.eng, 0.8);
  check('full jump against 8-block wall does not grab', !tallRes.everHung && !tall.p.hanging, `hanging=${tall.p.hanging}`);

  // 6b: short hop (early Space release) against the 2-block pillar.
  const short = setup(PILLAR_LEFT_X - PLAYER_W, 1);
  const shortRes = jumpAndTrack(short.eng, 0.8, { releaseAfterFrames: 1 });
  check('short hop actually stayed below grab window', shortRes.minTop > PILLAR_TOP_Y + 0.3 * TILE,
    `minTop=${shortRes.minTop.toFixed(1)} windowMax=${(PILLAR_TOP_Y + 0.3 * TILE).toFixed(1)}`);
  check('short hop on 2-block pillar does not grab', !shortRes.everHung && !short.p.hanging, `hanging=${short.p.hanging}`);
}

// --- Case 7: While hanging, Space jumps up, and S + Space drops without re-grabbing ---
{
  console.log('Case 7: while hanging, Space jumps up and S + Space drops cleanly');
  // 7a: Space jumps up from hang.
  const j = setup(PILLAR_LEFT_X - PLAYER_W, 1);
  jumpAndTrack(j.eng, 0.6);
  check('setup reached hanging state for jump-up', j.p.hanging);
  const yBefore = j.p.y;
  j.eng.setKey('Space', true);
  j.eng.update(DT);
  j.eng.setKey('Space', false);
  j.eng.update(DT); // stepHanging releases and sets vy=-JUMP_V; movement applies on the next tick
  check('Space while hanging releases and jumps up', !j.p.hanging && j.p.vy < 0 && j.p.y < yBefore,
    `hanging=${j.p.hanging} vy=${j.p.vy.toFixed(1)} y ${yBefore.toFixed(1)} -> ${j.p.y.toFixed(1)}`);

  // 7b: S + Space drops without grabbing again.
  const d = setup(PILLAR_LEFT_X - PLAYER_W, 1);
  jumpAndTrack(d.eng, 0.6);
  check('setup reached hanging state for drop', d.p.hanging);
  d.eng.setKey('KeyS', true);
  d.eng.setKey('Space', true);
  let regrabbed = false;
  for (let i = 0; i < 60; i++) {
    if (i === 1) d.eng.setKey('Space', false);
    d.eng.update(DT);
    if (d.p.hanging) regrabbed = true;
  }
  d.eng.setKey('KeyS', false);
  check('S + Space drops without re-grabbing', !regrabbed && !d.p.hanging, `regrabbed=${regrabbed}`);
  check('landed on lowest floor after drop', d.p.onGround && Math.abs(d.p.y - FLOOR_Y) < 1e-6,
    `onGround=${d.p.onGround} y=${d.p.y.toFixed(1)}`);
}

// --- Frame logging helpers: which sheet cell players[0] draws each tick ---
const RECORD_IMGS: RenderImages = {
  player: { naturalWidth: 2048 } as HTMLImageElement,
  floor: { naturalWidth: 1536 } as HTMLImageElement,
  border: { naturalWidth: 1024 } as HTMLImageElement,
  caveman: { naturalWidth: 1024 } as HTMLImageElement,
  items: { naturalWidth: 2048 } as HTMLImageElement,
  blood: { naturalWidth: 1024 } as HTMLImageElement,
  bg: { naturalWidth: 512 } as HTMLImageElement,
};

// Sheet cell "col,row" drawn for the human (matched by its draw x).
function humanCell(eng: Engine, nowSec: number): string {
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
  renderScene(ctx, eng, RECORD_IMGS, 1280, 720, 1, nowSec);
  const p = eng.players[0];
  const box = TILE * CONFIG.player.spriteBoxTiles;
  const expectedDx = p.x + p.w / 2 - box / 2;
  for (const c of calls) {
    if (c.img === RECORD_IMGS.player && Math.abs(c.dx - expectedDx) < 1) {
      return `${c.sx / 128},${c.sy / 128}`;
    }
  }
  return 'none';
}

// Jump/fall frames live on row 9 (idx 144-151); hang frames are row 3 cols 8-11 (idx 56-59).
const JUMP_FALL_CELLS = new Set(['0,9', '1,9', '2,9', '3,9', '4,9', '5,9', '6,9', '7,9']);
// Walk frames are row 0 cols 1-8 (idx 1-8); stand is 0,0.
const WALK_CELLS = new Set(['0,0', '1,0', '2,0', '3,0', '4,0', '5,0', '6,0', '7,0', '8,0']);
const HANG_CELLS = new Set(['8,3', '9,3', '10,3', '11,3']);
// The removed LedgeFlip transition occupied row 2 cols 4-10 (idx 36-42).
const FLIP_CELLS = new Set(['4,2', '5,2', '6,2', '7,2', '8,2', '9,2', '10,2']);

function assertCleanGrab(label: string, cells: string[], hangStart: number, preAllowed: Set<string>) {
  const pre = cells.slice(0, hangStart);
  const post = cells.slice(hangStart);
  check(`${label}: frames before grab are only expected poses`,
    pre.every(c => preAllowed.has(c)), `pre=${pre.join(' ')}`);
  check(`${label}: grab tick goes straight to a hang frame`,
    post.length > 0 && HANG_CELLS.has(post[0]), `firstHang=${post[0]}`);
  check(`${label}: only hang frames after grab`,
    post.every(c => HANG_CELLS.has(c)), `post=${post.slice(0, 8).join(' ')}`);
  check(`${label}: no flip transition frames ever`,
    cells.every(c => !FLIP_CELLS.has(c)), `bad=${cells.filter(c => FLIP_CELLS.has(c)).join(' ')}`);
}

// Record the human's cell every tick while jumping into a ledge grab.
function jumpGrabCells(x: number, facing: 1 | -1, seconds = 0.9): { eng: Engine; cells: string[]; hangStart: number } {
  const { eng, p } = setup(x, facing);
  eng.enemies.length = 0;
  for (const prop of eng.props) prop.alive = false;
  eng.setKey('Space', true);
  const cells: string[] = [];
  let hangStart = -1;
  const frames = Math.round(seconds / DT);
  for (let i = 0; i < frames; i++) {
    eng.update(DT);
    if (hangStart < 0 && p.hanging) hangStart = cells.length;
    cells.push(humanCell(eng, i * DT));
  }
  eng.setKey('Space', false);
  return { eng, cells, hangStart };
}

// --- Case 8: Jump grab frame log on both ledges ---
{
  console.log('Case 8: jump grab plays jump/fall then hang, no transition frames');
  for (const [label, x, facing] of [
    ['left ledge', PILLAR_LEFT_X - PLAYER_W, 1],
    ['right ledge', PILLAR_RIGHT_X, -1],
  ] as const) {
    const { cells, hangStart } = jumpGrabCells(x, facing);
    check(`${label}: grab happened`, hangStart >= 0, `hangStart=${hangStart}`);
    assertCleanGrab(label, cells, Math.max(0, hangStart), JUMP_FALL_CELLS);
  }
}

// --- Case 9: Walk off a ledge, turn back mid-fall, grab ---
{
  console.log('Case 9: walk off platform edge, turn back, grab frame log');
  // Stand on the platform (top row 24) near its right edge (face at 53*TILE),
  // hold D to walk off, tap A once mid-fall to face back into the ledge.
  const eng = new Engine();
  const p = eng.players[0];
  p.x = 53 * TILE - PLAYER_W - 2;
  p.y = 24 * TILE;
  p.vx = 0; p.vy = 0; p.onGround = true; p.h = PLAYER_H; p.facing = 1;
  eng.enemies.length = 0;
  for (const prop of eng.props) prop.alive = false;

  eng.setKey('KeyD', true);
  const cells: string[] = [];
  let hangStart = -1;
  let turned = false;
  for (let i = 0; i < 120; i++) {
    eng.update(DT);
    if (!p.onGround && !turned) {
      // Turn back: release D first so the single A frame actually flips facing.
      eng.setKey('KeyD', false);
      eng.setKey('KeyA', true);
      eng.update(DT);
      eng.setKey('KeyA', false);
      turned = true;
      if (hangStart < 0 && p.hanging) hangStart = cells.length;
      cells.push(humanCell(eng, i * DT));
      continue;
    }
    if (hangStart < 0 && p.hanging) hangStart = cells.length;
    cells.push(humanCell(eng, i * DT));
  }
  eng.setKey('KeyD', false);
  eng.setKey('KeyA', false);
  check('walk-off turn-back: grab happened', hangStart >= 0, `hangStart=${hangStart} facing=${p.facing}`);
  assertCleanGrab('walk-off', cells, Math.max(0, hangStart), new Set([...JUMP_FALL_CELLS, ...WALK_CELLS]));
}

// Crawl-off uses the dedicated turn sequence. Jump and walk-off grabs above skip it.
{
  const { eng, p } = setup(PILLAR_RIGHT_X + .15296 * TILE - PLAYER_W / 2, 1);
  p.y = PILLAR_TOP_Y;
  eng.enemies.length = 0;
  for (const prop of eng.props) prop.alive = false;
  eng.setKey('KeyS', true);
  eng.setKey('KeyD', true);
  const cells = [];
  for (let frame = 0; frame <= 29; frame++) {
    eng.update(DT);
    cells.push(humanCell(eng, frame * DT));
  }
  check('crawl-off plays all lowering poses in order and finishes on the normal hang',
    [...new Set(cells)].join(' ') === '4,2 5,2 6,2 7,2 8,2 9,2 10,2 11,3' && p.hanging,
    cells.join(' '));
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
