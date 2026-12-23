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

function makeThrow({ jump = false, run = false, up = false, kind = 'rock' as const } = {}) {
  const eng = new Engine();
  for (let ty = 1; ty < CONFIG.groundTopRow; ty++) {
    for (let tx = 1; tx < eng.level.w - 1; tx++) eng.level.solid[tx + ty * eng.level.w] = 0;
  }
  const player = eng.players[0];
  const item = eng.props.find(prop => prop.kind === kind)!;
  for (const prop of eng.props) prop.alive = prop === item;
  player.x = 8 * TILE; player.y = FLOOR_Y; player.prevX = player.x; player.prevY = player.y;
  player.vx = 0; player.vy = 0; player.onGround = true; player.crouching = false; player.facing = 1;
  player.held = item;
  eng.update(FIXED_DT); // establish the held-at-hands release position before pressing J
  if (run) { eng.setKey('ShiftLeft', true); eng.setKey('KeyD', true); eng.update(FIXED_DT); }
  if (jump) {
    eng.setKey('Space', true); eng.update(FIXED_DT);
    const maxJumpHeight = (CONFIG.player.jumpVelocityTilesPerFrame * 60) ** 2 / (2 * CONFIG.gravity);
    while ((FLOOR_Y - player.y) / TILE < maxJumpHeight * 0.5) eng.update(FIXED_DT);
    eng.setKey('Space', false);
  }
  if (up) eng.setKey('KeyW', true);
  const startX = item.x + item.w / 2;
  eng.setKey('KeyJ', true); eng.update(FIXED_DT); eng.setKey('KeyJ', false);
  const launchY = item.y;
  let maxHeight = (FLOOR_Y - item.y) / TILE;
  let minY = item.y;
  for (let frame = 0; frame < 360 && !(item.onGround && item.vx === 0); frame++) {
    eng.update(FIXED_DT);
    maxHeight = Math.max(maxHeight, (FLOOR_Y - item.y) / TILE);
    minY = Math.min(minY, item.y);
  }
  return { eng, player, item, distance: Math.abs(item.x + item.w / 2 - startX) / TILE, maxHeight, rise: (launchY - minY) / TILE, startX, launchY };
}

function distanceCase(name: string, options: Parameters<typeof makeThrow>[0], expected: number) {
  const result = makeThrow(options);
  check(`${name}: total distance within 1 tile`, Math.abs(result.distance - expected) <= 1,
    `actual=${result.distance.toFixed(2)} expected=${expected}`);
  return result;
}

console.log('Rock throw distances');
const standForward = distanceCase('stand J', {}, 9);
check('stand J rises about half a tile', Math.abs(standForward.rise - 0.5) <= 0.1,
  `rise=${standForward.rise.toFixed(2)}`);
const upStand = distanceCase('stand W+J', { up: true }, 17);
check('stand W+J height about 3 tiles', Math.abs(upStand.maxHeight - 3) <= 1,
  `height=${upStand.maxHeight.toFixed(2)}`);
distanceCase('jump J', { jump: true }, 15);
const jumpUp = distanceCase('jump W+J', { jump: true, up: true }, 24);
check('jump W+J height about 9 tiles', Math.abs(jumpUp.maxHeight - 9) <= 1,
  `height=${jumpUp.maxHeight.toFixed(2)}`);
distanceCase('run J', { run: true }, 17);
distanceCase('run + jump J', { run: true, jump: true }, 35);
distanceCase('run + jump W+J', { run: true, jump: true, up: true }, 35);

