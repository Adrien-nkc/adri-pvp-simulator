// Tests for shop stock pools, weights, repeat rates, prices, missing-item audit,
// and DECORATION_SHOPSIGNICON rendering on the wooden shop sign board.
// Run: npx rolldown test/shop-stock.test.ts --platform node -o test/.build/shop-stock.test.mjs && node test/.build/shop-stock.test.mjs

import { CONFIG } from '../src/game/config';
import { Engine } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { ShopSystem } from '../src/game/shop/shopSystem';
import {
  computeShopItemPrice,
  rollShopStock,
  SHOP_MISSING_ITEMS_BY_TYPE,
  SHOP_POOL_WEIGHTS,
  SHOP_REPEAT_CHANCE,
  type ShopItemId,
} from '../src/game/shop/stock';
import type { ShopType } from '../src/game/shop/types';
import { TILE } from '../src/game/types';

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const VALID_ITEMS = new Set<ShopItemId>(['bombBag', 'ropePile', 'bombBox', 'shotgun', 'present']);
const ALL_TYPES: ShopType[] = ['general', 'clothing', 'weapon', 'specialty', 'pets', 'hired_hand', 'dice'];

console.log('1. Pools, existing-only enforcement, and prices');
{
  for (const t of ALL_TYPES) {
    const pool = SHOP_POOL_WEIGHTS[t];
    check(
      `${t} pool contains only existing items`,
      pool.every(e => VALID_ITEMS.has(e.itemId)),
    );
  }
  const clothingPresent = SHOP_POOL_WEIGHTS.clothing.find(e => e.itemId === 'present');
  const clothingRope = SHOP_POOL_WEIGHTS.clothing.find(e => e.itemId === 'ropePile');
  check(
    'clothing present weight is 0.25 vs 1 for others',
    clothingPresent?.weight === 0.25 && clothingRope?.weight === 1,
  );
  check(
    'missing items documented for all 7 shop types',
    ALL_TYPES.every(t => SHOP_MISSING_ITEMS_BY_TYPE[t].length > 0),
  );
  check(
    'prices match base + levelsCompleted * perLevel',
    computeShopItemPrice('bombBag', 0) === 2250 &&
      computeShopItemPrice('bombBag', 3) === 3000 &&
      computeShopItemPrice('ropePile', 0) === 2250 &&
      computeShopItemPrice('bombBox', 0) === 2250 &&
      computeShopItemPrice('shotgun', 0) === 13500 &&
      computeShopItemPrice('shotgun', 2) === 16500 &&
      computeShopItemPrice('present', 0) === 8000 &&
      computeShopItemPrice('present', 1) === 8800,
  );
}

console.log('2. Repeat rates & special shop types (4000 seeded trials each)');
{
  const trials = 4000;
  for (const [shopType, expectedRate] of [
    ['specialty', 0],
    ['weapon', 0.17],
    ['clothing', 0.16],
    ['general', 0.48],
  ] as const) {
    const rng = seeded(0xabc000 + shopType.length * 17);
    let repeats = 0;
    let onlyFromPool = true;
    let atMostOneRepeat = true;
    const allowed = new Set(SHOP_POOL_WEIGHTS[shopType].map(e => e.itemId));
    for (let i = 0; i < trials; i++) {
      const items = rollShopStock(shopType, rng, 4);
      if (items.some(id => !allowed.has(id))) onlyFromPool = false;
      const dupCount = items.length - new Set(items).size;
      if (dupCount > 1) atMostOneRepeat = false;
      if (dupCount > 0) repeats++;
    }
    const rate = repeats / trials;
    check(`${shopType} stocks only from its own pool`, onlyFromPool);
    check(`${shopType} has at most 1 repeated item`, atMostOneRepeat);
    check(
      `${shopType} repeat rate matches ~${(expectedRate * 100).toFixed(0)}%`,
      expectedRate === 0 ? repeats === 0 : Math.abs(rate - expectedRate) < 0.03,
      `got=${(rate * 100).toFixed(2)}% expected=${(expectedRate * 100).toFixed(0)}%`,
    );
    check(
      `${shopType} config repeat chance constant matches`,
      SHOP_REPEAT_CHANCE[shopType] === expectedRate,
    );
  }

  // Pet, Hired Hand, Dice House
  const rng = seeded(99);
  for (let i = 0; i < 20; i++) {
    const pets = rollShopStock('pets', rng);
    if (pets.length !== 2 || pets[0] !== 'ropePile' || pets[1] !== 'ropePile') {
      check('pets always stocks 2 Rope Piles', false, JSON.stringify(pets));
      break;
    }
  }
  check('pets always stocks 2 Rope Piles', true);

  const hhAllowed = new Set(SHOP_POOL_WEIGHTS.clothing.map(e => e.itemId));
  const diceAllowed = new Set<ShopItemId>(['bombBag', 'bombBox', 'ropePile', 'shotgun']);
  const diceCounts: Record<string, number> = { bombBag: 0, bombBox: 0, ropePile: 0, shotgun: 0 };
  let hhOk = true;
  let diceOk = true;
  for (let i = 0; i < 400; i++) {
    const hh = rollShopStock('hired_hand', rng);
    if (hh.length !== 1 || !hhAllowed.has(hh[0])) hhOk = false;
    const dice = rollShopStock('dice', rng);
    if (dice.length !== 1 || !diceAllowed.has(dice[0])) diceOk = false;
    else diceCounts[dice[0]]++;
  }
  check('hired_hand stocks 1 clothing item', hhOk);
  check(
    'dice stocks 1 prize item from Overlunky existing subset (no Present)',
    diceOk && Object.values(diceCounts).every(c => c > 0),
    JSON.stringify(diceCounts),
  );
}

