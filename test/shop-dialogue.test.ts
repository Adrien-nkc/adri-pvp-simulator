// Tests for the idle shopkeeper sprite and welcome dialogue banner:
// name list, mirroring/facing, enter/exit/timeout lifecycle, exact hud_text.png
// crop coordinates, aspect-ratio banner sizing, tail mirroring, and italic FiraSans text.
// Run: npx rolldown test/shop-dialogue.test.ts --platform node -o test/.build/shop-dialogue.test.mjs && node test/.build/shop-dialogue.test.mjs

import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { ShopSystem } from '../src/game/shop/shopSystem';
import {
  formatShopWelcome,
  SHOP_TYPE_NAMES,
  SHOP_WELCOME_TEMPLATE,
  SHOPKEEPER_NAMES,
} from '../src/game/shop/strings';
import { TILE } from '../src/game/types';

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

interface DrawCall {
  img: unknown;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  scaleX: number;
  tx: number;
  ty: number;
}

interface TextCall {
  text: string;
  x: number;
  y: number;
  font: string;
  fillStyle: string;
  textAlign: string;
  textBaseline: string;
}

function makeImages(): RenderImages {
  return {
    player: { naturalWidth: 2048 } as HTMLImageElement,
    floor: { naturalWidth: 1536 } as HTMLImageElement,
    border: { naturalWidth: 1024 } as HTMLImageElement,
    caveman: { naturalWidth: 1024 } as HTMLImageElement,
    items: { naturalWidth: 2048 } as HTMLImageElement,
    blood: { naturalWidth: 1024 } as HTMLImageElement,
    bg: { naturalWidth: 512 } as HTMLImageElement,
    floorWood: { naturalWidth: 1280 } as HTMLImageElement,
    shopkeeper: { naturalWidth: 768 } as HTMLImageElement,
    hudText: { naturalWidth: 1024 } as HTMLImageElement,
  };
}

function recordRender(eng: Engine, images: RenderImages, cw = 1280, ch = 720, dpr = 1) {
  const draws: DrawCall[] = [];
  const texts: TextCall[] = [];
  let tx = 0;
  let ty = 0;
  let sx = 1;
  let sy = 1;
  const stack: Array<{ tx: number; ty: number; sx: number; sy: number }> = [];

  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    filter: 'none',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    setTransform(a = 1, _b = 0, _c = 0, d = 1, e = 0, f = 0) {
      sx = a;
      sy = d;
      tx = e;
      ty = f;
    },
    save() {
      stack.push({ tx, ty, sx, sy });
    },
    restore() {
      const s = stack.pop();
      if (s) {
        tx = s.tx;
        ty = s.ty;
        sx = s.sx;
        sy = s.sy;
      }
    },
    beginPath() {},
    rect() {},
    arc() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    clip() {},
    translate(x: number, y: number) {
      tx += x * sx;
      ty += y * sy;
    },
    scale(x: number, y: number) {
      sx *= x;
      sy *= y;
    },
    rotate() {},
    fill() {},
    stroke() {},
    fillRect() {},
    strokeRect() {},
    fillText(text: string, x: number, y: number) {
      texts.push({
        text,
        x,
        y,
        font: this.font,
        fillStyle: this.fillStyle,
        textAlign: this.textAlign,
        textBaseline: this.textBaseline,
      });
    },
    measureText: () => ({ width: 0 }),
    drawImage(
      img: unknown,
      a: number,
      b: number,
      c: number,
      d: number,
      dx?: number,
      dy?: number,
      dw?: number,
      dh?: number,
    ) {
      if (dx === undefined) {
        draws.push({ img, sx: 0, sy: 0, sw: 0, sh: 0, dx: a, dy: b, dw: c, dh: d, scaleX: sx, tx, ty });
      } else {
        draws.push({ img, sx: a, sy: b, sw: c, sh: d, dx, dy: dy!, dw: dw!, dh: dh!, scaleX: sx, tx, ty });
      }
    },
  } as unknown as CanvasRenderingContext2D;

  renderScene(ctx, eng, images, cw, ch, dpr, 0, 1);
  return { draws, texts };
}

