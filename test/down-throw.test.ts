import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import type { EnemyState, PlayerState, PropState } from '../src/game/types';
import { TILE } from '../src/game/types';

const FLOOR_Y = CONFIG.groundTopRow * TILE;
type Thrown = PlayerState | EnemyState | PropState;
type ShotKind = 'rock' | 'dummy' | 'caveman' | 'corpse' | 'bomb';
type Aim = 'up' | 'down';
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
    for (let tx = 1; tx < engine.level.w - 1; tx++) {
      engine.level.solid[tx + ty * engine.level.w] = 0;
    }
  }
}

function releaseShot(kind: ShotKind, facing: 1 | -1, aim: Aim) {
  const engine = new Engine();
  clearWorld(engine);
  const player = engine.players[0];
  player.x = (facing > 0 ? 20 : 35) * TILE;
  player.y = FLOOR_Y - 4 * TILE;
  player.prevX = player.x;
  player.prevY = player.y;
  player.vx = 0;
  player.vy = -2 * TILE;
  player.onGround = false;
  player.jumping = true;
  player.crouching = false;
  player.facing = facing;

  let thrown: Thrown;
  if (kind === 'bomb') {
    thrown = engine.props.find(prop => prop.kind === 'bomb') ?? engine.props[0];
  } else if (kind === 'rock') {
    const rock = engine.props.find(prop => prop.kind === 'rock')!;
    for (const prop of engine.props) prop.alive = prop === rock;
    player.held = rock;
    thrown = rock;
  } else if (kind === 'dummy') {
    const dummy = engine.players[1];
    dummy.alive = true;
    dummy.stunT = 5;
    player.held = dummy;
    thrown = dummy;
  } else {
    const caveman = engine.enemies[0];
    caveman.alive = kind !== 'corpse';
    caveman.stunT = kind === 'corpse' ? 0 : 5;
    caveman.charging = false;
    player.held = caveman;
    thrown = caveman;
  }

  if (kind !== 'bomb') {
    thrown.x = player.x + facing * 0.3 * TILE;
    thrown.y = player.y;
    thrown.prevX = thrown.x;
    thrown.prevY = thrown.y;
    thrown.vx = 0;
    thrown.vy = 0;
    thrown.onGround = false;
  }
  const playerVy = player.vy;
  engine.setKey(aim === 'up' ? 'KeyW' : 'KeyS', true);
  const trigger = kind === 'bomb' ? 'KeyK' : 'KeyJ';
  engine.setKey(trigger, true);
  engine.update(FIXED_DT);
  engine.setKey(trigger, false);
  engine.setKey(aim === 'up' ? 'KeyW' : 'KeyS', false);
  if (kind === 'bomb') thrown = engine.props.findLast(prop => prop.kind === 'bomb')!;
  return { engine, player, thrown, playerVy };
}

