// Shop backdrop, wood 9-slice solid tiles, decorative fixtures, idle shopkeeper,
// stocked carryable items + price tags, and welcome dialogue renderer.
// Reuses the host renderer's snapped device-pixel edges and drawTileCell helper.
import { CONFIG } from '../config';
import { TILE } from '../types';
import type { ShopSystem } from './shopSystem';
import type { ShopItemId, ShopStockItem } from './types';

export interface ShopRenderImages {
  floorWood?: HTMLImageElement;
  items: HTMLImageElement;
  shopkeeper?: HTMLImageElement;
  hudText?: HTMLImageElement;
  usaFlag?: HTMLImageElement;
  shopEntities?: Partial<Record<ShopItemId, HTMLImageElement>>;
}

export type DrawTileCellFn = (
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  cell: readonly [number, number],
  cellPx: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  slice?: 'full' | 'topHalf' | 'bottomHalf',
) => void;

const ix = (cur: number, prev: number, alpha: number) => prev + (cur - prev) * alpha;

/**
 * Picks the 9-slice / pillar / beam cell from floorstyled_wood.png (10x10 of 128px)
 * based on whether orthogonal neighbors are also intact shop wood tiles.
 */
export function pickShopWoodCell(
  shop: ShopSystem,
  tx: number,
  ty: number,
): readonly [number, number] {
  const n = shop.isShopFloor(tx, ty - 1);
  const s = shop.isShopFloor(tx, ty + 1);
  const w = shop.isShopFloor(tx - 1, ty);
  const e = shop.isShopFloor(tx + 1, ty);

  if (!n && !s && !w && !e) return [7, 2]; // isolated wood block (e.g. doorway lintel)
  if (!w && !e) return !n ? [3, 2] : !s ? [3, 4] : [3, 3]; // 1-tile vertical column
  if (!n && !s) return !w ? [0, 5] : !e ? [2, 5] : [1, 5]; // 1-tile horizontal beam
  if (!n) return !w ? [0, 2] : !e ? [2, 2] : [1, 2]; // top edge
  if (!s) return !w ? [0, 4] : !e ? [2, 4] : [1, 4]; // bottom edge
  if (!w) return [0, 3]; // left edge
  if (!e) return [2, 3]; // right edge
  return [1, 3]; // interior wood planks
}

export function drawShopBackdrop(
  ctx: CanvasRenderingContext2D,
  shop: ShopSystem,
  images: ShopRenderImages,
  snapX: (tx: number) => number,
  snapY: (ty: number) => number,
  drawTileCell: DrawTileCellFn,
) {
  const wood = images.floorWood;
  if (!wood || wood.naturalWidth <= 0 || shop.rooms.length === 0) return;
  const cs = CONFIG.shop.woodCellPx;
  const bgCell = CONFIG.shop.woodInteriorBgCell;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const room of shop.rooms) {
    for (const tile of room.interiorTiles) {
      const x0 = snapX(tile.tx);
      const y0 = snapY(tile.ty);
      drawTileCell(ctx, wood, bgCell, cs, x0, y0, snapX(tile.tx + 1) - x0, snapY(tile.ty + 1) - y0);
    }
  }
  ctx.restore();
}

export function drawShopWoodTile(
  ctx: CanvasRenderingContext2D,
  shop: ShopSystem,
  wood: HTMLImageElement,
  tx: number,
  ty: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  drawTileCell: DrawTileCellFn,
) {
  const cell = pickShopWoodCell(shop, tx, ty);
  drawTileCell(ctx, wood, cell, CONFIG.shop.woodCellPx, dx, dy, dw, dh);
}

