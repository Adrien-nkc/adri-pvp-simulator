// Regression tests for the shotgun: held/resting offsets, firing cadence, pellet spawn/motion/lifetime,
// solid terrain disappearance, per-shot damage, recoil sequences (standing, running, jumping), and rendering.
// Run: npx rolldown test/shotgun.test.ts --platform node -o test/.build/shotgun.test.mjs && node test/.build/shotgun.test.mjs

import { Engine } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { renderScene, type RenderImages } from '../src/game/render';
import { TILE } from '../src/game/types';

const DT = 1 / 60;
const UNIT = TILE * 60; // px/sec per tile/frame
const FLOOR_Y = CONFIG.groundTopRow * TILE;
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
  eng.players[1].hp = 4;
  eng.players[1].maxHp = 4;
  eng.players[1].alive = true;
  eng.players[1].stunT = 0;
  for (const pr of eng.props) pr.alive = pr.kind === 'shotgun';
  const gun = eng.props.find(pr => pr.kind === 'shotgun')!;
  gun.x = 30 * TILE;
  gun.y = FLOOR_Y;
  gun.vx = 0;
  gun.vy = 0;
  gun.onGround = true;
  gun.facing = 1;
  const p = eng.players[0];
  p.x = 30 * TILE;
  p.y = FLOOR_Y;
  p.vx = 0;
  p.vy = 0;
  p.facing = 1;
  p.onGround = true;
  p.crouching = false;
  p.held = gun;
  p.shotgunCd = 0;
  p.recoilActive = false;
  p.recoilLockFrames = 0;
  p.recoilSkipMove = false;
  return { eng, p, dummy: eng.players[1], gun };
}

// --- 1. Item offsets, hitbox & resting height ---
{
  console.log('Test 1: item metrics, held offsets (standing & crouching), resting height');
  const { eng, p, gun } = makeRoom();
  const m = CONFIG.itemMetrics.shotgun;
  check('hitbox half 0.40 x 0.18, offset y -0.01',
    m.halfW === 0.4 && m.halfH === 0.18 && m.centerOffsetY === -0.01);
  const restCenterAboveFloor = (gun.h / 2 - m.centerOffsetY * TILE) / TILE;
  check('rests 0.19 above floor', NEAR(restCenterAboveFloor, 0.19), `got=${restCenterAboveFloor}`);

  // Standing held offset (+y up from player center)
  eng.update(DT);
  for (const facing of [1, -1] as const) {
    p.facing = facing;
    p.crouching = false;
    eng.update(DT);
    const pCx = p.x + p.w / 2;
    const pCy = p.y - CONFIG.actorCenterAboveFeetTiles * TILE;
    const gCx = gun.x + gun.w / 2;
    const gCy = gun.y - gun.h / 2 + m.centerOffsetY * TILE;
    check(`standing held offset f=${facing}`,
      NEAR((gCx - pCx) / TILE, facing * 0.35) && NEAR((pCy - gCy) / TILE, -0.25),
      `dx=${((gCx - pCx) / TILE).toFixed(3)} dy=${((pCy - gCy) / TILE).toFixed(3)}`);
  }

  // Crouching held offset
  p.facing = 1;
  eng.setKey('KeyS', true);
  eng.update(DT);
  eng.setKey('KeyS', false);
  const pCx = p.x + p.w / 2;
  const pCy = p.y - CONFIG.actorCenterAboveFeetTiles * TILE;
  const gCx = gun.x + gun.w / 2;
  const gCy = gun.y - gun.h / 2 + m.centerOffsetY * TILE;
  check('crouching held offset y = -0.359',
    NEAR((gCx - pCx) / TILE, 0.35) && NEAR((pCy - gCy) / TILE, -0.359),
    `dx=${((gCx - pCx) / TILE).toFixed(3)} dy=${((pCy - gCy) / TILE).toFixed(3)}`);
}

