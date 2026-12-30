// Tests for Shop Phase 1: verbatim .shop template parsing & mirroring, room placement,
// SHOP_FLOOR destruction tracking (without premature deactivation/anger), zone bounds,
// per-player-ID state isolation, 9-slice wood selection, and renderScene draw layering.
// Run: npx rolldown test/shop-room.test.ts --platform node -o test/.build/shop-room.test.mjs && node test/.build/shop-room.test.mjs

import { CONFIG } from '../src/game/config';
import { Engine, FIXED_DT } from '../src/game/engine';
import { renderScene, type RenderImages } from '../src/game/render';
import { pickShopWoodCell } from '../src/game/shop/render';
import { ShopSystem } from '../src/game/shop/shopSystem';
import {
  parseShopTemplate,
  SHOP_ROOM_HEIGHT,
  SHOP_ROOM_WIDTH,
  SHOP_TEMPLATE_ROWS,
} from '../src/game/shop/templates';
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
}

function makeImages(withWood = true): RenderImages {
  const imgs: RenderImages = {
    player: { naturalWidth: 2048 } as HTMLImageElement,
    floor: { naturalWidth: 1536 } as HTMLImageElement,
    border: { naturalWidth: 1024 } as HTMLImageElement,
    caveman: { naturalWidth: 1024 } as HTMLImageElement,
    items: { naturalWidth: 2048 } as HTMLImageElement,
    blood: { naturalWidth: 1024 } as HTMLImageElement,
    bg: { naturalWidth: 512 } as HTMLImageElement,
  };
  if (withWood) imgs.floorWood = { naturalWidth: 1280 } as HTMLImageElement;
  return imgs;
}

function recordRender(eng: Engine, images: RenderImages, cw = 1280, ch = 720, dpr = 1) {
  const draws: DrawCall[] = [];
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
    drawImage(
      img: unknown,
      sx: number,
      sy: number,
      sw: number,
      sh: number,
      dx?: number,
      dy?: number,
      dw?: number,
      dh?: number,
    ) {
      if (dx === undefined) {
        draws.push({ img, sx: 0, sy: 0, sw: 0, sh: 0, dx: sx, dy: sy, dw: sw, dh: sh });
      } else {
        draws.push({ img, sx, sy, sw, sh, dx, dy: dy!, dw: dw!, dh: dh! });
      }
    },
  } as unknown as CanvasRenderingContext2D;

  renderScene(ctx, eng, images, cw, ch, dpr, 0, 1);
  return draws;
}