function compareUpAndDown(kind: ShotKind, facing: 1 | -1) {
  const upShot = releaseShot(kind, facing, 'up');
  const downShot = releaseShot(kind, facing, 'down');
  const label = `${kind} facing ${facing}`;
  // Old gesture tables used unequal X speeds for bodies and mirrored the up
  // speed for down throws. Phase 3 measures a common X base and half-speed down.
  const b = CONFIG.throwing.body;
  const weight = kind === 'caveman' ? 0.75 : 1;
  const inherited = kind === 'dummy' || kind === 'bomb' ? 0 : upShot.playerVy;
  const expectedUpVx = facing * TILE * (kind === 'corpse' ? b.jumpUpVx : 0.23 * weight * 60);
  const expectedDownVx = kind === 'corpse' ? facing * TILE * b.downForwardVx : expectedUpVx;
  const expectedUpVy = inherited - TILE * (kind === 'corpse' ? b.jumpUpVy : kind === 'bomb' ? 0.30 * 60 : 0.24 * weight * 60);
  const expectedDownVy = inherited + TILE * (kind === 'corpse' ? b.downVy : kind === 'bomb' ? 0.15 * 60 : 0.12 * weight * 60);
  check(`${label}: up throw launch`, Math.abs(upShot.thrown.vx - expectedUpVx) < 0.001 &&
    Math.abs(upShot.thrown.vy - expectedUpVy) < 0.001 && upShot.thrown.vy < 0);
  check(`${label}: down throw launch`, Math.abs(downShot.thrown.vx - expectedDownVx) < 0.001 &&
    Math.abs(downShot.thrown.vy - expectedDownVy) < 0.001 && downShot.thrown.vy > 0 &&
    Math.sign(downShot.thrown.vx) === facing);

  const startX = downShot.thrown.x;
  const startY = downShot.thrown.y;
  downShot.engine.update(FIXED_DT);
  check(`${label}: down path moves forward and down`,
    facing * (downShot.thrown.x - startX) > 0 && downShot.thrown.y > startY,
    `dx=${downShot.thrown.x - startX} dy=${downShot.thrown.y - startY}`);
  if (kind === 'bomb') {
    const bomb = downShot.thrown as PropState;
    check(`${label}: bomb rotation follows travel direction`,
      facing * (bomb.rotation ?? 0) > 0,
      `rotation=${bomb.rotation}`);
  }
  return downShot;
}

console.log('Airborne S + J/K down throws');
let dummyDown: ReturnType<typeof compareUpAndDown> | undefined;
for (const kind of ['rock', 'dummy', 'caveman', 'corpse', 'bomb'] as const) {
  for (const facing of [1, -1] as const) {
    const shot = compareUpAndDown(kind, facing);
    if (kind === 'dummy' && facing === 1) dummyDown = shot;
    if (kind === 'corpse') check(`corpse facing ${facing} stays dead`, !shot.thrown.alive);
  }
}

if (dummyDown) {
  const dummy = dummyDown.thrown as PlayerState;
  const stunAtRelease = dummy.stunT;
  let stunStayedPaused = true;
  for (let frame = 0; frame < 240 && !(dummy.onGround && dummy.vx === 0); frame++) {
    dummyDown.engine.update(FIXED_DT);
    if (dummy.stunT !== stunAtRelease) stunStayedPaused = false;
  }
  check('down-thrown dummy stays stunned through flight and settles',
    stunStayedPaused && dummy.onGround && dummy.vx === 0 && dummy.stunT === stunAtRelease,
    `paused=${stunStayedPaused} ground=${dummy.onGround} vx=${dummy.vx} stun=${dummy.stunT}`);
  dummyDown.engine.update(FIXED_DT);
  check('down-thrown dummy starts its recovery timer after becoming idle',
    dummy.stunT < stunAtRelease && dummy.stunT > 0,
    `stun=${dummy.stunT} at idle=${stunAtRelease}`);
}

console.log('Bomb rolls while sliding and keeps its resting angle');
const rollingEngine = new Engine();
clearWorld(rollingEngine);
for (const prop of rollingEngine.props) prop.alive = false;
const rollingPlayer = rollingEngine.players[0];
rollingPlayer.x = 20 * TILE;
rollingPlayer.y = FLOOR_Y;
rollingPlayer.onGround = true;
rollingEngine.setKey('KeyS', true);
rollingEngine.setKey('KeyK', true);
rollingEngine.update(FIXED_DT);
const rollingBomb = rollingEngine.props.findLast(prop => prop.kind === 'bomb')!;
rollingBomb.x = 30 * TILE;
rollingBomb.y = FLOOR_Y;
rollingBomb.onGround = true;
rollingBomb.vx = 4 * TILE;
rollingBomb.vy = 0;
const rollingStartX = rollingBomb.x;
rollingEngine.update(FIXED_DT);
const expectedRollAngle = (rollingBomb.x - rollingStartX) / (CONFIG.bomb.rotationRadiusTiles * TILE);
check('bomb rolls clockwise while sliding right', rollingBomb.x > rollingStartX && (rollingBomb.rotation ?? 0) > 0,
  `dx=${rollingBomb.x - rollingStartX} rotation=${rollingBomb.rotation}`);
