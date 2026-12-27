// Carry tests: crouch + J picks up props, corpses, stunned cavemen and the
// dummy; S + J puts down on clear floor; J never whips while holding; a held
// caveman breaks free when his stun ends; held sprites draw on top of the
// player with the official anchors and Hold frame.
// Run: npx rolldown test/carry.test.ts --platform node -o test/.build/carry.test.mjs && node test/.build/carry.test.mjs

import { Engine } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { CONFIG } from '../src/game/config';
import { TILE, PLAYER_H, PLAYER_W } from '../src/game/types';
import type { EnemyState, PlayerState, PropState } from '../src/game/types';

const DT = 1 / 60;
const FLOOR_Y = CONFIG.groundTopRow * TILE;
const CARRY = CONFIG.carry;
const PILLAR_RIGHT_X = 46 * TILE; // right face of the 2-block pillar (x = 42..45)
const HOLD_CELL = `${CONFIG.player.holdFrame % 16},${Math.floor(CONFIG.player.holdFrame / 16)}`; // '11,2'

type AnyEntity = PropState | EnemyState | PlayerState;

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

interface DrawCall { img: unknown; sx: number; sy: number; dx: number; dy: number }

// Every drawImage call this frame, in order.
function drawCalls(eng: Engine, nowSec: number): DrawCall[] {
  const calls: DrawCall[] = [];
  const ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    setTransform() {}, fillRect() {}, strokeRect() {},
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
    translate() {}, scale() {},
    drawImage(img: unknown, sx: number, sy: number, _sw: number, _sh: number, dx: number, dy: number) {
      calls.push({ img, sx, sy, dx, dy });
    },
  } as unknown as CanvasRenderingContext2D;
  renderScene(ctx, eng, IMGS, 1280, 720, 1, nowSec);
  return calls;
}

// Sheet cell ('col,row') drawn for a given entity's sprite this frame, or 'none'.
function entityCell(calls: DrawCall[], eng: Engine, e: AnyEntity, img: HTMLImageElement, boxTiles: number): string {
  const box = TILE * boxTiles;
  const expectedDx = e.x + e.w / 2 - box / 2;
  const expectedDy = 'human' in e ? e.y - CONFIG.actorCenterAboveFeetTiles * TILE - box / 2 : e.y - box;
  for (const c of calls) {
    if (c.img === img && Math.abs(c.dx - expectedDx) < 1 && Math.abs(c.dy - expectedDy) < 1) {
      return `${c.sx / 128},${c.sy / 128}`;
    }
  }
  return 'none';
}

const playerCell = (calls: DrawCall[], eng: Engine, p: PlayerState) =>
  entityCell(calls, eng, p, IMGS.player, CONFIG.player.spriteBoxTiles);

function quietEngine(): Engine {
  const eng = new Engine();
  for (const prop of eng.props) prop.alive = false;
  eng.players[1].x = 58 * TILE; // park the dummy far away
  eng.players[1].y = FLOOR_Y; eng.players[1].onGround = true;
  const p = eng.players[0];
  p.x = 40 * TILE; p.y = FLOOR_Y; p.vx = 0; p.vy = 0;
  p.onGround = true; p.facing = 1; p.crouching = false; p.h = PLAYER_H;
  p.held = null; p.whipT = 0; p.whipCd = 0; p.whipHits.clear();
  return eng;
}

// Overlap the player's front edge on the floor.
function place(e: AnyEntity, px: number, facing: 1 | -1 = 1) {
  e.x = facing > 0 ? px + PLAYER_W - e.w * 0.4 : px - e.w * 0.6;
  e.y = FLOOR_Y; e.vx = 0; e.vy = 0; e.onGround = true;
}

