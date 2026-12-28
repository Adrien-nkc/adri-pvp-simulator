// Tests for Bug 1 (down+action while running puts down held crate) and
// Bug 2 (crate contents rolled once on spawn, open while held, open by whip after 12 frames).
// Run: npx rolldown test/crate.test.ts --platform node -o test/.build/crate.test.mjs && node test/.build/crate.test.mjs

import { Engine } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';

const DT = 1 / 60;
const FLOOR_Y = CONFIG.groundTopRow * TILE;
const UNIT = TILE * 60; // px/sec per tile/frame
const NEAR = (a: number, b: number, tol = 1e-3) => Math.abs(a - b) <= tol;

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
  eng.players[1].x = 58 * TILE;
  eng.players[1].y = FLOOR_Y;
  eng.players[1].onGround = true;
  for (const pr of eng.props) pr.alive = pr.kind === 'crate';
  const crate = eng.props.find(pr => pr.kind === 'crate')!;
  crate.x = 30 * TILE;
  crate.y = FLOOR_Y;
  crate.vx = 0;
  crate.vy = 0;
  crate.onGround = true;
  const p = eng.players[0];
  p.x = 30 * TILE;
  p.y = FLOOR_Y;
  p.vx = 0;
  p.vy = 0;
  p.facing = 1;
  p.onGround = true;
  p.crouching = false;
  p.held = null;
  p.whipT = 0;
  p.whipCd = 0;
  return { eng, p, crate };
}

// --- Bug 1: down+action while running puts down held crate; action alone throws ---
{
  console.log('Test 1: Bug 1 - crate put down while running vs action alone throws');
  const { eng, p, crate } = makeRoom();
  p.held = crate;
  // Run right first.
  eng.setKey('KeyD', true);
  for (let i = 0; i < 6; i++) eng.update(DT);
  // Hold down (KeyS) + press action (KeyJ) while still holding KeyD (running).
  eng.setKey('KeyS', true);
  eng.setKey('KeyJ', true);
  eng.update(DT);
  eng.setKey('KeyJ', false);
  eng.setKey('KeyS', false);
  eng.setKey('KeyD', false);
  for (let frame = 2; frame <= 6; frame++) eng.update(DT);
  check('down+action while running puts crate down (not throw)', p.held === null && crate.alive,
    `held=${p.held !== null} alive=${crate.alive}`);
  // Measured post-gravity putdown speed on frame six.
  const vxTilesPerFrame = Math.abs(crate.vx) / UNIT;
  check('put-down uses shared putDown velocity (not throw speed)',
    Math.abs(vxTilesPerFrame - .08) < 1e-9, `vx=${vxTilesPerFrame.toFixed(4)} tiles/frame`);

  // Action alone while standing throws crate much faster (> 0.15 tiles/frame).
  const t = makeRoom();
  t.p.held = t.crate;
  t.eng.setKey('KeyJ', true);
  t.eng.update(DT);
  t.eng.setKey('KeyJ', false);
  t.eng.update(DT);
  t.eng.update(DT);
  check('action alone throws crate',
    t.p.held === null && t.crate.alive && Math.abs(t.crate.vx) / UNIT > 0.15,
    `vx=${(t.crate.vx / UNIT).toFixed(4)} tiles/frame`);
}

// --- Bug 2a: crate contents rolled once on spawn among existing items ---
{
  console.log('Test 2: Bug 2a - crate contents rolled once on spawn with valid weights');
  const allowed = new Set(['bombBag', 'ropePile', 'bombBox']);
  const counts: Record<string, number> = { bombBag: 0, ropePile: 0, bombBox: 0 };
  for (let i = 0; i < 30; i++) {
    const { crate } = makeRoom();
    if (!crate.crateContents || !allowed.has(crate.crateContents)) {
      check('valid crateContents rolled on spawn', false, `got=${crate.crateContents}`);
    } else {
      counts[crate.crateContents]++;
    }
  }
  const { crate } = makeRoom();
  check('crateContents is valid item from existing pool',
    crate.crateContents !== undefined && allowed.has(crate.crateContents),
    `got=${crate.crateContents}`);
  check('default crate loot table contains only Bomb Bag, Rope Pile, Bomb Box',
    CONFIG.crate.loot.length === 3 &&
    CONFIG.crate.loot[0].weight === 34.06 &&
    CONFIG.crate.loot[1].weight === 34.06 &&
    CONFIG.crate.loot[2].weight === 2.04);
}

