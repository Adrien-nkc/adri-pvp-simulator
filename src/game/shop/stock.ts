// Shop type randomness, full measured stock pools & repeat rates, prices,
// and missing-gameplay inventory. Every stocked item uses its real sprite.
import { CONFIG } from '../config';
import type { ShopItemId, ShopType } from './types';

export interface ShopPoolEntry {
  itemId: ShopItemId;
  weight: number;
}

export const SHOP_TYPES: readonly ShopType[] = [
  'hired_hand',
  'clothing',
  'weapon',
  'general',
  'specialty',
  'dice',
  'pets',
];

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

export const PET_SHOP_PETS: readonly ShopItemId[] = ['petDog', 'petCat', 'petHamster'];
export const PET_SHOP_MOUNTS: readonly ShopItemId[] = ['rockDog', 'axolotl', 'turkey'];

/** Full measured item pools for each shop type. */
export const SHOP_POOL_WEIGHTS: Readonly<Record<ShopType, readonly ShopPoolEntry[]>> = {
  general: [
    { itemId: 'compass', weight: 1 },
    { itemId: 'parachute', weight: 1 },
    { itemId: 'paste', weight: 1 },
    { itemId: 'ropePile', weight: 1 },
    { itemId: 'bombBag', weight: 1 },
    { itemId: 'bombBox', weight: 1 },
    { itemId: 'present', weight: 1 },
  ],
  clothing: [
    { itemId: 'cape', weight: 1 },
    { itemId: 'springShoes', weight: 1 },
    { itemId: 'spikeShoes', weight: 1 },
    { itemId: 'spectacles', weight: 1 },
    { itemId: 'climbingGloves', weight: 1 },
    { itemId: 'pitchersMitt', weight: 1 },
    { itemId: 'ropePile', weight: 1 },
    { itemId: 'present', weight: 0.25 },
  ],
  weapon: [
    { itemId: 'shotgun', weight: 1 },
    { itemId: 'freezeRay', weight: 1 },
    { itemId: 'crossbow', weight: 1 },
    { itemId: 'webGun', weight: 1 },
    { itemId: 'machete', weight: 1 },
    { itemId: 'boomerang', weight: 1 },
    { itemId: 'metalShield', weight: 1 },
    { itemId: 'powerpack', weight: 1 },
    { itemId: 'spikeShoes', weight: 1 },
    { itemId: 'bombBag', weight: 1 },
    { itemId: 'bombBox', weight: 1 },
    { itemId: 'present', weight: 1 },
  ],
  specialty: [
    { itemId: 'jetpack', weight: 1 },
    { itemId: 'hoverpack', weight: 1 },
    { itemId: 'powerpack', weight: 1 },
    { itemId: 'telepack', weight: 1 },
    { itemId: 'teleporter', weight: 1 },
    { itemId: 'camera', weight: 1 },
    { itemId: 'freezeRay', weight: 1 },
    { itemId: 'metalShield', weight: 1 },
    { itemId: 'mattock', weight: 1 },
    { itemId: 'bombBox', weight: 1 },
    { itemId: 'spectacles', weight: 1 },
    { itemId: 'compass', weight: 1 },
    { itemId: 'skeletonKey', weight: 1 },
    { itemId: 'present', weight: 1 },
  ],
  pets: [
    { itemId: 'ropePile', weight: 1 },
    { itemId: 'petDog', weight: 1 },
    { itemId: 'petCat', weight: 1 },
    { itemId: 'petHamster', weight: 1 },
    { itemId: 'rockDog', weight: 1 },
    { itemId: 'axolotl', weight: 1 },
    { itemId: 'turkey', weight: 1 },
  ],
  hired_hand: [
    { itemId: 'hiredHand', weight: 1 },
    { itemId: 'cape', weight: 1 },
    { itemId: 'springShoes', weight: 1 },
    { itemId: 'spikeShoes', weight: 1 },
    { itemId: 'spectacles', weight: 1 },
    { itemId: 'climbingGloves', weight: 1 },
    { itemId: 'pitchersMitt', weight: 1 },
    { itemId: 'ropePile', weight: 1 },
    { itemId: 'present', weight: 0.25 },
  ],
  // Full Overlunky default Dice House prize list (25 items, equal chance each).
  dice: [
    { itemId: 'bombBag', weight: 1 },
    { itemId: 'bombBox', weight: 1 },
    { itemId: 'ropePile', weight: 1 },
    { itemId: 'compass', weight: 1 },
    { itemId: 'paste', weight: 1 },
    { itemId: 'parachute', weight: 1 },
    { itemId: 'cape', weight: 1 },
    { itemId: 'spectacles', weight: 1 },
    { itemId: 'climbingGloves', weight: 1 },
    { itemId: 'pitchersMitt', weight: 1 },
    { itemId: 'spikeShoes', weight: 1 },
    { itemId: 'springShoes', weight: 1 },
    { itemId: 'machete', weight: 1 },
    { itemId: 'boomerang', weight: 1 },
    { itemId: 'crossbow', weight: 1 },
    { itemId: 'shotgun', weight: 1 },
    { itemId: 'freezeRay', weight: 1 },
    { itemId: 'webGun', weight: 1 },
    { itemId: 'camera', weight: 1 },
    { itemId: 'mattock', weight: 1 },
    { itemId: 'jetpack', weight: 1 },
    { itemId: 'hoverpack', weight: 1 },
    { itemId: 'teleporter', weight: 1 },
    { itemId: 'telepack', weight: 1 },
    { itemId: 'powerpack', weight: 1 },
  ],
};