console.log('1. Strings & shopkeeper name list');
{
  check('welcome template matches strings00.str:1791', SHOP_WELCOME_TEMPLATE === "Welcome to %ls's %ls!");
  check('name list includes Sparky, Cosmo, Ali, Ziggy, Ear, Earl (29 verbatim lines)',
    SHOPKEEPER_NAMES.length === 29 &&
      SHOPKEEPER_NAMES.includes('Sparky') &&
      SHOPKEEPER_NAMES.includes('Cosmo') &&
      SHOPKEEPER_NAMES.includes('Ali') &&
      SHOPKEEPER_NAMES.includes('Ziggy') &&
      SHOPKEEPER_NAMES.includes('Ear') &&
      SHOPKEEPER_NAMES.includes('Earl'),
  );
  check('shop type names match strings00.str:1796-1802',
    SHOP_TYPE_NAMES.general === 'General Store' &&
      SHOP_TYPE_NAMES.clothing === 'Clothing Shop' &&
      SHOP_TYPE_NAMES.weapon === 'Weapon Shop' &&
      SHOP_TYPE_NAMES.specialty === 'Specialty Shop' &&
      SHOP_TYPE_NAMES.hired_hand === 'Hired Hands Shop' &&
      SHOP_TYPE_NAMES.pets === 'Pets Shop' &&
      SHOP_TYPE_NAMES.dice === 'Dice House',
  );
  check(
    'formatShopWelcome produces exact example string',
    formatShopWelcome('Sparky', 'general') === "Welcome to Sparky's General Store!",
  );
}

console.log('2. Shopkeeper placement, mirroring, and name determinism');
{
  const e1 = new Engine(42);
  const e2 = new Engine(42);
  const r1 = e1.shop.rooms[0];
  const r2 = e2.shop.rooms[0];
  check('shopkeeper spawned at mirrored $ marker (70,31) facing left (-1)',
    r1.shopkeeper !== null &&
      r1.shopkeeper.tx === 70 &&
      r1.shopkeeper.ty === 31 &&
      r1.shopkeeper.facing === -1,
    JSON.stringify(r1.shopkeeper),
  );
  check('same seed gives same shopkeeper name (fixed for the level)',
    r1.shopkeeper?.name === r2.shopkeeper?.name &&
      SHOPKEEPER_NAMES.includes(r1.shopkeeper!.name),
  );

  // Check unmirrored 'right' shop places shopkeeper facing right (+1)
  const rightShop = new ShopSystem(20, 20);
  const lvl = { w: 20, h: 20, solid: new Uint8Array(400), material: new Array<string>(400).fill('brown') };
  const rightRoom = rightShop.placeRoom(lvl, 'shop', 0, 0, 'right', () => 0.7);
  check('unmirrored shopkeeper at (2,6) facing right (+1)',
    rightRoom.shopkeeper !== null &&
      rightRoom.shopkeeper.tx === 2 &&
      rightRoom.shopkeeper.ty === 6 &&
      rightRoom.shopkeeper.facing === 1,
    JSON.stringify(rightRoom.shopkeeper),
  );
}

console.log('3. Welcome dialogue lifecycle (enter once, timeout, leave)');
{
  const eng = new Engine(12345);
  const p = eng.players[0];
  const room = eng.shop.rooms[0];
  const expectedText = formatShopWelcome(room.shopkeeper!.name, room.shopType);
  // +2: 1 frame to latch raw transition (rawT = 0) + 1 frame past IEEE-754 sum (15/60 = 0.24999999999999997).
  const enterTicks = Math.ceil(CONFIG.shop.audio.enterDelaySeconds / FIXED_DT) + 2;
  const exitTicks = Math.ceil(CONFIG.shop.audio.exitDelaySeconds / FIXED_DT) + 2;

  check('dialogue initially hidden', eng.shop.activeDialogue === null);

  // Move inside shop and wait past enter debounce
  p.x = 66.5 * TILE - p.w / 2;
  p.y = 32 * TILE;
  p.prevX = p.x;
  p.prevY = p.y;
  p.onGround = true;
  for (let i = 0; i < enterTicks; i++) eng.update(FIXED_DT);
  check('dialogue appears on shop entry with formatted welcome text',
    eng.shop.activeDialogue !== null && eng.shop.activeDialogue.text === expectedText,
    eng.shop.activeDialogue?.text ?? 'null',
  );

  // Advance past auto-hide duration while still inside -> hides and does NOT re-trigger
  const hideTicks = Math.ceil(CONFIG.shop.dialogue.durationSeconds / FIXED_DT) + 5;
  for (let i = 0; i < hideTicks; i++) eng.update(FIXED_DT);
  check('dialogue hides after timeout and does not re-trigger while staying inside',
    eng.shop.activeDialogue === null,
  );

  // Leave shop, then re-enter -> shows again
  p.x = 50 * TILE;
  p.y = 32 * TILE;
  for (let i = 0; i < exitTicks; i++) eng.update(FIXED_DT);
  p.x = 66.5 * TILE - p.w / 2;
  for (let i = 0; i < enterTicks; i++) eng.update(FIXED_DT);
  check('re-entering shop shows dialogue again', eng.shop.activeDialogue?.text === expectedText);

  // Leave shop before timeout -> hides on exit
  p.x = 50 * TILE;
  for (let i = 0; i < exitTicks; i++) eng.update(FIXED_DT);
  check('leaving shop hides active dialogue', eng.shop.activeDialogue === null);
}

