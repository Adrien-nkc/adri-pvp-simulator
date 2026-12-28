// Regression tests for the whip (J) rules.
// Run: npx rolldown test/whip.test.ts --platform node -o test/.build/whip.test.mjs && node test/.build/whip.test.mjs

import { Engine, getWhipBox, getWhipPhase } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { CONFIG } from '../src/game/config';
import { TILE, PLAYER_H, PLAYER_W } from '../src/game/types';

const DT = 1 / 60;
const FLOOR_Y = CONFIG.groundTopRow * TILE;
const WHIP = CONFIG.whip;

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function makeArena() {
  const eng = new Engine();
  const p = eng.players[0];
  p.x = 32 * TILE;
  p.y = FLOOR_Y;
  p.vx = 0;
  p.vy = 0;
  p.h = PLAYER_H;
  p.facing = 1;
  p.onGround = true;
  p.crouching = false;
  p.hanging = false;
  p.whipT = 0;
  p.whipCd = 0;
  p.whipHits.clear();
  p.stunT = 0;
  p.flingT = 0;
  // Move default test props out of the way unless the test uses them.
  for (const prop of eng.props) prop.alive = false;
  const dummy = eng.players[1];
  dummy.x = 50 * TILE;
  dummy.y = FLOOR_Y;
  dummy.hp = WHIP.dummyHp;
  dummy.alive = true;
  dummy.stunT = 0;
  const e = eng.enemies[0];
  e.hp = WHIP.cavemanHp;
  e.alive = true;
  e.stunT = 0;
  e.vx = 0;
  e.vy = 0;
  e.onGround = true;
  e.x = 55 * TILE;
  e.y = FLOOR_Y;
  return { eng, p, e, dummy };
}

function pressWhip(eng: Engine) {
  eng.setKey('KeyJ', true);
  eng.update(DT);
  eng.setKey('KeyJ', false);
}

function runFor(eng: Engine, seconds: number) {
  const frames = Math.round(seconds / DT);
  for (let i = 0; i < frames; i++) eng.update(DT);
}

// --- Case 1: Enemy in front (hit during forward phase, NOT early back phase) ---
{
  console.log('Case 1: enemy in front');
  const { eng, p, e } = makeArena();
  e.x = p.x + p.w + 0.6 * TILE;
  e.y = FLOOR_Y;
  pressWhip(eng);
  eng.update(DT); // whip appears on the frame after the press (spec frame 2)
  check('starts in back phase', getWhipPhase(p) === 'back', `phase=${getWhipPhase(p)}`);
  check('not hit during early back phase', e.hp === WHIP.cavemanHp, `hp=${e.hp}`);
  runFor(eng, WHIP.duration);
  check('hit once during forward phase', e.hp === WHIP.cavemanHp - WHIP.damage, `hp=${e.hp}`);
  check('survivor is stunned', e.stunT > 0, `stunT=${e.stunT}`);
}

// --- Case 2: Enemy behind (hit during early back phase) ---
{
  console.log('Case 2: enemy behind');
  const { eng, p, e } = makeArena();
  e.x = p.x - e.w - 0.1 * TILE;
  e.y = FLOOR_Y;
  pressWhip(eng);
  eng.update(DT); // first visible whip frame (back phase)
  check('hit immediately during early back phase', e.hp === WHIP.cavemanHp - WHIP.damage, `hp=${e.hp}`);
  check('knocked backward (away from player)', e.vx < 0, `vx=${e.vx}`);
}

// --- Case 3: Enemy above (hit during early back/above phase) ---
{
  console.log('Case 3: enemy above');
  const { eng, p, e } = makeArena();
  e.x = p.x - 0.1 * TILE;
  e.y = p.y - 1.1 * TILE;
  e.onGround = false;
  pressWhip(eng);
  eng.update(DT); // first visible whip frame (back phase)
  check('enemy above player hit during early phase', e.hp === WHIP.cavemanHp - WHIP.damage, `hp=${e.hp}`);
  check('survivor above is stunned', e.stunT > 0, `stunT=${e.stunT}`);
}

