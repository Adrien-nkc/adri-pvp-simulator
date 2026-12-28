import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import { TILE } from '../src/game/types';

const unit = TILE / FIXED_DT;
const floor = CONFIG.groundTopRow * TILE;
function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-9, a + ' != ' + b);
}
function room() {
  const game = new Engine(42);
  const [p, other] = game.players;
  const enemy = game.enemies[0];
  const crate = game.props.find(o => o.kind === 'crate')!;
  const rock = game.props.find(o => o.kind === 'rock')!;
  game.level.solid.fill(0, game.level.w, CONFIG.groundTopRow * game.level.w);
  for (const prop of game.props) prop.alive = prop === crate;
  Object.assign(p, { x: 20 * TILE, y: floor, onGround: true });
  other.x = 50 * TILE;
  Object.assign(enemy, { x: 55 * TILE, stunT: 10 });
  Object.assign(crate, { x: p.x, y: floor, onGround: true });
  function tick(n = 1) { for (let i = 0; i < n; i++) game.update(FIXED_DT); }
  function opened() {
    assert.equal(crate.crateHp, 0);
    tick(25);
    assert.equal(crate.alive, false);
    assert.equal(game.cratePickups.length, 1);
    assert.equal(game.cratePickups[0].kind, crate.crateContents);
  }
  return { game, p, crate, rock, enemy, tick, opened };
}

for (const [vx, cx, hit, vy = 0, cy = 0] of [
  [.075,0,false], [.099,0,false], [.1,0,false], [.101,0,true],
  [.145,.075,false], [.145,.045,false], [.145,.035,true],
  [.075,-.075,false], [0,-.145,false], [-.145,0,true],
  [.08,0,false,.07], [0,0,true,.115,-.01],
] as const) {
  const { p, crate, tick } = room();
  Object.assign(p, { stunT: 2, onGround: false, y: floor - 3*TILE, vx: vx*unit, vy: -(vy+.01)*unit });
  Object.assign(crate, { x: p.x - .2*TILE, y: p.y, onGround: false, vx: cx*unit, vy: -(cy+.01)*unit });
  tick();
  assert.equal(crate.crateHp, hit ? 0 : 1, [vx,cx,vy,cy].join(','));
  if (hit) {
    near(crate.vx/unit, vx*.8);
    near(-crate.vy/unit, .1);
  }
}
console.log('PASS strict axis pairs, behind, signed impulse and diagonal');

for (const kind of ['rock','crate'] as const) {
  for (const mode of ['safe','idle','walk','run','stop','opposite']) {
    for (const facing of [-1,1] as const) {
      const { game, p, crate, rock, tick, opened } = room();
      const item = kind === 'rock' ? rock : crate;
      crate.alive = item === crate;
      Object.assign(item, { alive: true, ownerId: p.id });
      const sign = mode === 'opposite' ? -facing : facing;
      const speed = mode === 'idle' ? 0 : mode === 'walk' ? .0725 : .145;
      Object.assign(p, { held: item, facing, onGround: false, y: floor - .2*TILE,
        vy: .35*unit, fallDistance: (mode === 'safe' ? 6 : 9)*TILE });
      if (mode === 'opposite') Object.assign(p, { flingT: FIXED_DT, flingVx: sign*speed*unit });
      else if (speed) game.setKey(sign > 0 ? 'KeyD' : 'KeyA', true);
      if (mode === 'walk') game.setKey('ShiftLeft', true);
      const hp = p.hp;
      tick();
      if (mode === 'safe') {
        assert.equal(p.held, item);
        assert.equal(p.hp, hp);
        continue;
      }
      assert.equal(p.held, null);
      assert.equal(item.ownerId, p.id);
      assert.equal(p.hp, hp-1);
      near(p.stunT/FIXED_DT, 100);
      near(p.vx/unit, sign*speed);
      near(-p.vy/unit, .1);
      const impulse = kind === 'rock' ? .1 : .075;
      near((item.x+item.w/2-p.x-p.w/2)/TILE, facing*(kind === 'rock' ? .25 : .4));
      near((p.y-item.y+item.h/2)/TILE-CONFIG.itemMetrics[kind].centerOffsetY-.55, kind === 'rock' ? -.25 : -.05);
      near(item.vx/unit, facing*impulse);
      near(-item.vy/unit, impulse);
      if (mode === 'stop') p.vx = 0;
      tick();
      if (kind === 'crate' && mode === 'opposite') {
        // Opposing velocities already qualify on the first overlapping movement.
        opened();
        continue;
      }
      near(-item.vy/unit, impulse-.01);
      if (kind === 'crate') {
        assert.equal(crate.crateHp, 1);
        tick(40);
        if (mode === 'run') opened();
        else {
          assert.equal(crate.crateHp, 1, mode);
          assert.ok(crate.onGround && !crate.vx);
        }
      }
    }
    console.log('PASS',kind,mode);
  }
}

{
  const { game, p, crate, tick, opened } = room();
  Object.assign(p, { held: crate, y: floor - 9*TILE, onGround: false });
  crate.ownerId = p.id;
  game.setKey('KeyD', true);
  for (let i = 0; i < 60 && p.held; i++) tick();
  assert.equal(p.held, null);
  assert.equal(crate.crateHp, 1);
  // The body catches the crate while still overlapping as friction reduces VX.
  for (let i = 0; i < 30 && crate.crateHp; i++) {
    const before = crate.vx;
    tick();
    if (!crate.crateHp) {
      near(before/unit, .075);
      near(crate.vx/unit, .145*.8);
      near(-crate.vy/unit, .1);
    }
  }
  opened();
  console.log('PASS uninterrupted running fall through friction and opening');
}

for (const source of ['walk','miss','rope','deployed','blast','whip','enemy','rock','both']) {
  const {game,p,crate,enemy,rock,tick,opened} = room();
  if (source === 'walk') game.setKey('KeyD', true);
  if (source === 'miss') Object.assign(p, { x: p.x-3*TILE, stunT: 2, vx: .2*unit });
  if (source === 'rope') game.setKey('KeyL', true);
  if (source === 'deployed') {
    crate.alive = false;
    game.setKey('KeyL', true);
    tick(60);
    crate.alive = true;
  }
  if (source === 'blast') {
    game.setKey('KeyK', true);
    tick();
    game.props.find(o => o.kind === 'bomb')!.fuseT = FIXED_DT;
  }
  if (source === 'whip') {
    crate.x += TILE;
    game.setKey('KeyJ', true);
    tick(12);
  }
  if (source === 'enemy') {
    p.x -= 4*TILE;
    Object.assign(enemy, { x: crate.x, y: floor, vx: .25*unit, stunT: 2 });
  }
  if (source === 'rock' || source === 'both') {
    rock.alive = true;
    p.held = rock;
    game.setKey('KeyJ', true);
    tick();
    game.props.reverse();
    if (source === 'both') game.setKey('KeyL', true);
  }
  tick();
  if (['walk','miss','deployed'].includes(source)) assert.equal(crate.crateHp, 1);
  else opened();
  console.log('PASS',source);
}
