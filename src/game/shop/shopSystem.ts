// Stateful shop room, tile-flag, zone-bound, and per-player-ID state manager.
// Kept strictly independent of input handling and rendering.
import { CONFIG } from '../config';
import { TILE } from '../types';
import { computeShopItemPrice, rollShopStock } from './stock';
import { formatShopWelcome, SHOPKEEPER_NAMES } from './strings';
import {
  parseShopTemplate,
  SHOP_ROOM_HEIGHT,
  SHOP_ROOM_WIDTH,
} from './templates';
import type {
  ShopBounds,
  ShopDialogueState,
  ShopFacing,
  ShopLevelTarget,
  ShopMarker,
  ShopPlayerState,
  ShopRoom,
  ShopStockItem,
  ShopTemplateId,
  ShopTileKind,
  ShopType,
} from './types';

function insideBounds(tx: number, ty: number, b: ShopBounds): boolean {
  return tx >= b.x0 && tx <= b.x1 && ty >= b.y0 && ty <= b.y1;
}

export class ShopSystem {
  readonly width: number;
  readonly height: number;
  readonly rooms: ShopRoom[] = [];
  /** Current intact SHOP_FLOOR tiles (cleared when destroyed). */
  readonly shopFloorMask: Uint8Array;
  /** Original SHOP_FLOOR mask (stays 1 after destruction so history is auditable). */
  readonly shopFloorOriginalMask: Uint8Array;
  /** Indices of SHOP_FLOOR tiles that have been destroyed. */
  readonly destroyedShopTiles = new Set<number>();
  /** Per-player-ID shop state (money, anger). Decoupled from input and rendering. */
  readonly playerStates = new Map<number, ShopPlayerState>();
  /** Currently displayed welcome dialogue, or null when hidden. */
  activeDialogue: ShopDialogueState | null = null;

  private readonly tileKinds: ShopTileKind[];
  private readonly roomIdByTile: Int16Array;
  private nextRoomId = 1;
  private nextStockItemId = 1;

  constructor(levelWidth: number, levelHeight: number) {
    this.width = levelWidth;
    this.height = levelHeight;
    const count = levelWidth * levelHeight;
    this.shopFloorMask = new Uint8Array(count);
    this.shopFloorOriginalMask = new Uint8Array(count);
    this.tileKinds = new Array<ShopTileKind>(count).fill('none');
    this.roomIdByTile = new Int16Array(count).fill(-1);
  }