// --- Case 4: 0.075 on both axes replaces the old 3/5-block estimates.
// Measure from the hit, excluding patrol movement before the forward swing.
{
  function push(height: number) {
    const { eng, p, e } = makeArena();
    e.x = p.x + p.w + 0.5 * TILE;
    e.y = FLOOR_Y - height * TILE;
    e.onGround = !height;
    pressWhip(eng);
    for (let i = 0; i < 15 && !p.whipHits.has(e.id); i++) eng.update(DT);
    check('whip sets the same weighted speed at either height',
      Math.abs(e.vx / TILE * DT - .075) < 1e-8 && Math.abs(e.vy / TILE * DT + .075) < 1e-8);
    const hitX = e.x;
    runFor(eng, 1.5);
    return (e.x - hitX) / TILE;
  }
  const gDist = push(0);
  const aDist = push(1);
  check('grounded push including slide', Math.abs(gDist - 1.2) < 0.001, `distance=${gDist}`);
  // Updated expectation: the measured 19-frame table hides the press frame
  // and connects on spec frame 11 (internal frame 10), so an airborne target
  // falls further before being hit, lands sooner and travels 1.5 tiles.
  check('midair push including floor rebound', Math.abs(aDist - 1.5) < 0.001, `distance=${aDist}`);
  check('midair push goes further than grounded push', aDist > gDist);
}

// --- Case 5: Push into a wall stops at wall ---
{
  console.log('Case 5: wall stops pushed enemy');
  const { eng, p, e } = makeArena();
  // 2-block pillar left face is at x = 42 * TILE.
  p.x = 40.3 * TILE;
  e.x = 41.0 * TILE;
  e.y = FLOOR_Y;
  e.onGround = true;
  pressWhip(eng);
  runFor(eng, 1.0);
  check('enemy stopped by wall at x=42', e.x + e.w <= 42 * TILE + 1e-4 && e.vx === 0,
    `e.right=${((e.x + e.w) / TILE).toFixed(3)} wall=42 vx=${e.vx}`);
}

// --- Case 6: Whipping while jumping + hitbox moves with player + no turning around ---
{
  console.log('Case 6: whipping while running/jumping moves hitbox and locks facing');
  const { eng, p } = makeArena();
  eng.setKey('KeyD', true);
  eng.setKey('Space', true);
  eng.update(DT);
  eng.setKey('Space', false);
  eng.setKey('KeyJ', true);
  eng.update(DT);
  eng.setKey('KeyJ', false);
  eng.update(DT); // first visible whip frame (press frame shows no whip)
  const x0 = p.x;
  const y0 = p.y;
  const box0 = getWhipBox(p);
  // Hold A during swing: player moves left in air, but facing must stay +1.
  eng.setKey('KeyD', false);
  eng.setKey('KeyA', true);
  eng.update(DT);
  eng.setKey('KeyA', false);
  const box1 = getWhipBox(p);
  check('still rising / jumping while whipping', p.y < y0, `y ${y0.toFixed(1)} -> ${p.y.toFixed(1)}`);
  check('facing locked during swing', p.facing === 1, `facing=${p.facing}`);
  check('hitbox moved with player', box0 !== null && box1 !== null && Math.abs((box1.x - box0.x) - (p.x - x0)) < 1e-6 && Math.abs((box1.y - box0.y) - (p.y - y0)) < 1e-6,
    `box0=${JSON.stringify(box0)} box1=${JSON.stringify(box1)}`);
}

