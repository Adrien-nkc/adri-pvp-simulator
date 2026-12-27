// Thrown-body flight table: measured against Spelunky 2 traces.
// apex = how far the body's bottom rises above the floor (equals the centre's
// rise above its rest-centre level), first landing / final stop = horizontal
// distance of the centre from release, in tiles.
// Run: npx rolldown test/body-throw-table.ts --platform node -o test/.build/body-throw-table.test.mjs && node test/.build/body-throw-table.test.mjs

import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';

const FLOOR_Y = CONFIG.groundTopRow * TILE;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

interface ThrowOpts {
  walk?: boolean;      // Shift held (walk speed)
  run?: boolean;       // no Shift, moving (run speed)
  jump?: boolean;      // jump, then release the throw at jumpTiles height
  jumpTiles?: number;  // feet height above floor at which to release (default 1.2)
  jumpFallVy?: number; // if set, keep rising past jumpTiles until falling at this speed (tiles/sec)
  up?: boolean;        // W held at release
  down?: boolean;      // S held while airborne at release
}

interface Measure {
  apex: number;
  firstLand: number;
  stop: number;
  launchVx: number;    // tiles/sec at release
  launchVy: number;
  releaseBottom: number; // body bottom height above floor at release
}

// Throws the dummy (players[1]) on a fully cleared flat floor, left and right.
function measureBodyThrow(opts: ThrowOpts, facing: 1 | -1): Measure {
  const eng = new Engine();
  for (let ty = 1; ty < CONFIG.groundTopRow; ty++) {
    for (let tx = 0; tx < eng.level.w; tx++) eng.level.solid[tx + ty * eng.level.w] = 0;
  }
  const player = eng.players[0];
  const body = eng.players[1];
  for (const prop of eng.props) prop.alive = false;
  eng.enemies.length = 0;
  // Offset toward the throw direction's opposite side so long slides never
  // reach the world edge (the floor is translationally invariant).
  player.x = (Math.floor(eng.level.w / 2) - facing * 12) * TILE;
  player.y = FLOOR_Y; player.onGround = true; player.facing = facing;
  player.vx = 0; player.vy = 0; player.held = body;
  body.x = player.x; body.y = player.y; body.vx = 0; body.vy = 0; body.onGround = true;
  body.alive = true; body.stunT = 5;
  eng.update(FIXED_DT); // attach held body at its carry anchor

  const dirKey = facing > 0 ? 'KeyD' : 'KeyA';
  if (opts.walk || opts.run) {
    if (opts.walk) eng.setKey('ShiftLeft', true);
    eng.setKey(dirKey, true);
    for (let i = 0; i < 20; i++) eng.update(FIXED_DT); // reach top speed without drifting into the walls
  }
  if (opts.jump) {
    const target = opts.jumpTiles ?? 1.2;
    eng.setKey('Space', true); eng.update(FIXED_DT);
    for (let i = 0; i < 120 && (FLOOR_Y - player.y) / TILE < target; i++) eng.update(FIXED_DT);
    if (opts.jumpFallVy !== undefined) {
      for (let i = 0; i < 120 && player.vy < opts.jumpFallVy * TILE; i++) eng.update(FIXED_DT);
    }
    eng.setKey('Space', false);
  }
  if (opts.up) eng.setKey('KeyW', true);
  if (opts.down) eng.setKey('KeyS', true);

  eng.setKey('KeyJ', true); eng.update(FIXED_DT); eng.setKey('KeyJ', false);
  eng.setKey('KeyW', false); eng.setKey('KeyS', false);
  eng.setKey(dirKey, false); eng.setKey('ShiftLeft', false);

  const releaseX = body.x + body.w / 2;
  const launchVx = body.vx / TILE;
  const launchVy = body.vy / TILE;
  const releaseBottom = (FLOOR_Y - body.y) / TILE;
  let minY = body.y;
  let firstLandX: number | null = null;
  let wasAir = true;
  const trace = !!process.env.BODY_TRACE;
  for (let frame = 0; frame < 600 && !(body.onGround && body.vx === 0); frame++) {
    eng.update(FIXED_DT);
    if (trace && frame % 10 === 0) {
      console.log(`    f${frame} x=${((body.x + body.w / 2) / TILE).toFixed(2)} y=${((FLOOR_Y - body.y) / TILE).toFixed(2)} vx=${(body.vx / TILE).toFixed(1)} vy=${(body.vy / TILE).toFixed(1)} g=${body.onGround}`);
    }
    minY = Math.min(minY, body.y);
    // First floor contact: bottom reaches the floor while airborne. onGround
    // reads false on the contact frame itself when the landing hop fires, so
    // detect by height instead.
    if (wasAir && body.y >= FLOOR_Y - 2) {
      firstLandX = body.x + body.w / 2;
      wasAir = false;
    }
  }
  return {
    apex: (FLOOR_Y - minY) / TILE,
    firstLand: firstLandX === null ? 0 : Math.abs(firstLandX - releaseX) / TILE,
    stop: Math.abs(body.x + body.w / 2 - releaseX) / TILE,
    launchVx, launchVy, releaseBottom,
  };
}

