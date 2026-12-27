import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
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

function makeShot(wallAhead = false, facing: 1 | -1 = 1) {
  const eng = new Engine();
  for (let ty = 1; ty < CONFIG.groundTopRow; ty++) {
    for (let tx = 1; tx < eng.level.w - 1; tx++) eng.level.solid[tx + ty * eng.level.w] = 0;
  }
  const player = eng.players[0];
  const rock = eng.props.find(prop => prop.kind === 'rock')!;
  for (const prop of eng.props) prop.alive = prop === rock;
  player.x = (facing > 0 ? 20 : 30) * TILE;
  player.y = FLOOR_Y;
  player.onGround = true;
  player.facing = facing;
  player.vx = 0;
  player.vy = 0;
  player.held = rock;
  if (wallAhead) {
    const wallX = facing > 0 ? 22 : 28;
    eng.level.solid[wallX + (CONFIG.groundTopRow - 1) * eng.level.w] = 1;
  }
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', false);
  // The old 0.23 launch no longer qualifies after a 25% rebound.
  // 0.64 returns at 0.16. Slower rebounds are covered in object-physics.
  if (wallAhead) {
    rock.vx = facing * 0.64 * TILE / FIXED_DT;
    rock.vy = -0.11 * TILE / FIXED_DT; // keep this controlled return below head height
  }
  return { eng, player, rock };
}

function moveThrowerAway(player: Engine['players'][number]) {
  player.x = 5 * TILE;
  player.y = FLOOR_Y;
  player.vx = 0;
  player.vy = 0;
  player.onGround = true;
}

function overlapTargetWithRock(
  target: Engine['players'][number] | Engine['enemies'][number],
  rock: Engine['props'][number],
) {
  target.x = rock.x;
  target.y = rock.y;
  target.vx = rock.vx;
  target.vy = rock.vy;
  target.onGround = false;
}

function throwerHitAfterWall() {
  const { eng, player, rock } = makeShot(true);
  check('release update does not hit the thrower', player.hp === player.maxHp && eng.blood.length === 0);
  const crate = eng.props.find(prop => prop.kind === 'crate')!;
  crate.alive = true;
  player.held = crate;
  let wallBounce = false;
  for (let frame = 0; frame < 60 && player.hp === player.maxHp; frame++) {
    const previousVx = rock.vx;
    eng.update(FIXED_DT);
    wallBounce ||= previousVx > 0 && rock.vx < 0;
  }
  check('wall rebound returns before a floor bounce', wallBounce && player.hp < player.maxHp && !rock.onGround);
  check('wall-rebounded rock damages the thrower once', player.hp === player.maxHp - 1,
    `hp=${player.hp}/${player.maxHp}`);
  check('thrower hit makes blood and applies configured stun', eng.blood.length === CONFIG.blood.countPerHit &&
    player.stunT === 120 * FIXED_DT,
    `blood=${eng.blood.length} stun=${player.stunT}`);
  check('thrower knockback follows the returning rock', player.vx < 0 && player.vy < 0,
    `vx=${player.vx} vy=${player.vy}`);
  check('thrower hit drops the held item', player.held === null && !crate.onGround);

  player.x = 10 * TILE;
  player.y = FLOOR_Y;
  player.onGround = true;
  player.vx = 0;
  player.vy = 0;
  eng.setKey('KeyD', true);
  // Ordinary object stun measured at 120 frames, replacing the 180-frame estimate.
  for (let frame = 0; frame < 119; frame++) eng.update(FIXED_DT);
  check('thrower remains stunned through update 119', player.stunT > 0,
    `stun=${player.stunT}`);
  const stunnedX = player.x;
  eng.update(FIXED_DT);
  check('thrower regains control when stun ends', player.stunT === 0 && player.x > stunnedX,
    `stun=${player.stunT} dx=${player.x - stunnedX}`);
  eng.setKey('KeyD', false);
}

