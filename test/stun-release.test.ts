import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import { TILE } from '../src/game/types';

const floor = CONFIG.groundTopRow * TILE;
const unit = TILE / FIXED_DT;
function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-9, actual + ' != ' + expected);
}

function arena(dummy: boolean, crate = false) {
  const game = new Engine(42);
  const carrier = game.players[Number(dummy)];
  const attacker = game.players[Number(!dummy)];
  const item = game.props.find(o => o.kind === (crate ? 'crate' : 'rock'))!;
  const shot = game.props.find(o => o.kind === 'rock' && o !== item)!;
  for (const prop of game.props) prop.alive = prop === item;
  game.level.solid.fill(0, game.level.w, CONFIG.groundTopRow * game.level.w);
  Object.assign(game.enemies[0], { x: 50*TILE, stunT: 5 });
  Object.assign(attacker, { x: 15*TILE, y: floor, human: true, facing: 1, onGround: true });
  Object.assign(carrier, { x: 20*TILE, y: floor, hp: 99, facing: -1, held: item, onGround: true });
  item.ownerId = carrier.id;
  const tick = () => game.update(FIXED_DT);
  const key = (code: string) => game.setKey(code, true, attacker.id);
  tick();
  assert.equal(carrier.held, item);
  game.drainSounds();
  return { game, carrier, attacker, item, shot, tick, key };
}

for (const dummy of [false, true]) {
  for (const source of ['whip', 'fall', 'rock', 'blast', 'rope', 'body']) {
    const crate = ['fall', 'blast', 'whip'].includes(source);
    const { game, carrier, attacker, item, shot, tick, key } = arena(dummy, crate);
    const { x, y } = item;
    if (source === 'fall') {
      Object.assign(carrier, { y: floor - .1*TILE, vy: .3*unit, onGround: false, fallDistance: 9*TILE });
    } else if (source === 'whip') {
      attacker.x = carrier.x - TILE;
      key('KeyJ');
    } else if (source === 'rope') {
      attacker.x = carrier.x;
      key('KeyL');
    } else if (source === 'blast') {
      key('KeyK');
      tick();
      game.drainSounds(); // Native bomb launch has its own drop sound.
      const bomb = game.props.find(o => o.kind === 'bomb')!;
      Object.assign(bomb, { x: carrier.x - TILE, y: floor, fuseT: FIXED_DT });
    } else if (source === 'body') {
      Object.assign(attacker, { x: carrier.x - .5*TILE, stunT: 2, vx: .22*unit });
    } else {
      Object.assign(shot, { alive: true, x: carrier.x - .35*TILE, y: floor,
        vx: .24*unit, onGround: true });
    }
    for (let i = 0; i < (source === 'whip' ? 15 : 1) && !carrier.stunT; i++) tick();
    const label = carrier.kind + ' ' + source;
    assert.ok(carrier.stunT > 0, label);
    assert.equal(carrier.held, null, label);
    assert.equal(item.ownerId, carrier.id);
    assert.ok(item.alive && item.crateHp !== 0);
    near(item.x, x);
    near(item.y, y);
    const speed = crate ? .075 : .1;
    near(item.vx / unit, -speed);
    near(item.vy / unit, -speed);
    game.applyStun(carrier, carrier.stunT);
    assert.equal(game.drainSounds().filter(s => s === 'dropItem').length, 1);
    tick();
    near((item.x - x)/TILE, -speed);
    near((item.y - y)/TILE, .01 - speed);
    console.log('PASS', label);
  }
}

for (const putDown of [false, true]) {
  const { carrier, attacker, item, tick, key } = arena(true);
  attacker.held = carrier;
  if (putDown) key('KeyS');
  tick();
  const { x, y } = item;
  key('KeyJ');
  tick();
  assert.ok(carrier.stunT > 0);
  assert.equal(carrier.held, null);
  near(item.x, x);
  near(item.y, y);
  near(item.vx/unit, carrier.facing*.1);
  near(item.vy/unit, -.1);
  console.log('PASS carrying dummy', putDown ? 'put down' : 'thrown');
}

{
  const { game, carrier, item, tick } = arena(true);
  carrier.kind = 'npc';
  tick();
  game.applyStun(carrier, .5);
  assert.equal(carrier.held, null);
  near(item.vx/unit, -.1);
  near(item.vy/unit, -.1);
  console.log('PASS NPC shared stun');
}

{
  const { game, carrier, item, tick } = arena(false);
  game.damagePlayer(carrier, 1);
  game.applyStun(carrier, 0);
  tick();
  assert.equal(carrier.held, item);
  carrier.held = null;
  Object.assign(item, { x: carrier.x, y: floor, onGround: true });
  game.setKey('KeyS', true);
  game.setKey('KeyJ', true);
  tick();
  game.applyStun(carrier, 1);
  const loot = { kind: 'ropePile' as const, id: 900, x: carrier.x, y: floor,
    prevX: carrier.x, prevY: floor, vx: 0, vy: 0, w: .4*TILE, h: .56*TILE,
    onGround: true, alive: true, collectDelayFrames: 0 };
  game.cratePickups.push(loot);
  game.setKey('KeyJ', false);
  tick();
  game.setKey('KeyJ', true);
  for (let n = 0; n < 8; n++) tick();
  assert.equal(carrier.held, null);
  assert.ok(loot.alive);
  for (let n = 0; n < 55; n++) tick();
  assert.equal(loot.alive, false);
  assert.equal(carrier.held, null);
  console.log('PASS damage alone, cancelled pickup and blocked pickup');
}
