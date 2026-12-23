// Player jump tests: official per-frame model — press sets vy with no move,
// each later frame vy -= 0.01 tiles/frame then moves; releasing Space while
// rising damps vy by 0.8 per frame. Hold 8 frames (incl. press): height must
// be 0.982 tiles; peak after release: 1.237 tiles (tol 0.001).
// Run: npx rolldown test/jump.test.ts --platform node -o test/.build/jump.test.mjs && node test/.build/jump.test.mjs

import { Engine } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE } from '../src/game/types';

const DT = 1 / 60;
const FLOOR_Y = CONFIG.groundTopRow * TILE;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

const eng = new Engine();
eng.enemies.length = 0;
for (const prop of eng.props) prop.alive = false;
eng.players[1].x = 58 * TILE; eng.players[1].y = FLOOR_Y; eng.players[1].onGround = true;
const p = eng.players[0];
p.x = 50 * TILE; p.y = FLOOR_Y; p.vx = 0; p.vy = 0;
p.onGround = true; p.facing = 1; p.crouching = false; p.h = CONFIG.player.heightTiles * TILE;

const heightTiles = () => (FLOOR_Y - p.y) / TILE;

eng.setKey('Space', true);
let h8 = 0;
for (let i = 0; i < 8; i++) {
  eng.update(DT);
  if (i === 7) h8 = heightTiles();
}
eng.setKey('Space', false);

let peak = h8;
for (let i = 0; i < 120 && !p.onGround; i++) {
  eng.update(DT);
  peak = Math.max(peak, heightTiles());
}

check('height after 8 held frames (incl. press) is 0.982 tiles',
  Math.abs(h8 - 0.982) <= 0.001, `h8=${h8.toFixed(4)}`);
check('peak height after release is 1.237 tiles',
  Math.abs(peak - 1.237) <= 0.001, `peak=${peak.toFixed(4)}`);
check('player landed back on the floor', p.onGround && Math.abs(p.y - FLOOR_Y) < 1,
  `y=${p.y.toFixed(2)} onGround=${p.onGround}`);

// Press-frame check: the first update must not move the player vertically.
{
  const eng2 = new Engine();
  eng2.enemies.length = 0;
  for (const prop of eng2.props) prop.alive = false;
  eng2.players[1].x = 58 * TILE;
  const q = eng2.players[0];
  q.x = 50 * TILE; q.y = FLOOR_Y; q.onGround = true;
  eng2.setKey('Space', true);
  eng2.update(DT);
  check('press frame: vy set, y unchanged', q.vy < 0 && q.y === FLOOR_Y,
    `vy=${q.vy.toFixed(2)} y=${q.y}`);
  eng2.update(DT);
  check('first later frame moves up', q.y < FLOOR_Y, `y=${q.y.toFixed(2)}`);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