// --- 2. Firing cadence, no repeat on hold, cooldown 50, pellets on frame 2, no up-tilt ---
{
  console.log('Test 2: firing cadence, cooldown, pellet spawn timing & motion');
  const { eng, p } = makeRoom();
  eng.setKey('KeyW', true); // holding up must NOT tilt shot
  eng.setKey('KeyJ', true);
  eng.update(DT); // frame 0 (press)
  check('frame 0: no pellets yet, flash spawned', eng.shotgunPellets.length === 0 && eng.shotgunFlashes.length === 1);
  check('cooldown set to 50 frames', p.shotgunCd === 50, `cd=${p.shotgunCd}`);

  eng.update(DT); // frame 1 (still holding J)
  check('frame 1: no pellets yet', eng.shotgunPellets.length === 0);

  eng.update(DT); // frame 2: pellets appear
  check('frame 2: 6 pellets spawned', eng.shotgunPellets.length === 6, `count=${eng.shotgunPellets.length}`);
  const pCx = p.x + p.w / 2;
  const pCy = p.y - CONFIG.actorCenterAboveFeetTiles * TILE;
  const allAtMuzzle = eng.shotgunPellets.every(pel => {
    const cx = pel.x + pel.w / 2;
    const cy = pel.y - pel.h / 2;
    return NEAR((cx - pCx) / TILE, 0.65, 0.01) && NEAR((pCy - cy) / TILE, -0.15, 0.01);
  });
  check('pellets spawn at (0.65, -0.15) from player center', allAtMuzzle);
  const allVelValid = eng.shotgunPellets.every(pel => {
    const vx = pel.vx / UNIT;
    const vy = -pel.vy / UNIT;
    return vx >= 0.2 - 1e-6 && vx <= 0.4 + 1e-6 && vy >= -0.025 - 1e-6 && vy <= 0.025 + 1e-6;
  });
  check('pellet vx in [0.20, 0.40], vy in [-0.025, 0.025]', allVelValid);

  const samplePel = eng.shotgunPellets[0];
  const vx0 = samplePel.vx;
  const vy0 = samplePel.vy;
  const y0 = samplePel.y;
  eng.update(DT); // frame 3
  check('pellet has constant velocity (no gravity/drag)',
    samplePel.vx === vx0 && samplePel.vy === vy0 && NEAR(samplePel.y - y0, vy0 * DT, 1e-4));

  // Keep holding J through frame 60: must NOT fire a second shot.
  for (let i = 4; i <= 60; i++) eng.update(DT);
  check('holding action does not repeat', eng.pendingShotgunShots.length === 0 && eng.shotgunFlashes.length === 0);
  eng.setKey('KeyJ', false);
  eng.setKey('KeyW', false);
  // Now press again after cooldown expired -> fires again.
  eng.setKey('KeyJ', true);
  eng.update(DT);
  eng.setKey('KeyJ', false);
  check('can fire again after 50-frame cooldown', eng.shotgunFlashes.length === 1);
}

// --- 3. Pellet lifetime (>= 118 frames) & terrain disappearance ---
{
  console.log('Test 3: pellet lifetime >= 118 frames and solid terrain vanish');
  const { eng, p } = makeRoom();
  // Place in open room facing left toward wide space (clear staircase out of row 20).
  p.x = 55 * TILE;
  p.y = 10 * TILE;
  p.onGround = false;
  p.facing = -1;
  eng.setKey('KeyJ', true);
  eng.update(DT);
  eng.setKey('KeyJ', false);
  eng.update(DT); // frame 1
  eng.update(DT); // frame 2: spawn
  const startCount = eng.shotgunPellets.length;
  check('spawned 6 pellets for lifetime test', startCount === 6);
  // Keep player out of the way and step 118 frames.
  let anyAliveAt118 = false;
  for (let f = 1; f <= 118; f++) {
    eng.update(DT);
    if (f === 118) anyAliveAt118 = eng.shotgunPellets.length > 0;
  }
  check('at least one pellet survives 118+ frames (slowest reaches ~35 tiles)', anyAliveAt118,
    `remaining=${eng.shotgunPellets.length}`);

  // Wall test: shoot straight into left bedrock wall -> pellets vanish, tile untouched.
  const w = makeRoom();
  w.p.x = 1.5 * TILE;
  w.p.y = FLOOR_Y;
  w.p.facing = -1;
  const wallSolidBefore = w.eng.level.solid[0 + (CONFIG.groundTopRow - 1) * w.eng.level.w];
  w.eng.setKey('KeyJ', true);
  w.eng.update(DT);
  w.eng.setKey('KeyJ', false);
  for (let f = 1; f <= 10; f++) w.eng.update(DT);
  check('pellets vanish on solid terrain', w.eng.shotgunPellets.length === 0);
  check('solid tile not damaged', w.eng.level.solid[0 + (CONFIG.groundTopRow - 1) * w.eng.level.w] === wallSolidBefore);
}