// --- Case 7: One swing never hits the same enemy twice ---
{
  console.log('Case 7: one swing never hits the same enemy twice');
  const { eng, p, e } = makeArena();
  // Overlap player center so enemy overlaps both back and forward hitboxes across the whole swing.
  e.x = p.x;
  e.y = FLOOR_Y;
  pressWhip(eng);
  runFor(eng, WHIP.duration + 0.05);
  check('enemy damaged exactly once across full swing', e.hp === WHIP.cavemanHp - WHIP.damage,
    `hp=${e.hp} expected=${WHIP.cavemanHp - WHIP.damage}`);
}

// --- Case 8: Already-stunned enemy: no damage, no new stun, still pushed ---
{
  console.log('Case 8: already-stunned enemy');
  const { eng, p, e } = makeArena();
  e.x = p.x + p.w + 0.4 * TILE;
  e.y = FLOOR_Y;
  e.stunT = 0.4;
  e.hp = 2;
  e.vx = 0;
  pressWhip(eng);
  runFor(eng, WHIP.duration);
  check('no damage dealt to already-stunned enemy', e.hp === 2, `hp=${e.hp}`);
  check('stun timer not refreshed', e.stunT < 0.4, `stunT=${e.stunT.toFixed(3)}`);
  check('already-stunned enemy still pushed', e.vx > 0 || e.x > p.x + p.w + 0.5 * TILE, `vx=${e.vx} x=${e.x}`);
}

// --- Case 9: Pots/crates break; loose rock pushes with ground friction ---
{
  console.log('Case 9: pots, crates, and loose rock');
  const { eng, p } = makeArena();
  const pot = eng.props.find((pr) => pr.kind === 'pot')!;
  const crate = eng.props.find((pr) => pr.kind === 'crate')!;
  const rock = eng.props.find((pr) => pr.kind === 'rock')!;
  pot.alive = true; pot.x = p.x + p.w + 0.3 * TILE; pot.y = FLOOR_Y; pot.vx = 0; pot.onGround = true;
  crate.alive = true; crate.x = p.x + p.w + 0.5 * TILE; crate.y = FLOOR_Y; crate.vx = 0; crate.onGround = true;
  rock.alive = true; rock.x = p.x + p.w + 0.4 * TILE; rock.y = FLOOR_Y; rock.vx = 0; rock.onGround = true;
  const rockStart = rock.x;
  pressWhip(eng);
  runFor(eng, WHIP.duration + 0.6);
  check('pot breaks and disappears', !pot.alive);
  check('crate breaks and disappears', !crate.alive);
  check('loose rock pushed and slowed by friction', rock.alive && rock.x > rockStart + TILE && rock.vx === 0,
    `dx=${((rock.x - rockStart) / TILE).toFixed(2)} tiles vx=${rock.vx}`);
}

// --- Case 10: Dummy takes no whip damage — stun only; NPC takes no damage ---
{
  console.log('Case 10: dummy stunned without damage; NPC untouched');
  const { eng, p, dummy } = makeArena();
  dummy.x = p.x + p.w + 0.4 * TILE;
  dummy.y = FLOOR_Y;
  pressWhip(eng);
  runFor(eng, WHIP.duration);
  check('dummy takes no damage, only stun, no blood',
    dummy.hp === WHIP.dummyHp && dummy.stunT > 0 && dummy.alive && eng.blood.length === 0,
    `hp=${dummy.hp} stunT=${dummy.stunT} blood=${eng.blood.length}`);

  // Turn dummy into an NPC to verify no damage.
  dummy.kind = 'npc';
  dummy.hp = 4;
  dummy.stunT = 0;
  dummy.x = p.x + p.w + 0.4 * TILE;
  dummy.y = FLOOR_Y;
  runFor(eng, WHIP.cooldown + 0.05);
  pressWhip(eng);
  runFor(eng, WHIP.duration);
  check('NPC takes no damage from whip', dummy.hp === 4 && dummy.stunT === 0, `hp=${dummy.hp} stunT=${dummy.stunT}`);
}

