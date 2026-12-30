// Tests for Shop Phase 3: per-player starting money ($20,000), top-right HUD,
// buying with ";" (exact money, one short, double press, rebuy, nothing in range),
// inventory grants (bombBag/bombBox/ropePile), carryable non-inventory items, and unimplemented carryables.
// Run: npx rolldown test/shop-buying.test.ts --platform node -o test/.build/shop-buying.test.mjs && node test/.build/shop-buying.test.mjs

import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import type { ShopItemId, ShopStockItem } from '../src/game/shop/types';
import { TILE } from '../src/game/types';

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function clearShopWithItem(itemId: ShopItemId, seed = 100): { eng: Engine; item: ShopStockItem } {
  const eng = new Engine(seed);
  eng.enemies.length = 0;
  for (const pr of eng.props) pr.alive = false;
  const room = eng.shop.rooms[0];
  room.stock.length = 0;
  const spec = CONFIG.shop.itemSpecs[itemId];
  const pr = CONFIG.shop.itemPrices[itemId];
  const tx = 67;
  const ty = 31;
  const w = spec.halfW * 2 * TILE;
  const h = spec.halfH * 2 * TILE;
  const x = (tx + 0.5) * TILE - w / 2;
  const y = (ty + 1) * TILE;
  const item: ShopStockItem = {
    kind: 'shopItem',
    id: 950001,
    roomId: room.id,
    itemId,
    price: pr.base + CONFIG.shop.levelsCompleted * pr.perLevel,
    tx,
    ty,
    x,
    y,
    prevX: x,
    prevY: y,
    vx: 0,
    vy: 0,
    w,
    h,
    facing: -1,
    onGround: true,
    alive: true,
    ownerId: null,
    lastOwnerId: null,
    isShopItem: true,
    bought: false,
    buyerId: null,
  };
  room.stock.push(item);

  const p1 = eng.players[0];
  p1.x = (tx + 0.5) * TILE - p1.w / 2;
  p1.y = 32 * TILE;
  p1.prevX = p1.x;
  p1.prevY = p1.y;
  p1.vx = 0;
  p1.vy = 0;
  p1.onGround = true;
  p1.held = null;
  p1.bombCount = 10;
  p1.ropeCount = 10;
  eng.players[1].x = 50 * TILE;
  eng.players[1].y = 32 * TILE;
  eng.drainSounds();
  return { eng, item };
}

function pressKey(eng: Engine, code: string) {
  eng.setKey(code, true);
  eng.update(FIXED_DT);
  eng.setKey(code, false);
}

console.log('1. Per-player starting money & top-right HUD');
{
  const eng = new Engine(42);
  check('CONFIG.shop.startingMoney is 20000', CONFIG.shop.startingMoney === 20000);
  check(
    'each player starts with 20000 independently',
    eng.shop.getPlayerState(eng.players[0].id).money === 20000 &&
      eng.shop.getPlayerState(eng.players[1].id).money === 20000,
  );
  eng.shop.getPlayerState(eng.players[0].id).money = 12345;
  check(
    'mutating p1 money leaves p2 money untouched',
    eng.shop.getPlayerState(eng.players[1].id).money === 20000,
  );

  // Render HUD and verify dollar icon + amount are drawn at top-right
  const hudImg = { naturalWidth: 512, complete: true } as HTMLImageElement;
  const blank = { naturalWidth: 0 } as HTMLImageElement;
  const images: RenderImages = {
    player: blank,
    floor: blank,
    border: blank,
    caveman: blank,
    items: blank,
    blood: blank,
    bg: blank,
    hud: hudImg,
  };
  const hudDraws: Array<{ sx: number; sy: number; dx: number; dy: number }> = [];
  const hudTexts: Array<{ text: string; left: number; top: number }> = [];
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
    imageSmoothingQuality: 'high',
    setTransform() {},
    save() {},
    restore() {},
    beginPath() {},
    rect() {},
    clip() {},
    translate() {},
    scale() {},
    rotate() {},
    fillRect() {},
    strokeRect() {},
    fillText(txt: string, x: number, y: number) {
      hudTexts.push({ text: txt, left: x, top: y });
    },
    strokeText() {},
    measureText: (txt: string) => ({
      width: txt.length * 14,
      actualBoundingBoxAscent: 18,
      actualBoundingBoxDescent: 4,
    }),
    drawImage(_img: unknown, sx: number, sy: number, _sw: number, _sh: number, dx: number, dy: number) {
      hudDraws.push({ sx, sy, dx, dy });
    },
  } as unknown as CanvasRenderingContext2D;

  renderScene(ctx, eng, images, 1280, 720, 1, 0, 1);
  const dollarDrawn = hudDraws.find(
    d => d.sx === CONFIG.hud.dollarCell[0] && d.sy === CONFIG.hud.dollarCell[1] && d.dx > 900 && d.dy < 50,
  );
  const moneyText = hudTexts.find(t => t.text === '12345' && t.left > 900 && t.top < 60);
  check('HUD draws gold $ icon in top-right', dollarDrawn !== undefined, JSON.stringify(hudDraws));
  check('HUD draws money amount in top-right', moneyText !== undefined, JSON.stringify(hudTexts));
}