// 1. Verbatim .shop template parsing & mirroring
console.log('1. Template parsing & mirroring');
{
  check(
    'template dimensions are 10x8',
    SHOP_ROOM_WIDTH === 10 &&
      SHOP_ROOM_HEIGHT === 8 &&
      SHOP_TEMPLATE_ROWS.length === 8 &&
      SHOP_TEMPLATE_ROWS.every(r => r.length === 10),
  );

  const right = parseShopTemplate('shop', 0, 0, 'right', () => 0.1);
  const byRight = (k: string) => right.find(c => c.marker === k);
  check('right K at (9,2)', byRight('shop_sign')?.tx === 9 && byRight('shop_sign')?.ty === 2);
  check('right k at (8,6)', byRight('shop_door')?.tx === 8 && byRight('shop_door')?.ty === 6);
  check('right l at (3,3)', byRight('lamp_hang')?.tx === 3 && byRight('lamp_hang')?.ty === 3);
  check('right W at (6,4)', byRight('wanted_poster')?.tx === 6 && byRight('wanted_poster')?.ty === 4);
  check('right $ at (2,6)', byRight('shopkeeper')?.tx === 2 && byRight('shopkeeper')?.ty === 6);
  check('right S at (3,6)', byRight('shop_item')?.tx === 3 && byRight('shop_item')?.ty === 6);

  const left = parseShopTemplate('shop', 0, 0, 'left', () => 0.1);
  const byLeft = (k: string) => left.find(c => c.marker === k);
  check('left K mirrored to (0,2)', byLeft('shop_sign')?.tx === 0 && byLeft('shop_sign')?.ty === 2);
  check('left k mirrored to (1,6)', byLeft('shop_door')?.tx === 1 && byLeft('shop_door')?.ty === 6);
  check('left l mirrored to (6,3)', byLeft('lamp_hang')?.tx === 6 && byLeft('lamp_hang')?.ty === 3);
  check('left W mirrored to (3,4)', byLeft('wanted_poster')?.tx === 3 && byLeft('wanted_poster')?.ty === 4);
  check('left $ mirrored to (7,6)', byLeft('shopkeeper')?.tx === 7 && byLeft('shopkeeper')?.ty === 6);
  check('left S mirrored to (6,6)', byLeft('shop_item')?.tx === 6 && byLeft('shop_item')?.ty === 6);

  const semiSolid = parseShopTemplate('shop', 0, 0, 'right', () => 0.1).filter(c => c.char === ';');
  const semiEmpty = parseShopTemplate('shop', 0, 0, 'right', () => 0.9).filter(c => c.char === ';');
  check(
    '; resolves solid when rng < 0.5',
    semiSolid.length === 2 && semiSolid.every(c => c.solid && c.shopFloor && c.tileKind === 'shop_wall'),
  );
  check(
    '; resolves empty when rng >= 0.5',
    semiEmpty.length === 2 && semiEmpty.every(c => !c.solid && !c.shopFloor && c.tileKind === 'none'),
  );

  const interiorCount = right.filter(c => c.isInteriorBg).length;
  check('interior backdrop covers 7x5 = 35 tiles', interiorCount === 35, `got ${interiorCount}`);

  const mkRng = (vals: number[]) => {
    let i = 0;
    return () => vals[i++ % vals.length];
  };
  const a = parseShopTemplate('shop', 10, 5, 'left', mkRng([0.2, 0.8]));
  const b = parseShopTemplate('shop', 10, 5, 'left', mkRng([0.2, 0.8]));
  check(
    'same seeded RNG produces identical cells',
    a.every((c, i) => c.solid === b[i].solid && c.shopFloor === b[i].shopFloor),
  );
}