// --- Case 11: No ledge grab while whipping; whipping while hanging flings player off ---
{
  console.log('Case 11: no ledge grab while whipping & whip-fling from hang');
  // 11a: Jump next to 2-block pillar while whipping -> must NOT grab ledge.
  const a = makeArena();
  a.p.x = 42 * TILE - PLAYER_W;
  a.p.y = FLOOR_Y;
  a.p.facing = 1;
  a.eng.setKey('Space', true);
  a.eng.update(DT);
  a.eng.setKey('Space', false);
  // Start whip right as player approaches apex and re-trigger through fall.
  let grabbedWhileWhipping = false;
  for (let i = 0; i < 40; i++) {
    if (a.p.whipT <= 0 && a.p.whipCd <= 0) {
      a.eng.setKey('KeyJ', true);
      a.eng.update(DT);
      a.eng.setKey('KeyJ', false);
    } else {
      a.eng.update(DT);
    }
    if (a.p.hanging && a.p.whipT > 0) grabbedWhileWhipping = true;
  }
  check('never grabs ledge while whipping', !grabbedWhileWhipping, `grabbedWhileWhipping=${grabbedWhileWhipping}`);

  // 11b: Hanging on ledge + press J -> flings off ledge.
  const b = makeArena();
  b.p.x = 42 * TILE - PLAYER_W;
  b.p.y = 30 * TILE + 0.6 * TILE;
  b.p.hanging = true;
  b.p.hangDir = 1;
  b.p.facing = 1;
  b.p.onGround = false;
  const hangX = b.p.x;
  pressWhip(b.eng);
  runFor(b.eng, 0.12);
  check('whipping while hanging releases and flings away from wall',
    !b.p.hanging && b.p.x < hangX - 5 && b.p.whipT > 0,
    `hanging=${b.p.hanging} x ${hangX.toFixed(1)} -> ${b.p.x.toFixed(1)} whipT=${b.p.whipT.toFixed(2)}`);
}

// --- Case 12: Whipping while crouching is prohibited ---
{
  console.log('Case 12: whipping while crouching is prohibited');
  const { eng, p } = makeArena();
  eng.setKey('KeyS', true);
  eng.update(DT);
  check('player is crouching', p.crouching);
  pressWhip(eng);
  check('pressing J while crouching does not start whip', p.whipT === 0 && getWhipPhase(p) === 'none',
    `whipT=${p.whipT} phase=${getWhipPhase(p)}`);
  eng.setKey('KeyS', false);
}

// --- Case 13: No jump delay on landing ---
{
  console.log('Case 13: jump immediately on landing (zero delay)');
  // 13a: Press Space on the exact frame the player lands on the floor.
  const a = makeArena();
  a.p.y = FLOOR_Y - 2;
  a.p.vy = 400; // will cross FLOOR_Y on this tick
  a.p.onGround = false;
  a.eng.setKey('Space', true);
  a.eng.update(DT);
  a.eng.setKey('Space', false);
  check('Space on exact landing frame jumps immediately', a.p.vy < 0 && !a.p.onGround,
    `vy=${a.p.vy.toFixed(1)} onGround=${a.p.onGround}`);

  // 13b: Land normally, then press Space on the very next frame.
  const b = makeArena();
  b.p.y = FLOOR_Y - 2;
  b.p.vy = 400;
  b.p.onGround = false;
  b.eng.update(DT);
  check('landed on floor first frame', b.p.onGround && Math.abs(b.p.y - FLOOR_Y) < 1e-6);
  b.eng.setKey('Space', true);
  b.eng.update(DT);
  b.eng.setKey('Space', false);
  // Press frame sets vy but does not move; the next frame rises.
  check('Space on first frame after landing jumps immediately', b.p.vy < 0 && !b.p.onGround && Math.abs(b.p.y - FLOOR_Y) < 1e-6,
    `vy=${b.p.vy.toFixed(1)} y=${b.p.y.toFixed(1)}`);
  b.eng.update(DT);
  check('jump rises on the frame after the press', b.p.y < FLOOR_Y, `y=${b.p.y.toFixed(1)}`);
}