// --- Bug 2b: open while held (up+action) ---
{
  console.log('Test 3: Bug 2b - open while held spawns item at (0.42 fwd, 0.04 up), vx 0.02/0.03, vy 0.10');
  for (const facing of [1, -1] as const) {
    const { eng, p, crate } = makeRoom();
    p.facing = facing;
    p.held = crate;
    crate.crateContents = 'bombBag';
    p.bombCount = 4; // Leave room for the +3 assertion under the 99-item cap.
    const startBombs = p.bombCount;
    const pCx = p.x + p.w / 2;
    const pCy = p.y - CONFIG.actorCenterAboveFeetTiles * TILE;

    eng.setKey('KeyW', true);
    eng.setKey('KeyJ', true);
    eng.update(DT);
    eng.setKey('KeyJ', false);
    eng.setKey('KeyW', false);

    check(`held open f=${facing}: crate removed and dropped from hands`, !crate.alive && p.held === null);
    check(`held open f=${facing}: pickup spawned immediately`, eng.cratePickups.length === 1,
      `count=${eng.cratePickups.length}`);
    const item = eng.cratePickups[0];
    if (item) {
      const ix = item.x + item.w / 2;
      const iy = item.y - item.h / 2;
      const dx = (ix - pCx) / TILE;
      const dy = (pCy - iy) / TILE; // +y up
      // Item runs one step after openHeldCrate in the same tick, so verify against exact post-step values.
      const vy0 = 0.10;
      const vxTiles = item.vx / UNIT;
      const vyTiles = -item.vy / UNIT;
      check(`held open f=${facing}: kind matches rolled contents`, item.kind === 'bombBag');
      check(`held open f=${facing}: vx is +/-0.02 or +/-0.03`,
        NEAR(Math.abs(vxTiles), 0.02, 1e-3) || NEAR(Math.abs(vxTiles), 0.03, 1e-3),
        `vx=${vxTiles.toFixed(4)}`);
      check(`held open f=${facing}: vx points forward`, Math.sign(vxTiles) === facing, `vx=${vxTiles}`);
      check(`held open f=${facing}: vy started at 0.10 (0.09 after 1st gravity step)`,
        NEAR(vyTiles, vy0 - 0.01, 1e-3), `vy=${vyTiles.toFixed(4)}`);
      check(`held open f=${facing}: spawned ~0.42 fwd, ~0.04 up from player center`,
        NEAR(dx, facing * 0.42 + vxTiles, 0.005) && NEAR(dy, 0.04 + (vy0 - 0.01), 0.005),
        `dx=${dx.toFixed(4)} dy=${dy.toFixed(4)}`);
      // Wait for grace period & landing, then walk forward to collect the spawned bombBag (+3 bombs).
      for (let i = 0; i < 40; i++) eng.update(DT);
      eng.setKey(facing > 0 ? 'KeyD' : 'KeyA', true);
      for (let i = 0; i < 20 && item.alive; i++) eng.update(DT);
      eng.setKey(facing > 0 ? 'KeyD' : 'KeyA', false);
      check(`held open f=${facing}: bombBag grants +3 bombs on pickup`,
        !item.alive && p.bombCount === startBombs + 3,
        `alive=${item.alive} bombs=${p.bombCount} start=${startBombs}`);
    }
  }
}