// 2. Engine placement & arena preservation
console.log('2. Engine placement & arena preservation');
{
  const eng = new Engine(12345);
  check('level width expanded to 74', eng.level.w === 74 && eng.level.h === 34, `${eng.level.w}x${eng.level.h}`);
  check('single shop room placed', eng.shop.rooms.length === 1);

  const room = eng.shop.rooms[0];
  check(
    'room origin/size/facing match CONFIG.shop',
    room.originX === 63 && room.originY === 25 && room.width === 10 && room.height === 8 && room.facing === 'left',
  );

  let row32AllSolid = true;
  let row33AllSolid = true;
  for (let tx = 0; tx < eng.level.w; tx++) {
    if (eng.level.solid[tx + 32 * eng.level.w] !== 1) row32AllSolid = false;
    if (eng.level.solid[tx + 33 * eng.level.w] !== 1) row33AllSolid = false;
  }
  check('ground rows 32 and 33 remain 100% solid', row32AllSolid && row33AllSolid);

  // Check untouched playground landmarks inside x=0..62
  check(
    'existing staircase/platform/block intact',
    eng.level.solid[26 + 24 * eng.level.w] === 1 &&
      eng.level.solid[52 + 24 * eng.level.w] === 1 &&
      eng.level.solid[42 + 30 * eng.level.w] === 1 &&
      eng.level.solid[45 + 31 * eng.level.w] === 1 &&
      eng.level.solid[53 + 24 * eng.level.w] === 0 &&
      eng.level.solid[62 + 31 * eng.level.w] === 0,
  );

  const markerAt = (kind: string) => room.markers.find(m => m.kind === kind);
  check('marker shop_sign at (63,27)', markerAt('shop_sign')?.tx === 63 && markerAt('shop_sign')?.ty === 27);
  check('marker shop_door at (64,31)', markerAt('shop_door')?.tx === 64 && markerAt('shop_door')?.ty === 31);
  check('marker lamp_hang at (69,28)', markerAt('lamp_hang')?.tx === 69 && markerAt('lamp_hang')?.ty === 28);
  check('marker wanted_poster at (66,29)', markerAt('wanted_poster')?.tx === 66 && markerAt('wanted_poster')?.ty === 29);
  check('marker shop_item at (69,31)', markerAt('shop_item')?.tx === 69 && markerAt('shop_item')?.ty === 31);
  check('marker shopkeeper at (70,31)', markerAt('shopkeeper')?.tx === 70 && markerAt('shopkeeper')?.ty === 31);

  check(
    'entrance (63,31) and doorway (64,31) are walkable',
    eng.level.solid[63 + 31 * eng.level.w] === 0 && eng.level.solid[64 + 31 * eng.level.w] === 0,
  );
  check(
    'doorway lintel (64,30) is solid shop_woodwall',
    eng.level.solid[64 + 30 * eng.level.w] === 1 &&
      eng.shop.isShopFloor(64, 30) &&
      eng.shop.getShopTileKind(64, 30) === 'shop_woodwall',
  );
  check(
    'right cave dirt back wall (72,25..32) is solid and not SHOP_FLOOR',
    Array.from({ length: 8 }, (_, i) => 25 + i).every(
      ty => eng.level.solid[72 + ty * eng.level.w] === 1 && !eng.shop.isShopFloor(72, ty),
    ),
  );
  check(
    'shop floor row 32 (63..71) marked SHOP_FLOOR',
    Array.from({ length: 9 }, (_, i) => 63 + i).every(
      tx => eng.shop.isShopFloor(tx, 32) && eng.shop.getShopTileKind(tx, 32) === 'shop_woodwall',
    ),
  );
}

// 3. SHOP_FLOOR destruction tracking via real bomb detonation
console.log('3. Bomb destruction tracking (no deactivation/anger yet)');
{
  const eng = new Engine(12345);
  const p = eng.players[0];
  p.x = 64.5 * TILE - p.w / 2;
  p.y = 32 * TILE;
  p.prevX = p.x;
  p.prevY = p.y;
  p.vx = 0;
  p.vy = 0;
  p.onGround = true;
  p.crouching = true;
  p.facing = 1;
  p.held = null;
  eng.players[1].x = 55 * TILE;
  eng.enemies[0].x = 56 * TILE;

  const lintelIdx = 64 + 30 * eng.level.w;
  check('lintel (64,30) starts intact SHOP_FLOOR', eng.shop.isShopFloor(64, 30) && !eng.shop.isShopFloorDestroyed(64, 30));

  // Crouch + K drops a lit bomb on the doorway floor beneath (64,30)
  eng.setKey('KeyS', true);
  eng.setKey('KeyK', true);
  eng.update(FIXED_DT);
  eng.setKey('KeyK', false);
  eng.setKey('KeyS', false);

  for (let i = 0; i < 170; i++) eng.update(FIXED_DT);

  const room = eng.shop.rooms[0];
  check(
    'lintel (64,30) cleared from solid and shopFloorMask',
    eng.level.solid[lintelIdx] === 0 && !eng.shop.isShopFloor(64, 30),
  );
  check(
    'lintel (64,30) retained in original mask & destroyedShopTiles',
    eng.shop.wasShopFloor(64, 30) &&
      eng.shop.isShopFloorDestroyed(64, 30) &&
      eng.shop.destroyedShopTiles.has(lintelIdx),
  );
  check('room destroyedShopFloorCount incremented', room.destroyedShopFloorCount > 0, `${room.destroyedShopFloorCount}`);
  check(
    'destruction does not deactivate or anger yet (deferred Q13)',
    !room.deactivated && room.angeredPlayerIds.size === 0,
  );
}