// --- Case 14: Whip stun lasts 6 seconds (named constant) ---
{
  console.log('Case 14: whip stun lasts 6 seconds');
  check('CONFIG.whip.stunDuration is 6 seconds', WHIP.stunDuration === 6, `got=${WHIP.stunDuration}`);
  const { eng, p, e } = makeArena();
  e.x = p.x + p.w + 0.5 * TILE;
  e.y = FLOOR_Y;
  eng.drainSounds();
  pressWhip(eng);
  runFor(eng, WHIP.duration);
  check('enemy stunned after whip hit', e.stunT > 5.5 && e.stunT <= 6, `stunT=${e.stunT.toFixed(3)}`);
  // Advance to ~5.7s total stun elapsed (still stunned).
  runFor(eng, 5.4);
  check('enemy still stunned before 6s expires', e.stunT > 0, `stunT=${e.stunT.toFixed(3)}`);
  // Advance past 6.0s total stun elapsed.
  runFor(eng, 0.7);
  const events = eng.drainSounds();
  check('enemy wakes up after 6s', e.stunT === 0, `stunT=${e.stunT.toFixed(3)}`);
  check('stunWake sound emitted on wake', events.includes('stunWake'), `events=${events.join(',')}`);
}

// --- Case 15: Official sound events emitted ---
{
  console.log('Case 15: sound events emitted');
  const { eng, p, e } = makeArena();
  const pot = eng.props.find((pr) => pr.kind === 'pot')!;
  const crate = eng.props.find((pr) => pr.kind === 'crate')!;
  const rock = eng.props.find((pr) => pr.kind === 'rock')!;
  pot.alive = true; pot.x = p.x + p.w + 0.3 * TILE; pot.y = FLOOR_Y; pot.onGround = true;
  crate.alive = true; crate.x = p.x + p.w + 0.4 * TILE; crate.y = FLOOR_Y; crate.onGround = true;
  rock.alive = true; rock.x = p.x + p.w + 0.5 * TILE; rock.y = FLOOR_Y; rock.onGround = true;
  e.x = p.x + p.w + 0.6 * TILE;
  e.y = FLOOR_Y;
  e.facing = 1; // keep the caveman from charging into the player before the sound checks
  eng.drainSounds();
  eng.setKey('Space', true);
  eng.update(DT);
  eng.setKey('Space', false);
  pressWhip(eng);
  runFor(eng, WHIP.duration);
  const ev = eng.drainSounds();
  check('jump sound emitted', ev.includes('jump'));
  check('whip sound emitted', ev.includes('whip'));
  check('whipHit sound emitted', ev.includes('whipHit'));
  check('potBreak sound emitted', ev.includes('potBreak'));
  check('crateBreak sound emitted', ev.includes('crateBreak'));
  check('rockPush sound emitted', ev.includes('rockPush'));

  // Kill caveman (hp 1 -> 0) and confirm enemyDie sound.
  e.hp = 1;
  e.stunT = 0;
  e.vx = 0; // clear residual knockback velocity from previous hit so enemy stays in range
  e.vy = 0;
  e.onGround = true;
  e.x = p.x + p.w + 0.4 * TILE;
  e.y = FLOOR_Y;
  p.y = FLOOR_Y;
  p.vy = 0;
  p.onGround = true;
  runFor(eng, WHIP.cooldown + 0.05);
  eng.drainSounds();
  pressWhip(eng);
  runFor(eng, WHIP.duration);
  const dieEv = eng.drainSounds();
  check('enemyDie sound emitted on lethal hit', !e.alive && dieEv.includes('enemyDie'), `alive=${e.alive} ev=${dieEv.join(',')}`);
}