console.log('4. Shopkeeper and dialogue rendering (banner, tail join, mirroring, italic FiraSans)');
{
  const eng = new Engine(12345);
  const imgs = makeImages();
  const room = eng.shop.rooms[0];

  // Camera showing the shop with shopkeeper (x=70.5) on the RIGHT side of viewport
  eng.camX = 54 * TILE;
  eng.prevCamX = eng.camX;
  eng.camY = 22.75 * TILE;
  eng.prevCamY = eng.camY;
  eng.shop.onEnterShop(66.5 * TILE, 32 * TILE);

  const rRight = recordRender(eng, imgs, 1280, 720, 1);
  const skDraw = rRight.draws.find(d => d.img === imgs.shopkeeper);
  check('shopkeeper idle cell (0,0) drawn facing left (scaleX < 0)',
    !!skDraw && skDraw.sx === 0 && skDraw.sy === 0 && skDraw.sw === 128 && skDraw.sh === 128 && skDraw.scaleX < 0,
    JSON.stringify(skDraw),
  );
  // Check feet align with floor y = 32 * TILE (skDraw.ty is screen y: (worldY - camY) * scale)
  const skSize = CONFIG.shop.shopkeeperSpriteTiles * TILE;
  const skPad = CONFIG.shop.shopkeeperBottomPadPx * (skSize / CONFIG.shop.shopkeeperCellPx);
  const skOpaqueBottomScreen = skDraw ? skDraw.ty + skSize - skPad : -1;
  const expectedFloorScreen = (32 * TILE - eng.camY) * (1280 / eng.viewW);
  check('shopkeeper opaque feet rest flush on floor y=32*TILE',
    Math.abs(skOpaqueBottomScreen - expectedFloorScreen) < 0.01,
    `got=${skOpaqueBottomScreen} exp=${expectedFloorScreen}`,
  );

  const htDraws = rRight.draws.filter(d => d.img === imgs.hudText);
  check('hud_text drawn twice (banner + left tail)', htDraws.length === 2, `got=${htDraws.length}`);
  const [banner, tail] = htDraws;
  check('banner crop matches measured (0,3,1021,118)',
    banner.sx === 0 && banner.sy === 3 && banner.sw === 1021 && banner.sh === 118,
  );
  check('banner is ~80% viewport width, centered, aspect preserved',
    Math.abs(banner.dw - 1280 * 0.8) < 0.5 &&
      Math.abs(banner.dx + banner.dw / 2 - 640) < 0.5 &&
      Math.abs(banner.dw / banner.dh - 1021 / 118) < 0.01,
    `dw=${banner.dw} dh=${banner.dh} dx=${banner.dx}`,
  );
  check('left tail crop matches measured (35,282,46,62), unflipped when shopkeeper is on right',
    tail.sx === 35 && tail.sy === 282 && tail.sw === 46 && tail.sh === 62 && tail.scaleX > 0,
    JSON.stringify(tail),
  );
  // Check tail bottom overlaps banner top outline (lands at row 13 of banner)
  const sc = banner.dw / 1021;
  const expectedTailBottom = banner.dy + 13 * sc;
  const actualTailBottom = tail.ty + tail.dh;
  check('tail bottom meets banner parchment top (row 13)',
    Math.abs(actualTailBottom - expectedTailBottom) < 0.5,
    `actual=${actualTailBottom.toFixed(2)} expected=${expectedTailBottom.toFixed(2)}`,
  );

  const dlgText = rRight.texts.find(t => t.text === formatShopWelcome(room.shopkeeper!.name, room.shopType));
  check('welcome text centered, dark, italic FiraSans',
    !!dlgText &&
      dlgText.textAlign === 'center' &&
      dlgText.textBaseline === 'middle' &&
      dlgText.font.includes('italic') &&
      dlgText.font.includes('FiraSans') &&
      Math.abs(dlgText.x - 640) < 0.5 &&
      Math.abs(dlgText.y - (banner.dy + banner.dh / 2)) < 0.5,
    JSON.stringify(dlgText),
  );

  // Move camera right so shopkeeper (x=70.5) is LEFT of screen center (camX = 65 -> center 75)
  eng.camX = 65 * TILE;
  eng.prevCamX = eng.camX;
  const rLeft = recordRender(eng, imgs, 1280, 720, 1);
  const tailLeft = rLeft.draws.filter(d => d.img === imgs.hudText)[1];
  check('tail mirrored (scaleX < 0) when shopkeeper is left of banner center',
    !!tailLeft && tailLeft.scaleX < 0,
    JSON.stringify(tailLeft),
  );
}

console.log(failures === 0 ? 'ALL SHOP DIALOGUE TESTS PASSED' : `${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
