import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';
const FLOOR_Y = CONFIG.groundTopRow * TILE;
const eng = new Engine(1);
for (const prop of eng.props) prop.alive = false;
eng.players[1].x = 58 * TILE; eng.players[1].y = FLOOR_Y; eng.players[1].onGround = true;
const p = eng.players[0];
p.x = 40 * TILE; p.y = FLOOR_Y; p.vx = 0; p.vy = 0; p.onGround = true; p.facing = 1; p.crouching = false;
p.held = null; p.whipT = 0; p.whipCd = 0; p.whipHits.clear();
const die = eng.spawnProp('die', 45 * TILE, FLOOR_Y);
die.dieRolling = true; die.dieFace = 3; die.dieSpin = 10;
die.vx = 0; die.vy = -150; die.onGround = false;
die.x = p.x + p.w / 2 + 0.75 * TILE - die.w / 2;
die.y = FLOOR_Y;
console.log('die', die.x, die.y, die.w, die.h, 'p.w', p.w, 'p.h', p.h);
eng.setKey('KeyJ', true); eng.update(FIXED_DT); eng.setKey('KeyJ', false);
for (let i = 0; i < 40; i++) {
  eng.update(FIXED_DT);
  if (i < 25 || i % 5 === 0)
    console.log(i, 'whipT', p.whipT.toFixed(3), 'dieF', die.dieFace, 'roll', die.dieRolling, 'vx', die.vx.toFixed(0), 'vy', die.vy.toFixed(0), 'y', die.y.toFixed(1), 'ground', die.onGround);
}