// --- Bug 2c: open by whip spawns item 12 frames after press ---
{
  console.log('Test 4: Bug 2c - open by whip spawns item 12 frames after press');
  const { eng, p, crate } = makeRoom();
  p.x = 30 * TILE;
  p.y = FLOOR_Y;
  p.facing = 1;
  crate.x = p.x + p.w + 0.5 * TILE;
  crate.y = FLOOR_Y;
  crate.crateContents = 'ropePile';
  const crateCx = crate.x + crate.w / 2;
  const crateCy = crate.y - crate.h / 2;

  eng.setKey('KeyJ', true);
  eng.update(DT); // frame 0 (whip press)
  eng.setKey('KeyJ', false);

  let spawnedFrame = -1;
  for (let f = 1; f <= 20; f++) {
    eng.update(DT);
    if (spawnedFrame === -1 && eng.cratePickups.length === 1) {
      spawnedFrame = f;
    }
  }
  check('crate removed when whipped', !crate.alive);
  check('item spawns exactly 12 frames after whip press', spawnedFrame === 12,
    `spawnedFrame=${spawnedFrame}`);
  const item = eng.cratePickups[0];
  if (item) {
    check('whip spawn kind matches crateContents', item.kind === 'ropePile');
    check('whip spawn X is near crate center', Math.abs((item.x + item.w / 2) - crateCx) < 1.5 * TILE);
    check('whip spawn started at crate Y', Math.abs((item.prevY - item.h / 2) - crateCy) < 2 * TILE);
  }
}

// --- Test 5: Crate shared item physics (w=0.75, f=0.04, e=1.0) ---
{
  console.log('Test 5: crate physics (running throw, 3-tile drop, 6-tile drop)');
  const crateSpec = CONFIG.objectPhysics.crate;
  check('crate uses w=0.75, f=0.04, e=1.0',
    crateSpec.weight === 0.75 && crateSpec.friction === 0.04 && crateSpec.elasticity === 1 && crateSpec.weightedBounce);

  // Running throw: vx=0.317, vy=0.07 on first frame (so initial vy=0.08 before first -0.01 step).
  // Starting from standing held crate bottom (0.06 tiles above floor, via positionHeld).
  {
    const { eng, p, crate } = makeRoom();
    p.x = 50 * TILE;
    const startX = 28 * TILE;
    crate.x = startX;
    crate.y = FLOOR_Y - 0.06 * TILE;
    crate.vx = 0.317 * UNIT;
    crate.vy = -0.08 * UNIT;
    crate.onGround = false;
    let firstLandX: number | null = null;
    let bounced = false;
    for (let f = 1; f <= 60; f++) {
      const prevOnGround = crate.onGround;
      eng.update(DT);
      if (firstLandX === null && crate.onGround) firstLandX = crate.x;
      if (firstLandX !== null && !crate.onGround && prevOnGround) bounced = true;
      if (crate.onGround && crate.vx === 0 && crate.vy === 0) break;
    }
    const slideTiles = firstLandX === null ? 0 : (crate.x - startX - (firstLandX - startX)) / TILE;
    const totalTiles = (crate.x - startX) / TILE;
    check('running throw lands without bouncing', !bounced, `bounced=${bounced}`);
    check('running throw slides ~1.1 tiles', Math.abs(slideTiles - 1.1) <= 0.1, `slide=${slideTiles.toFixed(3)}`);
    check('running throw rests ~6.18 tiles from release', Math.abs(totalTiles - 6.17) <= 0.15, `total=${totalTiles.toFixed(3)}`);
  }

  // Drop from 3 tiles: 1 small bounce (~0.094 tiles/frame).
  {
    const { eng, crate } = makeRoom();
    crate.x = 30 * TILE;
    crate.y = FLOOR_Y - 3 * TILE;
    crate.vx = 0;
    crate.vy = 0;
    crate.onGround = false;
    const bounceVys: number[] = [];
    let prevVy = 0;
    for (let f = 1; f <= 90; f++) {
      eng.update(DT);
      if (prevVy > 0 && crate.vy < 0) bounceVys.push(-crate.vy / UNIT);
      prevVy = crate.vy;
    }
    check('drop from 3 tiles gives 1 bounce (~0.094)',
      bounceVys.length === 1 && Math.abs(bounceVys[0] - 0.094) <= 0.005,
      `bounces=${JSON.stringify(bounceVys.map(v => +v.toFixed(4)))}`);
  }

  // Drop from 6 tiles: 2 bounces (~0.131, then ~0.048).
  {
    const { eng, crate } = makeRoom();
    crate.x = 30 * TILE;
    crate.y = FLOOR_Y - 6 * TILE;
    crate.vx = 0;
    crate.vy = 0;
    crate.onGround = false;
    const bounceVys: number[] = [];
    let prevVy = 0;
    for (let f = 1; f <= 120; f++) {
      eng.update(DT);
      if (prevVy > 0 && crate.vy < 0) bounceVys.push(-crate.vy / UNIT);
      prevVy = crate.vy;
    }
    check('drop from 6 tiles gives 2 bounces (~0.131, ~0.048)',
      bounceVys.length === 2 &&
      Math.abs(bounceVys[0] - 0.131) <= 0.005 &&
      Math.abs(bounceVys[1] - 0.048) <= 0.005,
      `bounces=${JSON.stringify(bounceVys.map(v => +v.toFixed(4)))}`);
  }
}

