// Verbatim shop strings from Spelunky2/Mods/Extracted/strings00.str.
import type { ShopType } from './types';

// strings00.str line 1791
export const SHOP_WELCOME_TEMPLATE = "Welcome to %ls's %ls!";

// strings00.str lines 1796-1802
export const SHOP_TYPE_NAMES: Readonly<Record<ShopType, string>> = {
  general: 'General Store',
  clothing: 'Clothing Shop',
  weapon: 'Weapon Shop',
  specialty: 'Specialty Shop',
  hired_hand: 'Hired Hands Shop',
  pets: 'Pets Shop',
  dice: 'Dice House',
};

// strings00.str lines 2389-2417 ("#### Shopkeepers' names").
// Both "Ear" and "Earl" appear verbatim in strings00.str (29 entries total).
export const SHOPKEEPER_NAMES: readonly string[] = [
  'Ali',
  'Bob',
  'Cosmo',
  'Darwin',
  'Ear',
  'Earl',
  'Frank',
  'Garth',
  'Hakim',
  'Iggy',
  'Ivan',
  'Jimbo',
  'Kinni',
  'Lou',
  'Micky',
  'Nacho',
  'Omar',
  'Pancho',
  'Quincy',
  'Ron',
  'Sparky',
  'Tarn',
  'Ulf',
  'Vern',
  'Wang',
  'Willy',
  'Xander',
  'Yoshi',
  'Ziggy',
];

export function formatShopWelcome(name: string, shopType: ShopType): string {
  return SHOP_WELCOME_TEMPLATE
    .replace('%ls', name)
    .replace('%ls', SHOP_TYPE_NAMES[shopType]);
}