function crouch(eng: Engine) {
  eng.setKey('KeyS', true);
  eng.update(DT);
}
function pressJ(eng: Engine) {
  const p = eng.players[0];
  const wasEmpty = !p.held;
  const puttingDown = p.crouching && (p.held?.kind === 'rock' || p.held?.kind === 'crate');
  eng.setKey('KeyJ', true);
  eng.update(DT);
  eng.setKey('KeyJ', false);
  if (puttingDown || (wasEmpty && !p.held && p.crouching)) {
    for (let frame = 2; frame <= 6; frame++) eng.update(DT);
  }
}
function stand(eng: Engine) {
  eng.setKey('KeyS', false);
  eng.update(DT);
}
function isBody(e: AnyEntity): boolean {
  return 'human' in e || 'charging' in e;
}
function expectedX(p: PlayerState, e: AnyEntity): number {
  if (e.kind === 'crate' || e.kind === 'rock') {
    return p.x + p.w / 2 + p.facing * (e.kind === 'rock' ? .25 : .40) * TILE - e.w / 2;
  }
  const fwd = (isBody(e) ? CARRY.bodyFwdTiles : CARRY.itemFwdTiles) * TILE;
  return p.x + p.w / 2 + p.facing * fwd - e.w / 2;
}
function expectedY(p: PlayerState, e: AnyEntity): number {
  if (e.kind === 'crate' || e.kind === 'rock' || e.kind === 'pot') {
    const m = CONFIG.itemMetrics[e.kind];
    return p.y - (.55 + (p.crouching ? m.holdYCrouch : m.holdY) + m.centerOffsetY) * TILE + e.h / 2;
  }
  return p.y - (isBody(e) ? CARRY.bodyLiftTiles : CARRY.itemLiftTiles) * TILE;
}

