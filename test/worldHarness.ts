import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import { TILE, type PropKind, type PropState } from '../src/game/types';

export const unit = TILE / FIXED_DT;
export const floor = CONFIG.groundTopRow * TILE;

export function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
}

export function velocity(item: PropState, vx: number, vy: number) {
  near(item.vx / unit, vx);
  near(-item.vy / unit, vy);
}

// Tile centres relative to a clear floor, +Y up. Omit height for a grounded item.
// Velocities are initial values before the next integration.
export interface Setup {
  kind: PropKind;
  x: number;
  height?: number;
  vx?: number;
  vy?: number;
  owner?: number;
}

export function room(setup: Setup[], reverse = false, seed = 42) {
  const game = new Engine(seed);
  game.props.length = game.enemies.length = 0;
  game.level.solid.fill(0, game.level.w, CONFIG.groundTopRow * game.level.w);
  const [player, dummy] = game.players;
  Object.assign(player, { x: 4 * TILE, y: floor, onGround: true });
  Object.assign(dummy, { x: 55 * TILE, y: floor, onGround: true });
  const items: PropState[] = [];
  const order = setup.map((_, index) => index);
  for (const i of reverse ? order.reverse() : order) {
    const { kind, x, height, vx = 0, vy = 0, owner = null } = setup[i];
    const item = game.spawnProp(kind, 0, 0);
    item.prevX = item.x = x * TILE - item.w / 2;
    item.prevY = item.y = height == null ? floor : floor - height * TILE + item.h / 2;
    item.onGround = height == null;
    item.vx = vx * unit;
    item.vy = -vy * unit;
    item.ownerId = owner;
    items[i] = item;
  }
  function tick(count = 1) {
    for (let i = 0; i < count; i++) game.update(FIXED_DT);
  }
  return { game, items, player, dummy, tick };
}
