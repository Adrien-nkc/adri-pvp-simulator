import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { PLAYER_H, TILE } from '../src/game/types';

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

for (const facing of [1, -1] as const) {
  const eng = new Engine();
  const player = eng.players[0];
  const rock = eng.props.find(prop => prop.kind === 'rock')!;
  for (const prop of eng.props) prop.alive = prop === rock;
  player.x = 40 * TILE;
  player.y = CONFIG.groundTopRow * TILE;
  player.prevX = player.x;
  player.prevY = player.y;
  player.vx = 0; player.vy = 0; player.onGround = true;
  player.crouching = false; player.h = PLAYER_H; player.facing = facing;
  player.held = rock;

  const checkAnchor = (state: string) => {
    const expectedX = player.x + player.w / 2 + facing * CONFIG.carry.rockHeldForwardOfSpriteHeight * CONFIG.player.spriteBoxTiles * TILE - rock.w / 2 + facing * CONFIG.carry.heldItemToolDefaults.rock.xPx;
    const expectedY = player.y - CONFIG.carry.rockHeldLiftTiles * TILE + CONFIG.carry.heldItemToolDefaults.rock.yPx;
    check(`${state}, facing ${facing}: rock stays at hand anchor`,
      Math.abs(rock.x - expectedX) < 0.001 && Math.abs(rock.y - expectedY) < 0.001,
      `rock=(${rock.x.toFixed(1)},${rock.y.toFixed(1)}) expected=(${expectedX.toFixed(1)},${expectedY.toFixed(1)})`);
  };

  eng.update(FIXED_DT);
  checkAnchor('standing');

  eng.setKey(facing > 0 ? 'KeyD' : 'KeyA', true);
  for (let i = 0; i < 5; i++) {
    eng.update(FIXED_DT);
    checkAnchor(`walking step ${i + 1}`);
  }
  eng.setKey(facing > 0 ? 'KeyD' : 'KeyA', false);

  eng.setKey('Space', true);
  eng.update(FIXED_DT);
  eng.setKey('Space', false);
  checkAnchor('jumping');
  for (let i = 0; i < 4; i++) {
    eng.update(FIXED_DT);
    checkAnchor(`jump flight ${i + 1}`);
  }

  for (let i = 0; i < 120 && !player.onGround; i++) eng.update(FIXED_DT);
  eng.setKey('KeyS', true);
  eng.update(FIXED_DT);
  checkAnchor('crouching');
}

console.log(failures === 0 ? '\nALL HELD ROCK POSITION TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