// 4. Zone bounds & active shop room checks
console.log('4. Zone bounds & active shop room');
{
  const eng = new Engine(12345);
  const room = eng.shop.rooms[0];
  const insideX = 66.5 * TILE;
  const insideY = 30.5 * TILE;
  check('isInsideShopZone true inside roomBounds', eng.shop.isInsideShopZone(insideX, insideY));
  check('isInsideShopZone false left of room', !eng.shop.isInsideShopZone(62.9 * TILE, insideY));
  check('isInsideShopZone false right of room', !eng.shop.isInsideShopZone(73.01 * TILE, insideY));
  check('isInsideShopZone false above room', !eng.shop.isInsideShopZone(insideX, 24.99 * TILE));
  check('getRoomAt finds room inside and undefined outside', eng.shop.getRoomAt(insideX, insideY)?.id === room.id && eng.shop.getRoomAt(40 * TILE, insideY) === undefined);

  check('isInsideActiveShopRoom false while ownerAlive=false', !eng.shop.isInsideActiveShopRoom(insideX, insideY));
  room.ownerAlive = true;
  check('isInsideActiveShopRoom true when ownerAlive && !deactivated', eng.shop.isInsideActiveShopRoom(insideX, insideY));
  check('isInsideActiveShopRoom false outside roomBounds', !eng.shop.isInsideActiveShopRoom(62.5 * TILE, insideY));
  room.deactivated = true;
  check('isInsideActiveShopRoom false when deactivated=true', !eng.shop.isInsideActiveShopRoom(insideX, insideY));
}

// 5. Per-player-ID state isolation
console.log('5. Per-player-ID state isolation');
{
  const eng = new Engine(12345);
  const p1 = eng.players[0];
  const p2 = eng.players[1];
  check('players registered by ID', eng.shop.playerStates.has(p1.id) && eng.shop.playerStates.has(p2.id));

  eng.shop.getPlayerState(p1.id).money = 500;
  eng.shop.getPlayerState(p1.id).angered = true;
  const s2 = eng.shop.getPlayerState(p2.id);
  check('p2 state unaffected by p1 mutation', s2.money === CONFIG.shop.startingMoney && !s2.angered);

  eng.shop.registerPlayer(999, 1200);
  check(
    'arbitrary future online player ID stays isolated',
    eng.shop.getPlayerState(999).money === 1200 &&
      !eng.shop.getPlayerState(999).angered &&
      eng.shop.getPlayerState(p1.id).money === 500,
  );
}

// 6. pickShopWoodCell 9-slice selection
console.log('6. pickShopWoodCell 9-slice');
{
  const shop = new ShopSystem(10, 10);
  const setFloor = (coords: Array<[number, number]>) => {
    shop.shopFloorMask.fill(0);
    for (const [x, y] of coords) shop.shopFloorMask[x + y * 10] = 1;
  };
  const eq = (a: readonly [number, number], b: readonly [number, number]) => a[0] === b[0] && a[1] === b[1];

  setFloor([[5, 5]]);
  check('isolated block -> [7,2]', eq(pickShopWoodCell(shop, 5, 5), [7, 2]));

  setFloor([[5, 2], [5, 3], [5, 4]]);
  check(
    'vertical column -> [3,2]/[3,3]/[3,4]',
    eq(pickShopWoodCell(shop, 5, 2), [3, 2]) &&
      eq(pickShopWoodCell(shop, 5, 3), [3, 3]) &&
      eq(pickShopWoodCell(shop, 5, 4), [3, 4]),
  );

  setFloor([[2, 5], [3, 5], [4, 5]]);
  check(
    'horizontal beam -> [0,5]/[1,5]/[2,5]',
    eq(pickShopWoodCell(shop, 2, 5), [0, 5]) &&
      eq(pickShopWoodCell(shop, 3, 5), [1, 5]) &&
      eq(pickShopWoodCell(shop, 4, 5), [2, 5]),
  );

  const block: Array<[number, number]> = [];
  for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) block.push([x, y]);
  setFloor(block);
  check(
    '3x3 corners/edges/interior',
    eq(pickShopWoodCell(shop, 1, 1), [0, 2]) &&
      eq(pickShopWoodCell(shop, 2, 1), [1, 2]) &&
      eq(pickShopWoodCell(shop, 3, 1), [2, 2]) &&
      eq(pickShopWoodCell(shop, 1, 2), [0, 3]) &&
      eq(pickShopWoodCell(shop, 2, 2), [1, 3]) &&
      eq(pickShopWoodCell(shop, 3, 2), [2, 3]) &&
      eq(pickShopWoodCell(shop, 1, 3), [0, 4]) &&
      eq(pickShopWoodCell(shop, 2, 3), [1, 4]) &&
      eq(pickShopWoodCell(shop, 3, 3), [2, 4]),
  );
}