console.log('Thrown bodies');
function bodyHighThrow(kind: 'dummy' | 'stunned caveman' | 'corpse') {
  const eng = new Engine();
  for (let ty = 1; ty < CONFIG.groundTopRow; ty++) {
    for (let tx = 1; tx < eng.level.w - 1; tx++) eng.level.solid[tx + ty * eng.level.w] = 0;
  }
  const player = eng.players[0];
  const body = kind === 'dummy' ? eng.players[1] : eng.enemies[0];
  for (const prop of eng.props) prop.alive = false;
  player.x = 8 * TILE; player.y = FLOOR_Y; player.onGround = true; player.facing = 1;
  player.vx = 0; player.vy = 0; player.held = body;
  body.x = player.x; body.y = player.y; body.vx = 0; body.vy = 0; body.onGround = true;
  if ('charging' in body) {
    body.alive = kind !== 'corpse'; body.stunT = kind === 'corpse' ? 0 : 5; body.charging = false;
  } else {
    body.alive = true; body.stunT = 5;
  }
  eng.setKey('Space', true); eng.update(FIXED_DT);
  const jumpHeight = (CONFIG.player.jumpVelocityTilesPerFrame * 60) ** 2 / (2 * CONFIG.gravity);
  while ((FLOOR_Y - player.y) / TILE < jumpHeight * 0.5) eng.update(FIXED_DT);
  eng.setKey('Space', false);
  eng.setKey('KeyW', true);
  const startX = body.x + body.w / 2;
  eng.setKey('KeyJ', true); eng.update(FIXED_DT); eng.setKey('KeyJ', false);
  let maxHeight = (FLOOR_Y - body.y) / TILE;
  let bounces = 0;
  let distance = 0;
  const stunAtRelease = body.stunT;
  let stunStayedPaused = true;
  for (let frame = 0; frame < 360 && !(body.onGround && body.vx === 0); frame++) {
    eng.update(FIXED_DT);
    if (kind !== 'corpse' && body.stunT !== stunAtRelease) stunStayedPaused = false;
    maxHeight = Math.max(maxHeight, (FLOOR_Y - body.y) / TILE);
    distance = Math.abs(body.x + body.w / 2 - startX) / TILE;
    if (body.y === FLOOR_Y && body.vy < 0) bounces++;
  }
  check(`${kind} jump + W + J reaches about 7 tiles`, Math.abs(maxHeight - 7) <= 1,
    `height=${maxHeight.toFixed(2)}`);
  check(`${kind} distance stays at the estimated 18.72 tiles`, Math.abs(distance - 18.72) <= 1,
    `distance=${distance.toFixed(2)} target=18.72`);
  check(`${kind} bounces once then rests on the second landing`, bounces === 1 && body.onGround && body.vx === 0,
    `bounces=${bounces} grounded=${body.onGround} vx=${body.vx}`);
  if (kind === 'corpse') check('thrown corpse remains dead', !body.alive);
  else check(`${kind} stun timer stays paused through flight`, body.alive && stunStayedPaused && body.stunT === stunAtRelease,
    `stun=${body.stunT} at release=${stunAtRelease}`);
  if (kind === 'dummy') {
    check('dummy starts its one second recovery timer when idle', body.stunT === CONFIG.throwing.body.dummyRecoveryStunSeconds,
      `stun=${body.stunT}`);
    for (let frame = 0; frame < 59; frame++) eng.update(FIXED_DT);
    check('dummy remains stunned before one idle second', body.stunT > 0, `stun=${body.stunT}`);
    eng.update(FIXED_DT);
    check('dummy wakes after one idle second', body.stunT === 0, `stun=${body.stunT}`);
  }
}
bodyHighThrow('dummy');
bodyHighThrow('stunned caveman');
bodyHighThrow('corpse');