// --- 4. Damage: player (4 per shot even if 6 pellets hit), pot, crate, rock, caveman ---
{
  console.log('Test 4: shotgun damage rules (player, pot, crate, rock, caveman)');
  // Player/dummy hit by all 6 pellets at close range -> exactly 4 damage, stun 120, push (0.10, 0.10).
  const { eng, p, dummy } = makeRoom();
  dummy.x = p.x + 1.0 * TILE;
  dummy.y = FLOOR_Y;
  dummy.hp = 8;
  dummy.maxHp = 8;
  eng.setKey('KeyJ', true);
  eng.update(DT);
  eng.setKey('KeyJ', false);
  for (let f = 1; f <= 8; f++) eng.update(DT);
  check('dummy takes exactly 4 damage per shot (not 24)', dummy.hp === 4, `hp=${dummy.hp}`);
  check('dummy pushed away at ~0.10 tiles/frame', NEAR(dummy.vx / UNIT, 0.10, 1e-3), `vx=${(dummy.vx / UNIT).toFixed(4)}`);
  check('dummy stunned ~120 frames', dummy.stunT > 1.9, `stunT=${dummy.stunT.toFixed(3)}`);

  // Pot & crate destroyed; rock pushed (0.10, 0.10) with no damage.
  const t = makeRoom();
  const pot = t.eng.props.find(pr => pr.kind === 'pot')!;
  const crate = t.eng.props.find(pr => pr.kind === 'crate')!;
  pot.alive = true; pot.x = t.p.x + 1.2 * TILE; pot.y = FLOOR_Y; pot.onGround = true;
  crate.alive = true; crate.x = t.p.x + 1.5 * TILE; crate.y = FLOOR_Y; crate.onGround = true;
  t.eng.setKey('KeyJ', true);
  t.eng.update(DT);
  t.eng.setKey('KeyJ', false);
  for (let f = 1; f <= 15; f++) t.eng.update(DT);
  check('pot destroyed by shotgun', !pot.alive);
  check('crate destroyed by shotgun', !crate.alive);

  const r = makeRoom();
  const rk = r.eng.props.find(pr => pr.kind === 'rock')!;
  // Pellet spawns at 0.40 tiles above floor (+/-0.10 half-height = 0.30..0.50);
  // a resting rock only reaches 0.28 tiles, so place the rock in the pellet line.
  rk.alive = true; rk.x = r.p.x + 1.2 * TILE; rk.y = FLOOR_Y - 0.25 * TILE; rk.onGround = false;
  r.eng.setKey('KeyJ', true);
  r.eng.update(DT);
  r.eng.setKey('KeyJ', false);
  for (let f = 1; f <= 10; f++) {
    r.eng.update(DT);
    if (rk.vx > 0) break;
  }
  check('rock survives and is pushed (~0.10, ~0.10)',
    rk.alive && NEAR(rk.vx / UNIT, 0.10, 1e-3) && -rk.vy / UNIT > 0.05,
    `alive=${rk.alive} vx=${(rk.vx / UNIT).toFixed(4)} vy=${(-rk.vy / UNIT).toFixed(4)}`);

  // Caveman takes 3 damage (killed from 3 HP) and is pushed (0.10, 0.10).
  const c = makeRoom();
  const fresh = new Engine();
  const caveman = fresh.enemies[0];
  caveman.x = 31.2 * TILE;
  caveman.y = FLOOR_Y;
  caveman.onGround = true;
  c.eng.enemies.push(caveman);
  c.eng.setKey('KeyJ', true);
  c.eng.update(DT);
  c.eng.setKey('KeyJ', false);
  for (let f = 1; f <= 10; f++) {
    c.eng.update(DT);
    if (caveman.hp < 3) break;
  }
  check('caveman takes 3 damage (0 HP corpse) and is pushed (0.10, ~0.10)',
    caveman.hp === 0 && !caveman.alive && caveman.vx / UNIT > 0.05 && -caveman.vy / UNIT > 0.05,
    `hp=${caveman.hp} vx=${(caveman.vx / UNIT).toFixed(4)} vy=${(-caveman.vy / UNIT).toFixed(4)}`);
}