// --- Case 16: Uncropped items.png atlas coordinates & floor-bottom alignment ---
{
  console.log('Case 16: uncropped items.png cell coords and floor alignment');
  const eng = new Engine();
  const calls: Array<{ img: unknown; sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number }> = [];
  const ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    setTransform() {}, fillRect() {}, strokeRect() {},
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
    translate() {}, scale() {},
    drawImage(img: unknown, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) {
      calls.push({ img, sx, sy, sw, sh, dx, dy, dw, dh });
    },
  } as unknown as CanvasRenderingContext2D;
  const itemsImg = { naturalWidth: 2048 } as HTMLImageElement;
  const imgs: RenderImages = {
    player: { naturalWidth: 2048 } as HTMLImageElement,
    floor: { naturalWidth: 1536 } as HTMLImageElement,
    border: { naturalWidth: 1024 } as HTMLImageElement,
    caveman: { naturalWidth: 1024 } as HTMLImageElement,
    items: itemsImg,
    blood: { naturalWidth: 1024 } as HTMLImageElement,
    bg: { naturalWidth: 512 } as HTMLImageElement,
  };
  renderScene(ctx, eng, imgs, 1280, 720, 1, 0);
  const itemCalls = calls.filter((c) => c.img === itemsImg);
  const potCall = itemCalls.find((c) => c.sx === 3 * 128 && c.sy === 1 * 128 && c.sw === 128 && c.sh === 128);
  const crateCall = itemCalls.find((c) => c.sx === 2 * 128 && c.sy === 0 * 128 && c.sw === 128 && c.sh === 128);
  const rockCall = itemCalls.find((c) => c.sx === 0 * 128 && c.sy === 1 * 128 && c.sw === 128 && c.sh === 128);
  check('pot samples uncropped cell (3,1)', potCall !== undefined);
  check('crate samples uncropped cell (2,0)', crateCall !== undefined);
  check('rock samples uncropped cell (0,1)', rockCall !== undefined);
  check('no item samples chest cell (0,0)', itemCalls.every((c) => !(c.sx === 0 && c.sy === 0)));
  if (potCall) {
    const scale = potCall.dh / 128;
    const opaqueBot = potCall.dy + (128 - CONFIG.potItem.bottomPadPx) * scale;
    check('pot bottom opaque pixel sits on floor', Math.abs(opaqueBot - FLOOR_Y) < 1e-4, `bot=${opaqueBot} floor=${FLOOR_Y}`);
  }
  if (rockCall) {
    const scale = rockCall.dh / 128;
    const opaqueBot = rockCall.dy + (128 - CONFIG.rockItem.bottomPadPx) * scale;
    check('rock bottom opaque pixel sits on floor', Math.abs(opaqueBot - FLOOR_Y) < 1e-4, `bot=${opaqueBot} floor=${FLOOR_Y}`);
  }
}

// --- Case 17: Knockback arc (~1 block up, stopped by ceiling & walls) ---
{
  console.log('Case 17: knockback ~1 block pop height and ceiling stop');
  const { eng, p, e } = makeArena();
  e.x = p.x + p.w + 0.5 * TILE;
  e.y = FLOOR_Y;
  e.onGround = true;
  let minY = e.y;
  pressWhip(eng);
  for (let i = 0; i < 60; i++) {
    eng.update(DT);
    minY = Math.min(minY, e.y);
  }
  const riseTiles = (FLOOR_Y - minY) / TILE;
  check('0.075 impulse rises 0.245 rather than the previous 0.5 estimate', Math.abs(riseTiles - 0.245) < 1e-6,
    `rise=${riseTiles.toFixed(2)} tiles`);

  // Ceiling stop: put solid block 0.5 tiles above enemy head.
  const c = makeArena();
  c.e.x = c.p.x + c.p.w + 0.5 * TILE;
  c.e.y = FLOOR_Y;
  c.e.onGround = true;
  const tx = Math.floor((c.e.x + c.e.w / 2) / TILE);
  // Row 30 bottom is 31*TILE (1 tile above floor -> enemy height 0.9T leaves only 0.1T headroom).
  c.eng.level.solid[tx + 30 * c.eng.level.w] = 1;
  c.eng.level.solid[tx + 1 + 30 * c.eng.level.w] = 1;
  let minTop = c.e.y - c.e.h;
  pressWhip(c.eng);
  for (let i = 0; i < 40; i++) {
    c.eng.update(DT);
    minTop = Math.min(minTop, c.e.y - c.e.h);
  }
  check('ceiling stops upward knockback', minTop >= 31 * TILE - 1e-4, `minTop=${(minTop / TILE).toFixed(3)} ceil=31`);
}