console.log('2. Buying: exact money, one short, double press, rebuy, nothing in range');
{
  // Exact money
  const exact = clearShopWithItem('cape');
  const p1 = exact.eng.players[0];
  exact.eng.shop.getPlayerState(p1.id).money = exact.item.price;
  pressKey(exact.eng, 'Semicolon');
  const soundsExact = exact.eng.drainSounds();
  check(
    'exact money buys item, leaves $0, removes price marker, plays shopBuy once',
    exact.eng.shop.getPlayerState(p1.id).money === 0 &&
      exact.item.bought === true &&
      exact.item.buyerId === p1.id &&
      soundsExact.filter(s => s === 'shopBuy').length === 1 &&
      soundsExact.filter(s => s === 'shopNope').length === 0,
    JSON.stringify({ money: exact.eng.shop.getPlayerState(p1.id).money, bought: exact.item.bought, sounds: soundsExact }),
  );

  // Rebuy attempt while overlapping bought item (with plenty of money)
  exact.eng.shop.getPlayerState(p1.id).money = 50000;
  pressKey(exact.eng, 'Semicolon');
  const soundsRebuy = exact.eng.drainSounds();
  check(
    'rebuy on already-bought item does nothing (no charge, no shopBuy)',
    exact.eng.shop.getPlayerState(p1.id).money === 50000 &&
      !soundsRebuy.includes('shopBuy') &&
      !soundsRebuy.includes('shopNope'),
  );

  // One short (price - 1)
  const short = clearShopWithItem('cape');
  const pShort = short.eng.players[0];
  short.eng.shop.getPlayerState(pShort.id).money = short.item.price - 1;
  pressKey(short.eng, 'Semicolon');
  const soundsShort = short.eng.drainSounds();
  check(
    'one short fails purchase, money unchanged, still unbought, plays shopNope once',
    short.eng.shop.getPlayerState(pShort.id).money === short.item.price - 1 &&
      short.item.bought === false &&
      soundsShort.filter(s => s === 'shopNope').length === 1 &&
      !soundsShort.includes('shopBuy'),
  );

  // Double press (two consecutive presses on same item; also check holding ";" does not repeat)
  const dbl = clearShopWithItem('ropePile');
  const pDbl = dbl.eng.players[0];
  const price = dbl.item.price;
  dbl.eng.shop.getPlayerState(pDbl.id).money = 20000;
  pressKey(dbl.eng, 'Semicolon');
  pressKey(dbl.eng, 'Semicolon');
  const soundsDbl = dbl.eng.drainSounds();
  check(
    'double press buys only once and charges once',
    dbl.eng.shop.getPlayerState(pDbl.id).money === 20000 - price &&
      dbl.item.bought === true &&
      soundsDbl.filter(s => s === 'shopBuy').length === 1,
  );

  // Nothing in range inside shop vs outside shop
  const empty = clearShopWithItem('shotgun');
  const pEmpty = empty.eng.players[0];
  pEmpty.x = 65 * TILE; // inside shop away from item at 67
  empty.eng.update(FIXED_DT);
  empty.eng.drainSounds();
  pressKey(empty.eng, 'Semicolon');
  const soundsFar = empty.eng.drainSounds();
  check(
    'nothing in range inside shop does nothing and plays no buy/nope sound',
    empty.eng.shop.getPlayerState(pEmpty.id).money === 20000 &&
      !empty.item.bought &&
      !soundsFar.includes('shopBuy') &&
      !soundsFar.includes('shopNope'),
  );

  // Outside shop while holding an unbought item -> buying disallowed
  const outside = clearShopWithItem('cape');
  const pOut = outside.eng.players[0];
  pOut.held = outside.item;
  pOut.x = 50 * TILE; // outside shop
  pOut.y = 32 * TILE;
  outside.eng.update(FIXED_DT);
  outside.eng.drainSounds();
  pressKey(outside.eng, 'Semicolon');
  const soundsOut = outside.eng.drainSounds();
  check(
    'pressing ";" outside shop while holding unbought item does not buy',
    outside.eng.shop.getPlayerState(pOut.id).money === 20000 &&
      !outside.item.bought &&
      !soundsOut.includes('shopBuy') &&
      !soundsOut.includes('shopNope'),
  );
}

