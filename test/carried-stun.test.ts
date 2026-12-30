// Carried stunned/dead player sprite tests: a carried player shows the
// dedicated carried pose (sheet cell 33 = row 3, col 2 counting from 1),
// with stun birds only while alive and stunned. Dead overrides stunned.
// Run: npx rolldown test/carried-stun.test.ts --platform node -o test/.build/carried-stun.test.mjs && node test/.build/carried-stun.test.mjs

import { Engine } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { CONFIG } from '../src/game/config';
import { TILE, type PlayerState } from '../src/game/types';

const FLOOR_Y = CONFIG.groundTopRow * TILE;
const FS = 128; // char sheet: 2048 / 16

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

const IMGS: RenderImages = {
  player: { naturalWidth: 2048 } as HTMLImageElement,
  floor: { naturalWidth: 1536 } as HTMLImageElement,
  border: { naturalWidth: 1024 } as HTMLImageElement,
  caveman: { naturalWidth: 1024 } as HTMLImageElement,
  items: { naturalWidth: 2048 } as HTMLImageElement,
  blood: { naturalWidth: 1024 } as HTMLImageElement,
  bg: { naturalWidth: 512 } as HTMLImageElement,
  corpse: { naturalWidth: 128, naturalHeight: 128 } as HTMLImageElement,
};

interface DrawCall { img: unknown; sx: number; sy: number; sw: number; sh: number }

function render(eng: Engine): DrawCall[] {
  const draws: DrawCall[] = [];
  const ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    filter: 'none',
    setTransform() {}, fillRect() {}, strokeRect() {}, clearRect() {},
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, arc() {},
    translate() {}, scale() {}, rotate() {},
    drawImage(img: unknown, sx: number, sy: number, sw: number, sh: number) {
      draws.push({ img, sx, sy, sw, sh });
    },
  } as unknown as CanvasRenderingContext2D;
  renderScene(ctx, eng, IMGS, 1280, 720, 1, 0, 1);
  return draws;
}

const CARRIED = CONFIG.player.carriedStunFrame; // 33
const HELD = CONFIG.player.heldStillFrame; // 151
const cell = (idx: number) => ({ sx: (idx % 16) * FS, sy: Math.floor(idx / 16) * FS });
const BIRD_SY = CONFIG.stunBirdsRow * FS;
const hasCell = (draws: DrawCall[], img: HTMLImageElement, idx: number) => {
  const c = cell(idx);
  return draws.some(d => d.img === img && d.sx === c.sx && d.sy === c.sy);
};
const birdDraws = (draws: DrawCall[], img: HTMLImageElement) =>
  draws.filter(d => d.img === img && d.sy === BIRD_SY && d.sw === FS && d.sh === FS);

// Carrier = players[0]; carried = players[1] (the dummy PlayerState).
function setup(mutate: (p: PlayerState) => void, carried: boolean = true) {
  const eng = new Engine();
  const carrier = eng.players[0];
  const p = eng.players[1];
  carrier.x = 50 * TILE; carrier.y = FLOOR_Y; carrier.onGround = true;
  p.x = carrier.x; p.y = carrier.y; p.onGround = true;
  if (carried) carrier.held = p;
  mutate(p);
  return { eng, p, carrier };
}

console.log('Case 1: carried + stunned (alive) shows carried pose + birds');
{
  const { eng } = setup(p => { p.stunT = 1; });
  const draws = render(eng);
  check('carried pose cell drawn', hasCell(draws, IMGS.player, CARRIED));
  check('birds drawn above carried player', birdDraws(draws, IMGS.player).length > 0);
  check('held still frame NOT drawn', !hasCell(draws, IMGS.player, HELD));
}

console.log('Case 2: carried + dead shows carried pose, NO birds');
{
  const { eng } = setup(p => { p.alive = false; p.stunT = 0; });
  const draws = render(eng);
  check('carried pose cell drawn', hasCell(draws, IMGS.player, CARRIED));
  check('no birds for dead carried', birdDraws(draws, IMGS.player).length === 0);
  check('corpse image NOT drawn', !draws.some(d => d.img === IMGS.corpse));
}

console.log('Case 3: dying while carried switches to carried pose, drops birds');
{
  const { eng, p } = setup(p => { p.stunT = 1; });
  const before = render(eng);
  check('alive+stunned carried has birds', birdDraws(before, IMGS.player).length > 0);
  p.alive = false;
  const after = render(eng);
  check('dead carried still shows carried pose', hasCell(after, IMGS.player, CARRIED));
  check('birds gone after death', birdDraws(after, IMGS.player).length === 0);
}

console.log('Case 4: carried + recovered (stun over) shows hands-up frame, no birds');
{
  const { eng } = setup(p => { p.stunT = 0; });
  const draws = render(eng);
  check('held still frame drawn', hasCell(draws, IMGS.player, HELD));
  check('carried pose NOT drawn', !hasCell(draws, IMGS.player, CARRIED));
  check('no birds', birdDraws(draws, IMGS.player).length === 0);
}

console.log('Case 5: NOT carried keeps existing behaviour');
{
  // Thrown-equivalent: stunned, airborne, not held -> corpse air cell + birds.
  const { eng, p, carrier } = setup(p => { p.stunT = 1; p.onGround = false; }, false);
  carrier.held = null;
  const draws = render(eng);
  const airCell = CONFIG.dummyCorpseAirCell[1] * 16 + CONFIG.dummyCorpseAirCell[0];
  check('airborne stunned uses corpse air cell', hasCell(draws, IMGS.player, airCell));
  check('birds still drawn when not carried', birdDraws(draws, IMGS.player).length > 0);
  check('carried pose NOT drawn', !hasCell(draws, IMGS.player, CARRIED));

  // Dead, not carried, not thrown -> corpse image.
  const d2 = setup(p => { p.alive = false; }, false);
  const draws2 = render(d2.eng);
  check('dead uncarried uses corpse image', draws2.some(d => d.img === IMGS.corpse));
  check('carried pose NOT drawn for uncarried dead', !hasCell(draws2, IMGS.player, CARRIED));

  // Dead + thrown flight -> sheet corpse cells, not the PNG.
  const d3 = setup(p => { p.alive = false; p.onGround = false; }, false);
  (d3.eng as any).thrownEntities.set(d3.p, {
    throwerId: 0, bounceCount: 0, body: true, throwerCleared: false, hasLanded: false,
  });
  const draws3 = render(d3.eng);
  check('dead thrown uses sheet corpse cell', hasCell(draws3, IMGS.player, airCell));
  check('dead thrown does NOT use corpse image', !draws3.some(d => d.img === IMGS.corpse));
}

console.log(failures === 0 ? 'ALL TESTS PASSED' : `${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
