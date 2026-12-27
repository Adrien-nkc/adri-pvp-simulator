import { Engine } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { PLAYER_H, TILE } from '../src/game/types';

const DT = 1 / 60;
const FLOOR_Y = CONFIG.groundTopRow * TILE;
const TOLERANCE = 0.05;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function near(name: string, actual: number, expected: number) {
  check(name, Math.abs(actual - expected) <= TOLERANCE,
    `actual=${actual.toFixed(3)} expected=${expected.toFixed(3)} tolerance=${TOLERANCE}`);
}

function releaseRock(facing: 1 | -1, twoTilesAboveFloor: boolean) {
  const eng = new Engine();
  const player = eng.players[0];
  const rock = eng.props.find(prop => prop.kind === 'rock')!;
  for (const prop of eng.props) prop.alive = prop === rock;
  eng.enemies[0].alive = false;
  eng.players[1].x = 58 * TILE;
  eng.players[1].y = FLOOR_Y;
  eng.players[1].onGround = true;

  const edgeTileX = facing > 0 ? 54 : 6;
  player.x = twoTilesAboveFloor
    ? (facing > 0 ? 54.9 : 5.7) * TILE
    : (facing > 0 ? 56 : 8) * TILE;
  player.y = twoTilesAboveFloor ? FLOOR_Y - 2 * TILE : FLOOR_Y;
  player.prevX = player.x;
  player.prevY = player.y;
  player.vx = 0;
  player.vy = 0;
  player.onGround = true;
  player.crouching = false;
  player.h = PLAYER_H;
  player.facing = facing;
  player.held = rock;
  const expectedReleaseX = player.x + player.w / 2 + facing * CONFIG.putDownRock.releaseForwardTiles * TILE - rock.w / 2;
  const expectedReleaseY = player.y;
  rock.x = player.x;
  rock.y = player.y;
  rock.vx = 0;
  rock.vy = 0;
  rock.onGround = true;

  if (twoTilesAboveFloor) {
    const platformY = (CONFIG.groundTopRow - 2) * eng.level.w;
    eng.level.solid[edgeTileX + platformY] = 1;
  }

  eng.setKey('KeyS', true);
  eng.update(DT); // establish crouch before the put-down
  eng.setKey('KeyJ', true);
  eng.update(DT);
  eng.setKey('KeyJ', false);
  // Frame 6 includes movement update 1. Sample the held origin just before it.
  for (let frame = 2; frame <= 5; frame++) eng.update(DT);

  return { eng, player, rock, expectedReleaseX, expectedReleaseY };
}

function runFlat(facing: 1 | -1) {
  console.log(`Flat floor, facing ${facing > 0 ? 'right' : 'left'}`);
  const { eng, player, rock, expectedReleaseX, expectedReleaseY } = releaseRock(facing, false);
  const releaseX = expectedReleaseX;
  const releaseY = expectedReleaseY;
  near('release center is 0.25 tile forward', (rock.x + rock.w / 2 - (player.x + player.w / 2)) / TILE * facing, 0.25);
  near('release update has no movement', (rock.x - releaseX) / TILE * facing, 0);
  near('release bottom is at feet', (player.y - releaseY) / TILE, 0);

  let highest = 0;
  let landingUpdate = 0;
  let landingDistance = 0;
  let stopDistance = 0;
  for (let update = 1; update <= 60; update++) {
    eng.update(DT);
    highest = Math.max(highest, (releaseY - rock.y) / TILE);
    if (rock.onGround && landingUpdate === 0) {
      landingUpdate = update;
      landingDistance = (rock.x - releaseX) / TILE * facing;
    }
    if (landingUpdate > 0 && rock.onGround && rock.vx === 0) {
      stopDistance = (rock.x - releaseX) / TILE * facing;
      break;
    }
  }

  near('highest point', highest, 0.06);
  check('lands on update 8', landingUpdate === 8, `update=${landingUpdate}`);
  near('landing distance', landingDistance, 0.64);
  near('stop distance', stopDistance, 0.68);
}

function runEdgeDrop(facing: 1 | -1) {
  console.log(`Two-tile edge drop, facing ${facing > 0 ? 'right' : 'left'}`);
  const { eng, rock, expectedReleaseX } = releaseRock(facing, true);
  const releaseX = expectedReleaseX;
  let landings = 0;
  const landingUpdates: number[] = [];
  const landingDistances: number[] = [];
  let stopDistance = 0;
  let stopUpdate = 0;
  let wasAtFloor = false;

  for (let update = 1; update <= 90; update++) {
    eng.update(DT);
    const atFloor = rock.y === FLOOR_Y && (rock.onGround || rock.vy < 0);
    if (atFloor && !wasAtFloor) {
      landings++;
      landingUpdates.push(update);
      landingDistances.push((rock.x - releaseX) / TILE * facing);
    }
    wasAtFloor = atFloor;
    if (landings >= 2 && rock.onGround && rock.vx === 0) {
      stopUpdate = update;
      stopDistance = (rock.x - releaseX) / TILE * facing;
      break;
    }
  }

  check('first landing is update 24', landingUpdates[0] === 24, `updates=${landingUpdates.join(',')}`);
  near('first landing distance', landingDistances[0] ?? NaN, 1.92);
  check('exactly one bounce before second landing', landings === 2, `landings=${landings}`);
  check('second landing is update 43', landingUpdates[1] === 43, `updates=${landingUpdates.join(',')}`);
  near('stop distance', stopDistance, 2.68);
  check('comes to rest after second landing', stopUpdate > 43, `stopUpdate=${stopUpdate}`);
}

{
  const eng = new Engine();
  const player = eng.players[0];
  const spawnRock = eng.props.find(prop => prop.kind === 'rock' && Math.abs(prop.x / TILE - CONFIG.spawnRockTileX) < 0.001);
  check('extra rock is placed beside player spawn', !!spawnRock && Math.abs(spawnRock.x / TILE - player.x / TILE) < 0.5,
    `spawnRockX=${spawnRock?.x} playerX=${player.x}`);
}

runFlat(1);
runFlat(-1);
runEdgeDrop(1);
runEdgeDrop(-1);

console.log(failures === 0 ? '\nALL ROCK PUT-DOWN TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