export function drawShopDecorations(
  ctx: CanvasRenderingContext2D,
  shop: ShopSystem,
  images: ShopRenderImages,
  snapX: (tx: number) => number,
  snapY: (ty: number) => number,
  drawTileCell: DrawTileCellFn,
) {
  const wood = images.floorWood;
  if (shop.rooms.length === 0) return;
  const cs = CONFIG.shop.woodCellPx;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const room of shop.rooms) {
    // Draw backdrop decorations first (door, wanted poster, lamp), then outer shop sign.
    for (const m of room.markers) {
      if (m.kind === 'shop_door' && wood && wood.naturalWidth > 0) {
        const x0 = snapX(m.tx);
        const y0 = snapY(m.ty);
        drawTileCell(
          ctx,
          wood,
          CONFIG.shop.woodDoorCell,
          cs,
          x0,
          y0,
          snapX(m.tx + 1) - x0,
          snapY(m.ty + 1) - y0,
        );
      } else if (m.kind === 'wanted_poster' && wood && wood.naturalWidth > 0) {
        const span = CONFIG.shop.woodWantedPosterTiles;
        const half = span / 2;
        const x0 = snapX(m.tx + 0.5 - half);
        const y0 = snapY(m.ty + 0.5 - half);
        const cell = CONFIG.shop.woodWantedPosterCell;
        ctx.drawImage(
          wood,
          cell[0] * cs, cell[1] * cs, span * cs, span * cs,
          x0, y0, snapX(m.tx + 0.5 + half) - x0, snapY(m.ty + 0.5 + half) - y0,
        );
      } else if (m.kind === 'usa_flag' && images.usaFlag && images.usaFlag.naturalWidth > 0) {
        // Weapon-shop flag: centered on the wall tile, top aligned to the tile
        // top, aspect preserved from the sprite. Smoothing off for crisp pixels.
        const flag = images.usaFlag;
        const half = CONFIG.shop.usaFlagWidthTiles / 2;
        const x0 = snapX(m.tx + 0.5 - half);
        const x1 = snapX(m.tx + 0.5 + half);
        const dw = x1 - x0;
        const dh = Math.round(dw * flag.naturalHeight / flag.naturalWidth);
        const y0 = snapY(m.ty);
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(flag, 0, 0, flag.naturalWidth, flag.naturalHeight, x0, y0, dw, dh);
        ctx.restore();
      } else if (m.kind === 'lamp_hang' && wood && wood.naturalWidth > 0 && images.items.naturalWidth > 0) {
        const x0 = snapX(m.tx);
        const y0 = snapY(m.ty);
        drawTileCell(
          ctx,
          images.items,
          CONFIG.shop.lampItemCell,
          CONFIG.itemsCellPx,
          x0,
          y0,
          snapX(m.tx + 1) - x0,
          snapY(m.ty + 1) - y0,
        );
      }
    }
    for (const m of room.markers) {
      if (m.kind === 'shop_sign' && wood && wood.naturalWidth > 0) {
        const span = CONFIG.shop.woodSignTiles;
        const half = span / 2;
        const x0 = snapX(m.tx + 0.5 - half);
        const y0 = snapY(m.ty + 0.5 - half);
        const cell = CONFIG.shop.woodSignCell;
        ctx.drawImage(
          wood,
          cell[0] * cs, cell[1] * cs, span * cs, span * cs,
          x0, y0, snapX(m.tx + 0.5 + half) - x0, snapY(m.ty + 0.5 + half) - y0,
        );
        // DECORATION_SHOPSIGNICON centered on the 2x2 wooden sign board.
        const iconSpan = CONFIG.shop.signIconTiles;
        const iconHalf = iconSpan / 2;
        const ix0 = snapX(m.tx + 0.5 - iconHalf);
        const iy0 = snapY(m.ty + 0.5 - iconHalf);
        const iconCell = CONFIG.shop.signIconCells[room.shopType];
        drawTileCell(
          ctx,
          wood,
          iconCell,
          CONFIG.shop.signIconCellPx,
          ix0,
          iy0,
          snapX(m.tx + 0.5 + iconHalf) - ix0,
          snapY(m.ty + 0.5 + iconHalf) - iy0,
        );
      }
    }
  }
  ctx.restore();
}

/**
 * Draws the idle shopkeeper standing flush on the floor at the '$' marker,
 * facing the room entrance. Visual only: no AI, movement, combat, or collision.
 */
