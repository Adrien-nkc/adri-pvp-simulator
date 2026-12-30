import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { FIXED_DT } from '../src/game/engine';
import { TILE } from '../src/game/types';
import { floor, near, room, unit } from './worldHarness';

// The viewport follows slot zero. Exercise both player IDs as the local
// player, then verify that a remote pickup can't move the local camera.
for (const slot of [0, 1]) for (const side of [-1, 1]) {
  for (const kind of ['idol', 'rock', 'chest'] as const) for (const count of [1, 7]) {
    for (const rapid of [false, true]) {
      const { game, tick } = room([]);
      const p = game.players[slot];
      const other = game.players[1 - slot];
      Object.assign(p, { x: 30 * TILE, human: true, facing: side });
      other.x = 55 * TILE;
      if (slot === 1) game.players.reverse();
      for (let i = 0; i < count; i++) {
        const item = game.spawnProp(kind, 0, floor);
        item.x = p.x + (p.w - item.w) / 2 + side * (.8 + i * .8) * TILE;
      }
      const key = (code: string, down: boolean) => game.setKey(code, down, p.id);
      key(side === 1 ? 'KeyD' : 'KeyA', true);
      tick(5);
      const cy = game.camY;
      const start = p.x;
      const label = [p.id, side, kind, count, rapid].join('/');
      let picks = 0, drops = 0;
      for (let frame = 0; frame < 120; frame++) {
        // Start with simultaneous S + J at running speed. Also hammer J
        // while holding S and alternate short S taps with full-speed runs.
        const phase = frame % 10;
        key('KeyS', rapid || phase < 3);
        key('KeyJ', rapid ? frame % 2 === 0 : frame === 0 || (frame >= 10 && phase === 1));
        const held = p.held;
        tick();
        if (!held && p.held) picks++;
        if (held && !p.held) drops++;
        if (frame < CONFIG.carry.pickupFrame) {
          // Replace the old six-frame stop with exact uninterrupted travel.
          const crawling = frame > 0 && (rapid || phase < 3);
          const speed = crawling ? CONFIG.player.crawlSpeed : CONFIG.player.runSpeed;
          near(p.vx, side * speed * TILE);
          const crawlTicks = rapid ? frame : Math.min(frame, 2);
          near(p.x, start + side * TILE * FIXED_DT * (crawlTicks * CONFIG.player.crawlSpeed +
            (frame + 1 - crawlTicks) * CONFIG.player.runSpeed));
          assert.equal(!!p.held, frame === CONFIG.carry.pickupFrame - 1);
        }
        const dx = (game.camX - game.prevCamX) * side;
        assert.ok(dx > 0 && dx <= .145 * TILE + 1e-9, label + ' frame ' + frame + ' dx=' + dx);
        const centered = p.x + p.w / 2 - game.viewW / 2;
        near(game.camX, centered);
        near(game.camY, cy);
      }
      assert.ok(picks >= 1 && drops >= 1, label);
      if (rapid || count > 1) assert.ok(picks >= 2, label);
      key('KeyS', false);
      key('KeyJ', false);
      tick(15);
      near(p.vx / unit, side * .145);
      near(game.camX, p.x + p.w / 2 - game.viewW / 2);
    }
  }
}

{
  const { game, player, dummy, tick } = room([]);
  player.x = 20 * TILE;
  Object.assign(dummy, { human: true, x: 30 * TILE });
  const item = game.spawnProp('idol', dummy.x + .8 * TILE, floor);
  game.setKey('KeyD', true, dummy.id);
  tick(5);
  const { camX, camY } = game;
  game.setKey('KeyS', true, dummy.id);
  game.setKey('KeyJ', true, dummy.id);
  tick(CONFIG.carry.pickupFrame);
  assert.equal(dummy.held, item);
  near(game.camX, camX);
  near(game.camY, camY);
}

{
  // Test above the bottom clamp, where an accidental look-down is visible.
  const { game, player, tick } = room([]);
  const row = 24;
  game.level.solid.fill(1, row * game.level.w, (row + 1) * game.level.w);
  Object.assign(player, { x: 26 * TILE, y: row * TILE });
  game.spawnProp('rock', player.x, player.y);
  tick();
  const { camX, camY } = game;
  game.setKey('KeyS', true);
  game.setKey('KeyJ', true);
  tick(Math.ceil(CONFIG.lookDelay / FIXED_DT) - 1);
  near(game.camX, camX);
  near(game.camY, camY);
  tick(2);
  assert.ok(game.camY > camY);
}
console.log('PASS rapid pickups, both local player IDs, remote isolation and delayed look-down');