const CASES: Array<{ name: string; opts: ThrowOpts; apex: number; land: number; stop: number }> = [
  { name: 'standing J', opts: {}, apex: 0.35, land: 2.8, stop: 3.8 },
  { name: 'standing W+J', opts: { up: true }, apex: 1.5, land: 5.9, stop: 7.7 },
  { name: 'jump W+J', opts: { jump: true, jumpTiles: 1.35, up: true }, apex: 4.7, land: 9.8, stop: 12.5 },
  { name: 'running jump W+J', opts: { run: true, jump: true, jumpTiles: 0.9, up: true }, apex: 5.2, land: 20.6, stop: 26.7 },
  { name: 'jump down', opts: { jump: true, jumpTiles: 1.3, down: true }, apex: 1.35, land: 2.2, stop: 4.0 },
  { name: 'running jump down', opts: { run: true, jump: true, jumpTiles: 1.2, jumpFallVy: -2.5, down: true }, apex: 1.5, land: 3.5, stop: 8.4 },
];

console.log('Thrown body table (dummy; mirrored left/right)');
for (const c of CASES) {
  const m = measureBodyThrow(c.opts, 1);
  const mL = measureBodyThrow(c.opts, -1);
  const symOk = Math.abs(m.stop - mL.stop) < 0.01 && Math.abs(m.firstLand - mL.firstLand) < 0.01;
  console.log(`  ${c.name}: apex=${m.apex.toFixed(2)} land=${m.firstLand.toFixed(2)} stop=${m.stop.toFixed(2)} | launch vx=${m.launchVx.toFixed(1)} vy=${m.launchVy.toFixed(1)} relH=${m.releaseBottom.toFixed(2)}`);
  check(`${c.name}: apex ~${c.apex}±0.3`, Math.abs(m.apex - c.apex) <= 0.3, `apex=${m.apex.toFixed(2)}`);
  check(`${c.name}: first landing ~${c.land}±0.5`, Math.abs(m.firstLand - c.land) <= 0.5,
    `land=${m.firstLand.toFixed(2)}`);
  check(`${c.name}: final stop ~${c.stop}±0.5`, Math.abs(m.stop - c.stop) <= 0.5,
    `stop=${m.stop.toFixed(2)}`);
  check(`${c.name}: left/right symmetric`, symOk, `L=${mL.stop.toFixed(2)}/${mL.firstLand.toFixed(2)}`);
}

// Informational rows: walking J ~6.5, running J ~9 total.
for (const [name, opts] of [['walking J', { walk: true }], ['running J', { run: true }]] as const) {
  const m = measureBodyThrow(opts, 1);
  console.log(`  info ${name}: stop=${m.stop.toFixed(2)} land=${m.firstLand.toFixed(2)} apex=${m.apex.toFixed(2)}`);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