export function drawShopkeepers(
  ctx: CanvasRenderingContext2D,
  shop: ShopSystem,
  images: ShopRenderImages,
) {
  const sheet = images.shopkeeper;
  if (!sheet || sheet.naturalWidth <= 0 || shop.rooms.length === 0) return;
  const cs = CONFIG.shop.shopkeeperCellPx;
  const [cellX, cellY] = CONFIG.shop.shopkeeperIdleCell;
  const size = CONFIG.shop.shopkeeperSpriteTiles * TILE;
  const scale = size / cs;
  const bottomPad = CONFIG.shop.shopkeeperBottomPadPx * scale;

  for (const room of shop.rooms) {
    const sk = room.shopkeeper;
    if (!sk) continue;
    const cx = (sk.tx + 0.5) * TILE;
    const floorY = (sk.ty + 1) * TILE;
    const dy = floorY - size + bottomPad;

    ctx.save();
    ctx.translate(cx, dy);
    if (sk.facing < 0) ctx.scale(-1, 1);
    ctx.drawImage(sheet, cellX * cs, cellY * cs, cs, cs, -size / 2, 0, size, size);
    ctx.restore();
  }
}

/**
 * Draws one ShopStockItem (either resting/falling in the world or held by a
 * player), using its real sprite from items.png or shopEntities.
 */
export function drawShopStockItem(
  ctx: CanvasRenderingContext2D,
  images: ShopRenderImages,
  item: ShopStockItem,
  alpha: number,
  held: boolean,
  visualSizePx?: number,
) {
  if (!item.alive) return;
  const spec = CONFIG.shop.itemSpecs[item.itemId];
  const cs = CONFIG.itemsCellPx;
  const size = visualSizePx ?? spec.spriteTiles * TILE;
  const px = ix(item.x, item.prevX, alpha);
  const py = ix(item.y, item.prevY, alpha);
  const cx = px + item.w / 2;
  // While resting/moving in world, keep opaque bottom flush on hitbox floor py;
  // while carried, center cleanly on item's held center (same as drawProp).
  const dy = held
    ? py - item.h / 2 + spec.centerOffsetY * TILE - size / 2
    : py - size + spec.bottomPadPx * (size / cs);

  const flip = spec.flipWithFacing && item.facing < 0;

  if (spec.cell) {
    const sheet = images.items;
    if (!sheet || sheet.naturalWidth <= 0) return;
    if (flip) {
      ctx.save();
      ctx.translate(cx, dy + size / 2);
      ctx.scale(-1, 1);
      ctx.drawImage(sheet, spec.cell[0] * cs, spec.cell[1] * cs, cs, cs, -size / 2, -size / 2, size, size);
      ctx.restore();
    } else {
      ctx.drawImage(sheet, spec.cell[0] * cs, spec.cell[1] * cs, cs, cs, cx - size / 2, dy, size, size);
    }
    return;
  }

  const extra = images.shopEntities?.[item.itemId];
  if (!extra || extra.naturalWidth <= 0) return;
  const sw = extra.naturalWidth;
  const sh = extra.naturalHeight || sw;
  const entityDy = held
    ? py - item.h / 2 + spec.centerOffsetY * TILE - size / 2
    : py - size + spec.bottomPadPx * (size / sh);
  if (flip) {
    ctx.save();
    ctx.translate(cx, entityDy + size / 2);
    ctx.scale(-1, 1);
    ctx.drawImage(extra, 0, 0, sw, sh, -size / 2, -size / 2, size, size);
    ctx.restore();
  } else {
    ctx.drawImage(extra, 0, 0, sw, sh, cx - size / 2, entityDy, size, size);
  }
}

/**
 * Draws unheld stocked shop items, and draws price tags on/above all unbought items.
 */
export function drawShopStock(
  ctx: CanvasRenderingContext2D,
  shop: ShopSystem,
  images: ShopRenderImages,
  heldSet: ReadonlySet<object>,
  alpha: number,
) {
  if (shop.rooms.length === 0) return;
  for (const room of shop.rooms) {
    for (const item of room.stock) {
      if (!item.alive || heldSet.has(item)) continue;
      drawShopStockItem(ctx, images, item, alpha, false);
    }
  }
}

