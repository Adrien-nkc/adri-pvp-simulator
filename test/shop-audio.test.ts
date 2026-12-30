// Tests for shop enter/exit presence: the engine emits 'shopEnter'/'shopExit'
// exactly once per real zone transition, debounced so doorway jitter and
// boundary jumps cannot retrigger, and force-exits on player death.
// Run: npx rolldown test/shop-audio.test.ts --platform node -o test/.build/shop-audio.test.mjs && node test/.build/shop-audio.test.mjs

import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import { pickShopTrack } from '../src/game/music';
import { TILE } from '../src/game/types';
import type { SoundEvent } from '../src/game/types';

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

const ENTER_DELAY_STEPS = Math.ceil(CONFIG.shop.audio.enterDelaySeconds / FIXED_DT);
const EXIT_DELAY_STEPS = Math.ceil(CONFIG.shop.audio.exitDelaySeconds / FIXED_DT);

function teleport(p: Engine['players'][number], centerTx: number, feetTy: number) {
  p.x = centerTx * TILE - p.w / 2;
  p.y = feetTy * TILE;
  p.prevX = p.x;
  p.prevY = p.y;
  p.vx = 0;
  p.vy = 0;
  p.onGround = true;
}

// Inside the .shop room: roomBounds x 63..72, y 25..32 (see shop-room.test.ts).
const INSIDE_TX = 66.5;
const FEET_TY = 32;
const OUTSIDE_TX = 60.5;

function step(eng: Engine, n: number): SoundEvent[] {
  const evs: SoundEvent[] = [];
  for (let i = 0; i < n; i++) {
    eng.update(FIXED_DT);
    evs.push(...eng.drainSounds());
  }
  return evs;
}

const shopEvents = (evs: SoundEvent[]) => evs.filter(e => e === 'shopEnter' || e === 'shopExit');

console.log('1. Baseline: no shop events while outside');
{
  const eng = new Engine(12345);
  const p = eng.players[0];
  teleport(p, OUTSIDE_TX, FEET_TY);
  const evs = step(eng, 120);
  check('no shopEnter/shopExit emitted outside', shopEvents(evs).length === 0);
}

console.log('2. Enter emits once after the delay, never repeats while inside');
{
  const eng = new Engine(12345);
  const p = eng.players[0];
  teleport(p, INSIDE_TX, FEET_TY);

  const evs: SoundEvent[] = [];
  let enterStep = -1;
  for (let i = 1; i <= 90; i++) {
    eng.update(FIXED_DT);
    const got = eng.drainSounds();
    if (got.includes('shopEnter') && enterStep < 0) enterStep = i;
    evs.push(...got);
  }
  const enters = evs.filter(e => e === 'shopEnter').length;
  check('shopEnter emitted exactly once', enters === 1, `count=${enters}`);
  check(
    `enter fires after ~enterDelay (${ENTER_DELAY_STEPS} steps, +1-2 for float rounding)`,
    enterStep >= ENTER_DELAY_STEPS && enterStep <= ENTER_DELAY_STEPS + 3,
    `step=${enterStep}`,
  );
}

console.log('3. Exit emits once after the delay');
{
  const eng = new Engine(12345);
  const p = eng.players[0];
  teleport(p, INSIDE_TX, FEET_TY);
  step(eng, ENTER_DELAY_STEPS + 5);
  eng.drainSounds();

  teleport(p, OUTSIDE_TX, FEET_TY);
  const evs: SoundEvent[] = [];
  let exitStep = -1;
  for (let i = 1; i <= 60; i++) {
    eng.update(FIXED_DT);
    const got = eng.drainSounds();
    if (got.includes('shopExit') && exitStep < 0) exitStep = i;
    evs.push(...got);
  }
  const exits = evs.filter(e => e === 'shopExit').length;
  check('shopExit emitted exactly once', exits === 1, `count=${exits}`);
  check(
    `exit fires after ~exitDelay (${EXIT_DELAY_STEPS} steps, +1-2 for float rounding)`,
    exitStep >= EXIT_DELAY_STEPS && exitStep <= EXIT_DELAY_STEPS + 3,
    `step=${exitStep}`,
  );
}

