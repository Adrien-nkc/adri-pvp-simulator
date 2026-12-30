import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { renderScene, type RenderImages } from '../src/game/render';
import { TILE } from '../src/game/types';
import { floor, near, room } from './worldHarness';

const blank = { naturalWidth: 0 } as HTMLImageElement;
const images: RenderImages = {
  player: { naturalWidth: 2048 } as HTMLImageElement,
  items: { naturalWidth: 2048 } as HTMLImageElement,
  floor: blank, border: blank, caveman: blank, bg: blank, blood: blank,
};

for (const kind of ['lockedChest', 'rock', 'idol'] as const) {
  for (const side of [-1, 1] as const) {
    const { game, player: p, items: [item], tick } = room([{ kind, x: 20 }]);
    Object.assign(p, { held: item, facing: side, x: 20 * TILE });
    const metric = CONFIG.itemMetrics[kind];
    const move = side === 1 ? 'KeyD' : 'KeyA';
    function check() {
      tick();
      assert.equal(p.held, item);
      assert.equal(p.facing, side);
      const before = { ...item };
      for (const alpha of [0, .375, 1]) {
        const draws: number[][] = [];
        const ctx = {
          setTransform() {}, fillRect() {}, strokeRect() {}, beginPath() {}, rect() {}, clip() {},
          save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
          drawImage(image: unknown, ...args: number[]) {
            if (image === images.items && args[0] === metric.cell[0] * CONFIG.itemsCellPx &&
              args[1] === metric.cell[1] * CONFIG.itemsCellPx) draws.push(args);
          },
        } as unknown as CanvasRenderingContext2D;
        renderScene(ctx, game, images, 1280, 720, 1, 0, alpha);
        assert.equal(draws.length, 1, kind);
        const [, , , , x, y, w, h] = draws[0];
        const cx = p.prevX + (p.x - p.prevX) * alpha + p.w / 2;
        const cy = p.prevY + (p.y - p.prevY) * alpha - CONFIG.actorCenterAboveFeetTiles * TILE;
        near((x + w / 2 - cx) / TILE, side * metric.holdX);
        near((cy - y - h / 2) / TILE, p.crouching ? metric.holdYCrouch : metric.holdY);
      }
      assert.deepEqual(item, before);
    }

    check();
    game.setKey(move, true);
    game.setKey('ShiftLeft', true);
    check();
    game.setKey('ShiftLeft', false);
    check();
    game.setKey('Space', true);
    check();
    check();
    assert.ok(p.vy < 0);
    game.setKey('Space', false);
    for (let i = 0; i < 30 && p.vy <= 0; i++) check();
    assert.ok(p.vy > 0);
    for (let i = 0; i < 40 && !p.onGround; i++) check();
    assert.ok(p.onGround);
    game.setKey('KeyS', true);
    for (let i = 0; i < 36; i++) check();
    assert.ok(p.crouching);
    game.setKey('KeyS', false);
    game.setKey(move, false);
    check();
    game.ropes.push({ id: 9001, x: p.x + p.w / 2, top: floor - 6 * TILE, bottom: floor,
      ageFrames: 100, complete: true, segments: 6 });
    game.setKey('KeyW', true);
    for (let i = 0; i < 5; i++) check();
    assert.equal(p.onRope, 9001);
    assert.ok(p.vy < 0);
  }
}
console.log('PASS mirrored item attachments at interpolated positions, including crawling and climbing');