check('bomb rotation matches horizontal travel distance', Math.abs((rollingBomb.rotation ?? 0) - expectedRollAngle) < 1e-9,
  `rotation=${rollingBomb.rotation} expected=${expectedRollAngle}`);
const restingAngle = rollingBomb.rotation ?? 0;
rollingBomb.vx = 0;
for (let frame = 0; frame < 3; frame++) rollingEngine.update(FIXED_DT);
check('bomb keeps its last angle at rest', rollingBomb.rotation === restingAngle,
  `angle=${rollingBomb.rotation} resting=${restingAngle}`);

console.log('Ground S + J stays a put-down');
for (const kind of ['rock', 'dummy'] as const) {
  const engine = new Engine();
  clearWorld(engine);
  const player = engine.players[0];
  player.x = 20 * TILE;
  player.y = FLOOR_Y;
  player.onGround = true;
  player.crouching = false;
  const item: PlayerState | PropState = kind === 'rock'
    ? engine.props.find(prop => prop.kind === 'rock')!
    : engine.players[1];
  player.held = item;
  item.x = player.x;
  item.y = player.y;
  if (kind === 'rock') {
    for (const prop of engine.props) prop.alive = prop === item;
  } else {
    (item as PlayerState).alive = true;
    (item as PlayerState).stunT = 0;
  }
  engine.setKey('KeyS', true);
  engine.update(FIXED_DT);
  engine.setKey('KeyJ', true);
  engine.update(FIXED_DT);
  if (kind === 'rock') for (let frame = 2; frame <= 6; frame++) engine.update(FIXED_DT);
  check(`ground S + J ${kind} still puts it down`, player.held === null && item.vy < 0,
    `held=${player.held === item} vy=${item.vy}`);
}

console.log('Bomb sprite rests on the collision floor');
const renderEngine = new Engine();
clearWorld(renderEngine);
for (const prop of renderEngine.props) prop.alive = false;
const renderPlayer = renderEngine.players[0];
renderPlayer.x = 20 * TILE;
renderPlayer.y = FLOOR_Y;
renderPlayer.onGround = true;
renderEngine.setKey('KeyS', true);
renderEngine.update(FIXED_DT);
renderEngine.setKey('KeyK', true);
renderEngine.update(FIXED_DT);
for (let i = 0; i < 12; i++) renderEngine.update(FIXED_DT);
const floorBomb = renderEngine.props.findLast(prop => prop.kind === 'bomb')!;

const images = {
  player: { naturalWidth: 2048 } as HTMLImageElement,
  floor: { naturalWidth: 1536 } as HTMLImageElement,
  border: { naturalWidth: 1024 } as HTMLImageElement,
  caveman: { naturalWidth: 1024 } as HTMLImageElement,
  items: { naturalWidth: 2048 } as HTMLImageElement,
  blood: { naturalWidth: 1024 } as HTMLImageElement,
  bg: { naturalWidth: 512 } as HTMLImageElement,
} satisfies RenderImages;
const calls: Array<{ image: unknown; sx: number; sy: number; dx: number; dy: number; dw: number; dh: number }> = [];
const translations: Array<[number, number]> = [];
const rotations: number[] = [];
const ctx = {
  globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
  setTransform() {}, fillRect() {}, strokeRect() {},
  save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
  translate(x: number, y: number) { translations.push([x, y]); },
  rotate(angle: number) { rotations.push(angle); },
  scale() {}, arc() {}, fill() {}, moveTo() {}, lineTo() {}, stroke() {},
  drawImage(...args: unknown[]) {
    if (args.length !== 9) return;
    const [image, sx, sy, , , dx, dy, dw, dh] = args as [unknown, number, number, number, number, number, number, number, number];
    calls.push({ image, sx, sy, dx, dy, dw, dh });
  },
} as unknown as CanvasRenderingContext2D;