function throwerHitAfterGroundBounce() {
  const { eng, player, rock } = makeShot();
  check('release update does not hit the thrower', player.hp === player.maxHp && eng.blood.length === 0);
  moveThrowerAway(player);
  let groundBounce = false;
  for (let frame = 0; frame < 90 && !groundBounce; frame++) {
    eng.update(FIXED_DT);
    groundBounce = rock.y === FLOOR_Y && rock.vy < 0;
  }
  check('rock has bounced once on the ground', groundBounce);
  player.x = rock.x;
  player.y = rock.y;
  player.vx = 0;
  player.vy = rock.vy;
  player.onGround = false;
  eng.update(FIXED_DT);
  check('departing rock does not damage a thrower moving away from contact',
    player.hp === player.maxHp && player.stunT === 0 && eng.blood.length === 0,
    `hp=${player.hp}/${player.maxHp} stun=${player.stunT} blood=${eng.blood.length}`);
}

function livingTargetHitCase(kind: 'dummy' | 'caveman', afterWall: boolean) {
  const { eng, player, rock } = makeShot(afterWall);
  const target = kind === 'dummy' ? eng.players[1] : eng.enemies[0];
  target.x = 45 * TILE;
  target.y = FLOOR_Y;
  target.onGround = true;
  target.vx = 0;
  target.vy = 0;
  target.alive = true;
  target.stunT = 5;
  moveThrowerAway(player);
  let reachedImpactPoint = false;
  for (let frame = 0; frame < 90 && !reachedImpactPoint; frame++) {
    const previousVx = rock.vx;
    eng.update(FIXED_DT);
    reachedImpactPoint = afterWall
      ? previousVx > 0 && rock.vx < 0
      : rock.y === FLOOR_Y && rock.vy < 0;
  }
  if (afterWall) {
    target.x = rock.x - 0.75 * TILE;
    target.y = FLOOR_Y;
    target.vx = 0;
    target.vy = 0;
    target.onGround = true;
  } else {
    overlapTargetWithRock(target, rock);
  }
  const hpBefore = target.hp;
  const bloodBefore = eng.blood.length;
  for (let frame = 0; frame < 30 && target.hp === hpBefore; frame++) eng.update(FIXED_DT);
  // Phase 1 ricochet trials supersede the old blanket floor immunity.
  const hit = target.hp === hpBefore - CONFIG.throwing.damage;
  check(`${kind} ${afterWall ? 'after wall' : 'after ground bounce'} hit rule`, reachedImpactPoint && hit,
    `reached=${reachedImpactPoint} hp=${target.hp}/${hpBefore}`);
  if (afterWall) {
    const hpAfterFirstHit = target.hp;
    const bloodAfterFirstHit = eng.blood.length;
    for (let frame = 0; frame < 3; frame++) eng.update(FIXED_DT);
    check(`${kind} takes only one hit per throw`, target.hp === hpAfterFirstHit && eng.blood.length === bloodAfterFirstHit,
      `hp=${target.hp} blood=${eng.blood.length}`);
    check(`${kind} hit makes blood`, bloodAfterFirstHit === bloodBefore + CONFIG.blood.countPerHit);
  } else {
    check(`${kind} takes damage and bleeds after a fast ground bounce`, hit && eng.blood.length === bloodBefore + CONFIG.blood.countPerHit,
      `hp=${target.hp}/${hpBefore} blood=${eng.blood.length - bloodBefore}`);
  }
}

type HeldKind = 'rock' | 'crate' | 'dummy' | 'caveman' | 'corpse';
type ThrowMode = 'forward' | 'up' | 'running';