console.log('3. Inventory grants vs carryable items (including non-gameplay items and shotgun)');
{
  // Bomb Bag (+3 bombs), Bomb Box (+12 bombs), Rope Pile (+3 ropes)
  for (const [kind, db, dr] of [
    ['bombBag', 3, 0],
    ['bombBox', 12, 0],
    ['ropePile', 0, 3],
  ] as const) {
    const { eng, item } = clearShopWithItem(kind);
    const p = eng.players[0];
    p.held = item; // also test buying while held clears p.held cleanly
    eng.update(FIXED_DT);
    eng.drainSounds();
    pressKey(eng, 'Semicolon');
    check(
      `${kind} adds +${db} bombs, +${dr} ropes, clears held & removes floor item`,
      p.bombCount === 10 + db &&
        p.ropeCount === 10 + dr &&
        p.held === null &&
        !item.alive &&
        item.bought,
    );
  }

  // Carryable unimplemented item (e.g. teleporter / petDog / hiredHand): pick up, carry, buy while held, throw
  const { eng, item } = clearShopWithItem('petDog');
  const p = eng.players[0];
  p.facing = 1;
  eng.setKey('KeyS', true);
  eng.setKey('KeyJ', true);
  for (let i = 0; i < CONFIG.carry.pickupFrame + 1; i++) eng.update(FIXED_DT);
  eng.setKey('KeyS', false);
  eng.setKey('KeyJ', false);
  check('unimplemented shop item can be picked up via S+J', p.held === item);

  eng.drainSounds();
  pressKey(eng, 'Semicolon');
  check(
    'buying while holding unimplemented item keeps it carried & marked bought',
    p.held === item &&
      item.bought &&
      item.alive &&
      eng.shop.getPlayerState(p.id).money === 20000 - item.price &&
      eng.drainSounds().includes('shopBuy'),
  );

  // Throw it out and verify it falls and rests on floor
  pressKey(eng, 'KeyJ');
  for (let i = 0; i < 60; i++) eng.update(FIXED_DT);
  check('bought carryable item throws and comes to rest on floor', p.held === null && item.onGround && item.vx === 0);

  // Bought shotgun stays carryable AND can fire
  const sg = clearShopWithItem('shotgun');
  const psg = sg.eng.players[0];
  psg.held = sg.item;
  psg.facing = -1;
  sg.eng.update(FIXED_DT);
  pressKey(sg.eng, 'Semicolon');
  sg.eng.drainSounds();
  pressKey(sg.eng, 'KeyJ');
  for (let i = 0; i < 3; i++) sg.eng.update(FIXED_DT);
  check(
    'bought shotgun fires pellets when carried',
    sg.item.bought && sg.eng.shotgunPellets.length === CONFIG.shotgun.pelletCount,
    `pellets=${sg.eng.shotgunPellets.length}`,
  );
}

console.log(failures === 0 ? 'ALL SHOP BUYING TESTS PASSED' : `${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