function bodyForwardThrow(kind: 'dummy' | 'stunned caveman' | 'corpse', besideWall: boolean, facing: 1 | -1) {
  const eng = new Engine();
  for (let ty = 1; ty < CONFIG.groundTopRow; ty++) {
    for (let tx = 1; tx < eng.level.w - 1; tx++) eng.level.solid[tx + ty * eng.level.w] = 0;
  }
  const player = eng.players[0];
  const body = kind === 'dummy' ? eng.players[1] : eng.enemies[0];
  for (const prop of eng.props) prop.alive = false;
  const startTileX = 20;
  player.x = startTileX * TILE; player.y = FLOOR_Y; player.onGround = true; player.facing = facing;
  player.vx = 0; player.vy = 0; player.held = body;
  body.x = player.x; body.y = FLOOR_Y; body.vx = 0; body.vy = 0; body.onGround = true;
  if ('charging' in body) {
    body.alive = kind !== 'corpse'; body.stunT = kind === 'corpse' ? 0 : 5; body.charging = false;
  } else {
    body.alive = true; body.stunT = 5;
  }
  if (besideWall) {
    const wallTileX = startTileX + facing * 2;
    eng.level.solid[wallTileX + (CONFIG.groundTopRow - 1) * eng.level.w] = 1;
  }
  eng.update(FIXED_DT); // attach the body at its carry anchor before release
  const hpBefore = body.hp;
  const bloodBefore = eng.blood.length;
  const stunBefore = body.stunT;
  eng.setKey('KeyJ', true); eng.update(FIXED_DT); eng.setKey('KeyJ', false);
  const releaseY = body.y;
  const startX = body.x + body.w / 2;
  let highest = releaseY;
  let wallBounced = false;
  let movedAway = false;
  let wallX = body.x;
  let previousVx = body.vx;
  let bounces = 0;
  let secondLandingSeen = false;
  let secondLandingVx = 0;
  const stunAtRelease = body.stunT;
  let stunStayedPaused = true;
  const path = [`u0 dx=0.00 up=0.00 vx=${(body.vx * facing / TILE).toFixed(2)}`];
  for (let frame = 0; frame < 240 && !(body.onGround && body.vx === 0); frame++) {
    eng.update(FIXED_DT);
    if (kind !== 'corpse' && body.stunT !== stunAtRelease) stunStayedPaused = false;
    highest = Math.min(highest, body.y);
    const hitWall = besideWall && !wallBounced && previousVx * facing > 0 && body.vx * facing < 0;
    if (hitWall) {
      wallBounced = true;
      wallX = body.x;
    } else if (wallBounced && !body.onGround && (body.x - wallX) * facing < -0.001) {
      movedAway = true;
    }
    if (body.y === FLOOR_Y && body.vy < 0) bounces++;
    if (bounces === 1 && body.onGround && !secondLandingSeen) {
      secondLandingSeen = true;
      secondLandingVx = body.vx;
    }
    if (frame % 5 === 0 || hitWall || (body.y === FLOOR_Y && (body.vy < 0 || body.onGround))) {
      const dx = (body.x + body.w / 2 - startX) * facing / TILE;
      const up = (releaseY - body.y) / TILE;
      path.push(`u${frame + 1} dx=${dx.toFixed(2)} up=${up.toFixed(2)} vx=${(body.vx * facing / TILE).toFixed(2)}`);
    }
    previousVx = body.vx;
  }
  if (!besideWall) check(`${kind} facing ${facing} forward J rises about half a tile`, Math.abs((releaseY - highest) / TILE - 0.5) <= 0.1,
    `rise=${((releaseY - highest) / TILE).toFixed(2)}`);
  else check(`${kind} facing ${facing} wall bounce continues away while airborne`, wallBounced && movedAway && body.onGround,
    `bounced=${wallBounced} movedAway=${movedAway} grounded=${body.onGround}`);
  check(`${kind} facing ${facing} has one floor bounce before second landing rests`, bounces === 1 && body.onGround && body.vx === 0,
    `bounces=${bounces} grounded=${body.onGround} vx=${body.vx}`);
  check(`${kind} facing ${facing} keeps horizontal speed through second landing`, secondLandingSeen && secondLandingVx !== 0,
    `vx=${secondLandingVx}`);
  check(`${kind} facing ${facing} throw does not damage or bleed itself`, body.hp === hpBefore && eng.blood.length === bloodBefore,
    `hp=${body.hp}/${hpBefore} blood=${eng.blood.length}/${bloodBefore}`);
  check(`${kind} facing ${facing} throw does not add stun`, body.stunT <= stunBefore,
    `stun=${body.stunT} before=${stunBefore}`);
  if (kind !== 'corpse') check(`${kind} facing ${facing} stun stays unchanged through flight`, stunStayedPaused,
    `stun=${body.stunT} at release=${stunAtRelease}`);
  check(`${kind} facing ${facing} throw does not start a whip`, player.whipT === 0);
  console.log(`  ${kind} ${besideWall ? 'wall' : 'open'} facing ${facing} path: ${path.join(' | ')}`);
}

for (const kind of ['dummy', 'stunned caveman', 'corpse'] as const) {
  for (const facing of [1, -1] as const) {
    bodyForwardThrow(kind, false, facing);
    bodyForwardThrow(kind, true, facing);
  }
}

console.log('Thrown pot and hit checks');
const wallEngine = new Engine();
for (let ty = 1; ty < CONFIG.groundTopRow; ty++) {
  for (let tx = 1; tx < wallEngine.level.w - 1; tx++) wallEngine.level.solid[tx + ty * wallEngine.level.w] = 0;
}
const wallRock = wallEngine.props.find(prop => prop.kind === 'rock')!;
for (const prop of wallEngine.props) prop.alive = prop === wallRock;
const wallPlayer = wallEngine.players[0];
wallPlayer.x = 8 * TILE; wallPlayer.y = FLOOR_Y; wallPlayer.onGround = true; wallPlayer.held = wallRock;
wallEngine.level.solid[12 + (CONFIG.groundTopRow - 1) * wallEngine.level.w] = 1;
wallEngine.setKey('KeyJ', true); wallEngine.update(FIXED_DT); wallEngine.setKey('KeyJ', false);
let wallBounce = false;
for (let frame = 0; frame < 120 && !(wallRock.onGround && wallRock.vx === 0); frame++) {
  wallEngine.update(FIXED_DT);
  if (wallRock.vx < 0) wallBounce = true;
}
check('thrown rock bounces off wall', wallBounce);