// --- Test 6: Crate loot is no longer stuck on Bomb Bag every reload ---
{
  console.log('Test 6: crate loot rolls all available items across reloads');
  const seen = new Set<string>();
  for (let i = 0; i < 120; i++) {
    const eng = new Engine();
    const c = eng.props.find(pr => pr.kind === 'crate')!;
    if (c.crateContents) seen.add(c.crateContents);
  }
  check('rolls both bombBag and ropePile across reloads (not stuck on seeded bombBag)',
    seen.has('bombBag') && seen.has('ropePile'),
    `seen=${[...seen].join(',')}`);
}

// --- Test 7: Pickup hitboxes (rectangular bag/rope, square bombBox < 1 tile) & popup animation ---
{
  console.log('Test 7: pickup hitboxes and floating pickup popup');
  const { eng, p, crate } = makeRoom();
  crate.crateContents = 'ropePile';
  p.held = crate;
  eng.setKey('KeyW', true);
  eng.setKey('KeyJ', true);
  eng.update(DT);
  eng.setKey('KeyJ', false);
  eng.setKey('KeyW', false);
  const rope = eng.cratePickups[0];
  check('ropePile has rectangular hitbox (w < h)', rope.w < rope.h && rope.h < CONFIG.player.heightTiles * TILE,
    `w=${(rope.w / TILE).toFixed(2)} h=${(rope.h / TILE).toFixed(2)}`);

  const b = makeRoom();
  b.crate.crateContents = 'bombBox';
  b.p.held = b.crate;
  b.eng.setKey('KeyW', true);
  b.eng.setKey('KeyJ', true);
  b.eng.update(DT);
  b.eng.setKey('KeyJ', false);
  b.eng.setKey('KeyW', false);
  const box = b.eng.cratePickups[0];
  check('bombBox has square hitbox bigger than player and < 1 tile',
    Math.abs(box.w - box.h) < 1e-4 && box.w > b.p.w && box.h > b.p.h && box.w < TILE,
    `w=${(box.w / TILE).toFixed(2)} h=${(box.h / TILE).toFixed(2)}`);

  // Collect the bombBox -> popup appears above player head, drifts up, fades out.
  for (let i = 0; i < 30; i++) b.eng.update(DT);
  b.eng.setKey('KeyD', true);
  for (let i = 0; i < 30 && box.alive; i++) b.eng.update(DT);
  b.eng.setKey('KeyD', false);
  check('collecting spawns floating pickup popup above head',
    b.eng.pickupPopups.length === 1 && b.eng.pickupPopups[0].y < b.p.y - b.p.h,
    `count=${b.eng.pickupPopups.length}`);
  if (b.eng.pickupPopups[0]) {
    const startY = b.eng.pickupPopups[0].y;
    for (let i = 0; i < 10; i++) b.eng.update(DT);
    check('popup drifts upward', b.eng.pickupPopups[0].y < startY,
      `startY=${startY.toFixed(1)} curY=${b.eng.pickupPopups[0]?.y.toFixed(1)}`);
    for (let i = 0; i < 50; i++) b.eng.update(DT);
    check('popup disappears after duration', b.eng.pickupPopups.length === 0,
      `remaining=${b.eng.pickupPopups.length}`);
  }
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
