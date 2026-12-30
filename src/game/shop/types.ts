// Core types for the shop subsystem. State (owner, anger, money) is keyed by
// player ID so future online multiplayer can serialize/sync it independently
// of input and rendering.

import type { ShopItemId } from './stock';

export type ShopTemplateId = 'shop';
export type ShopFacing = 'right' | 'left';
export type ShopType =
  | 'general'
  | 'clothing'
  | 'weapon'
  | 'specialty'
  | 'hired_hand'
  | 'pets'
  | 'dice';
export type ShopTileKind = 'none' | 'shop_wall' | 'shop_woodwall' | 'shop_door';
export type ShopMarkerKind =
  | 'shopkeeper'
  | 'shop_item'
  | 'lamp_hang'
  | 'wanted_poster'
  | 'shop_sign'
  | 'shop_door';

export interface ShopMarker {
  kind: ShopMarkerKind;
  tx: number;
  ty: number;
}

/** Visual-only idle shopkeeper state (no AI, movement, combat, or collision). */
export interface ShopkeeperState {
  name: string;
  tx: number;
  ty: number;
  facing: 1 | -1;
}

export interface ShopDialogueState {
  roomId: number;
  text: string;
  remaining: number;
  duration: number;
}

/** Inclusive tile coordinate bounds [x0..x1] x [y0..y1]. */
export interface ShopBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface ShopStockItem {
  id: number;
  itemId: ShopItemId;
  price: number;
  tx: number;
  ty: number;
  isShopItem: true;
}

export interface ShopPlayerState {
  money: number;
  angered: boolean;
}

export interface ShopRoom {
  id: number;
  templateId: ShopTemplateId;
  shopType: ShopType;
  facing: ShopFacing;
  originX: number;
  originY: number;
  width: number;
  height: number;
  roomBounds: ShopBounds;
  /**
   * Provisional: matches roomBounds until exact Spelunky 2 is_inside_shop_zone
   * bounds are measured in-game (SHOP_RESEARCH.md section A #16).
   */
  zoneBounds: ShopBounds;
  ownerId: number | null;
  ownerAlive: boolean;
  deactivated: boolean;
  shopkeeper: ShopkeeperState | null;
  stock: ShopStockItem[];
  markers: ShopMarker[];
  interiorTiles: Array<{ tx: number; ty: number }>;
  angeredPlayerIds: Set<number>;
  destroyedShopFloorCount: number;
}

export interface ShopLevelTarget {
  w: number;
  h: number;
  solid: Uint8Array;
  material: string[];
}
