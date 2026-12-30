// Regression tests for firing the shotgun while holding a rope.
// Covers: facing right/left, idle/climbing (W/S), no instant re-grab, bottom/middle/top,
// two ropes side by side, cooldown presses not throwing shotgun, and P2 parity.
// Run: npx rolldown test/rope-shotgun.test.ts --platform node -o test/.build/rope-shotgun.test.mjs && node test/.build/rope-shotgun.test.mjs

import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE, type PlayerState, type RopeState } from '../src/game/types';

const UNIT = TILE * 60;
const FLOOR_Y = CONFIG.groundTopRow * TILE;
const SEG = CONFIG.rope.segmentHeight * TILE;
const NEAR = (a: number, b: number, tol = 1e-4) => Math.abs(a - b) <= tol;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function makeRoom(playerIndex: 0 | 1 = 0, ropeX = 30.5 * TILE, ropeTopRow = 18, ropeSegments = 14) {
  const eng = new Engine();
  eng.enemies.length = 0;
  for (let row = 1; row < CONFIG.groundTopRow; row++) {
    eng.level.solid.fill(0, row * eng.level.w + 1, (row + 1) * eng.level.w - 1);
  }
  const gun = eng.props.find(pr => pr.kind === 'shotgun')!;
  for (const pr of eng.props) pr.alive = pr === gun;
  const rope: RopeState = {
    id: 9100,
    x: ropeX,
    top: ropeTopRow * TILE,
    bottom: (ropeTopRow + ropeSegments) * TILE,
    segments: ropeSegments,
    ageFrames: 100,
    complete: true,
  };
  eng.ropes.push(rope);

  const p = eng.players[playerIndex];
  const other = eng.players[1 - playerIndex];
  other.x = 58 * TILE;
  other.y = FLOOR_Y;
  other.onGround = true;

  p.human = true;
  p.alive = true;
  p.stunT = 0;
  p.w = CONFIG.player.widthTiles * TILE;
  p.h = CONFIG.player.heightTiles * TILE;
  p.x = rope.x - p.w / 2;
  p.y = (ropeTopRow + 6) * TILE;
  p.prevX = p.x;
  p.prevY = p.y;
  p.vx = 0;
  p.vy = 0;
  p.onGround = false;
  p.crouching = false;
  p.hanging = false;
  p.onRope = rope.id;
  p.ropeJumping = false;
  p.floorJumpFrames = 0;
  p.jumping = false;
  p.walkOff = false;
  p.airFrames = 0;
  p.held = gun;
  p.shotgunCd = 0;
  p.shotgunReloadT = 0;
  p.recoilActive = false;
  p.recoilLockFrames = 0;
  p.recoilSkipMove = false;
  gun.alive = true;
  gun.vx = 0;
  gun.vy = 0;

  return { eng, p, gun, rope };
}

function pressShot(eng: Engine, p: PlayerState, playerId?: number, holdW = false, holdS = false) {
  if (holdW) eng.setKey('KeyW', true, playerId);
  if (holdS) eng.setKey('KeyS', true, playerId);
  eng.setKey('KeyJ', true, playerId);
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', false, playerId);
  return p;
}

// --- Case 1: Idle on a rope, facing right, press J ---
{
  console.log('Test 1: idle on rope, facing right, press J');
  const { eng, p, gun, rope } = makeRoom();
  p.facing = 1;
  const startX = p.x;
  const startY = p.y;
  pressShot(eng, p);

  check('leaves rope on press frame', p.onRope === null, `onRope=${p.onRope}`);
  check('still holds shotgun', p.held === gun && gun.alive);
  check('pushed left with recoil vx=-0.20', NEAR(p.vx / UNIT, -CONFIG.shotgun.recoilVx), `vx=${(p.vx / UNIT).toFixed(4)}`);
  check('recoil vy applies +0.05 up then 0.01 gravity -> +0.04', NEAR(-p.vy / UNIT, CONFIG.shotgun.recoilVy - 0.01), `vy=${(-p.vy / UNIT).toFixed(4)}`);
  check('moved left off rope on press frame', p.x < startX && p.y < startY, `dx=${((p.x - startX) / TILE).toFixed(3)} dy=${((p.y - startY) / TILE).toFixed(3)}`);
  check('no pellets on frame 0', eng.shotgunPellets.length === 0);

  eng.update(FIXED_DT); // frame 1
  check('no pellets on frame 1', eng.shotgunPellets.length === 0);
  check('still off rope on frame 1', p.onRope === null);
  check('gravity reduces vy to +0.03 on frame 1', NEAR(-p.vy / UNIT, CONFIG.shotgun.recoilVy - 0.02), `vy=${(-p.vy / UNIT).toFixed(4)}`);

  eng.update(FIXED_DT); // frame 2: pellets appear
  check('6 pellets spawned on frame 2', eng.shotgunPellets.length === 6, `count=${eng.shotgunPellets.length}`);
  check('all pellets fly right', eng.shotgunPellets.every(pel => pel.vx > 0 && pel.facing === 1));
  check('still holds shotgun after pellets spawn', p.held === gun && gun.alive);
  void rope;
}