/**
 * Items stocked, shown with real sprites, priced, carryable, and buyable that
 * have no active gameplay effect yet in this phase.
 */
export const SHOP_ITEMS_WITHOUT_GAMEPLAY: readonly ShopItemId[] = [
  'compass',
  'parachute',
  'paste',
  'present',
  'cape',
  'springShoes',
  'spikeShoes',
  'spectacles',
  'climbingGloves',
  'pitchersMitt',
  'freezeRay',
  'crossbow',
  'webGun',
  'machete',
  'boomerang',
  'metalShield',
  'powerpack',
  'jetpack',
  'hoverpack',
  'telepack',
  'teleporter',
  'camera',
  'mattock',
  'skeletonKey',
  'hiredHand',
  'petDog',
  'petCat',
  'petHamster',
  'rockDog',
  'axolotl',
  'turkey',
];

export function rollShopType(rng: () => number): ShopType {
  const weights = CONFIG.shop.typeWeights;
  let total = 0;
  for (const t of SHOP_TYPES) total += weights[t];
  let roll = rng() * total;
  for (const t of SHOP_TYPES) {
    roll -= weights[t];
    if (roll < 0) return t;
  }
  return SHOP_TYPES[SHOP_TYPES.length - 1];
}

export function computeShopItemPrice(
  itemId: ShopItemId,
  levelsCompleted = CONFIG.shop.levelsCompleted,
): number {
  const entry = CONFIG.shop.itemPrices[itemId];
  return entry.base + levelsCompleted * entry.perLevel;
}

function pickWeighted<T extends string>(entries: ReadonlyArray<{ itemId: T; weight: number }>, rng: () => number): T {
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
 * Rolls stock for a single shop room using the full measured pools & repeat rules:
 * - general/clothing/weapon/specialty: 4 slots; distinct unless repeat chance hits
 *   (then 1 item repeats). Specialty never repeats.
 * - pets: 2 Rope Piles, 1 chosen pet (Monty/Percy/Poochi), and 1 mount (Rock Dog/Axolotl/Turkey).
 * - hired_hand: 1 Hired Hand and 1 Clothing pool item.
 * - dice: 1 Overlunky default prize item on display.
 */
export function rollShopStock(
  shopType: ShopType,
  rng: () => number,
  slotCount = 4,
): ShopItemId[] {
  if (shopType === 'pets') {
    const pet = PET_SHOP_PETS[Math.floor(rng() * PET_SHOP_PETS.length) % PET_SHOP_PETS.length];
    const mount = PET_SHOP_MOUNTS[Math.floor(rng() * PET_SHOP_MOUNTS.length) % PET_SHOP_MOUNTS.length];
    return ['ropePile', 'ropePile', pet, mount];
  }
  if (shopType === 'hired_hand') {
    const clothingItem = pickWeighted(SHOP_POOL_WEIGHTS.clothing, rng);
    return ['hiredHand', clothingItem];
  }
  if (shopType === 'dice') {
    return [pickWeighted(SHOP_POOL_WEIGHTS.dice, rng)];
  }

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
