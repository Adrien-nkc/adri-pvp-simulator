// Scratch parameter fitter for the thrown-body table. Deleted after tuning.
import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';

const FLOOR_Y = CONFIG.groundTopRow * TILE;
const B = CONFIG.throwing.body as any;

interface ThrowOpts { walk?: boolean; run?: boolean; jump?: boolean; jumpTiles?: number; jumpFallVy?: number; up?: boolean; down?: boolean }
interface Case { name: string; opts: ThrowOpts; apex: number; land: number; stop: number; jt?: number; fv?: number }

function measure(c: Case): { apex: number; land: number; stop: number } {
  const opts = { ...c.opts };
  if (c.jt !== undefined) opts.jumpTiles = c.jt;
  if (c.fv !== undefined) opts.jumpFallVy = c.fv;
  const eng = new Engine();
  for (let ty = 1; ty < CONFIG.groundTopRow; ty++)
    for (let tx = 0; tx < eng.level.w; tx++) eng.level.solid[tx + ty * eng.level.w] = 0;
  eng.enemies.length = 0;
  const player = eng.players[0];
  const body = eng.players[1];
  for (const prop of eng.props) prop.alive = false;
  player.x = (Math.floor(eng.level.w / 2) - 12) * TILE;
  player.y = FLOOR_Y; player.onGround = true; player.facing = 1;
  player.vx = 0; player.vy = 0; player.held = body;
  body.x = player.x; body.y = player.y; body.vx = 0; body.vy = 0; body.onGround = true;
  body.alive = true; body.stunT = 5;
  eng.update(FIXED_DT);
  const dirKey = 'KeyD';
  if (opts.walk || opts.run) {
    if (opts.walk) eng.setKey('ShiftLeft', true);
    eng.setKey(dirKey, true);
    for (let i = 0; i < 20; i++) eng.update(FIXED_DT);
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
  let minY = body.y, firstLandX: number | null = null, wasAir = true;
  for (let f = 0; f < 600 && !(body.onGround && body.vx === 0); f++) {
    eng.update(FIXED_DT);
    minY = Math.min(minY, body.y);
    if (wasAir && body.y >= FLOOR_Y - 2) { firstLandX = body.x + body.w / 2; wasAir = false; }
  }
  return {
    apex: (FLOOR_Y - minY) / TILE,
    land: firstLandX === null ? 0 : Math.abs(firstLandX - releaseX) / TILE,
    stop: Math.abs(body.x + body.w / 2 - releaseX) / TILE,
  };
}

const CASES: Case[] = [
  { name: 'standJ', opts: {}, apex: 0.35, land: 2.8, stop: 3.8 },
  { name: 'standWJ', opts: { up: true }, apex: 1.5, land: 5.9, stop: 7.7 },
  { name: 'jumpWJ', opts: { jump: true, up: true }, apex: 4.7, land: 9.8, stop: 12.5, jt: 1.35 },
  { name: 'runWJ', opts: { run: true, jump: true, up: true }, apex: 5.2, land: 20.6, stop: 26.7, jt: 1.0 },
  { name: 'jumpDown', opts: { jump: true, down: true }, apex: 1.35, land: 2.2, stop: 4.0, jt: 1.3 },
  { name: 'runJumpDown', opts: { run: true, jump: true, down: true }, apex: 1.5, land: 3.5, stop: 8.4, jt: 1.2, fv: 3 },
];

const PARAMS = ['standForwardVx', 'standUpVx', 'jumpUpVx', 'runJumpUpVx', 'downForwardVx', 'runDownForwardVx',
  'upVy', 'jumpUpVy', 'runJumpUpVy', 'forwardUpVy', 'downVy',
  'airDragTilesPerSec2', 'slideDecelTilesPerSec', 'hopRestitution'];
const GESTURES: Array<{ c: Case; field: 'jt' | 'fv'; lo: number; hi: number; step: number }> = [
  { c: CASES[2], field: 'jt', lo: 0.6, hi: 1.45, step: 0.1 },
  { c: CASES[3], field: 'jt', lo: 0.6, hi: 1.45, step: 0.1 },
  { c: CASES[4], field: 'jt', lo: 0.8, hi: 1.45, step: 0.1 },
  { c: CASES[5], field: 'jt', lo: 0.8, hi: 1.45, step: 0.1 },
  { c: CASES[5], field: 'fv', lo: -3, hi: 6, step: 1 },
];

function error(): number {
  let e = 0;
  for (const c of CASES) {
    const m = measure(c);
    e += ((m.apex - c.apex) / 0.3) ** 2 + ((m.land - c.land) / 0.5) ** 2 + ((m.stop - c.stop) / 0.5) ** 2;
  }
  return e;
}

function report(tag: string) {
  let e = 0, worst = '';
  for (const c of CASES) {
    const m = measure(c);
    const ea = Math.abs(m.apex - c.apex) / 0.3, el = Math.abs(m.land - c.land) / 0.5, es = Math.abs(m.stop - c.stop) / 0.5;
    e += ea * ea + el * el + es * es;
    const mx = Math.max(ea, el, es);
    if (mx > 1) worst += ` ${c.name}(a${m.apex.toFixed(1)} l${m.land.toFixed(1)} s${m.stop.toFixed(1)})`;
    console.log(`  ${c.name}: apex=${m.apex.toFixed(2)}/${c.apex} land=${m.land.toFixed(2)}/${c.land} stop=${m.stop.toFixed(2)}/${c.stop}`);
  }
  console.log(`${tag} err=${e.toFixed(2)}${worst ? ' OUT:' + worst : ''}`);
  return e;
}

const steps: Record<string, number> = {
  standForwardVx: 0.5, standUpVx: 0.5, jumpUpVx: 0.5, runJumpUpVx: 0.5, downForwardVx: 0.5, runDownForwardVx: 0.5,
  upVy: 0.5, jumpUpVy: 0.5, runJumpUpVy: 0.5, forwardUpVy: 0.075, downVy: 0.075,
  airDragTilesPerSec2: 1, slideDecelTilesPerSec: 2.5, hopRestitution: 0.02,
};
const gsteps = [0.1, 1];
let best = error();
console.log('initial err', best.toFixed(2));
for (let round = 0; round < 8; round++) {
  let improved = false;
  for (const p of PARAMS) {
    for (const dir of [1, -1]) {
      const old = B[p];
      B[p] = old + dir * steps[p];
      const e = error();
      if (e < best) { best = e; improved = true; console.log(`  ${p} -> ${B[p]} err=${e.toFixed(2)}`); }
      else B[p] = old;
    }
  }
  for (const g of GESTURES) {
    const old = g.c[g.field];
    for (const dir of [1, -1]) {
      const nv = (old ?? 0) + dir * gsteps[g.field === 'jt' ? 0 : 1];
      if (nv < g.lo || nv > g.hi) continue;
      g.c[g.field] = nv;
      const e = error();
      if (e < best) { best = e; improved = true; g.c[g.field] = nv; console.log(`  ${g.c.name}.${g.field} -> ${nv} err=${e.toFixed(2)}`); }
      else g.c[g.field] = old;
    }
  }
  if (!improved) {
    for (const p of PARAMS) steps[p] *= 0.5;
    for (let i = 0; i < gsteps.length; i++) gsteps[i] *= 0.5;
    console.log('  shrink steps', JSON.stringify(steps), gsteps);
  }
}
report('FINAL');
console.log(JSON.stringify({
  standForwardVx: B.standForwardVx, standUpVx: B.standUpVx, jumpUpVx: B.jumpUpVx, runJumpUpVx: B.runJumpUpVx,
  downForwardVx: B.downForwardVx, runDownForwardVx: B.runDownForwardVx,
  upVy: B.upVy, jumpUpVy: B.jumpUpVy, runJumpUpVy: B.runJumpUpVy, forwardUpVy: B.forwardUpVy, downVy: B.downVy,
  airDragTilesPerSec2: B.airDragTilesPerSec2, slideDecelTilesPerSec: B.slideDecelTilesPerSec,
  hopRestitution: B.hopRestitution, hopMinImpactVyTilesPerSec: B.hopMinImpactVyTilesPerSec,
  gestures: CASES.map(c => ({ name: c.name, jt: c.jt, fv: c.fv })),
}, null, 1));
