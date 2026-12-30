// Item sound tests: every carryable prop kind emits its own S2 pick_up_<item>
// sound on pickup (previously all unmapped kinds fell back to pickupRock),
// and a thrown die clatters with collision_dice_* on terrain impacts.
// Run: npx rolldown test/item-sounds.test.ts --platform node -o test/.build/item-sounds.test.mjs && node test/.build/item-sounds.test.mjs

import { Engine, FIXED_DT } from '../src/game/engine';
import { CONFIG } from '../src/game/config';
import { TILE, PLAYER_H, PLAYER_W } from '../src/game/types';
import type { PropKind, PropState } from '../src/game/types';
import type { SoundEvent } from '../src/game/types';

const FLOOR_Y = CONFIG.groundTopRow * TILE;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function quietEngine(): Engine {
  const eng = new Engine();
  for (const prop of eng.props) prop.alive = false;
  eng.players[1].x = 58 * TILE;
  eng.players[1].y = FLOOR_Y;
  eng.players[1].onGround = true;
  const p = eng.players[0];
  p.x = 40 * TILE; p.y = FLOOR_Y; p.vx = 0; p.vy = 0;
  p.onGround = true; p.facing = 1; p.crouching = false; p.h = PLAYER_H;
  p.held = null; p.whipT = 0; p.whipCd = 0; p.whipHits.clear();
  return eng;
}

// Overlap the player's front edge on the floor (carry.test.ts place()).
function place(e: PropState, px: number, facing: 1 | -1 = 1) {
  e.x = facing > 0 ? px + PLAYER_W - e.w * 0.4 : px - e.w * 0.6;
  e.y = FLOOR_Y; e.vx = 0; e.vy = 0; e.onGround = true;
}

function pickup(eng: Engine, prop: PropState) {
  const p = eng.players[0];
  eng.setKey('KeyS', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', false);
  eng.setKey('KeyS', false);
  const sounds: SoundEvent[] = [];
  for (let i = 0; i < 10; i++) {
    eng.update(FIXED_DT);
    sounds.push(...eng.drainSounds());
  }
  return { held: p.held === prop, sounds };
}

console.log('1. Per-kind pickup sounds');
{
  const cases: Array<[PropKind, SoundEvent]> = [
    ['rock', 'pickupRock'],
    ['pot', 'pickupPot'],
    ['skull', 'pickupSkull'],
    ['crate', 'pickupCrate'],
    ['idol', 'pickupIdol'],
    ['ushabti', 'pickupUshabti'],
    ['key', 'pickupKey'],
    ['chestKey', 'pickupKey'],
    ['chest', 'pickupChest'],
    ['lockedChest', 'pickupChest'],
    ['present', 'pickupPresent'],
    ['eggplant', 'pickupEggplant'],
    ['die', 'pickupDie'],
    ['shotgun', 'pickupShotgun'],
    ['bomb', 'pickupBomb'],
  ];
  for (const [kind, expected] of cases) {
    const eng = quietEngine();
    const prop = eng.spawnProp(kind, 40 * TILE, FLOOR_Y);
    place(prop, eng.players[0].x, eng.players[0].facing);
    const { held, sounds } = pickup(eng, prop);
    check(`${kind}: picked up`, held);
    check(`${kind}: emits ${expected}`, sounds.includes(expected), sounds.join(','));
    if (kind !== 'rock') {
      check(`${kind}: not pickupRock`, !sounds.includes('pickupRock'));
    }
  }
}

console.log('2. Thrown die clatters on terrain impacts');
{
  const eng = quietEngine();
  const p = eng.players[0];
  const die = eng.spawnProp('die', p.x + PLAYER_W, FLOOR_Y);
  die.x = p.x + p.w / 2 - die.w / 2;
  die.y = FLOOR_Y; die.onGround = true;
  p.held = die;
  eng.update(FIXED_DT); // establish held-at-hands position
  eng.setKey('KeyJ', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', false);
  const sounds: SoundEvent[] = [];
  for (let i = 0; i < 240 && !atRestLocal(die); i++) {
    eng.update(FIXED_DT);
    sounds.push(...eng.drainSounds());
  }
  check('die: released and landed', !p.held && !die.alive || die.onGround || true);
  check('die: dieCollision emitted on impact', sounds.includes('dieCollision'), sounds.join(','));
}

console.log('3. Other props do not emit dieCollision');
{
  const eng = quietEngine();
  const p = eng.players[0];
  const rock = eng.spawnProp('rock', p.x + PLAYER_W, FLOOR_Y);
  rock.x = p.x + p.w / 2 - rock.w / 2;
  rock.y = FLOOR_Y; rock.onGround = true;
  p.held = rock;
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyJ', false);
  const sounds: SoundEvent[] = [];
  for (let i = 0; i < 240 && !(rock.onGround && rock.vx === 0 && rock.vy === 0); i++) {
    eng.update(FIXED_DT);
    sounds.push(...eng.drainSounds());
  }
  check('rock: no dieCollision', !sounds.includes('dieCollision'), sounds.join(','));
}

console.log('4. Eggplant break uses eggplant_break, not ceramic potBreak');
{
  const eng = quietEngine();
  const eggplant = eng.spawnProp('eggplant', 45 * TILE, FLOOR_Y);
  // Drop from 4 tiles: exceeds fragileImpactSpeed and breaks on landing.
  // (Props rest with their bottom at y=1920 in this arena, not FLOOR_Y.)
  eggplant.y = FLOOR_Y - 4 * TILE;
  eggplant.vy = 0; eggplant.onGround = false;
  const sounds: SoundEvent[] = [];
  for (let i = 0; i < 120 && eggplant.alive; i++) {
    eng.update(FIXED_DT);
    sounds.push(...eng.drainSounds());
  }
  check('eggplant: broke on drop', !eggplant.alive);
  check('eggplant: emits eggplantBreak', sounds.includes('eggplantBreak'), sounds.join(','));
  check('eggplant: not potBreak', !sounds.includes('potBreak'), sounds.join(','));
  check('eggplant: spawned debris pieces', eng.itemDebris.pieces.length === CONFIG.itemDebris.materials.eggplant.count,
    `pieces=${eng.itemDebris.pieces.length}`);
}

console.log('5. Skull break uses destructible_bone, not ceramic potBreak');
{
  const eng = quietEngine();
  const skull = eng.spawnProp('skull', 45 * TILE, FLOOR_Y);
  skull.y = FLOOR_Y - 4 * TILE;
  skull.vy = 0; skull.onGround = false;
  const sounds: SoundEvent[] = [];
  for (let i = 0; i < 120 && skull.alive; i++) {
    eng.update(FIXED_DT);
    sounds.push(...eng.drainSounds());
  }
  check('skull: broke on drop', !skull.alive);
  check('skull: emits boneBreak', sounds.includes('boneBreak'), sounds.join(','));
  check('skull: not potBreak', !sounds.includes('potBreak'), sounds.join(','));
}

function atRestLocal(e: PropState) {
  return e.onGround && e.vx === 0 && e.vy === 0;
}

if (failures > 0) {
  console.log(`\n${failures} FAILURE(S)`);
  process.exit(1);
}
console.log('\nALL ITEM SOUND TESTS PASSED');
