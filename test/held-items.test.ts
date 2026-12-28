// Tests for measured center-to-center held offsets, facing mirror, crouch offsets,
// sprite size/centering, draw order, and pickup reach.
// Run: npx rolldown test/held-items.test.ts --platform node -o test/.build/held-items.test.mjs && node test/.build/held-items.test.mjs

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

function makeRoom() {
  const eng = new Engine();
  eng.enemies.length = 0;
  for (const prop of eng.props) prop.alive = false;
  eng.players[1].x = 58 * TILE;
  eng.players[1].y = FLOOR_Y;
  eng.players[1].onGround = true;
  const p = eng.players[0];
  p.x = 30 * TILE;
  p.y = FLOOR_Y;
  p.vx = 0;
  p.vy = 0;
  p.onGround = true;
  p.crouching = false;
  p.h = CONFIG.player.heightTiles * TILE;
  return { eng, p };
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

function recordDraws(eng: Engine, imgs: RenderImages, alpha = 1) {
  const draws: Array<{ img: unknown; sx: number; sy: number; sh: number; dx: number; dy: number; dw: number; dh: number }> = [];
  const ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, filter: 'none',
    setTransform() {}, fillRect() {}, strokeRect() {},
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
    translate() {}, scale() {}, rotate() {},
    drawImage(img: unknown, sx: number, sy: number, _sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) {
      draws.push({ img, sx, sy, sh, dx, dy, dw, dh });
    },
  } as unknown as CanvasRenderingContext2D;
  renderScene(ctx, eng, imgs, 1280, 720, 1, 0, alpha);
  return draws;
}

{
  const { eng, p } = makeRoom();
  const imgs = makeMockImages();
  const rock = eng.props.find(o => o.kind === 'rock')!;
  Object.assign(rock, { alive: true, x: p.x, y: FLOOR_Y, onGround: true });
  const calls = recordDraws(eng, imgs);
  const sc = CONFIG.floorCellPx;
  const [col, row] = CONFIG.tileSurfaceCell;
  const surface = calls.filter(d => d.img === imgs.floor && d.sx === col * sc && d.dx === p.x &&
    d.sy >= row * sc && d.sy < (row + 1) * sc && d.dy >= FLOOR_Y - TILE / 2 && d.dy <= FLOOR_Y);
  const [back, front] = surface;
  check('split exactly at floor line with no duplicate surface pixels', surface.length === 2 &&
    back.sy === row * sc + sc / 2 && back.sh === sc / 2 && back.dy === FLOOR_Y && back.dh === TILE / 2 &&
    front.sy === row * sc && front.sh === sc / 2 && front.dy === FLOOR_Y - TILE / 2 && front.dh === TILE / 2);
  for (const img of [imgs.items, imgs.player]) {
    const index = calls.findIndex(d => d.img === img);
    check('only the top trim covers ' + (img === imgs.items ? 'resting rock' : 'feet'),
      calls.indexOf(back) < index && index < calls.indexOf(front));
  }
}

for (const kind of ['dummy', 'caveman', 'rock', 'pot', 'crate', 'bomb'] as const) {
  const { eng, p } = makeRoom();
  const imgs = makeMockImages();
  if (kind === 'bomb') {
    eng.setKey('KeyK', true);
    eng.update(DT);
  }
  if (kind === 'caveman') eng.enemies.push(new Engine().enemies[0]);
  p.held = kind === 'dummy' ? eng.players[1] : kind === 'caveman' ? eng.enemies[0] :
    eng.props.find(o => o.kind === kind)!;
  p.held.alive = true;
  for (const climbing of [false, true]) {
    p.onRope = climbing ? 1 : null;
    const calls = recordDraws(eng, imgs);
    const actors = calls.filter(d =>
      d.img === imgs.player || d.img === imgs.items || d.img === imgs.caveman);
    const carrier = actors.findIndex(d => d.img === imgs.player && NEAR(d.dx + d.dw / 2, p.x + p.w / 2));
    const itemImage = kind === 'dummy' ? imgs.player : kind === 'caveman' ? imgs.caveman : imgs.items;
    const held = actors.findIndex((d, index) => index !== carrier && d.img === itemImage);
    const trim = calls.findIndex(d => d.img === imgs.floor && d.dy === FLOOR_Y - TILE / 2 &&
      d.dh === TILE / 2 && d.sy === CONFIG.tileSurfaceCell[1] * CONFIG.floorCellPx);
    check(kind + ' behind floor trim, climbing=' + climbing, held >= 0 && calls.indexOf(actors[held]) < trim);
    check(kind + ' drawn once ' + (climbing ? 'behind climber' : 'in front of carrier'),
      actors.length === (kind === 'dummy' ? 2 : 3) && carrier >= 0 && held >= 0 &&
      (climbing ? held < carrier : held > carrier));
  }
}