// Exercise the real countdown with sub-frame render interpolation, including
// the previous final 0.6 s hop window. Both flash cells must share one pivot.
const restSize = 1.25 * TILE;
const pivotX = floorBomb.x + (floorBomb.w - restSize) / 2 +
  CONFIG.bomb.itemVisibleCenterPx[0] * restSize / CONFIG.itemsCellPx;
const pivotY = FLOOR_Y - (CONFIG.itemsCellPx - CONFIG.bomb.itemBottomPadPx[0] -
  CONFIG.bomb.itemVisibleCenterPx[1]) * restSize / CONFIG.itemsCellPx;
let stable = true;
const framesSeen = new Set<number>();
for (let frame = 13; frame < 151; frame++) {
  renderEngine.update(FIXED_DT);
  calls.length = translations.length = rotations.length = 0;
  renderScene(ctx, renderEngine, images, 1280, 720, .5);
  const cell = calls.find(c => c.image === images.items && c.sy === CONFIG.bomb.itemCells[0][1] * CONFIG.itemsCellPx);
  if (cell) framesSeen.add(cell.sx / CONFIG.itemsCellPx);
  stable &&= cell?.dh === restSize && translations.some(([x, y]) =>
    Math.abs(x - pivotX) < 1e-8 && Math.abs(y - pivotY) < 1e-8);
}
check('resting bomb keeps a fixed render pivot through both flash cells',
  stable && framesSeen.has(0) && framesSeen.has(1));

for (const [phase, cellIndex, fuseT] of [
  ['normal', 0, CONFIG.bomb.fuseSeconds],
  ['slow flash', 1, 2.25],
  ['fast flash', 1, 0.38],
] as const) {
  floorBomb.fuseT = fuseT;
  calls.length = 0;
  renderScene(ctx, renderEngine, images, 1280, 720, 1);
  const cellCall = calls.find(call => call.image === images.items &&
    call.sx === CONFIG.bomb.itemCells[cellIndex][0] * CONFIG.itemsCellPx &&
    call.sy === CONFIG.bomb.itemCells[cellIndex][1] * CONFIG.itemsCellPx);
  const cellScale = (cellCall?.dh ?? 0) / CONFIG.itemsCellPx;
  const visualCenterY = floorBomb.y -
    (CONFIG.itemsCellPx - CONFIG.bomb.itemBottomPadPx[cellIndex] - CONFIG.bomb.itemVisibleCenterPx[1]) * cellScale;
  const visibleBottom = cellCall && visualCenterY + cellCall.dy +
    (CONFIG.itemsCellPx - CONFIG.bomb.itemBottomPadPx[cellIndex]) * cellScale;
  check(`bomb ${phase} cell ${cellIndex} aligns its opaque bottom to the floor`,
    !!cellCall && Math.abs(visibleBottom! - floorBomb.y) < 0.01,
    `visibleBottom=${visibleBottom} collisionBottom=${floorBomb.y}`);
}

floorBomb.rotation = Math.PI / 4;
calls.length = 0;
translations.length = 0;
rotations.length = 0;
renderScene(ctx, renderEngine, images, 1280, 720, 1);
const spriteSize = CONFIG.bomb.spriteSizeTiles * TILE;
const bombCenter = [
  floorBomb.x + (floorBomb.w - spriteSize) / 2 + CONFIG.bomb.itemVisibleCenterPx[0] * spriteSize / CONFIG.itemsCellPx,
  floorBomb.y - (CONFIG.itemsCellPx - CONFIG.bomb.itemBottomPadPx[0] - CONFIG.bomb.itemVisibleCenterPx[1]) * spriteSize / CONFIG.itemsCellPx,
];
check('bomb rotates around its measured visual center',
  rotations.includes(Math.PI / 4) && translations.some(([x, y]) =>
    Math.abs(x - bombCenter[0]) < 0.01 && Math.abs(y - bombCenter[1]) < 0.01),
  `rotations=${rotations} center=${bombCenter}`);

console.log(failures === 0 ? '\nALL DOWN THROW TESTS PASSED' : `\n${failures} DOWN THROW TEST FAILURES`);
process.exit(failures === 0 ? 0 : 1);