// --- Case 18: Clean player hit gives 25 frames of stun, previously 6 s ---
{
  console.log('Case 18: player whip impulse and stun');
  const { eng, p, dummy } = makeArena();
  dummy.x = p.x + p.w + 0.5 * TILE;
  dummy.y = FLOOR_Y;
  dummy.vx = 0; dummy.vy = 0; dummy.onGround = true;
  const dStart = dummy.x;
  pressWhip(eng);
  for (let i = 0; i < 15 && !p.whipHits.has(dummy.id); i++) eng.update(DT);
  check('dummy takes no damage and gets 25 frames of stun',
    dummy.hp === WHIP.dummyHp && dummy.stunT === 25 * DT);
  runFor(eng, 1.2);
  const dDist = (dummy.x - dStart) / TILE;
  // 0.1 launch, no airborne drag and 0.015 friction supersede ~3 blocks.
  check('dummy grounded push', Math.abs(dDist - 2.185) < 0.001, `dist=${dDist}`);

  // Already-stunned dummy: no damage, no stun refresh, no blood, still pushed.
  dummy.x = p.x + p.w + 0.4 * TILE;
  dummy.y = FLOOR_Y;
  dummy.vx = 0; dummy.vy = 0; dummy.onGround = true;
  dummy.stunT = 0.5;
  eng.blood.length = 0;
  pressWhip(eng);
  runFor(eng, WHIP.duration);
  check('already-stunned dummy takes no damage or stun refresh', dummy.hp === WHIP.dummyHp && dummy.stunT < 0.5,
    `hp=${dummy.hp} stunT=${dummy.stunT.toFixed(3)}`);
  check('already-stunned dummy spawns no blood', eng.blood.length === 0, `blood=${eng.blood.length}`);
  check('already-stunned dummy is still pushed', dummy.vx > 0 || dummy.x > p.x + p.w + 0.5 * TILE);
}

