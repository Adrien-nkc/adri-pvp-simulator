import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import type { PropState } from '../src/game/types';
import { TILE } from '../src/game/types';

const FLOOR_Y = CONFIG.groundTopRow * TILE;
let failures = 0;

function check(name: string, condition: boolean, detail = '') {
  if (condition) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function makeWorld(playerTileX = 10) {
  const eng = new Engine();
  for (let ty = 1; ty < CONFIG.groundTopRow; ty++) {
    for (let tx = 1; tx < eng.level.w - 1; tx++) eng.level.solid[tx + ty * eng.level.w] = 0;
  }
  const player = eng.players[0];
  player.x = playerTileX * TILE;
  player.y = FLOOR_Y;
  player.onGround = true;
  player.facing = 1;
  player.vx = 0;
  player.vy = 0;
  player.crouching = false;
  player.held = null;
  eng.players[1].x = 55 * TILE;
  eng.enemies[0].x = 56 * TILE;
  return { eng, player };
}

function press(eng: Engine, key: string) {
  eng.setKey(key, true);
  eng.update(FIXED_DT);
  eng.setKey(key, false);
}

function newestBomb(eng: Engine): PropState {
  const bomb = eng.props.findLast(prop => prop.kind === 'bomb');
  if (!bomb) throw new Error('K or S+K did not create a bomb');
  return bomb;
}

function placedBomb(playerTileX = 20) {
  const { eng, player } = makeWorld(playerTileX);
  eng.setKey('KeyS', true);
  eng.update(FIXED_DT); // already crouching before K
  eng.setKey('KeyK', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyS', false);
  eng.setKey('KeyK', false);
  return { eng, player, bomb: newestBomb(eng) };
}

function distanceCase(name: string, mode: 'stand' | 'up' | 'run-jump', target: number) {
  const { eng, player } = makeWorld(10);
  if (mode === 'run-jump') {
    eng.setKey('KeyD', true);
    eng.update(FIXED_DT);
    eng.setKey('Space', true);
    eng.update(FIXED_DT);
    const jumpHeight = (CONFIG.player.jumpVelocityTilesPerFrame * 60) ** 2 / (2 * CONFIG.gravity);
    while ((FLOOR_Y - player.y) / TILE < jumpHeight * 0.5) eng.update(FIXED_DT);
    eng.setKey('Space', false);
  } else if (mode === 'up') {
    eng.setKey('KeyW', true);
  }
  const createdBefore = eng.props.filter(prop => prop.kind === 'bomb').length;
  const playerVxAtRelease = player.vx;
  eng.setKey('KeyK', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyK', false);
  const bomb = eng.props.filter(prop => prop.kind === 'bomb')[createdBefore];
  if (mode === 'run-jump') {
    check('run+jump K ignores player momentum',
      playerVxAtRelease > 0 && Math.abs(bomb.vx - 0.23 * TILE / FIXED_DT) < 1e-6 &&
      bomb.vx > playerVxAtRelease,
      `player=${playerVxAtRelease} bomb=${bomb.vx} launch=${0.23 * TILE / FIXED_DT}`);
  }
  const releaseX = bomb.x + bomb.w / 2;
  if (mode === 'up') eng.setKey('KeyW', false);
  if (mode === 'run-jump') {
    eng.setKey('KeyD', false);
  }
  for (let frame = 0; frame < 240 && !(bomb.onGround && bomb.vx === 0); frame++) eng.update(FIXED_DT);
  const distance = Math.abs(bomb.x + bomb.w / 2 - releaseX) / TILE;
  check(`${name} stops at target`, bomb.onGround && bomb.vx === 0 && Math.abs(distance - target) < 1e-6,
    `distance=${distance.toFixed(2)} target=${target} grounded=${bomb.onGround}`);
  console.log(`    measured ${distance.toFixed(2)} tiles (target ${target})`);
}

console.log('Bomb placement and flight');
// All nine age-zero fuse trials supersede the old 150-step estimate.
check('native fuse lasts 151 steps', CONFIG.bomb.fuseSeconds === 151 / 60);
// Native K uses the measured arc, independent of the held object's momentum profile.
distanceCase('standing K', 'stand', 12.235);
distanceCase('W+K', 'up', 24.515);
distanceCase('run+jump+K', 'run-jump', 14.460);

const blocked = makeWorld(20);
const blockX = 21;
blocked.eng.level.solid[blockX + (CONFIG.groundTopRow - 1) * blocked.eng.level.w] = 1;
blocked.eng.setKey('KeyS', true);
blocked.eng.update(FIXED_DT);
blocked.eng.setKey('KeyK', true);
blocked.eng.update(FIXED_DT);
const wallPlacedBomb = newestBomb(blocked.eng);
for (let i = 0; i < 4; i++) blocked.eng.update(FIXED_DT);
check('crouched bomb rolls to the wall and rebounds without clipping it',
  blocked.eng.level.solid[blockX + (CONFIG.groundTopRow - 1) * blocked.eng.level.w] === 1 &&
  Math.abs(wallPlacedBomb.x + wallPlacedBomb.w - blockX * TILE) < 1e-6 &&
  wallPlacedBomb.y === FLOOR_Y && wallPlacedBomb.onGround && wallPlacedBomb.vx < 0,
  `right=${wallPlacedBomb.x + wallPlacedBomb.w} wallLeft=${blockX * TILE} y=${wallPlacedBomb.y}`);
blocked.eng.setKey('KeyS', false);
blocked.eng.setKey('KeyK', false);

const placed = placedBomb();
check('crouched K starts centered, 0.1 tiles above the floor',
  Math.abs((placed.bomb.x + placed.bomb.w / 2) - (placed.player.x + placed.player.w / 2)) < 0.01 &&
  Math.abs(placed.bomb.y - placed.player.y + .1 * TILE) < 1e-6 && !placed.bomb.onGround);
check('created bomb fuse begins at the full configured duration', placed.bomb.fuseT === CONFIG.bomb.fuseSeconds,
  `fuse=${placed.bomb.fuseT}`);

console.log('Bomb impacts');
const floorImpact = makeWorld(20);
press(floorImpact.eng, 'KeyK');
const floorBomb = newestBomb(floorImpact.eng);
let floorBounceObserved = false;
for (let frame = 0; frame < 180 && !(floorBomb.onGround && floorBomb.vx === 0); frame++) {
  const previousVy = floorBomb.vy;
  floorImpact.eng.update(FIXED_DT);
  if (previousVy > 0 && floorBomb.vy < 0) floorBounceObserved = true;
}
check('bomb bounces on the first floor impact, then settles on the second',
  floorBounceObserved && floorBomb.onGround && floorBomb.vx === 0,
  `bounce=${floorBounceObserved} grounded=${floorBomb.onGround} vx=${floorBomb.vx}`);

const wallImpact = makeWorld(2);
wallImpact.player.facing = -1;
press(wallImpact.eng, 'KeyK');
const wallBomb = newestBomb(wallImpact.eng);
let wallBounceObserved = false;
for (let frame = 0; frame < 60 && !wallBounceObserved; frame++) {
  wallImpact.eng.update(FIXED_DT);
  wallBounceObserved = wallBomb.vx > 0;
}
const xAfterWallBounce = wallBomb.x;
wallImpact.eng.update(FIXED_DT);
check('bomb reverses at a wall and keeps moving while airborne',
  wallBounceObserved && !wallBomb.onGround && wallBomb.x > xAfterWallBounce && wallBomb.vx > 0,
  `bounced=${wallBounceObserved} grounded=${wallBomb.onGround} vx=${wallBomb.vx}`);

console.log('Lit bomb carrying and fuse');
for (let frame = 0; frame < 30; frame++) placed.eng.update(FIXED_DT);
const fuseBeforePickup = placed.bomb.fuseT ?? 0;
placed.player.x = placed.bomb.x + (placed.bomb.w - placed.player.w) / 2; // overlap the 0.4-tile collider
placed.eng.setKey('KeyS', true);
placed.eng.setKey('KeyJ', true);
placed.eng.update(FIXED_DT);
placed.eng.setKey('KeyJ', false);
for (let frame = 2; frame <= 6; frame++) placed.eng.update(FIXED_DT);
placed.eng.setKey('KeyS', false);
check('lit bomb can be picked up without resetting fuse', placed.player.held === placed.bomb &&
  (placed.bomb.fuseT ?? Infinity) < fuseBeforePickup,
  `held=${placed.player.held === placed.bomb} fuse=${placed.bomb.fuseT} before=${fuseBeforePickup}`);

const fuseBeforeThrow = placed.bomb.fuseT ?? 0;
press(placed.eng, 'KeyJ');
check('picked up lit bomb can be thrown and keeps its running fuse', placed.player.held === null &&
  placed.bomb.vx > 0 && (placed.bomb.fuseT ?? Infinity) < fuseBeforeThrow,
  `held=${placed.player.held === placed.bomb} vx=${placed.bomb.vx} fuse=${placed.bomb.fuseT}`);
for (let frame = 0; frame < 4; frame++) placed.eng.update(FIXED_DT);
check('lit thrown bomb fuse continues to count down', (placed.bomb.fuseT ?? Infinity) < fuseBeforeThrow);

const dropped = placedBomb();
for (let frame = 0; frame < 12; frame++) dropped.eng.update(FIXED_DT);
dropped.player.x = dropped.bomb.x + (dropped.bomb.w - dropped.player.w) / 2;
dropped.eng.setKey('KeyS', true);
dropped.eng.setKey('KeyJ', true);
dropped.eng.update(FIXED_DT);
dropped.eng.setKey('KeyJ', false);
for (let frame = 2; frame <= 6; frame++) dropped.eng.update(FIXED_DT);
check('drop fixture holds the lit bomb', dropped.player.held === dropped.bomb);
const beforeDrop = dropped.bomb.fuseT ?? 0;
dropped.eng.update(FIXED_DT);
dropped.eng.setKey('KeyJ', true);
dropped.eng.update(FIXED_DT);
dropped.eng.setKey('KeyJ', false);
dropped.eng.setKey('KeyS', false);
check('lit held bomb can be dropped without resetting fuse', dropped.player.held === null && dropped.bomb.alive &&
  (dropped.bomb.fuseT ?? Infinity) < beforeDrop,
  `held=${dropped.player.held === dropped.bomb} alive=${dropped.bomb.alive} fuse=${dropped.bomb.fuseT}`);

const whipped = placedBomb();
whipped.eng.setKey('KeyS', false);
for (let i = 0; i < 12; i++) whipped.eng.update(FIXED_DT); // let placement stop in whip range
press(whipped.eng, 'KeyJ');
for (let frame = 0; frame < 12; frame++) whipped.eng.update(FIXED_DT);
check('whip pushes a lit bomb and its fuse keeps running', whipped.bomb.alive && whipped.bomb.vx > 0 &&
  (whipped.bomb.fuseT ?? Infinity) < CONFIG.bomb.fuseSeconds,
  `alive=${whipped.bomb.alive} vx=${whipped.bomb.vx} fuse=${whipped.bomb.fuseT}`);

console.log('Bomb impact and fuse expiry');
const hit = makeWorld(20);
const target = hit.eng.enemies[0];
target.x = 21 * TILE; // intercept the smaller collider before the higher arc clears the target
target.y = FLOOR_Y;
target.onGround = true;
target.vx = 0;
target.vy = 0;
target.stunT = 5;
const hpBefore = target.hp;
press(hit.eng, 'KeyK');
const hitBomb = newestBomb(hit.eng);
for (let frame = 0; frame < 30 && target.hp === hpBefore; frame++) hit.eng.update(FIXED_DT);
check('bomb damages and stuns a living target before its first floor bounce', target.hp === hpBefore - CONFIG.throwing.damage &&
  target.stunT > 0 && target.vx > 0 && target.vy < 0,
  `hp=${target.hp}/${hpBefore} stun=${target.stunT} vx=${target.vx} vy=${target.vy}`);
check('bomb hit does not hurt the thrower on release', hit.eng.players[0].hp === hit.eng.players[0].maxHp);
void hitBomb;

const expiring = placedBomb();
for (let frame = 0; frame < 12; frame++) expiring.eng.update(FIXED_DT);
expiring.player.x = expiring.bomb.x + (expiring.bomb.w - expiring.player.w) / 2;
expiring.eng.setKey('KeyS', true);
expiring.eng.setKey('KeyJ', true);
expiring.eng.update(FIXED_DT);
expiring.eng.setKey('KeyJ', false);
for (let frame = 2; frame <= 6; frame++) expiring.eng.update(FIXED_DT);
expiring.eng.setKey('KeyS', false);
check('bomb can be held as its fuse approaches expiry', expiring.player.held === expiring.bomb);
expiring.eng.enemies[0].x = expiring.bomb.x;
expiring.eng.enemies[0].y = FLOOR_Y;
expiring.eng.enemies[0].stunT = 5;
const tilesBeforeExpiry = expiring.eng.level.solid.slice();
const targetHpsBeforeExpiry = [
  expiring.eng.players[0].hp,
  ...expiring.eng.players.slice(1).map(player => player.hp),
  ...expiring.eng.enemies.map(enemy => enemy.hp),
];
for (let age = 18; age < 149; age++) expiring.eng.update(FIXED_DT);
check('bomb is still lit on update 149', expiring.bomb.alive && (expiring.bomb.fuseT ?? 0) > 0,
  `alive=${expiring.bomb.alive} fuse=${expiring.bomb.fuseT}`);
expiring.eng.update(FIXED_DT);
check('the held bomb remains lit on update 150', expiring.bomb.alive && expiring.eng.explosions.length === 0);
expiring.eng.update(FIXED_DT);
const sounds = expiring.eng.drainSounds();
check('bomb disappears and plays explosion sound at age 151', !expiring.bomb.alive &&
  expiring.player.held === null && expiring.eng.explosions.length === 1 && sounds.includes('bombExplode'),
  `alive=${expiring.bomb.alive} held=${expiring.player.held === expiring.bomb} fuse=${expiring.bomb.fuseT} explosions=${expiring.eng.explosions.length} sounds=${sounds}`);
const tilesChangedByBlast = expiring.eng.level.solid.reduce((n, tile, i) => n + Number(tile !== tilesBeforeExpiry[i]), 0);
check('explosion destroys tiles inside the blast', tilesChangedByBlast > 0,
  `tilesChanged=${tilesChangedByBlast}`);
check('explosion kills the caveman caught in the blast', !expiring.eng.enemies[0].alive && expiring.eng.enemies[0].hp === 0,
  `alive=${expiring.eng.enemies[0].alive} hp=${expiring.eng.enemies[0].hp}`);
check('explosion hurts the thrower standing in their own blast',
  expiring.eng.players[0].hp < targetHpsBeforeExpiry[0],
  `hp=${expiring.eng.players[0].hp}/${targetHpsBeforeExpiry[0]}`);
check('explosion leaves distant tiles alone',
  expiring.eng.level.solid.every((tile, i) => (i % expiring.eng.level.w) >= 15 || tile === tilesBeforeExpiry[i]),
  `tilesChanged=${tilesChangedByBlast}`);

console.log('Detonation template, damage and bedrock');
function detonationRun(centerTileX: number, centerOffset: number) {
  const { eng, player, bomb } = placedBomb(20);
  // Keep everyone out of the blast except the victim; player moves away.
  player.x = (centerTileX - 6) * TILE;
  player.y = FLOOR_Y;
  // Reposition the lit bomb so its centre sits at the requested spot, then wait out the fuse.
  bomb.x = (centerTileX + centerOffset) * TILE - bomb.w / 2;
  bomb.y = FLOOR_Y;
  bomb.vx = bomb.vy = 0;
  bomb.onGround = true;
  const enemy = eng.enemies[0];
  enemy.x = (centerTileX + centerOffset) * TILE - 0.5 * TILE - enemy.w / 2;
  enemy.y = FLOOR_Y;
  enemy.onGround = true;
  enemy.alive = true;
  enemy.hp = 3;
  enemy.stunT = 10; // hold position until the fuse ends
  const dummy = eng.players[1];
  dummy.x = (centerTileX + 6) * TILE;
  dummy.y = FLOOR_Y;
  dummy.alive = true;
  dummy.stunT = 10;
  const dummyHpBefore = dummy.hp;
  for (let frame = 0; frame < 160 && bomb.alive; frame++) eng.update(FIXED_DT);
  const destroyed: number[] = [];
  for (let tx = 0; tx < eng.level.w; tx++) {
    if (eng.level.solid[tx + CONFIG.groundTopRow * eng.level.w] === 0) destroyed.push(tx);
  }
  return { eng, bomb, enemy, dummy, dummyHpBefore, destroyed };
}

const midTile = detonationRun(20, 0.5);
check('bomb mid-tile destroys a 5-tile-wide row', midTile.destroyed.length === 5 &&
  midTile.destroyed.every((tx, i) => tx === midTile.destroyed[0] + i),
  `destroyed=${midTile.destroyed}`);
check('caveman inside the blast dies', !midTile.enemy.alive && midTile.enemy.hp === 0,
  `alive=${midTile.enemy.alive} hp=${midTile.enemy.hp}`);
check('blast knocks the victim away from the centre', Math.sign(midTile.enemy.vx) === -1 && midTile.enemy.vy < 0 && !midTile.enemy.onGround,
  `vx=${midTile.enemy.vx} vy=${midTile.enemy.vy} grounded=${midTile.enemy.onGround}`);
check('dummy outside the blast is untouched', midTile.dummy.alive && midTile.dummy.hp === midTile.dummyHpBefore,
  `alive=${midTile.dummy.alive} hp=${midTile.dummy.hp}/${midTile.dummyHpBefore}`);

const seam = detonationRun(20, 0);
check('bomb on a tile seam destroys a 4-tile-wide row', seam.destroyed.length === 4 &&
  seam.destroyed.every((tx, i) => tx === seam.destroyed[0] + i),
  `destroyed=${seam.destroyed}`);

const nearWall = placedBomb(20);
nearWall.bomb.x = 0.2 * TILE - nearWall.bomb.w / 2; // centre at x=0.2 tile
nearWall.bomb.y = FLOOR_Y;
nearWall.bomb.vx = nearWall.bomb.vy = 0;
nearWall.bomb.onGround = true;
for (let frame = 0; frame < 160 && nearWall.bomb.alive; frame++) nearWall.eng.update(FIXED_DT);
const borderIntact = nearWall.eng.level.solid.every((tile, i) => {
  const tx = i % nearWall.eng.level.w;
  const ty = Math.floor(i / nearWall.eng.level.w);
  return !(tx === 0 || tx === nearWall.eng.level.w - 1 || ty === 0 || ty === nearWall.eng.level.h - 1) || tile === 1;
});
check('border tiles are bedrock and survive the blast', borderIntact && !nearWall.bomb.alive);
check('ground next to the border is destroyed', nearWall.eng.level.solid[1 + CONFIG.groundTopRow * nearWall.eng.level.w] === 0,
  `solid=${nearWall.eng.level.solid[1 + CONFIG.groundTopRow * nearWall.eng.level.w]}`);

console.log(failures === 0 ? '\nALL BOMB TESTS PASSED' : `\n${failures} BOMB TEST FAILURES`);
process.exit(failures === 0 ? 0 : 1);
