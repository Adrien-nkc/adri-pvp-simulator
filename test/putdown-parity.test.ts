import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { PLAYER_H, TILE, type EnemyState, type PlayerState, type PropState } from '../src/game/types';

type Droppable = PropState | EnemyState | PlayerState;
const FLOOR_Y = CONFIG.groundTopRow * TILE;
const TOLERANCE = 0.05 * TILE;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function setupDrop(kind: 'rock' | 'dummy' | 'stunned caveman' | 'corpse', facing: 1 | -1, offLedge = false, besideWall = false) {
  const eng = new Engine();
  const player = eng.players[0];
  const rock = eng.props.find(prop => prop.kind === 'rock')!;
  let item: Droppable;
  if (kind === 'rock') item = rock;
  else if (kind === 'dummy') item = eng.players[1];
  else item = eng.enemies[0];

  for (const prop of eng.props) prop.alive = prop === rock;
  if (item !== rock) rock.alive = false;
  for (const enemy of eng.enemies) if (enemy !== item) enemy.alive = false;

  const floorTile = facing > 0 ? 56 : 8;
  player.x = (offLedge ? (facing > 0 ? 54.9 : 5.7) : floorTile) * TILE;
  player.y = offLedge ? FLOOR_Y - 2 * TILE : FLOOR_Y;
  player.prevX = player.x;
  player.prevY = player.y;
  player.vx = 0; player.vy = 0; player.onGround = true;
  player.crouching = false; player.h = PLAYER_H; player.facing = facing;
  player.held = item;

  if (offLedge) {
    const tx = facing > 0 ? 54 : 6;
    const ty = CONFIG.groundTopRow - 2;
    eng.level.solid[tx + ty * eng.level.w] = 1;
  }
  if (besideWall) {
    const tx = facing > 0 ? 57 : 7;
    const ty = CONFIG.groundTopRow - 1;
    eng.level.solid[tx + ty * eng.level.w] = 1;
  }

  item.x = player.x;
  item.y = player.y;
  item.prevX = item.x;
  item.prevY = item.y;
  item.vx = 0; item.vy = 0; item.onGround = true;
  if ('charging' in item) { item.alive = kind !== 'corpse'; item.stunT = 5; item.charging = false; }
  if ('human' in item) { item.alive = true; item.stunT = 5; }

  eng.setKey('KeyS', true);
  eng.update(FIXED_DT); // establish crouch before the put-down
  eng.setKey('KeyJ', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', false);
  if (kind !== 'rock') return { eng, player, item, release: { ...item } };
  // Unlike bodies, the rock now moves on its release tick. Capture the actual
  // pre-integration state for the same launch and trajectory comparisons.
  for (let frame = 2; frame <= 5; frame++) eng.update(FIXED_DT);
  const step = eng['stepProp'].bind(eng);
  let release = { ...rock };
  eng['stepProp'] = (prop, dt, expired) => {
    if (prop === rock) release = { ...prop };
    step(prop, dt, expired);
  };
  eng.update(FIXED_DT);
  eng['stepProp'] = step;
  return { eng, player, item, release };
}

function samePath(a: Array<{ x: number; y: number }>, b: Array<{ x: number; y: number }>, name: string) {
  check(`${name}: path lengths match`, a.length === b.length, `${a.length} vs ${b.length}`);
  const count = Math.min(a.length, b.length);
  for (let i = 0; i < count; i++) {
    check(`${name}: update ${i + 1} x matches`, Math.abs(a[i].x - b[i].x) <= TOLERANCE,
      `${a[i].x.toFixed(2)} vs ${b[i].x.toFixed(2)}`);
    check(`${name}: update ${i + 1} y matches`, Math.abs(a[i].y - b[i].y) <= TOLERANCE,
      `${a[i].y.toFixed(2)} vs ${b[i].y.toFixed(2)}`);
  }
}

for (const facing of [1, -1] as const) {
  for (const setup of [
    { label: 'flat ground', offLedge: false, besideWall: false },
    { label: 'off ledge', offLedge: true, besideWall: false },
    { label: 'beside wall', offLedge: false, besideWall: true },
  ]) {
    const baseline = setupDrop('rock', facing, setup.offLedge, setup.besideWall);
    const releaseCenterX = baseline.release.x + baseline.release.w / 2;
    const releaseBottomY = baseline.release.y;
    const traces = new Map<string, Array<{ x: number; y: number }>>();
    const wallHitFrames = new Map<string, number>();
    for (const kind of ['rock', 'dummy', 'stunned caveman', 'corpse'] as const) {
      const scenario = kind === 'rock' ? baseline : setupDrop(kind, facing, setup.offLedge, setup.besideWall);
      const trace: Array<{ x: number; y: number }> = [];
      const launchVx = scenario.release.vx;
      const launchVy = scenario.release.vy;
      check(`${setup.label} ${kind} release vx matches`,
        Math.abs(launchVx - facing * CONFIG.putDownRock.releaseVxTilesPerUpdate * TILE / FIXED_DT) < 0.001);
      check(`${setup.label} ${kind} release vy matches`,
        Math.abs(launchVy + CONFIG.putDownRock.releaseVyUpTilesPerUpdate * TILE / FIXED_DT) < 0.001);
      check(`${setup.label} ${kind} release center matches rock`,
        Math.abs(scenario.release.x + scenario.release.w / 2 - releaseCenterX) < 0.001);
      check(`${setup.label} ${kind} release bottom matches rock`, Math.abs(scenario.release.y - releaseBottomY) < 0.001);
      let hitWallWhileAirborne = false;
      let wallHitFrame = Number.POSITIVE_INFINITY;
      // Phase 3 supersedes equal travel AFTER a floor hit. Check each
      // measured profile's actual displacement and velocity on those steps.
      // Leave the release and free-flight parity assertions intact.
      let reachedFloor = false;
      for (let frame = 0; frame < 90; frame++) {
        const alreadyMoved = frame === 0 && kind === 'rock';
        const { x, y: previousY, vx: previousVx, vy: previousVy } = alreadyMoved ? scenario.release : scenario.item;
        if (!alreadyMoved) scenario.eng.update(FIXED_DT);
        const item = scenario.item;
        trace.push({ x: item.x + item.w / 2, y: item.y });
        reachedFloor ||= item.y === FLOOR_Y;
        if (!setup.besideWall && kind !== 'corpse' && reachedFloor) {
          const unit = TILE / FIXED_DT;
          const friction = kind === 'rock' ? .04 : .015;
          const loss = previousY === FLOOR_Y ? friction : 0;
          const vx = Math.sign(previousVx) * Math.max(0, Math.abs(previousVx / unit) - loss);
          const vy = previousVy / unit + .01;
          const y = Math.min(FLOOR_Y, previousY + vy * TILE);
          const retention = kind === 'stunned caveman' ? .1875 : .5;
          const out = y < FLOOR_Y ? vy : vy > .105 ? -vy * retention : 0;
          check(`${kind} post-contact x update ${frame + 1}`,
            Math.abs((item.x - x) / TILE - vx) < 1e-7 && Math.abs(item.vx / unit - vx) < 1e-7);
          check(`${kind} post-contact y update ${frame + 1}`,
            Math.abs(item.y - y) < 1e-7 && Math.abs(item.vy / unit - out) < 1e-7);
        }
        // Previously every item stopped at the wall. Phase 2 measures a
        // rebound for rocks and stunned bodies. Corpses keep the old stop.
        if (setup.besideWall && !scenario.item.onGround && !Number.isFinite(wallHitFrame) &&
            scenario.item.vx * facing <= 0) {
          const coefficient = kind === 'corpse' ? 0 : kind === 'stunned caveman' ? 0.125 : 0.25;
          hitWallWhileAirborne = Math.abs(scenario.item.vx + launchVx * coefficient) < 0.001;
          wallHitFrame = frame + 1;
        }
        if (scenario.item.onGround && scenario.item.vx === 0) break;
      }
      check(`${kind} stops and releases ownership`, scenario.item.onGround &&
        scenario.item.vx === 0 && scenario.item.ownerId === null);
      traces.set(kind, trace);
      wallHitFrames.set(kind, wallHitFrame);
      if (setup.besideWall) {
        check(`${kind} has expected response against wall`, hitWallWhileAirborne,
          `finalX=${scenario.item.x.toFixed(2)} vx=${scenario.item.vx}`);
      }
      if (kind === 'dummy') check('dummy remains alive with stun ticking', scenario.item.alive && 'stunT' in scenario.item && scenario.item.stunT > 0);
      if (kind === 'stunned caveman') check('stunned caveman remains alive and stunned', scenario.item.alive && 'stunT' in scenario.item && scenario.item.stunT > 0);
      if (kind === 'corpse') check('corpse remains dead', !scenario.item.alive);
    }

    for (const kind of ['dummy', 'stunned caveman', 'corpse'] as const) {
      if (!setup.besideWall) {
        const throughLanding = (path: Array<{ x: number; y: number }>) =>
          kind === 'corpse' ? path : path.slice(0, path.findIndex(point => point.y === FLOOR_Y) + 1);
        samePath(throughLanding(traces.get('rock')!), throughLanding(traces.get(kind)!),
          `${setup.label}, facing ${facing}, ${kind}`);
      } else {
        const rockTrace = traces.get('rock')!;
        const bodyTrace = traces.get(kind)!;
        const prefix = Math.min(wallHitFrames.get('rock')!, wallHitFrames.get(kind)!) - 1;
        samePath(rockTrace.slice(0, prefix), bodyTrace.slice(0, prefix),
          `${setup.label} free-flight prefix, facing ${facing}, ${kind}`);
      }
    }
  }
}

console.log(failures === 0 ? '\nALL PUT-DOWN PARITY TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