console.log('4. Re-enter after a committed exit emits shopEnter again');
{
  const eng = new Engine(12345);
  const p = eng.players[0];
  teleport(p, INSIDE_TX, FEET_TY);
  step(eng, ENTER_DELAY_STEPS + 2);
  eng.drainSounds();
  teleport(p, OUTSIDE_TX, FEET_TY);
  step(eng, EXIT_DELAY_STEPS + 2);
  eng.drainSounds();

  teleport(p, INSIDE_TX, FEET_TY);
  const evs = step(eng, ENTER_DELAY_STEPS + 5);
  check('second shopEnter emitted', evs.filter(e => e === 'shopEnter').length === 1);
  check('no shopExit during re-entry', !evs.includes('shopExit'));
}

console.log('5. Sub-delay flicker never triggers enter or exit');
{
  const eng = new Engine(12345);
  const p = eng.players[0];
  // Oscillate inside/outside faster than the debounce delay.
  const flickerSteps = Math.max(ENTER_DELAY_STEPS, EXIT_DELAY_STEPS) - 2;
  for (let cycle = 0; cycle < 4; cycle++) {
    teleport(p, INSIDE_TX, FEET_TY);
    step(eng, flickerSteps);
    teleport(p, OUTSIDE_TX, FEET_TY);
    step(eng, flickerSteps);
  }
  const evs = step(eng, 30);
  check('no shop events from sub-delay flicker', shopEvents(evs).length === 0);
}

console.log('6. Doorway/boundary jitter does not spam events');
{
  const eng = new Engine(12345);
  const p = eng.players[0];
  // Alternate the feet-center sample across the x=63 room edge every frame.
  for (let i = 0; i < 120; i++) {
    teleport(p, i % 2 === 0 ? INSIDE_TX : 62.4, FEET_TY);
    eng.update(FIXED_DT);
  }
  const evs = eng.drainSounds();
  check('no shop events from per-frame boundary toggling', shopEvents(evs).length === 0);
}

console.log('7. Death inside the shop forces an immediate exit');
{
  const eng = new Engine(12345);
  const p = eng.players[0];
  teleport(p, INSIDE_TX, FEET_TY);
  step(eng, ENTER_DELAY_STEPS + 5);
  eng.drainSounds();

  eng.damagePlayer(p, 9999, p.x + p.w / 2, p.y - p.h / 2);
  eng.update(FIXED_DT); // presence exit is committed on the next sim step
  const evs = shopEvents(eng.drainSounds());
  check('shopExit emitted on death', evs.includes('shopExit'), evs.join(','));
  check('no shopEnter after death', !evs.includes('shopEnter'));

  const later = shopEvents(step(eng, 60));
  check('no further shop events after death', later.length === 0, later.join(','));
}

console.log('8. Dummy player inside the shop does not trigger presence');
{
  const eng = new Engine(12345);
  const p1 = eng.players[0];
  const p2 = eng.players[1];
  teleport(p1, OUTSIDE_TX, FEET_TY);
  teleport(p2, INSIDE_TX, FEET_TY);
  const evs = step(eng, 120);
  check('no shop events from dummy alone', shopEvents(evs).length === 0);
}

console.log('9. Shop track matches the shop type vibe');
{
  const audio = CONFIG.shop.audio;
  const trackUrls: Set<string> = new Set(audio.tracks.map(t => t.url));
  const types = ['general', 'clothing', 'weapon', 'specialty', 'hired_hand', 'pets', 'dice'] as const;
  for (const type of types) {
    const pool: readonly string[] = (audio.typeTracks as Record<string, readonly string[]>)[type];
    check(`${type} pool exists and is non-empty`, Array.isArray(pool) && pool.length > 0);
    check(`${type} pool urls all have loop data`, pool.every(u => trackUrls.has(u)), pool.join(','));
    for (let i = 0; i < 8; i++) {
      const track = pickShopTrack(type);
      check(`${type} pick is in its pool`, pool.includes(track.url), track.url);
    }
  }
  const fallback = pickShopTrack('not_a_type');
  check('unknown type falls back to any track', trackUrls.has(fallback.url));
  const undef = pickShopTrack(undefined);
  check('undefined type falls back to any track', trackUrls.has(undef.url));
}

console.log(failures === 0 ? 'ALL SHOP AUDIO TESTS PASSED' : `${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