// --- Case 19: Corpses persist, fall, get pushed, kill hit sprays blood + arc, never wake/take dmg ---
{
  console.log('Case 19: corpse persistence, killing hit blood + arc, no wake/damage');
  const { eng, p, e } = makeArena();
  e.hp = 1;
  e.stunT = 0;
  e.x = p.x + p.w + 0.5 * TILE;
  e.y = FLOOR_Y;
  e.vx = 0; e.vy = 0; e.onGround = true;
  eng.blood.length = 0;
  let minY = e.y;
  pressWhip(eng);
  for (let i = 0; i < 15 && e.alive; i++) eng.update(DT);
  const startX = e.x;
  for (let i = 0; i < 60; i++) {
    eng.update(DT);
    minY = Math.min(minY, e.y);
  }
  check('caveman becomes corpse at 0 HP', !e.alive && e.hp === 0 && e.stunT === 0);
  check('killing hit sprayed blood', eng.blood.length > 0, `blood=${eng.blood.length}`);
  // The lethal hit still uses the living caveman's 0.075 impulse.
  check('killing hit knocked corpse with arc', Math.abs((FLOOR_Y - minY) / TILE - 0.245) < 0.001 &&
    Math.abs((e.x - startX) / TILE - 0.544444) < 0.001,
    `rise=${((FLOOR_Y - minY) / TILE).toFixed(2)} dx=${((e.x - startX) / TILE).toFixed(2)}`);
  check('corpse rests back on floor', e.onGround && Math.abs(e.y - FLOOR_Y) < 1e-4);

  // Whip the corpse again: pushed, no blood, no damage, never wakes up.
  e.x = p.x + p.w + 0.4 * TILE;
  e.y = FLOOR_Y; e.vx = 0; e.vy = 0; e.onGround = true;
  eng.blood.length = 0;
  const cx0 = e.x;
  runFor(eng, WHIP.cooldown + 0.05);
  pressWhip(eng);
  runFor(eng, 0.8);
  // A new hit on the corpse uses the provisional weight 1 and legacy drag.
  check('corpse pushed by whip', Math.abs((e.x - cx0) / TILE - 0.95) < 0.001, `dx=${((e.x - cx0) / TILE).toFixed(2)}`);
  check('corpse stays dead and emits no blood', !e.alive && e.hp === 0 && e.stunT === 0 && eng.blood.length === 0,
    `alive=${e.alive} blood=${eng.blood.length}`);

  // The whip can never kill the dummy: even at 1 HP it only gets stunned.
  const d = makeArena();
  d.dummy.hp = 1;
  d.dummy.x = d.p.x + d.p.w + 0.4 * TILE;
  d.dummy.y = FLOOR_Y; d.dummy.vx = 0; d.dummy.vy = 0; d.dummy.onGround = true;
  d.eng.blood.length = 0;
  pressWhip(d.eng);
  runFor(d.eng, WHIP.duration); // sample during the shorter player stun
  check('whip cannot kill the dummy or draw blood',
    d.dummy.alive && d.dummy.hp === 1 && d.dummy.stunT > 0 && d.eng.blood.length === 0,
    `alive=${d.dummy.alive} hp=${d.dummy.hp} stunT=${d.dummy.stunT} blood=${d.eng.blood.length}`);
}

// --- Case 20: Blood physics, fade, cap, player damage, and zero-blood non-damage hits ---
{
  console.log('Case 20: blood physics, fade, cap, player damage, non-damage exclusion');
  const { eng, p } = makeArena();
  // Props & NPC must NOT emit blood.
  const pot = eng.props.find((pr) => pr.kind === 'pot')!;
  const crate = eng.props.find((pr) => pr.kind === 'crate')!;
  const rock = eng.props.find((pr) => pr.kind === 'rock')!;
  pot.alive = true; pot.x = p.x + p.w + 0.3 * TILE; pot.y = FLOOR_Y; pot.onGround = true;
  crate.alive = true; crate.x = p.x + p.w + 0.4 * TILE; crate.y = FLOOR_Y; crate.onGround = true;
  rock.alive = true; rock.x = p.x + p.w + 0.5 * TILE; rock.y = FLOOR_Y; rock.onGround = true;
  eng.blood.length = 0;
  pressWhip(eng);
  runFor(eng, WHIP.duration);
  check('no blood from pot, crate, or rock', eng.blood.length === 0, `blood=${eng.blood.length}`);

  // Living player taking damage sprays blood.
  eng.blood.length = 0;
  eng.damagePlayer(p, 1);
  check('player damage sprays blood', eng.blood.length === CONFIG.blood.countPerHit, `blood=${eng.blood.length}`);
  const initialY = eng.blood[0].y;
  runFor(eng, 0.4);
  check('blood particles fall and stop on floor', eng.blood.every((b) => b.y >= initialY && b.y <= FLOOR_Y));
  runFor(eng, CONFIG.blood.lifetime + 0.2);
  check('blood particles fade out and expire', eng.blood.length === 0, `remaining=${eng.blood.length}`);

  // Particle cap.
  for (let i = 0; i < 40; i++) eng.damagePlayer({ ...p, hp: 100, alive: true }, 1);
  check('blood particle count respects cap', eng.blood.length <= CONFIG.blood.maxParticles,
    `count=${eng.blood.length} cap=${CONFIG.blood.maxParticles}`);
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