function makeHeldShot(kind: HeldKind, facing: 1 | -1, mode: ThrowMode) {
  const eng = new Engine();
  for (let ty = 1; ty < CONFIG.groundTopRow; ty++) {
    for (let tx = 1; tx < eng.level.w - 1; tx++) eng.level.solid[tx + ty * eng.level.w] = 0;
  }
  const player = eng.players[0];
  const held = kind === 'rock' || kind === 'crate'
    ? eng.props.find(prop => prop.kind === kind)!
    : kind === 'dummy' ? eng.players[1] : eng.enemies[0];
  for (const prop of eng.props) prop.alive = prop === held;
  for (const other of eng.players) {
    if (other !== player && other !== held) other.x = 70 * TILE;
  }
  for (const enemy of eng.enemies) {
    if (enemy !== held) enemy.x = 55 * TILE; // avoid the parked dummy
  }
  player.x = (facing > 0 ? 20 : 30) * TILE;
  player.y = FLOOR_Y;
  player.onGround = true;
  player.facing = facing;
  player.vx = 0;
  player.vy = 0;
  player.held = held;
  held.x = player.x;
  held.y = FLOOR_Y;
  held.vx = 0;
  held.vy = 0;
  held.onGround = true;
  if ('hp' in held) {
    held.alive = kind !== 'corpse';
    held.hp = kind === 'corpse' ? 0 : held.hp;
    held.stunT = kind === 'caveman' ? 5 : held.stunT;
  }
  if (mode === 'running') {
    eng.setKey(facing > 0 ? 'KeyD' : 'KeyA', true);
    eng.setKey('ShiftLeft', true);
  } else if (mode === 'up') {
    eng.setKey('KeyW', true);
  }
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', false);
  return { eng, player, held };
}

function releaseSafetyCase(kind: HeldKind, mode: ThrowMode, facing: 1 | -1) {
  const { eng, player } = makeHeldShot(kind, facing, mode);
  check(`${kind} ${mode} ${facing > 0 ? 'right' : 'left'} release is harmless`,
    player.hp === player.maxHp && player.stunT === 0 && eng.blood.length === 0,
    `hp=${player.hp}/${player.maxHp} stun=${player.stunT} blood=${eng.blood.length}`);
  for (let frame = 0; frame < 5; frame++) eng.update(FIXED_DT);
  check(`${kind} ${mode} ${facing > 0 ? 'right' : 'left'} clears without hurting thrower`,
    player.hp === player.maxHp && player.stunT === 0 && eng.blood.length === 0,
    `hp=${player.hp}/${player.maxHp} stun=${player.stunT} blood=${eng.blood.length}`);
}

function knockbackDirectionCase(kind: 'dummy' | 'caveman', facing: 1 | -1) {
  const { eng, player, rock } = makeShot(false, facing);
  const target = kind === 'dummy' ? eng.players[1] : eng.enemies[0];
  target.x = player.x + facing * 2 * TILE;
  target.y = FLOOR_Y;
  target.vx = 0;
  target.vy = 0;
  target.onGround = true;
  target.alive = true;
  target.stunT = 5;
  target.facing = -facing as 1 | -1;
  const wallX = facing > 0 ? 24 : 26;
  eng.level.solid[wallX + (CONFIG.groundTopRow - 1) * eng.level.w] = 1;
  const hpBefore = target.hp;
  for (let frame = 0; frame < 30 && target.hp === hpBefore; frame++) eng.update(FIXED_DT);
  check(`${kind} hit from ${facing > 0 ? 'left' : 'right'} takes one damage`,
    target.hp === hpBefore - CONFIG.throwing.damage,
    `hp=${target.hp}/${hpBefore}`);
  check(`${kind} hit follows projectile direction, not facing`,
    target.vx * facing > 0 && target.vy < 0 && target.stunT > 0,
    `targetFacing=${target.facing} vx=${target.vx} vy=${target.vy} stun=${target.stunT}`);
  const wallEdge = wallX * TILE;
  // Stunned bodies used to stop. Phase 2 measured distinct wall returns.
  let bounced = false;
  for (let frame = 0; frame < 90 && target.vx !== 0; frame++) {
    const vx = target.vx;
    eng.update(FIXED_DT);
    if (target.vx * facing < 0) {
      const edge = facing > 0 ? target.x + target.w - wallEdge : target.x - wallEdge - TILE;
      bounced = Math.abs(edge) < 0.01 && Math.abs(target.vx / vx + (kind === 'dummy' ? 0.25 : 0.125)) < 1e-8;
      break;
    }
  }
  check(`${kind} knockback rebounds at wall`, bounced,
    `x=${target.x / TILE} vx=${target.vx} wall=${wallX}`);
  void rock;
}