// --- Case 1: pick up each prop kind, carry it, put it down ---
{
  console.log('Case 1: pot, crate and rock pick up / carry / put down');
  for (const kind of ['pot', 'crate', 'rock'] as const) {
    const eng = quietEngine();
    const p = eng.players[0];
    const prop = eng.props.find(pr => pr.kind === kind)!;
    prop.alive = true;
    place(prop, p.x, p.facing);

    crouch(eng);
    check(`${kind}: crouching before pickup`, p.crouching);
    pressJ(eng);
    check(`${kind}: picked up`, p.held === prop, `held=${p.held ? 'yes' : 'no'}`);

    // Stand still: official Hold frame (43 -> '11,2'), item at the hand anchor.
    stand(eng);
    for (let i = 0; i < 3; i++) eng.update(DT);
    let calls = drawCalls(eng, 1);
    check(`${kind}: standing idle shows Hold frame`, playerCell(calls, eng, p) === HOLD_CELL,
      `cell=${playerCell(calls, eng, p)}`);
    if (kind === 'rock') {
      const playerDraw = calls.findIndex(call => call.img === IMGS.player);
      const rockDraw = calls.findIndex(call => call.img === IMGS.items);
      check('rock is drawn on top of the player', rockDraw > playerDraw,
        `player=${playerDraw} rock=${rockDraw}`);
    }
    check(`${kind}: item bottom at hand height`, Math.abs(prop.y - expectedY(p, prop)) < 0.5,
      `y=${prop.y.toFixed(1)} exp=${expectedY(p, prop).toFixed(1)}`);
    check(`${kind}: item in front of player centre`, Math.abs(prop.x - expectedX(p, prop)) < 0.5,
      `x=${prop.x.toFixed(1)} exp=${expectedX(p, prop).toFixed(1)}`);

    // Walk right: item follows, player shows walk frames.
    eng.setKey('KeyD', true);
    for (let i = 0; i < 12; i++) eng.update(DT);
    eng.setKey('KeyD', false);
    check(`${kind}: carried while walking`, p.held === prop && p.x > 40 * TILE);
    calls = drawCalls(eng, 1);
    const wc = playerCell(calls, eng, p);
    check(`${kind}: walking shows walk frames`, /^[1-8],0$/.test(wc), `cell=${wc}`);

    // Turn left: item flips to the other side.
    eng.setKey('KeyA', true);
    for (let i = 0; i < 12; i++) eng.update(DT);
    eng.setKey('KeyA', false);
    check(`${kind}: held x flips side with facing`, prop.x + prop.w / 2 < p.x + p.w / 2,
      `propCx=${(prop.x + prop.w / 2).toFixed(1)} pCx=${(p.x + p.w / 2).toFixed(1)}`);

    // Jump: item keeps the same anchor relative to the player.
    eng.setKey('Space', true);
    eng.update(DT);
    eng.setKey('Space', false);
    for (let i = 0; i < 10; i++) eng.update(DT);
    check(`${kind}: carried through a jump`, p.held === prop && !p.onGround,
      `held=${p.held === prop} onGround=${p.onGround}`);
    check(`${kind}: item anchor preserved mid-air`, Math.abs(prop.y - expectedY(p, prop)) < 0.5,
      `y=${prop.y.toFixed(1)} exp=${expectedY(p, prop).toFixed(1)}`);
    for (let i = 0; i < 60; i++) eng.update(DT); // land

    // Crouch while holding: item stays low at the same feet-relative anchor.
    crouch(eng);
    calls = drawCalls(eng, 1);
    check(`${kind}: crouching shows crouch frame`, playerCell(calls, eng, p) === '2,1',
      `cell=${playerCell(calls, eng, p)}`);
    check(`${kind}: item still at anchor while crouched`, Math.abs(prop.y - expectedY(p, prop)) < 0.5,
      `y=${prop.y.toFixed(1)} exp=${expectedY(p, prop).toFixed(1)}`);

    // Crates and rocks both toss on frame six, starting at the held origin.
    const releaseY = prop.y;
    const releaseX = prop.x;
    pressJ(eng);
    check(`${kind}: put down`, p.held === null, `held=${p.held ? 'yes' : 'no'}`);
    if (kind === 'rock' || kind === 'crate') {
      check(kind + ' releases from its held position', Math.abs(prop.prevX - releaseX) < 0.001 && Math.abs(prop.prevY - releaseY) < 0.001,
        `released=(${prop.x.toFixed(1)},${prop.y.toFixed(1)}) held=(${releaseX.toFixed(1)},${releaseY.toFixed(1)})`);
      check(kind + ' starts with measured toss velocity', Math.abs(prop.vx / TILE / 60 - p.facing * .08) < 1e-9 && Math.abs(prop.vy / TILE / 60 + .03) < 1e-9,
        `vx=${prop.vx.toFixed(1)} vy=${prop.vy.toFixed(1)}`);
      for (let i = 0; i < 30 && (!prop.onGround || prop.vx !== 0); i++) eng.update(DT);
    } else {
      check(`${kind}: released at held height, not teleported`, Math.abs(prop.y - releaseY) < 2,
        `y=${prop.y.toFixed(1)} releaseY=${releaseY.toFixed(1)}`);
      check(`${kind}: released at held spot`, Math.abs(prop.x - releaseX) < 2,
        `x=${prop.x.toFixed(1)} releaseX=${releaseX.toFixed(1)}`);
      check(`${kind}: starts falling with no sideways throw`, prop.vy > 0 && prop.vx === 0,
        `vx=${prop.vx} vy=${prop.vy.toFixed(1)}`);
      // Falling speed increases over several ticks (gravity, capped at max fall).
      const vys: number[] = [];
      for (let i = 0; i < 12; i++) {
        eng.update(DT);
        if (prop.onGround) break;
        vys.push(prop.vy);
      }
      const increasing = vys.length >= 3 && vys.every((v, i) => i === 0 || v > vys[i - 1]);
      check(`${kind}: fall speed increases`, increasing, `vys=${vys.map(v => v.toFixed(0)).join(',')}`);
      check(`${kind}: fall speed capped`, prop.vy <= CONFIG.maxFallSpeed * TILE + 0.01, `vy=${prop.vy.toFixed(1)}`);
      for (let i = 0; i < 120 && !prop.onGround; i++) eng.update(DT);
    }
    check(`${kind}: comes to rest on the floor`, prop.onGround && prop.y === FLOOR_Y && prop.vx === 0 && prop.vy === 0,
      `y=${prop.y} onGround=${prop.onGround} vx=${prop.vx} vy=${prop.vy}`);
  }
}

