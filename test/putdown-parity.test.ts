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
  eng.setKey('KeyJ', true);
  eng.update(FIXED_DT); // release update: update 0, no toss movement
  eng.setKey('KeyJ', false);
  return { eng, player, item };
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
    const releaseCenterX = baseline.item.x + baseline.item.w / 2;
    const releaseBottomY = baseline.item.y;
    const traces = new Map<string, Array<{ x: number; y: number }>>();
    const wallHitFrames = new Map<string, number>();
    for (const kind of ['rock', 'dummy', 'stunned caveman', 'corpse'] as const) {
      const scenario = kind === 'rock' ? baseline : setupDrop(kind, facing, setup.offLedge, setup.besideWall);
      const trace: Array<{ x: number; y: number }> = [];
      const launchVx = scenario.item.vx;
      const launchVy = scenario.item.vy;
      check(`${setup.label} ${kind} release vx matches`,
        Math.abs(launchVx - facing * CONFIG.putDownRock.releaseVxTilesPerUpdate * TILE / FIXED_DT) < 0.001);
      check(`${setup.label} ${kind} release vy matches`,
        Math.abs(launchVy + CONFIG.putDownRock.releaseVyUpTilesPerUpdate * TILE / FIXED_DT) < 0.001);
      check(`${setup.label} ${kind} release center matches rock`,
        Math.abs(scenario.item.x + scenario.item.w / 2 - releaseCenterX) < 0.001);
      check(`${setup.label} ${kind} release bottom matches rock`, Math.abs(scenario.item.y - releaseBottomY) < 0.001);
      let hitWallWhileAirborne = false;
      let wallHitFrame = Number.POSITIVE_INFINITY;
      for (let frame = 0; frame < 90; frame++) {
        scenario.eng.update(FIXED_DT);
        trace.push({ x: scenario.item.x + scenario.item.w / 2, y: scenario.item.y });
        if (setup.besideWall && !scenario.item.onGround && scenario.item.vx === 0) {
          hitWallWhileAirborne = true;
          wallHitFrame = frame + 1;
        }
        if (scenario.item.onGround && scenario.item.vx === 0) break;
      }
      traces.set(kind, trace);
      wallHitFrames.set(kind, wallHitFrame);
      if (setup.besideWall) {
        check(`${kind} stops horizontally against wall`, hitWallWhileAirborne,
          `finalX=${scenario.item.x.toFixed(2)} vx=${scenario.item.vx}`);
      }
      if (kind === 'dummy') check('dummy remains alive with stun ticking', scenario.item.alive && 'stunT' in scenario.item && scenario.item.stunT > 0);
      if (kind === 'stunned caveman') check('stunned caveman remains alive and stunned', scenario.item.alive && 'stunT' in scenario.item && scenario.item.stunT > 0);
      if (kind === 'corpse') check('corpse remains dead', !scenario.item.alive);
    }

    for (const kind of ['dummy', 'stunned caveman', 'corpse'] as const) {
      if (!setup.besideWall) {
        samePath(traces.get('rock')!, traces.get(kind)!, `${setup.label}, facing ${facing}, ${kind}`);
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