const potEngine = new Engine();
for (let ty = 1; ty < CONFIG.groundTopRow; ty++) for (let tx = 1; tx < potEngine.level.w - 1; tx++) potEngine.level.solid[tx + ty * potEngine.level.w] = 0;
const potPlayer = potEngine.players[0];
const pot = potEngine.props.find(prop => prop.kind === 'pot')!;
potPlayer.x = 8 * TILE; potPlayer.y = FLOOR_Y; potPlayer.onGround = true; potPlayer.held = pot;
potEngine.setKey('KeyJ', true); potEngine.update(FIXED_DT); potEngine.setKey('KeyJ', false);
for (let frame = 0; frame < 60 && pot.alive; frame++) potEngine.update(FIXED_DT);
check('thrown pot breaks on floor impact', !pot.alive);

function thrownPropFlightCase(kind: 'rock' | 'crate', facing: 1 | -1, besideWall: boolean) {
  const eng = new Engine();
  for (let ty = 1; ty < CONFIG.groundTopRow; ty++) {
    for (let tx = 1; tx < eng.level.w - 1; tx++) eng.level.solid[tx + ty * eng.level.w] = 0;
  }
  const player = eng.players[0];
  const prop = eng.props.find(candidate => candidate.kind === kind)!;
  for (const candidate of eng.props) candidate.alive = candidate === prop;
  const startTileX = 20;
  player.x = startTileX * TILE; player.y = FLOOR_Y; player.onGround = true; player.facing = facing;
  player.vx = 0; player.vy = 0; player.held = prop;
  if (besideWall) {
    const wallTileX = startTileX + facing * 2;
    eng.level.solid[wallTileX + (CONFIG.groundTopRow - 1) * eng.level.w] = 1;
  }
  eng.update(FIXED_DT);
  const startX = prop.x + prop.w / 2;
  eng.setKey('KeyJ', true); eng.update(FIXED_DT); eng.setKey('KeyJ', false);
  const releaseY = prop.y;
  let wallBounced = false;
  let previousVx = prop.vx;
  let bounces = 0;
  let secondLandingSeen = false;
  let secondLandingVx = 0;
  const path = [`u0 dx=0.00 up=0.00 vx=${(prop.vx * facing / TILE).toFixed(2)}`];
  for (let frame = 0; frame < 360 && !(prop.onGround && prop.vx === 0); frame++) {
    eng.update(FIXED_DT);
    const hitWall = previousVx * facing > 0 && prop.vx * facing < 0;
    wallBounced ||= hitWall;
    if (prop.y === FLOOR_Y && prop.vy < 0) bounces++;
    if (bounces === 1 && prop.onGround && !secondLandingSeen) {
      secondLandingSeen = true;
      secondLandingVx = prop.vx;
    }
    if (frame % 5 === 0 || hitWall || (prop.y === FLOOR_Y && (prop.vy < 0 || prop.onGround))) {
      const dx = (prop.x + prop.w / 2 - startX) * facing / TILE;
      const up = (releaseY - prop.y) / TILE;
      path.push(`u${frame + 1} dx=${dx.toFixed(2)} up=${up.toFixed(2)} vx=${(prop.vx * facing / TILE).toFixed(2)}`);
    }
    previousVx = prop.vx;
  }
  check(`${kind} facing ${facing} ${besideWall ? 'wall' : 'open'} first floor landing bounces, second rests`,
    bounces === 1 && prop.onGround && prop.vx === 0 && prop.alive,
    `bounces=${bounces} grounded=${prop.onGround} vx=${prop.vx} alive=${prop.alive}`);
  check(`${kind} facing ${facing} ${besideWall ? 'wall' : 'open'} horizontal speed reaches second landing`,
    secondLandingSeen && secondLandingVx !== 0,
    `second landing vx=${secondLandingVx}`);
  check(`${kind} facing ${facing} ${besideWall ? 'wall' : 'open'} wall response`, wallBounced === besideWall,
    `wallBounced=${wallBounced}`);
  console.log(`  ${kind} ${besideWall ? 'wall' : 'open'} facing ${facing} path: ${path.join(' | ')}`);
}

