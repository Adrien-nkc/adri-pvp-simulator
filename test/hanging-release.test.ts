// Run: npx rolldown test/hanging-release.test.ts --platform node -o test/.build/hanging-release.test.mjs && node test/.build/hanging-release.test.mjs

import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import type { PlayerState, PropState } from '../src/game/types';
import { PLAYER_H, TILE } from '../src/game/types';

const FLOOR_Y = CONFIG.groundTopRow * TILE;
let failures = 0;

function check(name: string, condition: boolean, detail = '') {
  if (condition) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function clearWorld(engine: Engine) {
  for (let ty = 1; ty < CONFIG.groundTopRow; ty++) {
    for (let tx = 1; tx < engine.level.w - 1; tx++) engine.level.solid[tx + ty * engine.level.w] = 0;
  }
}

function hangBomb(
  facing: 1 | -1,
  aim: 'forward' | 'up' | 'down',
  trigger: 'KeyJ' | 'KeyK' = 'KeyJ',
  holdingBomb = true,
) {
  const engine = new Engine();
  clearWorld(engine);
  const player = engine.players[0];
  const heldBomb = holdingBomb ? (engine as unknown as {
    newBomb(p: PlayerState, x: number, y: number, thrown: boolean): PropState | null;
  }).newBomb(player, player.x, FLOOR_Y - 2 * TILE, false)! : null;
  for (const prop of engine.props) prop.alive = prop === heldBomb;
  player.x = (facing > 0 ? 20 : 35) * TILE;
  player.y = FLOOR_Y - 2 * TILE + CONFIG.carry.itemLiftTiles * TILE - CONFIG.carry.heldItemToolDefaults.bomb.yPx;
  player.vx = 0;
  player.vy = 0;
  player.onGround = false;
  player.hanging = true;
  player.hangDir = facing;
  player.facing = facing;
  player.crouching = false;
  player.held = heldBomb;
  player.whipT = 0;
  player.whipCd = 0;
  player.flingT = 0;
  engine.players[1].x = 55 * TILE;
  engine.enemies[0].x = 56 * TILE;

  engine.update(FIXED_DT); // carryUpdate sets the actual held anchor
  const heldX = heldBomb?.x;
  const heldY = heldBomb?.y;
  if (aim === 'up') engine.setKey('KeyW', true);
  if (aim === 'down') engine.setKey('KeyS', true);
  engine.setKey(trigger, true);
  engine.update(FIXED_DT); // release update; flight starts on the next update
  engine.setKey(trigger, false);
  engine.setKey('KeyW', false);
  engine.setKey('KeyS', false);

  const bomb = trigger === 'KeyJ' ? heldBomb! : engine.props.findLast(prop => prop.kind === 'bomb')!;
  const releaseX = bomb.x + bomb.w / 2;
  const releaseY = bomb.y;
  const expectedNewBombX = player.x + player.w / 2 + facing *
    (CONFIG.carry.itemFwdTiles * TILE + CONFIG.carry.heldItemToolDefaults.bomb.xPx) - bomb.w / 2;
  const expectedNewBombY = player.y - CONFIG.carry.itemLiftTiles * TILE + CONFIG.carry.heldItemToolDefaults.bomb.yPx;
  const releaseUpdateUnmoved = trigger === 'KeyJ'
    ? bomb.x === heldX && bomb.y === heldY
    : Math.abs(bomb.x - expectedNewBombX) < 1e-9 && Math.abs(bomb.y - expectedNewBombY) < 1e-9;

  const thrown = (engine as unknown as {
    thrownEntities: Map<object, { bounceCount: number }>;
  }).thrownEntities;
  return { engine, player, bomb, thrown, releaseX, releaseY, releaseUpdateUnmoved };
}

function flightCase(
  facing: 1 | -1,
  aim: 'forward' | 'up' | 'down',
  trigger: 'KeyJ' | 'KeyK' = 'KeyJ',
  holdingBomb = true,
) {
  const shot = hangBomb(facing, aim, trigger, holdingBomb);
  const { engine, player, bomb, thrown, releaseX, releaseY } = shot;
  const keyLabel = trigger === 'KeyJ' ? 'J' : 'K';
  check(`bomb ${aim} facing ${facing} via ${trigger}: release keeps player hanging and skips whip/fling`,
    player.hanging && player.held === null && player.whipT === 0 && player.flingT === 0,
    `hanging=${player.hanging} held=${player.held !== null} whipT=${player.whipT} flingT=${player.flingT}`);
  check(`bomb ${aim} facing ${facing} via ${trigger}: release update does not move bomb`, shot.releaseUpdateUnmoved);

  let peakHeight = 0;
  let peakForward = 0;
  let firstLanding: number | null = null;
  let secondLanding: number | null = null;
  for (let frame = 0; frame < 360; frame++) {
    engine.update(FIXED_DT);
    const height = (releaseY - bomb.y) / TILE;
    if (height > peakHeight) {
      peakHeight = height;
      peakForward = facing * (bomb.x + bomb.w / 2 - releaseX) / TILE;
    }
    const state = thrown.get(bomb);
    const forward = facing * (bomb.x + bomb.w / 2 - releaseX) / TILE;
    if (state?.bounceCount === 1 && firstLanding === null) firstLanding = forward;
    // Second contact can itself rebound above the measured 0.105 cutoff.
    else if (firstLanding !== null && secondLanding === null &&
      (bomb.onGround || state?.bounceCount === 2)) secondLanding = forward;
    if (!state && bomb.onGround && bomb.vx === 0) break;
  }

  check(`bomb ${aim} facing ${facing}: flies forward`, facing * Math.sign(bomb.vx || (bomb.x + bomb.w / 2 - releaseX)) >= 0,
    `vx=${bomb.vx}`);
  if (aim === 'up') {
    check(`W+${keyLabel} facing ${facing}: peak height within 0.3 tile`, Math.abs(peakHeight - 4.0) <= 0.3,
      `height=${peakHeight.toFixed(3)}`);
    check(`W+${keyLabel} facing ${facing}: peak is 1.6 forward within 0.3 tile`, Math.abs(peakForward - 1.6) <= 0.3,
      `forward=${peakForward.toFixed(3)}`);
    check(`W+${keyLabel} facing ${facing}: first landing is 3.6 forward within 0.3 tile`,
      firstLanding !== null && Math.abs(firstLanding - 3.6) <= 0.3, `landing=${firstLanding}`);
  } else if (aim === 'forward') {
    check(`${keyLabel} facing ${facing}: peak height within 0.3 tile`, Math.abs(peakHeight - 0.9) <= 0.3,
      `height=${peakHeight.toFixed(3)}`);
    check(`${keyLabel} facing ${facing}: peak is 0.8 forward within 0.3 tile`, Math.abs(peakForward - 0.8) <= 0.3,
      `forward=${peakForward.toFixed(3)}`);
    check(`${keyLabel} facing ${facing}: first landing is 2.1 forward within 0.3 tile`,
      firstLanding !== null && Math.abs(firstLanding - 2.1) <= 0.3, `landing=${firstLanding}`);
  } else {
    check(`S+${keyLabel} facing ${facing}: first landing is 0.45 forward within 0.3 tile`,
      firstLanding !== null && Math.abs(firstLanding - 0.45) <= 0.3, `landing=${firstLanding}`);
    // Previously ~1.7. With 0.015 friction and two rebounds the travel
    // is 10*.042 + 26*.027 + 12*.012 = 1.266.
    check(`S+${keyLabel} facing ${facing}: measured friction after bouncing`,
      Math.abs((bomb.x + bomb.w / 2 - releaseX) / TILE * facing - 1.266) < 0.001,
      `stopped=${((bomb.x + bomb.w / 2 - releaseX) / TILE * facing).toFixed(3)}`);
    check(`S+${keyLabel} facing ${facing}: records a second floor landing`, secondLanding !== null,
      `secondLanding=${secondLanding}`);
  }
}

function throwHeldBombAtLedge(trigger: 'KeyJ' | 'KeyK') {
  const engine = new Engine();
  clearWorld(engine);
  const player = engine.players[0];
  player.x = 20 * TILE;
  player.y = FLOOR_Y;
  player.onGround = true;
  player.facing = 1;
  const bomb = (engine as unknown as {
    newBomb(p: PlayerState, x: number, y: number, thrown: boolean): PropState | null;
  }).newBomb(player, player.x + 0.45 * TILE, FLOOR_Y, false)!;
  engine.update(FIXED_DT);
  engine.setKey('KeyS', true);
  engine.setKey('KeyJ', true);
  engine.update(FIXED_DT);
  engine.setKey('KeyJ', false);
  engine.setKey('KeyS', false);
  for (let frame = 2; frame <= 6; frame++) engine.update(FIXED_DT);
  check(`${trigger}: fixture picked up a lit bomb`, player.held === bomb);

  const wallTx = 42;
  const wallTy = 30;
  engine.level.solid[wallTx + wallTy * engine.level.w] = 1;
  player.x = wallTx * TILE - player.w;
  player.y = wallTy * TILE + 0.6 * TILE;
  player.h = PLAYER_H;
  player.crouching = false;
  player.onGround = false;
  player.hanging = true;
  player.hangDir = 1;
  player.facing = 1;
  engine.update(FIXED_DT); // position the held bomb against the ledge wall
  engine.setKey(trigger, true);
  engine.update(FIXED_DT);
  engine.setKey(trigger, false);

  const releasedBomb = trigger === 'KeyJ' ? bomb : engine.props.findLast(prop => prop.kind === 'bomb')!;
  const releasedX = releasedBomb.x;
  const thrown = (engine as unknown as { thrownEntities: Map<object, unknown> }).thrownEntities;
  const heldStateMatchesKey = trigger === 'KeyJ' ? player.held === null : player.held === bomb;
  check(`${trigger}: ledge input leaves the expected held state and skips whip/fling`,
    heldStateMatchesKey && player.hanging && player.whipT === 0 && player.flingT === 0 && thrown.has(releasedBomb),
    `heldCurrentBomb=${player.held === bomb} hanging=${player.hanging} whipT=${player.whipT} flingT=${player.flingT}`);
  engine.update(FIXED_DT);
  engine.update(FIXED_DT);
  check(`${trigger}: thrown bomb continues away after contacting the ledge wall`, releasedBomb.x < releasedX,
    `releaseX=${releasedX} bombX=${releasedBomb.x} vx=${releasedBomb.vx}`);
}

function throwNewBombAtLedgeEmptyHand() {
  const engine = new Engine();
  clearWorld(engine);
  const player = engine.players[0];
  const wallTx = 42;
  const wallTy = 30;
  engine.level.solid[wallTx + wallTy * engine.level.w] = 1;
  player.x = wallTx * TILE - player.w;
  player.y = wallTy * TILE + 0.6 * TILE;
  player.h = PLAYER_H;
  player.onGround = false;
  player.hanging = true;
  player.hangDir = 1;
  player.facing = 1;
  const bombCount = engine.props.filter(prop => prop.kind === 'bomb').length;
  engine.setKey('KeyK', true);
  engine.update(FIXED_DT);
  engine.setKey('KeyK', false);
  const bomb = engine.props.findLast(prop => prop.kind === 'bomb')!;
  const thrown = (engine as unknown as { thrownEntities: Map<object, unknown> }).thrownEntities;
  check('empty-handed K while hanging creates and throws a new bomb beside the ledge',
    engine.props.filter(prop => prop.kind === 'bomb').length === bombCount + 1 &&
    player.held === null && player.hanging && player.whipT === 0 && player.flingT === 0 && thrown.has(bomb),
    `bombCount=${engine.props.filter(prop => prop.kind === 'bomb').length} hanging=${player.hanging} held=${player.held !== null}`);
  const releaseX = bomb.x;
  engine.update(FIXED_DT);
  engine.update(FIXED_DT);
  check('empty-handed hanging K bomb clears the ledge wall', bomb.x < releaseX,
    `releaseX=${releaseX} bombX=${bomb.x} vx=${bomb.vx}`);
}

console.log('Hanging held-object release');
for (const facing of [1, -1] as const) {
  for (const aim of ['up', 'forward', 'down'] as const) {
    flightCase(facing, aim, 'KeyJ', true);
    flightCase(facing, aim, 'KeyK', false);
  }
}
throwHeldBombAtLedge('KeyJ');
throwHeldBombAtLedge('KeyK');
throwNewBombAtLedgeEmptyHand();

const groundEngine = new Engine();
clearWorld(groundEngine);
const groundPlayer = groundEngine.players[0];
const rock = groundEngine.props.find(prop => prop.kind === 'rock')!;
for (const prop of groundEngine.props) prop.alive = prop === rock;
groundPlayer.onGround = true;
groundPlayer.hanging = false;
groundPlayer.held = rock;
groundEngine.setKey('KeyJ', true);
groundEngine.update(FIXED_DT);
check('J with a held object on the ground throws without starting the whip',
  groundPlayer.held === null && groundPlayer.whipT === 0,
  `held=${groundPlayer.held !== null} whipT=${groundPlayer.whipT}`);

const runEngine = new Engine();
clearWorld(runEngine);
const runPlayer = runEngine.players[0];
const runBomb = (runEngine as unknown as {
  newBomb(p: PlayerState, x: number, y: number, thrown: boolean): PropState | null;
}).newBomb(runPlayer, runPlayer.x, FLOOR_Y, false)!;
for (const prop of runEngine.props) prop.alive = prop === runBomb;
runPlayer.held = runBomb;
runEngine.setKey('KeyD', true);
for (let frame = 0; frame < 30; frame++) runEngine.update(FIXED_DT);
const runSpeedAtThrow = runPlayer.vx;
runEngine.setKey('KeyJ', true);
runEngine.update(FIXED_DT);
check('running J adds the configured bomb throw impulse to player momentum',
  Math.abs(runBomb.vx - runSpeedAtThrow - 0.23 * TILE / FIXED_DT) < 1e-6 &&
  runBomb.vx > runSpeedAtThrow,
  `player=${runSpeedAtThrow} bomb=${runBomb.vx} launch=${0.23 * TILE / FIXED_DT}`);

if (failures > 0) throw new Error(`${failures} hanging-release assertion(s) failed`);