console.log('3. Room stock placement & isShopItem flag');
{
  const eng = new Engine(777);
  const room = eng.shop.rooms[0];
  check(
    'general room stocks 4 shop items with valid prices & flags',
    room.shopType === 'general' &&
      room.stock.length === 4 &&
      room.stock.every(
        it =>
          it.isShopItem === true &&
          VALID_ITEMS.has(it.itemId) &&
          it.price === computeShopItemPrice(it.itemId) &&
          it.ty === 31,
      ),
    JSON.stringify(room.stock),
  );
  check(
    'general items placed at x=69,68,67,66 (slot 0 on S marker)',
    room.stock.map(it => it.tx).join(',') === '69,68,67,66',
    room.stock.map(it => it.tx).join(','),
  );
  check(
    'mirrored room has shop items distinct from engine.props (non-shop items untouched)',
    eng.props.every(p => !('isShopItem' in p)),
  );
}

console.log('4. Sign icon frame mapping & rendering');
{
  const expectedFrames: Record<ShopType, number> = {
    general: 86,
    weapon: 87,
    specialty: 88,
    pets: 89,
    dice: 96,
    clothing: 97,
    hired_hand: 98,
  };
  for (const t of ALL_TYPES) {
    const [cx, cy] = CONFIG.shop.signIconCells[t];
    const frame = cy * 10 + cx;
    check(`${t} sign icon frame = ${expectedFrames[t]} ([${cx},${cy}])`, frame === expectedFrames[t]);
  }

  for (const t of ALL_TYPES) {
    const eng = new Engine(12345);
    eng.shop.rooms.length = 0;
    const custom = new ShopSystem(eng.level.w, eng.level.h);
    const room = custom.placeRoom(eng.level, 'shop', 63, 25, 'left', seeded(101), t);
    (eng as unknown as { shop: ShopSystem }).shop = custom;
    eng.camX = 54 * TILE;
    eng.prevCamX = eng.camX;
    eng.camY = 22.75 * TILE;
    eng.prevCamY = eng.camY;

    const images: RenderImages = {
      player: { naturalWidth: 2048 } as HTMLImageElement,
      floor: { naturalWidth: 1536 } as HTMLImageElement,
      border: { naturalWidth: 1024 } as HTMLImageElement,
      caveman: { naturalWidth: 1024 } as HTMLImageElement,
      items: { naturalWidth: 2048 } as HTMLImageElement,
      blood: { naturalWidth: 1024 } as HTMLImageElement,
      bg: { naturalWidth: 512 } as HTMLImageElement,
      floorWood: { naturalWidth: 1280 } as HTMLImageElement,
      shopkeeper: { naturalWidth: 768 } as HTMLImageElement,
    };

    const draws: Array<{ img: unknown; sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number }> = [];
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
      setTransform() {},
      save() {},
      restore() {},
      beginPath() {},
      rect() {},
      arc() {},
      moveTo() {},
      lineTo() {},
      closePath() {},
      clip() {},
      translate() {},
      scale() {},
      rotate() {},
      fill() {},
      stroke() {},
      fillRect() {},
      strokeRect() {},
      fillText() {},
      measureText: () => ({ width: 0 }),
      drawImage(img: unknown, sx: number, sy: number, sw: number, sh: number, dx?: number, dy?: number, dw?: number, dh?: number) {
        if (dx === undefined) draws.push({ img, sx: 0, sy: 0, sw: 0, sh: 0, dx: sx, dy: sy, dw: sw, dh: sh });
        else draws.push({ img, sx, sy, sw, sh, dx, dy: dy!, dw: dw!, dh: dh! });
      },
    } as unknown as CanvasRenderingContext2D;

    renderScene(ctx, eng, images, 1280, 720, 1, 0, 1);

    const [icx, icy] = CONFIG.shop.signIconCells[t];
    const woodCs = CONFIG.shop.woodCellPx;
    const signBoardIdx = draws.findIndex(
      d => d.img === images.floorWood && d.sx === 4 * woodCs && d.sy === 8 * woodCs && d.sw === 2 * woodCs && d.sh === 2 * woodCs,
    );
    const signIconIdx = draws.findIndex(
      d =>
        d.img === images.floorWood &&
        Math.floor(d.sx / woodCs) === icx &&
        Math.floor(d.sy / woodCs) === icy &&
        d.sw < woodCs * 1.1,
    );
    check(
      `${t} draws sign icon [${icx},${icy}] on top of wooden sign board`,
      signBoardIdx >= 0 && signIconIdx > signBoardIdx,
      `board=${signBoardIdx} icon=${signIconIdx}`,
    );

    const itemDraws = draws.filter(d => d.img === images.items);
    const allStockDrawn = room.stock.every(st => {
      const sp = CONFIG.shop.itemSprites[st.itemId];
      const cs = CONFIG.itemsCellPx;
      return itemDraws.some(d => d.sx === sp.cell[0] * cs && d.sy === sp.cell[1] * cs);
    });
    check(`${t} draws all ${room.stock.length} stocked item sprites`, allStockDrawn);
  }
}

console.log(failures === 0 ? 'ALL SHOP STOCK & SIGN TESTS PASSED' : `${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