// --- Case 2: pickup candidates ---
{
  console.log('Case 2: corpse, stunned caveman, dummy states, awake caveman rejected, closest wins');
  const setupActor = (eng: Engine, e: AnyEntity) => {
    const p = eng.players[0];
    place(e, p.x, p.facing);
  };

  // Dead caveman (corpse).
  {
    const eng = quietEngine();
    const e = eng.enemies[0];
    e.alive = false; e.hp = 0; e.stunT = 0;
    setupActor(eng, e);
    crouch(eng); pressJ(eng);
    check('dead caveman corpse picked up', eng.players[0].held === e);
  }
  // Stunned caveman.
  {
    const eng = quietEngine();
    const e = eng.enemies[0];
    e.stunT = 3; e.charging = false;
    setupActor(eng, e);
    crouch(eng); pressJ(eng);
    check('stunned caveman picked up', eng.players[0].held === e);
    check('stunned caveman faces with player', (eng.players[0].held as EnemyState).facing === eng.players[0].facing);
  }
  // Awake hostile caveman: no pickup.
  {
    const eng = quietEngine();
    const e = eng.enemies[0];
    e.stunT = 0; e.charging = false;
    setupActor(eng, e);
    crouch(eng); pressJ(eng);
    check('awake caveman NOT picked up', eng.players[0].held === null);
  }
  // Dummy awake / stunned / dead.
  for (const [label, alive, stunT] of [['awake', true, 0], ['stunned', true, 3], ['dead', false, 0]] as const) {
    const eng = quietEngine();
    const d = eng.players[1];
    d.alive = alive; d.stunT = stunT;
    setupActor(eng, d);
    crouch(eng); pressJ(eng);
    check(`${label} dummy picked up`, eng.players[0].held === d, `held=${eng.players[0].held === d}`);
  }
  // Closest of several: two overlapping props, nearer centre wins.
  {
    const eng = quietEngine();
    const p = eng.players[0];
    const [a, b] = [eng.props[0], eng.props[1]];
    a.alive = true; b.alive = true;
    a.x = p.x - a.w * 0.3; a.y = FLOOR_Y; a.vx = 0; a.vy = 0; a.onGround = true;
    b.x = p.x + PLAYER_W - b.w * 0.9; b.y = FLOOR_Y; b.vx = 0; b.vy = 0; b.onGround = true;
    // Engine picks the closest centre in 2D (x and y). Compute while crouched
    // (p.h changed) but before pickup moves the winner to the carry anchor.
    crouch(eng);
    const dist = (e: PropState) => {
      const dx = e.x + e.w / 2 - (p.x + p.w / 2);
      const dy = e.y - e.h / 2 - (p.y - p.h / 2);
      return dx * dx + dy * dy;
    };
    const expected = dist(a) < dist(b) ? a : b;
    pressJ(eng);
    check('closest overlapping item picked', p.held === expected,
      `held=${p.held === a ? 'a' : p.held === b ? 'b' : 'none'}`);
  }
}

// --- Case 3: held caveman breaks free when stun ends ---
{
  console.log('Case 3: held caveman breaks free on stun end');
  const eng = quietEngine();
  const p = eng.players[0];
  const e = eng.enemies[0];
  e.stunT = 0.12; e.charging = false;
  place(e, p.x, p.facing);
  crouch(eng); pressJ(eng);
  check('stunned caveman picked up for break-free', p.held === e);
  stand(eng);
  let freed = false;
  for (let i = 0; i < 30; i++) {
    eng.update(DT);
    if (p.held === null) { freed = true; break; }
  }
  check('caveman broke free', freed && e.stunT === 0, `stunT=${e.stunT.toFixed(3)}`);
  check('freed caveman is falling/moving', !e.onGround || e.vx !== 0 || e.vy !== 0,
    `onGround=${e.onGround} vx=${e.vx.toFixed(1)} vy=${e.vy.toFixed(1)}`);
}

// --- Case 4: J throws while holding and whips again with empty hands ---
{
  console.log('Case 4: J throws held items and whips with empty hands');
  const eng = quietEngine();
  const p = eng.players[0];
  const prop = eng.props[0];
  prop.alive = true;
  place(prop, p.x, p.facing);
  crouch(eng); pressJ(eng);
  check('setup: holding prop', p.held === prop);
  stand(eng);
  pressJ(eng);
  check('standing J while holding throws without whipping', p.whipT === 0 && p.held === null && prop.vx !== 0,
    `whipT=${p.whipT} held=${p.held !== null}`);
  pressJ(eng);
  check('J whips again with empty hands', p.whipT > 0, `whipT=${p.whipT}`);
}

