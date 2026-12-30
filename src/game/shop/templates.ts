// Verbatim shop room templates from Spelunky2/Mods/Extracted/Data/Levels/generic.lvl.
import type { ShopFacing, ShopMarkerKind, ShopTemplateId, ShopTileKind } from './types';

export const SHOP_ROOM_WIDTH = 10;
export const SHOP_ROOM_HEIGHT = 8;

// generic.lvl lines 62-72: ".shop // Layer 1 shop facing right, flipped for other side"
export const SHOP_TEMPLATE_ROWS: readonly string[] = [
  '1111111111',
  '111....111',
  '11..;;...K',
  '11.l000...',
  '11.000W0.0',
  '1..00000:0',
  '1.$S0000k0',
  '1:::::::::',
];

export interface ParsedShopCell {
  tx: number;
  ty: number;
  localX: number;
  localY: number;
  /** Unmirrored template column (0..9), useful for identifying interior bounds. */
  templateX: number;
  char: string;
  solid: boolean;
  shopFloor: boolean;
  tileKind: ShopTileKind;
  marker: ShopMarkerKind | null;
  isCaveFloor: boolean;
  isInteriorBg: boolean;
}

export function getTemplateRows(templateId: ShopTemplateId): readonly string[] {
  if (templateId === 'shop') return SHOP_TEMPLATE_ROWS;
  return SHOP_TEMPLATE_ROWS;
}

export function parseShopTemplate(
  templateId: ShopTemplateId,
  originX: number,
  originY: number,
  facing: ShopFacing,
  rng: () => number = Math.random,
): ParsedShopCell[] {
  const rows = getTemplateRows(templateId);
  const cells: ParsedShopCell[] = [];
  for (let localY = 0; localY < rows.length; localY++) {
    const rawRow = rows[localY];
    for (let templateX = 0; templateX < rawRow.length; templateX++) {
      const char = rawRow[templateX];
      const localX = facing === 'left' ? rawRow.length - 1 - templateX : templateX;
      const tx = originX + localX;
      const ty = originY + localY;
      // Interior columns of .shop (between outer cave wall col 1 and exterior col 9), rows 2..6.
      const isInteriorBg = templateX >= 2 && templateX <= 8 && localY >= 2 && localY <= 6;

      let solid = false;
      let shopFloor = false;
      let tileKind: ShopTileKind = 'none';
      let marker: ShopMarkerKind | null = null;
      let isCaveFloor = false;

      switch (char) {
        case '1':
          solid = true;
          isCaveFloor = true;
          break;
        case '.':
          solid = true;
          shopFloor = true;
          tileKind = 'shop_wall';
          break;
        case ';':
          // shop_wall%50: 50% solid shop_wall, 50% empty space.
          if (rng() < 0.5) {
            solid = true;
            shopFloor = true;
            tileKind = 'shop_wall';
          }
          break;
        case ':':
          solid = true;
          shopFloor = true;
          tileKind = 'shop_woodwall';
          break;
        case 'K':
          marker = 'shop_sign';
          break;
        case 'k':
          tileKind = 'shop_door';
          marker = 'shop_door';
          break;
        case 'l':
          marker = 'lamp_hang';
          break;
        case 'W':
          marker = 'wanted_poster';
          break;
        case '$':
          marker = 'shopkeeper';
          break;
        case 'S':
          marker = 'shop_item';
          break;
        case '0':
        default:
          break;
      }

      cells.push({
        tx,
        ty,
        localX,
        localY,
        templateX,
        char,
        solid,
        shopFloor,
        tileKind,
        marker,
        isCaveFloor,
        isInteriorBg,
      });
    }
  }
  return cells;
}