// --- 5. Recoil tests (standing, running, jumping) ---
{
  console.log('Test 5: recoil sequences (standing, running, jumping)');
  // Standing
  const s = makeRoom();
  const startX = s.p.x;
  s.eng.setKey('KeyJ', true);
  s.eng.update(DT); // press frame
  s.eng.setKey('KeyJ', false);
  const standVxs: number[] = [];
  for (let i = 0; i < 16; i++) {
    s.eng.update(DT);
    standVxs.push(Number((s.p.vx / UNIT).toFixed(3)));
  }
  const slideTiles = (startX - s.p.x) / TILE;
  check('standing recoil vx starts -0.185, -0.170, -0.155',
    NEAR(standVxs[0], -0.185) && NEAR(standVxs[1], -0.170) && NEAR(standVxs[2], -0.155),
    `got=${standVxs.slice(0, 5)}`);
  check('standing recoil slides back ~1.24 tiles',
    NEAR(slideTiles, 1.24, 0.02), `slide=${slideTiles.toFixed(4)}`);

  // Running (vx = 0.145)
  const run = makeRoom();
  run.eng.setKey('KeyD', true);
  for (let i = 0; i < 3; i++) run.eng.update(DT);
  const runVxs: number[] = [];
  run.eng.setKey('KeyJ', true);
  run.eng.update(DT); // press frame
  run.eng.setKey('KeyJ', false);
  runVxs.push(Number((run.p.vx / UNIT).toFixed(3)));
  for (let i = 0; i < 5; i++) {
    run.eng.update(DT);
    runVxs.push(Number((run.p.vx / UNIT).toFixed(3)));
  }
  run.eng.setKey('KeyD', false);
  const expRun = [-0.055, -0.04, -0.025, -0.01, 0, 0];
  check('running recoil vx = -0.055, -0.040, -0.025, -0.010, 0, 0',
    expRun.every((v, idx) => NEAR(runVxs[idx], v)),
    `got=${JSON.stringify(runVxs)}`);

  // Jumping (vy = 0.04 up)
  const j = makeRoom();
  j.p.y = FLOOR_Y - 3 * TILE;
  j.p.onGround = false;
  j.p.vx = 0;
  j.p.vy = -0.04 * UNIT;
  j.eng.setKey('KeyJ', true);
  j.eng.update(DT);
  j.eng.setKey('KeyJ', false);
  check('jumping recoil first frame vx=-0.200, vy=0.080',
    NEAR(j.p.vx / UNIT, -0.2) && NEAR(-j.p.vy / UNIT, 0.08),
    `vx=${(j.p.vx / UNIT).toFixed(4)} vy=${(-j.p.vy / UNIT).toFixed(4)}`);
}

// --- 6. Rendering & debug hitboxes ---
{
  console.log('Test 6: shotgun, pellet, flash, smoke render calls & pellet hitbox debug');
  const { eng } = makeRoom();
  eng.setKey('KeyJ', true);
  eng.update(DT);
  eng.setKey('KeyJ', false);
  eng.update(DT);
  eng.update(DT); // pellets spawned
  const itemsImg = { naturalWidth: 2048 } as HTMLImageElement;
  const fxBigImg = { naturalWidth: 1024 } as HTMLImageElement;
  const imgs: RenderImages = {
    player: { naturalWidth: 2048 } as HTMLImageElement,
    floor: { naturalWidth: 1536 } as HTMLImageElement,
    border: { naturalWidth: 1024 } as HTMLImageElement,
    caveman: { naturalWidth: 1024 } as HTMLImageElement,
    items: itemsImg,
    blood: { naturalWidth: 1024 } as HTMLImageElement,
    bg: { naturalWidth: 512 } as HTMLImageElement,
    fxBig: fxBigImg,
  };
  let sawGun = false, sawPellet = false, sawFlash = false, strokeCount = 0;
  const ctx = {
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, setTransform() {},
    fillRect() {}, beginPath() {}, rect() {}, clip() {}, arc() {}, stroke() {},
    strokeRect() { strokeCount++; },
    drawImage(img: unknown, sx: number, sy: number) {
      if (img === itemsImg && sx === 0 && sy === 3 * 128) sawGun = true;
      if (img === itemsImg && sx === 0 && sy === 14 * 128) sawPellet = true;
      if (img === fxBigImg) sawFlash = true;
    },
  } as unknown as CanvasRenderingContext2D;
  renderScene(ctx, eng, imgs, 1280, 720, 1);
  check('renders shotgun item cell (0,3)', sawGun);
  check('renders pellet sprite cell (0,14)', sawPellet);
  check('renders muzzle flash from fx_big.png', sawFlash);
  // Enable debug hitbox overlay (toggled with T in-game).
  (eng as unknown as { debugFlightTraceEnabled: boolean }).debugFlightTraceEnabled = true;
  const prevStrokes = strokeCount;
  eng.drawDebugFlightTrace(ctx);
  check('dev mode draws pellet hitboxes', strokeCount > prevStrokes);
}