// 7. renderScene layering & fallback
console.log('7. renderScene layering & fallback');
{
  const eng = new Engine(12345);
  eng.camX = 54 * TILE;
  eng.prevCamX = eng.camX;
  eng.camY = 22.75 * TILE;
  eng.prevCamY = eng.camY;

  const imgs = makeImages(true);
  const draws = recordRender(eng, imgs);
  const cs = CONFIG.shop.woodCellPx;
  const woodDraws = draws
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => d.img === imgs.floorWood);
  const cellOf = (d: DrawCall) => [Math.floor(d.sx / cs), Math.floor(d.sy / cs)] as const;

  const bgDraws = woodDraws.filter(({ d }) => cellOf(d)[0] === 0 && cellOf(d)[1] === 8);
  const doorDraws = woodDraws.filter(({ d }) => cellOf(d)[0] === 9 && cellOf(d)[1] === 0);
  const posterDraws = woodDraws.filter(
    ({ d }) => d.sx === 6 * cs && d.sy === 6 * cs && d.sw === 2 * cs && d.sh === 2 * cs,
  );
  const signDraws = woodDraws.filter(
    ({ d }) => d.sx === 4 * cs && d.sy === 8 * cs && d.sw === 2 * cs && d.sh === 2 * cs,
  );
  const lampDraws = draws
    .map((d, i) => ({ d, i }))
    .filter(
      ({ d }) =>
        d.img === imgs.items &&
        Math.floor(d.sx / CONFIG.itemsCellPx) === CONFIG.shop.lampItemCell[0] &&
        Math.floor(d.sy / CONFIG.itemsCellPx) === CONFIG.shop.lampItemCell[1],
    );
  const terrainFloorDraws = draws
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => d.img === imgs.floor);
  const isForegroundTopLip = (d: DrawCall) =>
    d.img === imgs.floor &&
    d.sh < CONFIG.floorCellPx / 2 &&
    d.sy % CONFIG.floorCellPx < CONFIG.floorCellPx / 4;
  const visibleMainFloorDraws = terrainFloorDraws.filter(
    ({ d }) => d.dx + d.dw > 0 && d.dx < 1280 && !isForegroundTopLip(d),
  );
  const signIconSet = new Set(
    Object.values(CONFIG.shop.signIconCells).map(([ix, iy]) => `${ix},${iy}`),
  );
  const woodSolidDraws = woodDraws.filter(({ d }) => {
    const [cx, cy] = cellOf(d);
    const isBg = cx === 0 && cy === 8;
    const isDoor = cx === 9 && cy === 0;
    const isSignIcon = signIconSet.has(`${cx},${cy}`);
    const is2x2 = d.sw === 2 * cs && d.sh === 2 * cs;
    return !isBg && !isDoor && !isSignIcon && !is2x2;
  });

  check('backdrop [0,8] drawn 35 times', bgDraws.length === 35, `got ${bgDraws.length}`);
  check('shop_door [9,0] drawn', doorDraws.length === 1, `got ${doorDraws.length}`);
  check('wanted_poster [6,6] 2x2 drawn', posterDraws.length === 1, `got ${posterDraws.length}`);
  check('shop_sign [4,8] 2x2 drawn', signDraws.length === 1, `got ${signDraws.length}`);
  check('lamp_hang items [1,10] drawn', lampDraws.length === 1, `got ${lampDraws.length}`);

  const lastBg = bgDraws.at(-1)?.i ?? -1;
  const firstTerrain = Math.min(
    visibleMainFloorDraws[0]?.i ?? Infinity,
    woodSolidDraws[0]?.i ?? Infinity,
  );
  const lastTerrain = Math.max(
    visibleMainFloorDraws.at(-1)?.i ?? -1,
    woodSolidDraws.at(-1)?.i ?? -1,
  );
  const firstDeco = Math.min(doorDraws[0]?.i ?? Infinity, posterDraws[0]?.i ?? Infinity, lampDraws[0]?.i ?? Infinity);
  const signIdx = signDraws[0]?.i ?? -1;
  check(
    'layer order: backdrop < main terrain (dirt + wood) < decorations < shop_sign',
    lastBg >= 0 && lastBg < firstTerrain && lastTerrain < firstDeco && firstDeco < signIdx,
    `lastBg=${lastBg} firstTerrain=${firstTerrain} lastTerrain=${lastTerrain} firstDeco=${firstDeco} sign=${signIdx}`,
  );

  // Check no dirt border cells [5,5]/[5,6]/[5,7] are drawn at intact shop wood tile (64,30)
  const devX0 = Math.round((64 * TILE - eng.camX) * (1280 / eng.viewW));
  const devY0 = Math.round((30 * TILE - eng.camY) * (1280 / eng.viewW));
  const dirtBorderOnShop = terrainFloorDraws.some(({ d }) => {
    const cx = Math.floor(d.sx / CONFIG.floorCellPx);
    const cy = Math.floor(d.sy / CONFIG.floorCellPx);
    const isBorderCell = cx === 5 && (cy === 5 || cy === 6 || cy === 7);
    return isBorderCell && Math.abs(d.dx - devX0) < 2 && Math.abs(d.dy - devY0) < 2;
  });
  check('no dirt border drawn on intact shop wood tile (64,30)', !dirtBorderOnShop);

  // Fallback when floorWood image is absent
  const imgsNoWood = makeImages(false);
  const fallbackDraws = recordRender(eng, imgsNoWood);
  check(
    'fallback renders cleanly without floorWood',
    fallbackDraws.some(d => d.img === imgsNoWood.floor),
  );
}

