// Tests for shop type weights, full measured pools, repeat rates, prices,
// sign icons, and world/held item + price tag rendering across all 35 item types.
// Run: npx rolldown test/shop-stock.test.ts --platform node -o test/.build/shop-stock.test.mjs && node test/.build/shop-stock.test.mjs

import { CONFIG } from '../src/game/config';
import { Engine } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { ShopSystem } from '../src/game/shop/shopSystem';
import {
  computeShopItemPrice,
  PET_SHOP_MOUNTS,
  PET_SHOP_PETS,
  rollShopStock,
  rollShopType,
  SHOP_ITEMS_WITHOUT_GAMEPLAY,
  SHOP_POOL_WEIGHTS,
  SHOP_REPEAT_CHANCE,
  SHOP_TYPES,
} from '../src/game/shop/stock';
import type { ShopItemId, ShopType } from '../src/game/shop/types';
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

const ALL_ITEM_IDS = Object.keys(CONFIG.shop.itemSpecs) as ShopItemId[];

console.log('1. Shop type weights & spawnChance config');
{
  const w = CONFIG.shop.typeWeights;
  check(
    'typeWeights match spec (40,32,30,29,29,29,18)',
    w.hired_hand === 40 &&
      w.clothing === 32 &&
      w.weapon === 30 &&
      w.general === 29 &&
      w.specialty === 29 &&
      w.dice === 29 &&
      w.pets === 18,
  );
  check('spawnChance defaults to 1', CONFIG.shop.spawnChance === 1);

  const trials = 10000;
  const counts: Record<ShopType, number> = {
    hired_hand: 0,
    clothing: 0,
    weapon: 0,
    general: 0,
    specialty: 0,
    dice: 0,
    pets: 0,
  };
  const rng = seeded(0x717e01);
  for (let i = 0; i < trials; i++) counts[rollShopType(rng)]++;
  const totalWeight = Object.values(w).reduce((a, b) => a + b, 0);
  for (const t of SHOP_TYPES) {
    const expected = w[t] / totalWeight;
    const got = counts[t] / trials;
    check(
      `shopType ${t} frequency ~${(expected * 100).toFixed(1)}%`,
      Math.abs(got - expected) < 0.015,
      `got=${(got * 100).toFixed(2)}%`,
    );
  }
}

console.log('2. Full measured pools & prices');
{
  check('general has 7 items', SHOP_POOL_WEIGHTS.general.length === 7);
  check('clothing has 8 items', SHOP_POOL_WEIGHTS.clothing.length === 8);
  check('weapon has 12 items', SHOP_POOL_WEIGHTS.weapon.length === 12);
  check('specialty has 14 items', SHOP_POOL_WEIGHTS.specialty.length === 14);
  check('dice has 25 Overlunky items', SHOP_POOL_WEIGHTS.dice.length === 25);
  check('all 35 itemIds have specs and prices', ALL_ITEM_IDS.length === 35);
  check('non-gameplay items catalogued (31)', SHOP_ITEMS_WITHOUT_GAMEPLAY.length === 31);

  const clothingPresent = SHOP_POOL_WEIGHTS.clothing.find(e => e.itemId === 'present');
  const clothingCape = SHOP_POOL_WEIGHTS.clothing.find(e => e.itemId === 'cape');
  check(
    'clothing present weight is 0.25 vs 1 for others',
    clothingPresent?.weight === 0.25 && clothingCape?.weight === 1,
  );
  check(
    'prices follow base + levelsCompleted * perLevel',
    computeShopItemPrice('bombBag', 0) === 2250 &&
      computeShopItemPrice('bombBag', 3) === 3000 &&
      computeShopItemPrice('shotgun', 0) === 13500 &&
      computeShopItemPrice('shotgun', 2) === 16500 &&
      computeShopItemPrice('cape', 0) === 10800 &&
      computeShopItemPrice('jetpack', 0) === 18000 &&
      computeShopItemPrice('powerpack', 0) === 16000,
  );
}