// --- 7. Pellets vs dead bodies (dummy & caveman) ---
{
  console.log('Test 7: shotgun pellets vs dead bodies (6 together, single 2.18 tiles, cooldown & second shot)');
  function spawnPellet(eng: Engine, x: number, y: number, vxTiles: number, vyTiles: number, shotId = 900) {
    const pw = CONFIG.shotgun.pelletHalfW * 2 * TILE;
    const ph = CONFIG.shotgun.pelletHalfH * 2 * TILE;
    eng.shotgunPellets.push({
      id: Math.floor(Math.random() * 1e9),
      shotId,
      ownerId: eng.players[0].id,
      facing: 1,
      x: x - pw / 2,
      y: y + ph / 2,
      prevX: x - pw / 2,
      prevY: y + ph / 2,
      vx: vxTiles * UNIT,
      vy: -vyTiles * UNIT,
      w: pw,
      h: ph,
      ageFrames: 0,
      alive: true,
    });
  }

  for (const kind of ['dummy', 'caveman'] as const) {
    // 7a: 6 pellets reach dead body together -> 1 removed, 5 pass through, 1 knockback (set, not added).
    const { eng, p, dummy } = makeRoom();
    let body: { x: number; y: number; vx: number; vy: number; onGround: boolean; alive: boolean; hp: number; stunT: number; pelletIgnoreFrames?: number };
    if (kind === 'dummy') {
      dummy.alive = false; dummy.hp = 0; dummy.stunT = 0;
      dummy.x = 32 * TILE; dummy.y = FLOOR_Y; dummy.onGround = true;
      dummy.vx = -0.08 * UNIT; dummy.vy = 0; // old velocity must be REPLACED, not added
      body = dummy;
    } else {
      const fresh = new Engine();
      const c = fresh.enemies[0];
      c.alive = false; c.hp = 0; c.stunT = 0;
      c.x = 32 * TILE; c.y = FLOOR_Y; c.onGround = true;
      c.vx = -0.08 * UNIT; c.vy = 0;
      eng.enemies.push(c);
      body = c;
    }
    p.x = 20 * TILE; p.y = FLOOR_Y;
    const hitX = body.x + 0.1 * TILE;
    const hitY = FLOOR_Y - 0.35 * TILE;
    for (let k = 0; k < 6; k++) spawnPellet(eng, hitX, hitY, 0.25, 0, 100);
    eng.update(DT);
    check(`${kind} 6 pellets together: 1 removed, 5 pass through`, eng.shotgunPellets.length === 5,
      `remaining=${eng.shotgunPellets.length}`);
    check(`${kind} 6 pellets together: velocity SET to (0.10, 0.10), not added`,
      NEAR(body.vx / UNIT, 0.10, 1e-3) && NEAR(-body.vy / UNIT, 0.10, 1e-3),
      `vx=${(body.vx / UNIT).toFixed(4)} vy=${(-body.vy / UNIT).toFixed(4)}`);
    check(`${kind} ignore timer active (~15 frames)`, body.pelletIgnoreFrames === 15,
      `ignore=${body.pelletIgnoreFrames}`);

    // 7b: single pellet hits dead body, disappears, body rests ~2.18 tiles away.
    const s = makeRoom();
    let sBody: typeof body;
    if (kind === 'dummy') {
      s.dummy.alive = false; s.dummy.hp = 0; s.dummy.stunT = 0;
      s.dummy.x = 32 * TILE; s.dummy.y = FLOOR_Y; s.dummy.onGround = true;
      s.dummy.vx = 0; s.dummy.vy = 0;
      sBody = s.dummy;
    } else {
      const fresh = new Engine();
      const c = fresh.enemies[0];
      c.alive = false; c.hp = 0; c.stunT = 0;
      c.x = 32 * TILE; c.y = FLOOR_Y; c.onGround = true;
      c.vx = 0; c.vy = 0;
      s.eng.enemies.push(c);
      sBody = c;
    }
    const startX = sBody.x;
    spawnPellet(s.eng, sBody.x + 0.1 * TILE, FLOOR_Y - 0.35 * TILE, 0.25, 0, 200);
    s.eng.update(DT);
    check(`${kind} single pellet: disappears on hit`, s.eng.shotgunPellets.length === 0);
    for (let f = 0; f < 60; f++) s.eng.update(DT);
    const distTiles = (sBody.x - startX) / TILE;
    check(`${kind} single pellet: body rests ~2.18 tiles away`,
      sBody.onGround && sBody.vx === 0 && NEAR(distTiles, 2.185, 0.05),
      `dist=${distTiles.toFixed(4)} onGround=${sBody.onGround} vx=${sBody.vx}`);

    // 7c: second shot (or same shot after 15 frames) hits the body again.
    const restX = sBody.x;
    spawnPellet(s.eng, sBody.x + 0.1 * TILE, FLOOR_Y - 0.35 * TILE, 0.25, 0, 200);
    s.eng.update(DT);
    check(`${kind} second shot reacts again after cooldown`,
      s.eng.shotgunPellets.length === 0 && NEAR(sBody.vx / UNIT, 0.10, 1e-3) && NEAR(-sBody.vy / UNIT, 0.10, 1e-3),
      `remaining=${s.eng.shotgunPellets.length} vx=${(sBody.vx / UNIT).toFixed(4)}`);
    for (let f = 0; f < 60; f++) s.eng.update(DT);
    check(`${kind} second shot moves body forward again`, sBody.x > restX + 1.5 * TILE,
      `moved=${((sBody.x - restX) / TILE).toFixed(3)}`);
  }

  // 7d: full real game loop (no manual pellet injection): kill dummy with KeyJ, wait to rest, fire KeyJ again.
  {
    const eng = new Engine();
    const [p, dummy] = eng.players;
    const gun = eng.props.find(pr => pr.kind === 'shotgun')!;
    for (const pr of eng.props) pr.alive = pr === gun;
    p.x = 30 * TILE; p.y = FLOOR_Y; p.vx = 0; p.vy = 0; p.facing = 1; p.onGround = true; p.held = gun; p.shotgunCd = 0;
    dummy.x = 32 * TILE; dummy.y = FLOOR_Y; dummy.vx = 0; dummy.vy = 0; dummy.onGround = true; dummy.hp = 4; dummy.maxHp = 4; dummy.alive = true;

    // Shot 1 kills dummy.
    eng.setKey('KeyJ', true); eng.update(DT); eng.setKey('KeyJ', false);
    for (let f = 0; f < 90; f++) eng.update(DT);
    check('full loop: dummy dead and resting after shot 1',
      !dummy.alive && dummy.hp === 0 && dummy.onGround && dummy.vx === 0 && (dummy.pelletIgnoreFrames ?? 0) === 0,
      `alive=${dummy.alive} hp=${dummy.hp} onGround=${dummy.onGround} vx=${dummy.vx} ignore=${dummy.pelletIgnoreFrames}`);

    // Walk closer and fire shot 2 at the resting corpse.
    p.x = dummy.x - 1.5 * TILE; p.vx = 0; p.vy = 0; p.facing = 1; p.onGround = true; p.shotgunCd = 0;
    const restX = dummy.x;
    const restY = dummy.y;
    eng.setKey('KeyJ', true); eng.update(DT); eng.setKey('KeyJ', false);
    let hitFrame = -1;
    let minY = restY;
    for (let f = 1; f <= 60; f++) {
      eng.update(DT);
      if (hitFrame === -1 && (dummy.vx !== 0 || dummy.vy !== 0)) hitFrame = f;
      if (dummy.y < minY) minY = dummy.y;
    }
    const movedTiles = (dummy.x - restX) / TILE;
    const riseTiles = (restY - minY) / TILE;
    check('full loop: shot 2 hits resting corpse and moves it ~2.18 tiles',
      hitFrame > 0 && NEAR(movedTiles, 2.185, 0.05) && NEAR(riseTiles, 0.45, 0.02),
      `hitFrame=${hitFrame} moved=${movedTiles.toFixed(3)} rise=${riseTiles.toFixed(3)}`);
  }
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