// --- Case 5: put down next to a wall never lands inside it ---
{
  console.log('Case 5: put down beside the pillar wall');
  const eng = quietEngine();
  const p = eng.players[0];
  // Player flush against the pillar's right face (46T), facing the wall (left).
  p.x = PILLAR_RIGHT_X; p.y = FLOOR_Y; p.facing = -1; p.onGround = true;
  const prop = eng.props[0];
  prop.alive = true;
  place(prop, p.x, p.facing);
  crouch(eng); pressJ(eng);
  check('picked up beside wall', p.held === prop);
  pressJ(eng); // still crouched: puts down; front (left) is inside the pillar
  check('put down beside wall', p.held === null);
  for (let i = 0; i < 120 && !prop.onGround; i++) eng.update(DT);
  const overlapsWall = prop.x < PILLAR_RIGHT_X && prop.x + prop.w > 42 * TILE;
  check('put-down spot is not inside the wall', !overlapsWall && prop.x >= PILLAR_RIGHT_X - 0.01,
    `prop.x=${prop.x.toFixed(1)} right=${(prop.x + prop.w).toFixed(1)}`);
  check('comes to rest on the floor', prop.onGround && prop.y === FLOOR_Y, `y=${prop.y}`);
}

// --- Case 7: drop off a ledge falls to the lower floor ---
{
  console.log('Case 7: put down over the platform edge falls to the floor');
  const eng = quietEngine();
  const p = eng.players[0];
  // Stand on the platform (top y = 24T) near its right edge (face at 53*TILE),
  // facing off it. The narrow rock clears the edge; a pot would straddle it.
  p.x = 53 * TILE - PLAYER_W - 2;
  p.y = 24 * TILE;
  p.onGround = true; p.facing = 1; p.crouching = false; p.h = PLAYER_H;
  const prop = eng.props.find(pr => pr.kind === 'rock')!;
  prop.alive = true;
  place(prop, p.x, p.facing);
  prop.y = 24 * TILE; // rest it on the platform top
  crouch(eng); pressJ(eng);
  check('picked up on the platform', p.held === prop);
  const heldY = prop.y;
  pressJ(eng); // put down — the hand anchor hangs over the platform edge
  check('released over the ledge', p.held === null);
  check('released at held height', Math.abs(prop.y - heldY) < 2, `y=${prop.y.toFixed(1)} heldY=${heldY.toFixed(1)}`);
  for (let i = 0; i < 240 && !prop.onGround; i++) eng.update(DT);
  check('falls past the platform to the floor', prop.onGround && prop.y === FLOOR_Y,
    `y=${prop.y} onGround=${prop.onGround}`);
  check('lands past the platform edge', prop.x + prop.w / 2 > 53 * TILE,
    `cx=${(prop.x + prop.w / 2).toFixed(1)}`);
}

// --- Case 8: putting down an awake dummy stuns it for the config time ---
{
  console.log('Case 8: put-down stun on the dummy');
  const eng = quietEngine();
  const p = eng.players[0];
  const d = eng.players[1];
  d.alive = true; d.stunT = 0;
  place(d, p.x, p.facing);
  crouch(eng); pressJ(eng); // pick up (S stays held)
  check('awake dummy picked up', p.held === d);
  pressJ(eng); // still crouched: puts down
  check('dummy put down', p.held === null);
  check('dummy stunned for config time', d.stunT > CONFIG.carry.putdownStun - 0.1 && d.stunT <= CONFIG.carry.putdownStun,
    `stunT=${d.stunT.toFixed(3)} cfg=${CONFIG.carry.putdownStun}`);
  const calls = drawCalls(eng, 1);
  const birdCells = new Set(calls.filter(c => c.img === IMGS.player && c.sy / 128 === CONFIG.stunBirdsRow).map(c => c.sx / 128));
  check('stun birds shown over put-down dummy', birdCells.size >= 1, `cells=${[...birdCells].join(',')}`);
  for (let i = 0; i < 70; i++) eng.update(DT); // > 1s
  check('dummy gets up after the stun', d.stunT === 0 && d.alive, `stunT=${d.stunT.toFixed(3)}`);
  const calls2 = drawCalls(eng, 2);
  const dCell = entityCell(calls2, eng, d, IMGS.player, CONFIG.player.spriteBoxTiles);
  check('dummy stands normally after waking', dCell !== 'none' && dCell !== HOLD_CELL, `cell=${dCell}`);

  // A stunned dummy keeps its remaining stun instead of resetting.
  const eng2 = quietEngine();
  const p2 = eng2.players[0];
  const d2 = eng2.players[1];
  d2.alive = true; d2.stunT = 3;
  place(d2, p2.x, p2.facing);
  crouch(eng2); pressJ(eng2);
  pressJ(eng2); // still crouched: put down
  check('stunned dummy keeps remaining stun', p2.held === null && d2.stunT > 2 && d2.stunT <= 3,
    `stunT=${d2.stunT.toFixed(3)}`);

  // A corpse stays dead: no stun applied.
  const eng3 = quietEngine();
  const p3 = eng3.players[0];
  const d3 = eng3.players[1];
  d3.alive = false; d3.hp = 0; d3.stunT = 0;
  place(d3, p3.x, p3.facing);
  crouch(eng3); pressJ(eng3);
  pressJ(eng3); // still crouched: put down
  check('dead dummy stays dead, no stun', p3.held === null && !d3.alive && d3.stunT === 0,
    `alive=${d3.alive} stunT=${d3.stunT}`);

  // Regression: a stunned dummy held in hand wakes up — stun ticks down while
  // carried and he stays in the hand (no break-free, unlike the caveman).
  const eng4 = quietEngine();
  const p4 = eng4.players[0];
  const d4 = eng4.players[1];
  d4.alive = true; d4.stunT = 0.3;
  place(d4, p4.x, p4.facing);
  crouch(eng4); pressJ(eng4);
  check('stunned dummy picked up', p4.held === d4);
  stand(eng4);
  for (let i = 0; i < 40; i++) eng4.update(DT); // > 0.3s
  check('held dummy wakes up in hand', p4.held === d4 && d4.stunT === 0, `held=${p4.held === d4} stunT=${d4.stunT.toFixed(3)}`);
}