for (const kind of ['rock', 'crate'] as const) {
  for (const facing of [1, -1] as const) {
    thrownPropFlightCase(kind, facing, false);
    thrownPropFlightCase(kind, facing, true);
  }
}

const hitEngine = new Engine();
for (let ty = 1; ty < CONFIG.groundTopRow; ty++) for (let tx = 1; tx < hitEngine.level.w - 1; tx++) hitEngine.level.solid[tx + ty * hitEngine.level.w] = 0;
const hitPlayer = hitEngine.players[0];
const hitRock = hitEngine.props.find(prop => prop.kind === 'rock')!;
const target = hitEngine.enemies[0];
for (const prop of hitEngine.props) prop.alive = prop === hitRock;
hitPlayer.x = 8 * TILE; hitPlayer.y = FLOOR_Y; hitPlayer.onGround = true; hitPlayer.held = hitRock;
target.x = 10.5 * TILE; target.y = FLOOR_Y; target.onGround = true; target.alive = true; target.hp = 3; target.stunT = 5;
hitEngine.setKey('KeyJ', true); hitEngine.update(FIXED_DT); hitEngine.setKey('KeyJ', false);
for (let frame = 0; frame < 90 && target.hp === 3; frame++) hitEngine.update(FIXED_DT);
for (let frame = 0; frame < 90 && hitRock.vx !== 0; frame++) hitEngine.update(FIXED_DT);
check('thrown rock damages a living target once', target.hp === 2, `hp=${target.hp}`);
check('thrower takes no release damage', hitPlayer.hp === hitPlayer.maxHp, `hp=${hitPlayer.hp}`);

console.log('Debug flight trace');
function traceRun(traceOn: boolean) {
  const eng = new Engine();
  for (let ty = 1; ty < CONFIG.groundTopRow; ty++) {
    for (let tx = 1; tx < eng.level.w - 1; tx++) eng.level.solid[tx + ty * eng.level.w] = 0;
  }
  const player = eng.players[0];
  const rock = eng.props.find(prop => prop.kind === 'rock')!;
  for (const prop of eng.props) prop.alive = prop === rock;
  player.x = 8 * TILE; player.y = FLOOR_Y; player.prevX = player.x; player.prevY = player.y;
  player.vx = 0; player.vy = 0; player.onGround = true; player.held = rock;
  if (traceOn) eng.setKey('KeyT', true);
  eng.update(FIXED_DT);
  if (traceOn) eng.setKey('KeyT', false);
  eng.setKey('KeyJ', true); eng.update(FIXED_DT); eng.setKey('KeyJ', false);
  const positions: number[][] = [];
  for (let frame = 0; frame < 100; frame++) {
    eng.update(FIXED_DT);
    positions.push([
      ...eng.players.flatMap(entity => [entity.x, entity.y, entity.vx, entity.vy]),
      ...eng.enemies.flatMap(entity => [entity.x, entity.y, entity.vx, entity.vy]),
      ...eng.props.flatMap(entity => [entity.x, entity.y, entity.vx, entity.vy]),
      eng.camX, eng.camY,
    ]);
  }
  return { eng, positions };
}
const traceOff = traceRun(false);
const traceOn = traceRun(true);
check('trace on/off leaves all object and camera positions identical',
  JSON.stringify(traceOn.positions) === JSON.stringify(traceOff.positions));
check('trace is off by default', !traceOff.eng.isDebugFlightTraceEnabled && traceOff.eng.flightTracePaths.length === 0);
check('T enables a path with floor impact dots',
  traceOn.eng.isDebugFlightTraceEnabled && traceOn.eng.flightTracePaths.length === 1 &&
  traceOn.eng.flightTracePaths[0].points.length > 1 && traceOn.eng.flightTracePaths[0].impacts.length >= 2);
traceOn.eng.setKey('KeyT', true); traceOn.eng.update(FIXED_DT); traceOn.eng.setKey('KeyT', false);
check('T toggle clears retained paths', !traceOn.eng.isDebugFlightTraceEnabled && traceOn.eng.flightTracePaths.length === 0);

console.log(failures === 0 ? '\nALL THROW TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