{
  const { eng } = makeRoom();
  const p = eng.players[1];
  p.human = true;
  const imgs = makeMockImages();
  const cfg = CONFIG.crate.pickupPopup;
  eng.cratePickups.push({
    kind: 'ropePile', id: 900, x: p.x, y: p.y, prevX: p.x, prevY: p.y,
    w: .4 * TILE, h: .56 * TILE, vx: 0, vy: 0, alive: true, onGround: true, collectDelayFrames: 0,
  });
  eng.update(DT);
  eng.setKey('KeyA', true, p.id);
  for (let frame = 1; frame <= 12; frame++) {
    eng.setKey('ShiftLeft', frame <= 3, p.id);
    eng.setKey('Space', frame >= 6, p.id);
    eng.update(DT);
    const icon = recordDraws(eng, imgs, .5).find(d => d.img === imgs.items && d.dw === cfg.sizeTiles * TILE);
    const rise = cfg.riseTilesPerSec * DT * (frame + .5);
    check('popup follows collector at half-frame ' + frame, !!icon &&
      NEAR(icon.dx + icon.dw / 2, (p.x + p.prevX + p.w) / 2) &&
      NEAR(icon.dy + icon.dh / 2, (p.y + p.prevY) / 2 - p.h - (cfg.startAboveHeadTiles + rise) * TILE));
  }
  check('collector actually ran and jumped', p.x < 57 * TILE && p.y < FLOOR_Y);
}

