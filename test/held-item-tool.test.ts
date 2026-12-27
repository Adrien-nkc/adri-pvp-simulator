import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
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

function press(engine: Engine, key: string) {
  engine.setKey(key, true);
  engine.update(FIXED_DT);
  engine.setKey(key, false);
}

const engine = new Engine();
for (let ty = 1; ty < CONFIG.groundTopRow; ty++) {
  for (let tx = 1; tx < engine.level.w - 1; tx++) engine.level.solid[tx + ty * engine.level.w] = 0;
}
const player = engine.players[0];
const rock = engine.props.find(prop => prop.kind === 'rock')!;
const crate = engine.props.find(prop => prop.kind === 'crate')!;
for (const prop of engine.props) prop.alive = prop === rock || prop === crate;
player.x = 20 * TILE;
player.y = FLOOR_Y;
player.onGround = true;
player.facing = 1;
player.vx = 0;
player.vy = 0;
player.held = rock;
engine.update(FIXED_DT);

console.log('Held item tool controls and saved values');
check('tool starts off', !engine.isHeldItemToolEnabled);
const toolMessages: string[] = [];
const originalLog = console.log;
console.log = (...values: unknown[]) => { toolMessages.push(values.map(String).join(' ')); };
press(engine, 'KeyH');
check('H toggles the tool on', engine.isHeldItemToolEnabled);
const defaultRockSize = CONFIG.carry.heldItemToolDefaults.rock.sizePx;
const rockBaseX = rock.x;
press(engine, 'ArrowRight');
console.log = originalLog;
check('right arrow moves the held item by one sprite pixel', Math.abs(rock.x - rockBaseX - 1) < 0.001,
  `dx=${rock.x - rockBaseX}`);
check('tool prints current values to the console', toolMessages.some(message => message.includes('rock/idle x=-11px')),
  `logs=${toolMessages}`);
press(engine, 'BracketRight');
check('right bracket increases held size by one pixel',
  engine.getHeldItemToolVisualSize(player, rock, defaultRockSize) === defaultRockSize + 1,
  `size=${engine.getHeldItemToolVisualSize(player, rock, defaultRockSize)}`);

const overlayText: string[] = [];
const overlay = {
  fillStyle: '',
  font: '',
  save() {},
  restore() {},
  fillRect() {},
  fillText(text: string) { overlayText.push(text); },
} as unknown as CanvasRenderingContext2D;
engine.drawHeldItemToolOverlay(overlay);
check('overlay shows the current item, pose, offset and size',
  overlayText.some(text => text.includes('rock / idle')) &&
  overlayText.some(text => text.includes('x -11px  y -7px  size')),
  `text=${overlayText}`);

engine.setKey('KeyS', true);
press(engine, 'ArrowUp');
engine.setKey('KeyS', false);
overlayText.length = 0;
engine.drawHeldItemToolOverlay(overlay);
check('crouch values are stored separately from idle values',
  overlayText.some(text => text.includes('rock / crouch')) &&
  overlayText.some(text => text.includes('x -12px  y -8px')),
  `text=${overlayText}`);

player.held = crate;
player.crouching = false;
player.onGround = true;
engine.setKey('KeyD', true);
press(engine, 'ArrowLeft');
overlayText.length = 0;
engine.drawHeldItemToolOverlay(overlay);
check('walk values are stored separately by type and pose',
  overlayText.some(text => text.includes('crate / walk')) &&
  overlayText.some(text => text.includes('x -1px')),
  `text=${overlayText}`);
engine.setKey('KeyD', false);
engine.update(FIXED_DT);
press(engine, 'BracketRight');
const crateSize = engine.getHeldItemToolVisualSize(player, crate, crate.h);
check('crate values are independent from rock values', crateSize === crate.h + 1 &&
  engine.getHeldItemToolVisualSize(player, rock, defaultRockSize) === defaultRockSize + 1,
  `crate=${crateSize} rock=${engine.getHeldItemToolVisualSize(player, rock, defaultRockSize)}`);

player.held = rock;
player.onGround = false;
player.jumping = true;
player.y = FLOOR_Y - 2 * TILE;
press(engine, 'ArrowRight');
press(engine, 'ArrowDown');
const jumpSize = engine.getHeldItemToolVisualSize(player, rock, defaultRockSize);
overlayText.length = 0;
engine.drawHeldItemToolOverlay(overlay);
check('jump values are stored separately from idle values', jumpSize === defaultRockSize &&
  overlayText.some(text => text.includes('rock / jump')) &&
  overlayText.some(text => text.includes('x -11px  y -6px')),
  `jump=${jumpSize} text=${overlayText}`);

const releaseX = rock.x;
const releaseY = rock.y;
press(engine, 'KeyJ');
check('throw starts at the tuned held position', player.held === null && rock.x === releaseX && rock.y === releaseY,
  `release=${releaseX},${releaseY} actual=${rock.x},${rock.y}`);

player.onGround = true;
player.jumping = false;
player.y = FLOOR_Y;
player.crouching = false;
player.held = rock;
engine.setKey('KeyS', true);
engine.update(FIXED_DT);
const putDownX = rock.x;
const putDownY = rock.y;
engine.setKey('KeyJ', true);
engine.update(FIXED_DT);
engine.setKey('KeyJ', false);
engine.setKey('KeyS', false);
check('put-down starts at the tuned held position', player.held === null && rock.x === putDownX && rock.y === putDownY,
  `release=${putDownX},${putDownY} actual=${rock.x},${rock.y}`);

player.held = rock;
player.onGround = true;
player.crouching = false;
player.facing = 1;
engine.update(FIXED_DT);
const frontBaseRight = player.x + player.w / 2 +
  CONFIG.carry.rockHeldForwardOfSpriteHeight * CONFIG.player.spriteBoxTiles * TILE - rock.w / 2;
const rightOffset = rock.x - frontBaseRight;
player.facing = -1;
engine.update(FIXED_DT);
const frontBaseLeft = player.x + player.w / 2 -
  CONFIG.carry.rockHeldForwardOfSpriteHeight * CONFIG.player.spriteBoxTiles * TILE - rock.w / 2;
const leftOffset = rock.x - frontBaseLeft;
check('held offset mirrors automatically with facing', rightOffset === -11 && leftOffset === 11,
  `right=${rightOffset} left=${leftOffset}`);

press(engine, 'KeyH');
check('H toggles the tool off', !engine.isHeldItemToolEnabled);
console.log(failures === 0 ? '\nALL HELD ITEM TOOL TESTS PASSED' : `\n${failures} HELD ITEM TOOL TEST FAILURES`);
process.exit(failures === 0 ? 0 : 1);