// --- Case 2: Idle on a rope, facing left (mirrored) ---
{
  console.log('Test 2: idle on rope, facing left, press J (mirrored)');
  const { eng, p, gun } = makeRoom();
  p.facing = -1;
  const startX = p.x;
  pressShot(eng, p);

  check('leaves rope facing left', p.onRope === null);
  check('still holds shotgun facing left', p.held === gun && gun.alive);
  check('pushed right with recoil vx=+0.20', NEAR(p.vx / UNIT, CONFIG.shotgun.recoilVx), `vx=${(p.vx / UNIT).toFixed(4)}`);
  check('moved right off rope', p.x > startX, `dx=${((p.x - startX) / TILE).toFixed(3)}`);

  eng.update(FIXED_DT);
  eng.update(FIXED_DT);
  check('6 pellets spawned on frame 2 flying left',
    eng.shotgunPellets.length === 6 && eng.shotgunPellets.every(pel => pel.vx < 0 && pel.facing === -1));
}

// --- Case 3: Hold W (and hold S) while firing -> knocked off, no instant re-grab ---
{
  console.log('Test 3: hold W or S while firing (no instant re-grab, never dropped)');
  {
    const { eng, p, gun } = makeRoom();
    p.facing = 1;
    // Climb up for 3 frames first so vy is already negative (-0.0725).
    eng.setKey('KeyW', true);
    for (let i = 0; i < 3; i++) eng.update(FIXED_DT);
    pressShot(eng, p, undefined, true, false);
    check('W held: leaves rope on frame 0', p.onRope === null);
    check('W held: keeps shotgun', p.held === gun && gun.alive);
    check('W held: ropeJumping blocks instant re-grab', p.ropeJumping);
    for (let f = 1; f <= 5; f++) {
      eng.update(FIXED_DT);
      check(`W held frame ${f}: does not re-grab`, p.onRope === null, `onRope=${p.onRope}`);
    }
    check('W held: exact recoil vy arc (same as idle)', NEAR(-p.vy / UNIT, CONFIG.shotgun.recoilVy - 0.06), `vy=${(-p.vy / UNIT).toFixed(4)}`);
    eng.setKey('KeyW', false);
  }
  {
    // Climbing down with S, then switching to W+J on the press frame must NOT snap back.
    const { eng, p, gun } = makeRoom();
    p.facing = 1;
    eng.setKey('KeyS', true);
    for (let i = 0; i < 3; i++) eng.update(FIXED_DT);
    eng.setKey('KeyS', false);
    pressShot(eng, p, undefined, true, false);
    check('S->W+J: leaves rope', p.onRope === null);
    check('S->W+J: keeps shotgun', p.held === gun && gun.alive);
    check('S->W+J: vy starts from recoil (+0.04 after gravity), not old down-climb vy',
      NEAR(-p.vy / UNIT, CONFIG.shotgun.recoilVy - 0.01), `vy=${(-p.vy / UNIT).toFixed(4)}`);
    for (let f = 1; f <= 4; f++) {
      eng.update(FIXED_DT);
      check(`S->W+J frame ${f}: no snap back`, p.onRope === null, `onRope=${p.onRope}`);
    }
    eng.setKey('KeyW', false);
  }
  {
    // Firing while holding S (climbing down) stays holding shotgun and knocks off rope.
    const { eng, p, gun } = makeRoom();
    p.facing = 1;
    pressShot(eng, p, undefined, false, true);
    check('S held: leaves rope and keeps shotgun', p.onRope === null && p.held === gun && gun.alive);
    check('S held: pushed left with recoil', NEAR(p.vx / UNIT, -CONFIG.shotgun.recoilVx));
    eng.setKey('KeyS', false);
  }
  {
    // Pressing J again on rope while shotgun is on cooldown must NOT throw it.
    const { eng, p, gun } = makeRoom();
    p.shotgunCd = 25;
    p.facing = 1;
    pressShot(eng, p);
    check('cooldown J on rope does not throw shotgun or leave rope', p.onRope !== null && p.held === gun && gun.alive);
  }
}