function corpsePushCase(wallAhead: boolean) {
  const { eng, player, rock } = makeShot();
  const corpse = eng.enemies[0];
  corpse.x = 22 * TILE;
  corpse.y = FLOOR_Y;
  corpse.vx = 0;
  corpse.vy = 0;
  corpse.onGround = true;
  corpse.alive = false;
  corpse.hp = 0;
  if (wallAhead) eng.level.solid[24 + (CONFIG.groundTopRow - 1) * eng.level.w] = 1;
  moveThrowerAway(player);
  let pushed = false;
  for (let frame = 0; frame < 90 && !pushed; frame++) {
    eng.update(FIXED_DT);
    pushed = corpse.vx !== 0;
  }
  const startX = corpse.x;
  const startBlood = eng.blood.length;
  check(`${wallAhead ? 'walled' : 'open'} corpse is pushed in a small arc`,
    pushed && corpse.vx > 0 && corpse.vy < 0 && !corpse.alive && eng.blood.length === startBlood,
    `pushed=${pushed} vx=${corpse.vx} vy=${corpse.vy} alive=${corpse.alive}`);
  let highestY = corpse.y;
  for (let frame = 0; frame < 360 && !(corpse.onGround && corpse.vx === 0 && corpse.vy === 0); frame++) {
    eng.update(FIXED_DT);
    highestY = Math.min(highestY, corpse.y);
  }
  const distance = (corpse.x - startX) / TILE;
  if (wallAhead) {
    check('wall stops the pushed corpse', corpse.onGround && corpse.vx === 0 && corpse.x + corpse.w <= 24 * TILE + 0.01,
      `x=${corpse.x / TILE} vx=${corpse.vx}`);
  } else {
    check('standing throw pushes the corpse about five tiles', Math.abs(distance - 5) <= 1,
      `distance=${distance.toFixed(2)}`);
  }
  check('corpse remains dead and takes no damage or blood', !corpse.alive && corpse.hp === 0 && eng.blood.length === startBlood);
  check('corpse push arc stays small', (FLOOR_Y - highestY) / TILE < 0.75,
    `rise=${((FLOOR_Y - highestY) / TILE).toFixed(2)}`);
  void rock;
}

console.log('Thrown item hit rules');
check('thrower stun config is three seconds', CONFIG.throwing.throwerStunSeconds === 3);
throwerHitAfterWall();
throwerHitAfterGroundBounce();
livingTargetHitCase('dummy', true);
livingTargetHitCase('dummy', false);
livingTargetHitCase('caveman', true);
livingTargetHitCase('caveman', false);
corpsePushCase(false);
corpsePushCase(true);
for (const kind of ['rock', 'crate', 'dummy', 'caveman', 'corpse'] as const) {
  for (const mode of ['forward', 'up', 'running'] as const) {
    for (const facing of [-1, 1] as const) releaseSafetyCase(kind, mode, facing);
  }
}
knockbackDirectionCase('dummy', 1);
knockbackDirectionCase('dummy', -1);
knockbackDirectionCase('caveman', 1);
knockbackDirectionCase('caveman', -1);

console.log(failures === 0 ? '\nALL THROW HIT TESTS PASSED' : `\n${failures} THROW HIT FAILURES`);
process.exit(failures === 0 ? 0 : 1);