// --- 1. Listed items: standing & crouching offsets, both facings, sprite centered at 1.25T, drawn in front ---
for (const kind of ['crate', 'pot', 'rock', 'caveman'] as const) {
  console.log(`Test: held ${kind} (standing & crouching, right & left)`);
  const m = CONFIG.itemMetrics[kind];
  for (const facing of [1, -1] as const) {
    for (const crouching of [false, true]) {
      const { eng, p } = makeRoom();
      p.facing = facing;
      p.crouching = crouching;
      p.h = (crouching ? CONFIG.player.crouchHeightTiles : CONFIG.player.heightTiles) * TILE;

      let held;
      if (kind === 'caveman') {
        const fresh = new Engine();
        const e = fresh.enemies[0];
        e.stunT = 6;
        e.alive = true;
        eng.enemies.push(e);
        held = e;
      } else {
        const fresh = new Engine();
        const pr = fresh.props.find(x => x.kind === kind)!;
        pr.alive = true;
        eng.props.push(pr);
        held = pr;
      }
      p.held = held;
      if (crouching) eng.setKey('KeyS', true);
      eng.update(DT);

      const pCx = p.x + p.w / 2;
      const pCy = p.y - CONFIG.actorCenterAboveFeetTiles * TILE;
      // Convert hitbox back to item center (+y up).
      const itemCx = held.x + held.w / 2;
      const hbCy = held.y - held.h / 2;
      const itemCy = hbCy + m.centerOffsetY * TILE;

      const gotX = (itemCx - pCx) / TILE;
      const gotY = (pCy - itemCy) / TILE; // +y up
      const expX = facing * m.holdX;
      const expY = crouching ? m.holdYCrouch : m.holdY;
      const tag = `${kind} f=${facing} crouch=${crouching}`;

      check(`${tag}: offset X=${expX}`, NEAR(gotX, expX), `got=${gotX.toFixed(4)}`);
      check(`${tag}: offset Y=${expY}`, NEAR(gotY, expY), `got=${gotY.toFixed(4)}`);

      // Check sprite size (1.25T), centered on item center, and drawn AFTER player.
      const imgs = makeMockImages();
      const draws = recordDraws(eng, imgs);
      const targetImg = kind === 'caveman' ? imgs.caveman : imgs.items;
      const playerIdx = draws.findIndex(d => d.img === imgs.player);
      const heldIdx = draws.findIndex(d => d.img === targetImg);
      const hd = draws[heldIdx];
      check(`${tag}: drawn in front of player`, heldIdx > playerIdx && heldIdx !== -1,
        `playerIdx=${playerIdx} heldIdx=${heldIdx}`);
      if (hd) {
        const drawCx = hd.dx + hd.dw / 2;
        const drawCy = hd.dy + hd.dh / 2;
        check(`${tag}: sprite is ${m.spriteTiles}T square`,
          NEAR(hd.dw / TILE, m.spriteTiles) && NEAR(hd.dh / TILE, m.spriteTiles),
          `w=${(hd.dw / TILE).toFixed(3)} h=${(hd.dh / TILE).toFixed(3)}`);
        check(`${tag}: sprite centered on item center (ignore hitbox offset)`,
          NEAR(drawCx, itemCx) && NEAR(drawCy, itemCy),
          `draw=(${drawCx.toFixed(1)},${drawCy.toFixed(1)}) item=(${itemCx.toFixed(1)},${itemCy.toFixed(1)})`);
      }
      eng.setKey('KeyS', false);
    }
  }
}

// --- 2. Config entries for not-yet-spawned items (idol, skull, shotgun) ---
{
  console.log('Test: config metrics for idol, skull, shotgun');
  check('skull sprite is 1.05T', CONFIG.itemMetrics.skull.spriteTiles === 1.05);
  check('idol offset (0.40, -0.050 / -0.109)',
    CONFIG.itemMetrics.idol.holdX === 0.40 &&
    CONFIG.itemMetrics.idol.holdY === -0.050 &&
    CONFIG.itemMetrics.idol.holdYCrouch === -0.109);
  check('shotgun offset (0.35, -0.250 / -0.359)',
    CONFIG.itemMetrics.shotgun.holdX === 0.35 &&
    CONFIG.itemMetrics.shotgun.holdY === -0.250 &&
    CONFIG.itemMetrics.shotgun.holdYCrouch === -0.359);
}

// --- 3. Pickup reach: crate 0.6 works / 0.8 fails; pot 0.4 works / 0.6 fails ---
{
  console.log('Test: pickup reach by center distance');
  const tryPickup = (kind: 'crate' | 'pot', distTiles: number) => {
    const { eng, p } = makeRoom();
    const fresh = new Engine();
    const pr = fresh.props.find(x => x.kind === kind)!;
    pr.alive = true;
    pr.onGround = true;
    const pCx = p.x + p.w / 2;
    pr.x = pCx + distTiles * TILE - pr.w / 2;
    pr.y = FLOOR_Y;
    eng.props.push(pr);
    eng.setKey('KeyS', true);
    eng.setKey('KeyJ', true);
    eng.update(DT);
    eng.setKey('KeyJ', false);
    eng.setKey('KeyS', false);
    for (let frame = 2; frame <= 6; frame++) eng.update(DT);
    return p.held === pr;
  };

  check('crate pickup works at 0.6 tiles center distance', tryPickup('crate', 0.6));
  check('crate pickup fails at 0.8 tiles center distance', !tryPickup('crate', 0.8));
  check('pot pickup works at 0.4 tiles center distance', tryPickup('pot', 0.4));
  check('pot pickup fails at 0.6 tiles center distance', !tryPickup('pot', 0.6));
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