// --- Case 6: held body visuals — on top of player, body anchor, birds ---
{
  console.log('Case 6: held body drawn on top, body anchor, stun birds kept');
  const eng = quietEngine();
  const p = eng.players[0];
  const e = eng.enemies[0];
  e.stunT = 30; e.charging = false; // stays stunned for the whole case
  place(e, p.x, p.facing);
  crouch(eng); pressJ(eng);
  stand(eng);
  for (let i = 0; i < 3; i++) eng.update(DT);
  check('setup: stunned caveman held', p.held === e);

  // Body anchor: bottom just above the feet, slightly in front of centre.
  check('body bottom just above feet', Math.abs(e.y - expectedY(p, e)) < 0.5,
    `y=${e.y.toFixed(1)} exp=${expectedY(p, e).toFixed(1)}`);
  check('body bottom-centre slightly in front', Math.abs((e.x + e.w / 2) - (p.x + p.w / 2 + p.facing * CARRY.bodyFwdTiles * TILE)) < 0.5,
    `ecx=${(e.x + e.w / 2).toFixed(1)}`);

  // Facing left mirrors the body to the other side.
  p.facing = -1;
  eng.update(DT);
  check('body flips side with facing', e.x + e.w / 2 < p.x + p.w / 2,
    `ecx=${(e.x + e.w / 2).toFixed(1)} pcx=${(p.x + p.w / 2).toFixed(1)}`);
  check('body sprite faces with player', e.facing === -1, `facing=${e.facing}`);
  p.facing = 1;
  eng.update(DT);

  // Draw order: caveman sprite must be drawn AFTER the player sprite.
  const calls = drawCalls(eng, 1);
  const playerIdx = calls.findIndex(c => c.img === IMGS.player);
  const cavemanIdx = calls.findIndex(c => c.img === IMGS.caveman);
  check('held body draws on top of player', playerIdx !== -1 && cavemanIdx > playerIdx,
    `playerIdx=${playerIdx} cavemanIdx=${cavemanIdx}`);

  // Stun birds still animate over the held body (bird row = 13 on the char sheet).
  const birdCells = new Set(calls.filter(c => c.img === IMGS.player && c.sy / 128 === CONFIG.stunBirdsRow).map(c => c.sx / 128));
  check('stun birds drawn over held body', birdCells.size >= 1, `cells=${[...birdCells].join(',')}`);

  // Dead held body: no birds.
  const eng2 = quietEngine();
  const p2 = eng2.players[0];
  const e2 = eng2.enemies[0];
  e2.alive = false; e2.hp = 0; e2.stunT = 0;
  place(e2, p2.x, p2.facing);
  crouch(eng2); pressJ(eng2);
  stand(eng2);
  const calls2 = drawCalls(eng2, 1);
  const birdCells2 = calls2.filter(c => c.img === IMGS.player && c.sy / 128 === CONFIG.stunBirdsRow);
  check('dead held body has no birds', birdCells2.length === 0, `birds=${birdCells2.length}`);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