console.log('N. USA flag marker only in weapon shops');
{
  const makeLevel = () => ({
    w: 20,
    h: 20,
    solid: new Uint8Array(400),
    material: new Array(400).fill('brown') as never[],
  });
  const place = (facing: 'right' | 'left', type: string) => {
    const shop = new ShopSystem(20, 20);
    const room = shop.placeRoom(makeLevel(), 'shop', 2, 2, facing, () => 0.5, type as never);
    return room.markers.find(m => m.kind === 'usa_flag');
  };

  const flagR = place('right', 'weapon');
  check('weapon shop (right) has usa_flag marker', !!flagR, JSON.stringify(flagR));
  check('flag anchored on back wall (6,3)', flagR?.tx === 6 && flagR?.ty === 3, `${flagR?.tx},${flagR?.ty}`);
  const flagL = place('left', 'weapon');
  check('weapon shop (left) mirrors flag to (7,3)', flagL?.tx === 7 && flagL?.ty === 3, `${flagL?.tx},${flagL?.ty}`);
  for (const t of ['general', 'clothing', 'specialty', 'hired_hand', 'pets', 'dice']) {
    check(`${t} shop has no usa_flag`, place('right', t) === undefined);
  }
}

console.log(failures === 0 ? 'ALL SHOP PHASE 1 TESTS PASSED' : `${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