console.log('3. Repeat rates & special shop types (4000 seeded trials each)');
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
    let always4 = true;
    const allowed = new Set(SHOP_POOL_WEIGHTS[shopType].map(e => e.itemId));
    for (let i = 0; i < trials; i++) {
      const items = rollShopStock(shopType, rng, 4);
      if (items.length !== 4) always4 = false;
      if (items.some(id => !allowed.has(id))) onlyFromPool = false;
      const dupCount = items.length - new Set(items).size;
      if (dupCount > 1) atMostOneRepeat = false;
      if (dupCount > 0) repeats++;
    }
    const rate = repeats / trials;
    check(`${shopType} fills all 4 slots`, always4);
    check(`${shopType} stocks only from its own pool`, onlyFromPool);
    check(`${shopType} has at most 1 repeated item`, atMostOneRepeat);
    check(
      `${shopType} repeat rate matches ~${(expectedRate * 100).toFixed(0)}%`,
      expectedRate === 0 ? repeats === 0 : Math.abs(rate - expectedRate) < 0.03,
      `got=${(rate * 100).toFixed(2)}% expected=${(expectedRate * 100).toFixed(0)}%`,
    );
    check(`${shopType} config repeat chance constant matches`, SHOP_REPEAT_CHANCE[shopType] === expectedRate);
  }

  // Pet, Hired Hand, Dice House
  const rng = seeded(99);
  let petsOk = true;
  const seenPets = new Set<ShopItemId>();
  const seenMounts = new Set<ShopItemId>();
  for (let i = 0; i < 200; i++) {
    const pets = rollShopStock('pets', rng);
    if (
      pets.length !== 4 ||
      pets[0] !== 'ropePile' ||
      pets[1] !== 'ropePile' ||
      !PET_SHOP_PETS.includes(pets[2]) ||
      !PET_SHOP_MOUNTS.includes(pets[3])
    ) {
      petsOk = false;
    } else {
      seenPets.add(pets[2]);
      seenMounts.add(pets[3]);
    }
  }
  check(
    'pets stocks 2 Rope Piles + 1 chosen pet + 1 mount',
    petsOk && seenPets.size === 3 && seenMounts.size === 3,
  );

  const hhAllowed = new Set(SHOP_POOL_WEIGHTS.clothing.map(e => e.itemId));
  const diceAllowed = new Set(SHOP_POOL_WEIGHTS.dice.map(e => e.itemId));
  let hhOk = true;
  let diceOk = true;
  for (let i = 0; i < 300; i++) {
    const hh = rollShopStock('hired_hand', rng);
    if (hh.length !== 2 || hh[0] !== 'hiredHand' || !hhAllowed.has(hh[1])) hhOk = false;
    const dice = rollShopStock('dice', rng);
    if (dice.length !== 1 || !diceAllowed.has(dice[0])) diceOk = false;
  }
  check('hired_hand stocks 1 hiredHand + 1 clothing item', hhOk);
  check('dice stocks 1 prize item from full Overlunky list', diceOk);
}

console.log('4. Room stock placement & non-shop props isolation');
{
  const eng = new Engine(777);
  const room = eng.shop.rooms[0];
  check(
    'seeded engine shop rolls valid type and stocks items with prices & flags',
    SHOP_TYPES.includes(room.shopType) &&
      room.stock.length >= 1 &&
      room.stock.every(
        it =>
          it.kind === 'shopItem' &&
          it.isShopItem === true &&
          !it.bought &&
          it.price === computeShopItemPrice(it.itemId) &&
          it.ty === 31,
      ),
  );
  check(
    'shop items do not pollute engine.props',
    eng.props.every(p => !('isShopItem' in p)),
  );
}

console.log('5. Sign icon frames, shop sprites & price tag rendering across all 7 shop types');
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
  for (const t of SHOP_TYPES) {
    const [cx, cy] = CONFIG.shop.signIconCells[t];
    const frame = cy * 10 + cx;
    check(`${t} sign icon frame = ${expectedFrames[t]} ([${cx},${cy}])`, frame === expectedFrames[t]);
  }

  for (const t of SHOP_TYPES) {
    const eng = new Engine(12345);
    const custom = new ShopSystem(eng.level.w, eng.level.h);
    const room = custom.placeRoom(eng.level, 'shop', 63, 25, 'left', seeded(101), t);
    (eng as unknown as { shop: ShopSystem }).shop = custom;
    eng.camX = 54 * TILE;
    eng.prevCamX = eng.camX;
    eng.camY = 22.75 * TILE;
    eng.prevCamY = eng.camY;

    const shopEntities: Partial<Record<ShopItemId, HTMLImageElement>> = {};
    for (const [id, spec] of Object.entries(CONFIG.shop.itemSpecs)) {
      if (spec.spriteUrl) shopEntities[id as ShopItemId] = { naturalWidth: 128, naturalHeight: 128 } as HTMLImageElement;
    }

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
      shopEntities,
    };

    const draws: Array<{ img: unknown; sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number }> = [];
    const texts: string[] = [];
    const ctx = {
      canvas: { width: 1280, height: 720 },
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      filter: 'none',
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      lineJoin: 'miter',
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
      fillText(txt: string) {
        texts.push(txt);
      },
      strokeText() {},
      measureText: () => ({ width: 50, actualBoundingBoxAscent: 12, actualBoundingBoxDescent: 4 }),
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
    check(`${t} draws sign icon [${icx},${icy}] on board`, signBoardIdx >= 0 && signIconIdx > signBoardIdx);

    const allStockDrawn = room.stock.every(st => {
      const sp = CONFIG.shop.itemSpecs[st.itemId];
      if (sp.cell) {
        const cs = CONFIG.itemsCellPx;
        return draws.some(d => d.img === images.items && d.sx === sp.cell![0] * cs && d.sy === sp.cell![1] * cs);
      }
      return draws.some(d => d.img === shopEntities[st.itemId]);
    });
    check(`${t} draws all ${room.stock.length} stocked item sprites`, allStockDrawn);

    const allPricesDrawn = room.stock.every(st => texts.includes(`$${st.price.toLocaleString('en-US')}`));
    check(`${t} draws price tags for all unbought items`, allPricesDrawn);
  }
}

console.log(failures === 0 ? 'ALL SHOP STOCK & SIGN TESTS PASSED' : `${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
