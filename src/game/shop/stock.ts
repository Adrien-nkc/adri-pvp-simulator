// Shop stock pools, weights, repeat rates, prices, and missing-item audit.
// Uses ONLY item types that exist in the project today:
// bombBag, ropePile, bombBox (CrateLootKind) and shotgun, present (PropKind).
import { CONFIG } from '../config';
import type { ShopType } from './types';

export type ShopItemId = 'bombBag' | 'ropePile' | 'bombBox' | 'shotgun' | 'present';

export interface ShopPoolEntry {
  itemId: ShopItemId;
  weight: number;
}

/**
 * Measured repeat rate (share of shops with one repeated item across slots;
 * otherwise all slots are distinct). Specialty never repeats.
 */
export const SHOP_REPEAT_CHANCE: Readonly<Record<ShopType, number>> = {
  general: 0.48,
  clothing: 0.16,
  weapon: 0.17,
  specialty: 0,
  hired_hand: 0,
  pets: 0,
  dice: 0,
};

/** Existing-only item pools for each shop type (relative weights preserved). */
export const SHOP_POOL_WEIGHTS: Readonly<Record<ShopType, readonly ShopPoolEntry[]>> = {
  general: [
    { itemId: 'ropePile', weight: 1 },
    { itemId: 'bombBag', weight: 1 },
    { itemId: 'bombBox', weight: 1 },
    { itemId: 'present', weight: 1 },
  ],
  clothing: [
    { itemId: 'ropePile', weight: 1 },
    { itemId: 'present', weight: 0.25 },
  ],
  weapon: [
    { itemId: 'shotgun', weight: 1 },
    { itemId: 'bombBag', weight: 1 },
    { itemId: 'bombBox', weight: 1 },
    { itemId: 'present', weight: 1 },
  ],
  specialty: [
    { itemId: 'bombBox', weight: 1 },
    { itemId: 'present', weight: 1 },
  ],
  pets: [
    { itemId: 'ropePile', weight: 1 },
  ],
  hired_hand: [
    { itemId: 'ropePile', weight: 1 },
    { itemId: 'present', weight: 0.25 },
  ],
  // Default Dice House prize list per Overlunky (equal chance each; existing items only — no Present).
  dice: [
    { itemId: 'bombBag', weight: 1 },
    { itemId: 'bombBox', weight: 1 },
    { itemId: 'ropePile', weight: 1 },
    { itemId: 'shotgun', weight: 1 },
  ],
};

/** Items from the measured pools that do not exist in this project yet. */
export const SHOP_MISSING_ITEMS_BY_TYPE: Readonly<Record<ShopType, readonly string[]>> = {
  general: ['Compass', 'Parachute', 'Paste'],
  clothing: ['Cape', 'Spring Shoes', 'Spike Shoes', 'Spectacles', 'Climbing Gloves', "Pitcher's Mitt"],
  weapon: ['Freeze Ray', 'Crossbow', 'Web Gun', 'Machete', 'Boomerang', 'Metal Shield', 'Powerpack', 'Spike Shoes'],
  specialty: [
    'Jetpack',
    'Hoverpack',
    'Powerpack',
    'Telepack',
    'Teleporter',
    'Camera',
    'Freeze Ray',
    'Metal Shield',
    'Mattock',
    'Spectacles',
    'Compass',
    'Skeleton Key',
  ],
  pets: ['Pet (Monty/Percy/Poochi)', 'Rock Dog / Axolotl / Turkey mount'],
  hired_hand: ['Hired Hand'],
  dice: [
    'Compass',
    'Paste',
    'Parachute',
    'Cape',
    'Spectacles',
    'Climbing Gloves',
    "Pitcher's Mitt",
    'Spike Shoes',
    'Spring Shoes',
    'Machete',
    'Boomerang',
    'Crossbow',
    'Freeze Ray',
    'Web Gun',
    'Camera',
    'Mattock',
    'Jetpack',
    'Hoverpack',
    'Teleporter',
    'Telepack',
    'Powerpack',
    'Dice betting mechanic / prize dispenser',
  ],
};

export function computeShopItemPrice(
  itemId: ShopItemId,
  levelsCompleted = CONFIG.shop.levelsCompleted,
): number {
  const entry = CONFIG.shop.itemPrices[itemId];
  return entry.base + levelsCompleted * entry.perLevel;
}

function pickWeighted(entries: readonly ShopPoolEntry[], rng: () => number): ShopItemId {
  let total = 0;
  for (const e of entries) total += e.weight;
  let roll = rng() * total;
  for (const e of entries) {
    roll -= e.weight;
    if (roll < 0) return e.itemId;
  }
  return entries[entries.length - 1].itemId;
}

function pickWithoutReplacement(
  pool: readonly ShopPoolEntry[],
  count: number,
  rng: () => number,
): ShopItemId[] {
  const remaining = pool.slice();
  const picked: ShopItemId[] = [];
  const limit = Math.min(count, remaining.length);
  for (let i = 0; i < limit; i++) {
    const id = pickWeighted(remaining, rng);
    picked.push(id);
    const idx = remaining.findIndex(e => e.itemId === id);
    if (idx !== -1) remaining.splice(idx, 1);
  }
  return picked;
}

/**
 * Rolls stock for a single shop room using only existing item types.
 * - general/clothing/weapon/specialty: up to `slotCount` (4) slots; all distinct
 *   unless the repeat roll succeeds, in which case one slot repeats an already
 *   chosen item. Specialty never repeats. When fewer unique existing items are
 *   implemented than `slotCount`, extra unimplemented slots are left empty.
 * - pets: 2 Rope Piles (pet & mount are missing).
 * - hired_hand: 1 clothing item (hired hand is missing).
 * - dice: 1 prize item on display (dice betting is missing).
 */
export function rollShopStock(
  shopType: ShopType,
  rng: () => number,
  slotCount = 4,
): ShopItemId[] {
  if (shopType === 'pets') return ['ropePile', 'ropePile'];
  if (shopType === 'hired_hand') return [pickWeighted(SHOP_POOL_WEIGHTS.clothing, rng)];
  if (shopType === 'dice') return [pickWeighted(SHOP_POOL_WEIGHTS.dice, rng)];

  const pool = SHOP_POOL_WEIGHTS[shopType];
  if (pool.length === 0 || slotCount <= 0) return [];

  const repeatChance = SHOP_REPEAT_CHANCE[shopType];
  const allowRepeat = repeatChance > 0 && slotCount >= 2 && rng() < repeatChance;
  const uniqueTarget = allowRepeat ? Math.min(slotCount - 1, pool.length) : Math.min(slotCount, pool.length);
  const picked = pickWithoutReplacement(pool, uniqueTarget, rng);

  if (allowRepeat && picked.length > 0 && picked.length < slotCount) {
    const dupPool = pool.filter(e => picked.includes(e.itemId));
    const dupItem = pickWeighted(dupPool, rng);
    // Insert the repeated item at a random slot so duplicates are not always last.
    const insertAt = Math.floor(rng() * (picked.length + 1));
    picked.splice(Math.min(insertAt, picked.length), 0, dupItem);
  }
  return picked;
}
