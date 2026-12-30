import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { FIXED_DT } from '../src/game/engine';
import { TILE, type PropKind } from '../src/game/types';
import { floor, near, room } from './worldHarness';

const kinds = (Object.keys(CONFIG.itemMetrics).filter(k => k !== 'caveman') as PropKind[]).concat('bomb');
let cases = 0;
for (const kind of kinds) for (const slot of [0, 1]) for (const side of [-1, 1]) {
  for (const crawl of [false, true]) {
    const { game, tick } = room([]);
    const p = game.players[slot];
    Object.assign(p, { human: true, x: 25 * TILE, facing: side });
    const key = (code: string, down: boolean) => game.setKey(code, down, p.id);
    key(side < 0 ? 'KeyA' : 'KeyD', true);
    key('KeyS', crawl);
    tick(4);
    const vx = side * TILE * (crawl ? CONFIG.player.crawlSpeed : CONFIG.player.runSpeed);
    near(p.vx, vx);
    const item = game.spawnProp(kind, 0, floor);
    item.x = p.x + (p.w - item.w) / 2;
    if (kind === 'bomb') item.fuseT = CONFIG.bomb.fuseSeconds;
    const start = p.x;
    const label = [kind, slot, side, crawl].join('/');
    for (let frame = 1; frame <= CONFIG.carry.pickupFrame + 6; frame++) {
      key('KeyS', crawl || frame === 1);
      key('KeyJ', frame === 1 || (crawl && frame < CONFIG.carry.pickupFrame && frame % 2 === 1));
      tick();
      near(p.vx, vx);
      near(p.x - p.prevX, vx * FIXED_DT);
      near(p.x, start + frame * vx * FIXED_DT);
      assert.equal(p.held, frame < CONFIG.carry.pickupFrame ? null : item, label);
      assert.equal(item.ownerId, p.held ? p.id : null, label);
    }
    cases++;
  }
}
console.log('PASS uninterrupted pickup movement', cases, 'cases');