  private inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height;
  }

  registerPlayer(playerId: number, initialMoney = 0): ShopPlayerState {
    let state = this.playerStates.get(playerId);
    if (!state) {
      state = { money: initialMoney, angered: false };
      this.playerStates.set(playerId, state);
    }
    return state;
  }

  getPlayerState(playerId: number): ShopPlayerState {
    return this.registerPlayer(playerId, 0);
  }

  placeRoom(
    level: ShopLevelTarget,
    templateId: ShopTemplateId,
    originX: number,
    originY: number,
    facing: ShopFacing,
    rng: () => number = Math.random,
    shopType: ShopType = CONFIG.shop.shopType,
  ): ShopRoom {
    const id = this.nextRoomId++;
    const cells = parseShopTemplate(templateId, originX, originY, facing, rng);
    const markers: ShopMarker[] = [];
    const interiorTiles: Array<{ tx: number; ty: number }> = [];

    for (const cell of cells) {
      if (!this.inBounds(cell.tx, cell.ty)) continue;
      const idx = cell.tx + cell.ty * this.width;
      level.solid[idx] = cell.solid ? 1 : 0;
      if (cell.isCaveFloor) level.material[idx] = 'brown';
      this.tileKinds[idx] = cell.tileKind;
      this.roomIdByTile[idx] = id;
      if (cell.shopFloor) {
        this.shopFloorMask[idx] = 1;
        this.shopFloorOriginalMask[idx] = 1;
      }
      if (cell.marker) {
        markers.push({ kind: cell.marker, tx: cell.tx, ty: cell.ty });
      }
      if (cell.isInteriorBg) {
        interiorTiles.push({ tx: cell.tx, ty: cell.ty });
      }
    }

    const roomBounds: ShopBounds = {
      x0: originX,
      y0: originY,
      x1: originX + SHOP_ROOM_WIDTH - 1,
      y1: originY + SHOP_ROOM_HEIGHT - 1,
    };
    // Draw shopkeeper name & stock after tile placement so ';' RNG consumption order is unchanged.
    const keeperMarker = markers.find(m => m.kind === 'shopkeeper');
    const shopkeeper = keeperMarker
      ? {
          name: SHOPKEEPER_NAMES[Math.floor(rng() * SHOPKEEPER_NAMES.length) % SHOPKEEPER_NAMES.length],
          tx: keeperMarker.tx,
          ty: keeperMarker.ty,
          facing: (facing === 'left' ? -1 : 1) as 1 | -1,
        }
      : null;
    const stock: ShopStockItem[] = [];
    if (keeperMarker) {
      const rolled = rollShopStock(shopType, rng, CONFIG.shop.itemSlotOffsetsFromKeeper.length);
      const step = facing === 'left' ? -1 : 1;
      for (let i = 0; i < rolled.length; i++) {
        const offset = CONFIG.shop.itemSlotOffsetsFromKeeper[i];
        const itemId = rolled[i];
        stock.push({
          id: this.nextStockItemId++,
          itemId,
          price: computeShopItemPrice(itemId, CONFIG.shop.levelsCompleted),
          tx: keeperMarker.tx + step * offset,
          ty: keeperMarker.ty,
          isShopItem: true,
        });
      }
    }
    const room: ShopRoom = {
      id,
      templateId,
      shopType,
      facing,
      originX,
      originY,
      width: SHOP_ROOM_WIDTH,
      height: SHOP_ROOM_HEIGHT,
      roomBounds,
      zoneBounds: { ...roomBounds },
      ownerId: null,
      ownerAlive: false,
      deactivated: false,
      shopkeeper,
      stock,
      markers,
      interiorTiles,
      angeredPlayerIds: new Set<number>(),
      destroyedShopFloorCount: 0,
    };
    this.rooms.push(room);
    return room;
  }

  onEnterShop(wx: number, wy: number) {
    const room = this.getRoomAt(wx, wy);
    if (!room?.shopkeeper) return;
    const duration = CONFIG.shop.dialogue.durationSeconds;
    this.activeDialogue = {
      roomId: room.id,
      text: formatShopWelcome(room.shopkeeper.name, room.shopType),
      remaining: duration,
      duration,
    };
  }

  onExitShop() {
    this.activeDialogue = null;
  }

  tickDialogue(dtSeconds: number) {
    if (!this.activeDialogue) return;
    this.activeDialogue.remaining -= dtSeconds;
    if (this.activeDialogue.remaining <= 0) this.activeDialogue = null;
  }

  /**
   * Mirrors destroyed solid tiles into shopFloorMask & destroyedShopTiles.
   * Deliberately does NOT deactivate the shop or trigger anger yet — those
   * semantics will be measured in Spelunky 2 before Phase 5.
   */
  syncDestroyedTiles(solid: Uint8Array): number[] {
    const newlyDestroyed: number[] = [];
    for (let idx = 0; idx < this.shopFloorMask.length; idx++) {
      if (this.shopFloorMask[idx] && solid[idx] === 0) {
        this.shopFloorMask[idx] = 0;
        this.destroyedShopTiles.add(idx);
        newlyDestroyed.push(idx);
        const roomId = this.roomIdByTile[idx];
        const room = this.rooms.find(r => r.id === roomId);
        if (room) room.destroyedShopFloorCount++;
      }
    }
    return newlyDestroyed;
  }

  isShopFloor(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return false;
    return this.shopFloorMask[tx + ty * this.width] === 1;
  }

  wasShopFloor(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return false;
    return this.shopFloorOriginalMask[tx + ty * this.width] === 1;
  }

  isShopFloorDestroyed(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return false;
    return this.destroyedShopTiles.has(tx + ty * this.width);
  }

  getShopTileKind(tx: number, ty: number): ShopTileKind {
    if (!this.inBounds(tx, ty)) return 'none';
    return this.tileKinds[tx + ty * this.width];
  }

  getRoomAt(wx: number, wy: number): ShopRoom | undefined {
    const tx = Math.floor(wx / TILE);
    const ty = Math.floor(wy / TILE);
    return this.rooms.find(r => insideBounds(tx, ty, r.roomBounds));
  }

  isInsideShopZone(wx: number, wy: number): boolean {
    const tx = Math.floor(wx / TILE);
    const ty = Math.floor(wy / TILE);
    return this.rooms.some(r => insideBounds(tx, ty, r.zoneBounds));
  }

  /**
   * Matches SHOP_RESEARCH.md section 2: true when inside a room whose
   * shopkeeper is alive and the shop has not been deactivated.
   */
  isInsideActiveShopRoom(wx: number, wy: number): boolean {
    const tx = Math.floor(wx / TILE);
    const ty = Math.floor(wy / TILE);
    return this.rooms.some(
      r => r.ownerAlive && !r.deactivated && insideBounds(tx, ty, r.roomBounds),
    );
  }
}
