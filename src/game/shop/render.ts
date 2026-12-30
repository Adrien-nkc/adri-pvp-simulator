// Shop backdrop, wood 9-slice solid tiles, decorative fixtures, idle shopkeeper,
// and welcome dialogue renderer. Reuses the host renderer's snapped device-pixel
// edges and drawTileCell helper.
import { CONFIG } from '../config';
import { TILE } from '../types';
import type { ShopSystem } from './shopSystem';

export interface ShopRenderImages {
  floorWood?: HTMLImageElement;
  items: HTMLImageElement;
  shopkeeper?: HTMLImageElement;
  hudText?: HTMLImageElement;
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
 * Draws each stocked shop item standing flush on the floor in its slot.
 * Display-only catalog items (no auto-collection, buying, or theft yet).
 */
export function drawShopStock(
  ctx: CanvasRenderingContext2D,
  shop: ShopSystem,
  images: ShopRenderImages,
) {
  const sheet = images.items;
  if (!sheet || sheet.naturalWidth <= 0 || shop.rooms.length === 0) return;
  const cs = CONFIG.itemsCellPx;
  for (const room of shop.rooms) {
    for (const item of room.stock) {
      const sprite = CONFIG.shop.itemSprites[item.itemId];
      const size = sprite.spriteTiles * TILE;
      const scale = size / cs;
      const bottomPad = sprite.bottomPadPx * scale;
      const cx = (item.tx + 0.5) * TILE;
      const floorY = (item.ty + 1) * TILE;
      ctx.drawImage(
        sheet,
        sprite.cell[0] * cs,
        sprite.cell[1] * cs,
        cs,
        cs,
        cx - size / 2,
        floorY - size + bottomPad,
        size,
        size,
      );
    }
  }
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