export function drawShopPriceTags(
  ctx: CanvasRenderingContext2D,
  shop: ShopSystem,
  heldSet: ReadonlySet<object>,
  alpha: number,
  camX = -Infinity,
  camY = -Infinity,
  viewW = Infinity,
  viewH = Infinity,
) {
  if (shop.rooms.length === 0 || typeof ctx.fillText !== 'function') return;
  const pt = CONFIG.shop.priceTag;
  const minX = camX - TILE;
  const maxX = camX + viewW + TILE;
  const minY = camY - TILE;
  const maxY = camY + viewH + TILE;
  ctx.save();
  ctx.font = `700 ${pt.fontPx}px "${CONFIG.shop.dialogue.fontFamily}", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.lineJoin = 'round';
  ctx.lineWidth = pt.outlinePx;
  ctx.strokeStyle = pt.outlineColor;
  ctx.fillStyle = pt.textColor;

  for (const room of shop.rooms) {
    for (const item of room.stock) {
      if (!item.alive || item.bought) continue;
      const cx = ix(item.x, item.prevX, alpha) + item.w / 2;
      const py = ix(item.y, item.prevY, alpha);
      if (cx < minX || cx > maxX || py < minY || py > maxY) continue;
      const isAtFloor = !heldSet.has(item) && item.onGround && item.vx === 0 && item.vy === 0;
      const tagY = isAtFloor
        ? py - pt.rowHeightAboveFloorTiles * TILE
        : py - item.h - pt.heldOffsetPx;
      const label = `$${item.price.toLocaleString('en-US')}`;
      if (typeof ctx.strokeText === 'function') ctx.strokeText(label, cx, tagY);
      ctx.fillText(label, cx, tagY);
    }
  }
  ctx.restore();
}

/**
 * Draws the screen-space parchment welcome banner near the bottom of the
 * 16:9 viewport with the speech tail on its top edge pointing up toward
 * the shopkeeper (mirrored if the shopkeeper is left of the banner center).
 */
export function drawShopDialogue(
  ctx: CanvasRenderingContext2D,
  shop: ShopSystem,
  images: ShopRenderImages,
  ox: number,
  oy: number,
  viewScreenW: number,
  viewScreenH: number,
  camX: number,
  _camY: number,
  worldScale: number,
  dpr: number,
) {
  const dlg = shop.activeDialogue;
  const sheet = images.hudText;
  if (!dlg || !sheet || sheet.naturalWidth <= 0) return;
  const room = shop.rooms.find(r => r.id === dlg.roomId);
  if (!room?.shopkeeper) return;

  const cfg = CONFIG.shop.dialogue;
  const b = cfg.bannerRect;
  const t = cfg.tailRect;

  const bw = viewScreenW * cfg.widthFraction;
  const spriteScale = bw / b.w;
  const bh = b.h * spriteScale;
  const bx = ox + (viewScreenW - bw) / 2;
  const by = oy + viewScreenH - bh - viewScreenH * cfg.bottomMarginFraction;

  // Tail points toward the shopkeeper's live screen x; clamped off the rounded corners.
  const skWorldX = (room.shopkeeper.tx + 0.5) * TILE;
  const skScreenX = ox + (skWorldX - camX) * worldScale;
  const bannerCenterX = bx + bw / 2;
  const speakerOnRight = skScreenX >= bannerCenterX;
  const tailAnchorX = Math.max(
    bx + bw * cfg.tailMinXFraction,
    Math.min(bx + bw * cfg.tailMaxXFraction, skScreenX),
  );
  const tw = t.w * spriteScale;
  const th = t.h * spriteScale;
  // Align tail bottom edge (row 62) flush with banner parchment top (row 13),
  // drawing the tail on top so its cream opening erases the banner's top outline cleanly.
  const tailTopY = by + cfg.bannerTopOutlineBottomPx * spriteScale - th;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 1. Parchment banner
  ctx.drawImage(sheet, b.x, b.y, b.w, b.h, bx, by, bw, bh);

  // 2. Speech tail (unflipped tip curves up-right; mirrored tip curves up-left)
  ctx.save();
  ctx.translate(tailAnchorX, tailTopY);
  if (!speakerOnRight) ctx.scale(-1, 1);
  ctx.drawImage(sheet, t.x, t.y, t.w, t.h, -tw / 2, 0, tw, th);
  ctx.restore();

  // 3. Centered dark italic FiraSans text
  const fontPx = Math.max(12, Math.round(bh * cfg.fontSizeFractionOfHeight));
  ctx.font = `italic 600 ${fontPx}px "${cfg.fontFamily}", sans-serif`;
  ctx.fillStyle = cfg.textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(dlg.text, bannerCenterX, by + bh / 2);

  ctx.restore();
}