// --- Case 4: Bottom, middle, top of rope; two ropes side by side ---
{
  console.log('Test 4: bottom, middle, top of rope & two ropes side by side');
  const positions: Array<[string, (r: RopeState) => number]> = [
    ['top', r => r.top + SEG],
    ['middle', r => (r.top + r.bottom) / 2],
    ['bottom', r => r.bottom],
  ];
  for (const [label, yFn] of positions) {
    const { eng, p, gun, rope } = makeRoom();
    p.y = yFn(rope);
    p.prevY = p.y;
    p.facing = 1;
    const startX = p.x;
    pressShot(eng, p, undefined, true, false);
    check(`${label}: knocked off rope with W held`, p.onRope === null && p.held === gun && p.x < startX,
      `onRope=${p.onRope} dx=${((p.x - startX) / TILE).toFixed(3)}`);
    eng.update(FIXED_DT);
    check(`${label}: stays off rope on next frame with W held`, p.onRope === null && p.held === gun);
    eng.setKey('KeyW', false);
  }

  // Two ropes side by side (rope A at 30.5, rope B at 29.5). Firing right from A pushes left across B.
  {
    const { eng, p, gun, rope } = makeRoom(0, 30.5 * TILE, 18, 14);
    const leftRope: RopeState = {
      id: 9101,
      x: 29.5 * TILE,
      top: 18 * TILE,
      bottom: 32 * TILE,
      segments: 14,
      ageFrames: 100,
      complete: true,
    };
    eng.ropes.push(leftRope);
    p.facing = 1;
    pressShot(eng, p, undefined, true, false);
    check('side-by-side: knocked off rope A', p.onRope === null && p.held === gun);
    for (let f = 1; f <= 4; f++) {
      eng.update(FIXED_DT);
      check(`side-by-side frame ${f}: does not snap to either rope while rising`, p.onRope === null,
        `onRope=${p.onRope} x=${((p.x + p.w / 2) / TILE).toFixed(3)}`);
    }
    eng.setKey('KeyW', false);
    void rope;
  }

  // Also test wall directly behind player on rope (so vx becomes 0): still no instant re-grab with W held.
  {
    const { eng, p, gun } = makeRoom(0, 1.5 * TILE, 18, 14);
    p.facing = 1;
    pressShot(eng, p, undefined, true, false);
    check('wall behind: knocked off rope', p.onRope === null && p.held === gun);
    for (let f = 1; f <= 4; f++) {
      eng.update(FIXED_DT);
      check(`wall behind frame ${f}: does not snap back while rising`, p.onRope === null, `onRope=${p.onRope}`);
    }
    eng.setKey('KeyW', false);
  }
}

// --- Case 5: P2 behaves identically to P1 ---
{
  console.log('Test 5: P2 behaves the same as P1');
  const p1 = makeRoom(0);
  const p2 = makeRoom(1);
  p1.p.facing = 1;
  p2.p.facing = 1;
  const x1 = p1.p.x, y1 = p1.p.y;
  const x2 = p2.p.x, y2 = p2.p.y;

  // Use explicit playerId for P2.
  p1.eng.setKey('KeyW', true, p1.p.id);
  p1.eng.setKey('KeyJ', true, p1.p.id);
  p1.eng.update(FIXED_DT);
  p1.eng.setKey('KeyJ', false, p1.p.id);

  p2.eng.setKey('KeyW', true, p2.p.id);
  p2.eng.setKey('KeyJ', true, p2.p.id);
  p2.eng.update(FIXED_DT);
  p2.eng.setKey('KeyJ', false, p2.p.id);

  check('P2 leaves rope and keeps shotgun', p2.p.onRope === null && p2.p.held === p2.gun && p2.gun.alive);
  check('P2 matches P1 position delta and velocity on press frame',
    NEAR(p2.p.x - x2, p1.p.x - x1) &&
    NEAR(p2.p.y - y2, p1.p.y - y1) &&
    NEAR(p2.p.vx, p1.p.vx) &&
    NEAR(p2.p.vy, p1.p.vy),
    `p1=(${(p1.p.vx / UNIT).toFixed(3)},${(-p1.p.vy / UNIT).toFixed(3)}) p2=(${(p2.p.vx / UNIT).toFixed(3)},${(-p2.p.vy / UNIT).toFixed(3)})`);

  p1.eng.update(FIXED_DT);
  p2.eng.update(FIXED_DT);
  p1.eng.update(FIXED_DT);
  p2.eng.update(FIXED_DT);
  check('P2 spawns 6 pellets on frame 2, stays off rope, still holds shotgun',
    p2.eng.shotgunPellets.length === 6 && p2.p.onRope === null && p2.p.held === p2.gun);
  check('P2 matches P1 on frame 2',
    NEAR(p2.p.x - x2, p1.p.x - x1) && NEAR(p2.p.y - y2, p1.p.y - y1));
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
