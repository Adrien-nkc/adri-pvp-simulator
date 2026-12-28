// Tests for the measured 19-frame Spelunky 2 whip swing table:
// one counter drives player cell + whip cell + lash centre + hitbox,
// the lash draws behind the player, T shows the exact hit-test rect,
// no whip while crouching, and landing never restarts/cancels a swing.
// Run: npx rolldown test/whip-swing.test.ts --platform node -o test/.build/whip-swing.test.mjs && node test/.build/whip-swing.test.mjs

import { Engine, getWhipBox, getWhipPhase, whipFrame } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { CONFIG } from '../src/game/config';
import { TILE, PLAYER_H, PLAYER_W } from '../src/game/types';

const DT = 1 / 60;
const FLOOR_Y = CONFIG.groundTopRow * TILE;
const SWING = CONFIG.whipSwing;
const SWING_FRAMES = SWING.reduce((n, g) => n + g.frames, 0);

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function swingGroupForFrame(frame: number) {
  let start = 1;
  for (const g of SWING) {
    if (frame < start + g.frames) return g;
    start += g.frames;
  }
  return SWING[SWING.length - 1];
}

function makeArena() {
  const eng = new Engine();
  const p = eng.players[0];
  p.x = 32 * TILE;
  p.y = FLOOR_Y;
  p.prevX = p.x;
  p.prevY = p.y;
  p.vx = 0;
  p.vy = 0;
  p.h = PLAYER_H;
  p.w = PLAYER_W;
  p.facing = 1;
  p.onGround = true;
  p.crouching = false;
  p.hanging = false;
  p.onRope = null;
  p.whipT = 0;
  p.whipCd = 0;
  p.whipHits.clear();
  p.stunT = 0;
  p.flingT = 0;
  p.held = null;
  for (const prop of eng.props) prop.alive = false;
  const dummy = eng.players[1];
  dummy.x = 50 * TILE;
  dummy.y = FLOOR_Y;
  dummy.alive = true;
  dummy.stunT = 0;
  const enemy = eng.enemies[0];
  enemy.x = 55 * TILE;
  enemy.y = FLOOR_Y;
  enemy.alive = true;
  enemy.stunT = 0;
  enemy.onGround = true;
  return { eng, p, dummy };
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

// Set whipT so whipFrame() reports `frame` (startWhip primes dur + one tick).
function setSwingFrame(p: (typeof Engine.prototype.players)[number], frame: number) {
  p.whipT = CONFIG.whip.duration + DT - frame * DT;
}

// --- Case 1: frame table — 19 frames, player+whip cells per group ---
{
  console.log('Case 1: 19-frame swing table drives player and whip cells');
  check('swing table totals 19 frames', SWING_FRAMES === 19, `frames=${SWING_FRAMES}`);
  const { eng, p } = makeArena();
  const seen: number[] = [];
  for (let frame = 1; frame <= 19; frame++) {
    setSwingFrame(p, frame);
    check(`whipFrame(${frame}) === ${frame}`, whipFrame(p) === frame, `got=${whipFrame(p)}`);
    const { ctx, imgs, calls } = makeRecordingCtx();
    renderScene(ctx, eng, imgs, 1280, 720, 1, 0);
    const playerCalls = calls.filter((c) => c.img === imgs.player);
    const arm = playerCalls.find((c) => c.sy === 4 * 128);
    const lash = playerCalls.find((c) => c.sy === 12 * 128 && c.sx >= 10 * 128);
    const group = swingGroupForFrame(frame);
    check(`frame ${frame}: player cell ${group.player}`, arm !== undefined && arm.sx === (group.player % 16) * 128 && arm.sy === Math.floor(group.player / 16) * 128,
      `arm=${arm ? `${arm.sx / 128},${arm.sy / 128}` : 'none'}`);
    check(`frame ${frame}: whip cell ${group.whip}`, lash !== undefined && lash.sx === (group.whip % 16) * 128 && lash.sy === Math.floor(group.whip / 16) * 128,
      `lash=${lash ? `${lash.sx / 128},${lash.sy / 128}` : 'none'}`);
    if (arm && lash) {
      const lashIdx = playerCalls.indexOf(lash);
      const armIdx = playerCalls.indexOf(arm);
      if (lashIdx < armIdx) seen.push(frame);
    }
  }
  check('whip lash draws behind the player sprite every frame', seen.length === 19, `behind=${seen.length}/19`);
  setSwingFrame(p, 0);
  p.whipT = 0;
  check('whipFrame is 0 when whipT is 0', whipFrame(p) === 0);
}

// --- Case 2: measured hitboxes per phase, both facings ---
{
  console.log('Case 2: hit-test rects match the measured table');
  const { p } = makeArena();
  const cx = p.x + p.w / 2;
  const cy = p.y - CONFIG.actorCenterAboveFeetTiles * TILE;
  const T = TILE;
  const cases: Array<[number, number, number, number, number]> = [
    // frame, fwd, up, w, h (tiles, from player centre)
    [1, -0.61, 0.37, 0.68, 0.78],
    [9, -0.61, 0.37, 0.68, 0.78],
    [10, 0.75, -0.13, 0.66, 0.44],
    [19, 0.75, -0.13, 0.66, 0.44],
  ];
  for (const [frame, fwd, up, w, h] of cases) {
    setSwingFrame(p, frame);
    const box = getWhipBox(p)!;
    const ex = cx + fwd * T - (w * T) / 2;
    const ey = cy - up * T - (h * T) / 2;
    check(`frame ${frame} hitbox`, box !== null &&
      Math.abs(box.x - ex) < 1e-6 && Math.abs(box.y - ey) < 1e-6 &&
      Math.abs(box.w - w * T) < 1e-6 && Math.abs(box.h - h * T) < 1e-6,
      `got=${JSON.stringify(box)} want x=${ex} y=${ey} w=${w * T} h=${h * T}`);
  }
  // Facing left mirrors the forward offset only.
  p.facing = -1;
  setSwingFrame(p, 10);
  const box = getWhipBox(p)!;
  const ex = cx - 0.75 * T - (0.66 * T) / 2;
  const ey = cy - (-0.13) * T - (0.44 * T) / 2;
  check('facing left mirrors hitbox forward offset',
    Math.abs(box.x - ex) < 1e-6 && Math.abs(box.y - ey) < 1e-6,
    `got=${JSON.stringify(box)} want x=${ex} y=${ey}`);
  p.facing = 1;
  check('phase split at frame 10', getWhipPhase(p) === 'forward', `phase=${getWhipPhase(p)}`);
  setSwingFrame(p, 9);
  check('frame 9 still back phase', getWhipPhase(p) === 'back', `phase=${getWhipPhase(p)}`);
}

// --- Case 3: engine swing — hidden on press frame, then frames 1-19, then ends ---
{
  console.log('Case 3: engine swing walks press-frame 0, frames 1-19, then 0');
  const { eng, p } = makeArena();
  eng.setKey('KeyJ', true);
  eng.update(DT);
  eng.setKey('KeyJ', false);
  const frames: number[] = [whipFrame(p)];
  for (let i = 0; i < 25; i++) {
    eng.update(DT);
    frames.push(whipFrame(p));
  }
  const first21 = frames.slice(0, 21);
  check('press frame is 0, then exactly 1..19, then 0',
    first21.length === 21 && first21.every((f, i) => f === (i === 0 || i === 20 ? 0 : i)),
    `frames=${frames.join(',')}`);
}

// --- Case 6: measured start/end timing — appears frame 2, gone frame 21,
// next press frame 21 -> whip frame 22, presses mid-swing ignored, hold = one ---
{
  console.log('Case 6: measured whip start/end timing');
  const { eng, p } = makeArena();
  // Spec frame 1 = J press update. Track spec frames as update indices.
  eng.setKey('KeyJ', true);
  eng.update(DT); // spec frame 1
  eng.setKey('KeyJ', false);
  check('whip hidden on press frame (spec frame 1)', whipFrame(p) === 0, `frame=${whipFrame(p)}`);
  const visible: number[] = [];
  for (let spec = 2; spec <= 23; spec++) {
    if (spec === 21) eng.setKey('KeyJ', true); // press on spec frame 21
    eng.update(DT);
    if (spec === 21) eng.setKey('KeyJ', false);
    visible.push(whipFrame(p));
  }
  // spec 2-20 -> internal 1-19; spec 21 -> 0 (re-press frame, first swing done
  // and second just started); spec 22 -> 1; spec 23 -> 2.
  check('whip exists exactly spec frames 2-20 (19 frames)',
    visible.slice(0, 19).every((f, i) => f === i + 1),
    `frames=${visible.join(',')}`);
  check('press on spec frame 21 accepted: whip reappears spec frame 22',
    visible[19] === 0 && visible[20] === 1 && visible[21] === 2,
    `f21=${visible[19]} f22=${visible[20]} f23=${visible[21]}`);

  // Mid-swing press is ignored, not buffered, and does not restart.
  const { eng: eng2, p: p2 } = makeArena();
  eng2.setKey('KeyJ', true);
  eng2.update(DT);
  eng2.setKey('KeyJ', false);
  for (let i = 0; i < 5; i++) eng2.update(DT); // mid-swing
  const midWhipT = p2.whipT;
  eng2.setKey('KeyJ', true);
  eng2.update(DT);
  eng2.setKey('KeyJ', false);
  check('mid-swing press only ticks the swing down (no restart, no buffer)',
    Math.abs(p2.whipT - (midWhipT - DT)) < 1e-6, `whipT ${midWhipT} -> ${p2.whipT}`);
  for (let i = 0; i < 30 && p2.whipT > 0; i++) eng2.update(DT);
  for (let i = 0; i < 5; i++) eng2.update(DT);
  check('no buffered whip fires after the swing ends', p2.whipT === 0, `whipT=${p2.whipT}`);

  // Holding J produces exactly one swing.
  const { eng: eng3, p: p3 } = makeArena();
  eng3.setKey('KeyJ', true);
  let swings = 0;
  let wasActive = false;
  for (let i = 0; i < 60; i++) {
    eng3.update(DT);
    const active = p3.whipT > 0;
    if (active && !wasActive) swings++;
    wasActive = active;
  }
  eng3.setKey('KeyJ', false);
  check('holding J gives exactly one whip', swings === 1, `swings=${swings}`);
}

// --- Case 4: landing mid-swing neither restarts nor cancels ---
{
  console.log('Case 4: landing during a swing keeps the counter running');
  const { eng, p } = makeArena();
  p.y = FLOOR_Y - 3 * TILE;
  p.vy = 2500;
  p.onGround = false;
  eng.setKey('KeyJ', true);
  eng.update(DT);
  eng.setKey('KeyJ', false);
  const startWhipT = p.whipT;
  let landed = false;
  let restarted = false;
  const seenFrames: number[] = [];
  for (let i = 0; i < 40; i++) {
    eng.update(DT);
    if (p.onGround) landed = true;
    if (p.whipT > startWhipT + 1e-9) restarted = true;
    if (p.whipT > 0) seenFrames.push(whipFrame(p));
    if (p.whipT === 0) break;
  }
  check('player landed during the swing', landed);
  check('whipT never increased after the press (no restart)', !restarted);
  check('swing ran to completion after landing', p.whipT === 0 && seenFrames[seenFrames.length - 1] === 19,
    `lastFrame=${seenFrames[seenFrames.length - 1]} whipT=${p.whipT}`);
}

// --- Case 5: no whip while crouching; S + J still picks up ---
{
  console.log('Case 5: crouch blocks whip but not S+J pickup');
  const { eng, p } = makeArena();
  eng.setKey('KeyS', true);
  eng.update(DT);
  check('player is crouching', p.crouching);
  eng.setKey('KeyJ', true);
  eng.update(DT);
  eng.setKey('KeyJ', false);
  check('J while crouching does not start a swing', p.whipT === 0, `whipT=${p.whipT}`);
  eng.setKey('KeyS', false);

  // S + J on a holdable item still performs the carry action.
  const { eng: eng2, p: p2 } = makeArena();
  const rock = eng2.props.find((pr) => pr.kind === 'rock')!;
  rock.alive = true;
  rock.x = p2.x + PLAYER_W - rock.w * 0.4; // overlap the player's front edge
  rock.y = FLOOR_Y;
  rock.vx = 0;
  rock.vy = 0;
  rock.onGround = true;
  eng2.setKey('KeyS', true);
  eng2.update(DT);
  eng2.setKey('KeyJ', true);
  eng2.update(DT);
  eng2.setKey('KeyJ', false);
  for (let i = 0; i < 6; i++) eng2.update(DT);
  check('S + J still picks up the item (no whip)', p2.held === rock && p2.whipT === 0,
    `held=${p2.held?.kind} whipT=${p2.whipT}`);
}

if (failures > 0) {
  console.log(`\n${failures} FAILURE(S)`);
  process.exit(1);
}
console.log('\nAll whip-swing tests passed.');
