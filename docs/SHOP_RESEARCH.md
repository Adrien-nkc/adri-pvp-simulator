# Spelunky 2 — Shop Research

Research-only document. No game code was modified.

**Source labels**
- **CONFIRMED (file)** — fact taken directly from a local extracted game file or bundled datamine.
- **CONFIRMED (Overlunky docs)** — fact from the Overlunky/Playlunky Lua API documentation (spelunky-fyi.github.io/overlunky, source github.com/spelunky-fyi/overlunky).
- **CONFIRMED (Modlunky2)** — fact from the bundled `modlunky2-2.3.5` crate data (entity database `crates/ml2_entity_data/data/entities.json`, tile-code list `crates/ml2_levels/src/tilecodes.rs`). This is a third-party datamine of the game's entity DB; treated as reliable but not first-party.
- **WIKI** — Spelunky Wiki (spelunky.wiki) or Spelunky Fandom wiki.
- **UNVERIFIED** — reported by a secondary source or inferred; not confirmed by game files.

Local sources used:
- `Spelunky2/Mods/Extracted/Data/Levels/*.lvl` — world/room template files (read-only).
- `Spelunky2/Mods/Extracted/strings00.str` — all dialogue/UI strings (line numbers cited).
- `Spelunky2/Mods/Extracted/soundbank/{wav,ogg}/` — extracted sound files.
- `Spelunky2/Mods/Extracted/Data/Textures/` — texture sheets.
- `Spelunky2/modlunky2-2.3.5/crates/ml2_entity_data/data/{entities,textures}.json` — entity DB.
- `Spelunky2/modlunky2-2.3.5/crates/ml2_levels/src/tilecodes.rs` — tile-code names.
- Online: Overlunky Lua API docs, `room_templates.txt`, `lua_enums.txt`, `spawn_chances.txt`, Spelunky Wiki.

Room dimensions: every room template is **10 tiles wide × 8 tiles tall** — `CONST.ROOM_WIDTH = 10`, `CONST.ROOM_HEIGHT = 8`, `ENGINE_FPS = 60` (lua_enums.txt, CONFIRMED Overlunky docs).

---

## 1. Layout

### 1.1 Tile codes (generic.lvl)

From `Spelunky2/Mods/Extracted/Data/Levels/generic.lvl` lines 31–47 (CONFIRMED file):

| Char | Tile code name | TILE_CODE id (lua_enums) |
|------|----------------|--------------------------|
| `K`  | `shop_sign`    | 208 `SHOP_SIGN`          |
| `k`  | `shop_door`    | 207 `SHOP_DOOR`          |
| `l`  | `lamp_hang`    | 209 `LAMP_HANG`          |
| `.`  | `shop_wall`    | 210 `SHOP_WALL`          |
| `;`  | `shop_wall%50` | (variant of 210, 50% chance) |
| `:`  | `shop_woodwall`| 211 `SHOP_WOODWALL`      |
| `W`  | `wanted_poster`| 213 `WANTED_POSTER`      |
| `$`  | `shopkeeper`   | 214 `SHOPKEEPER`         |
| `%`  | `die`          | 215 `DIE`                |
| `#`  | `merchant`     | 216 `MERCHANT`           |
| `&`  | `cavemanshopkeeper` | 219 `CAVEMANSHOPKEEPER` |
| `S`  | `shop_item`    | 221 `SHOP_ITEM`          |
| `\`  | `sleeping_hiredhand` | 222 `SLEEPING_HIREDHAND` |
| `J`  | `thief`        | 228 `THIEF`              |
| `<`  | `shop_pagodawall` (tidepoolarea.lvl only) | 212 `SHOP_PAGODAWALL` |
| `?`  | `forcefield`   | —                        |
| `'`  | `forcefield_top` | —                      |

Notes:
- `S` is commented `// Shop items placement / Dice shop prize dispenser` (generic.lvl:42). It is a *marker* — the engine replaces it with the actual item entity at runtime. CONFIRMED (file + Overlunky `add_item_to_shop` docs).
- `%` = die (used in dice shops; `%%` pairs appear in dice-shop floor rows). CONFIRMED (file).
- World files may re-map characters: in `eggplantarea.lvl` and `cavebossarea.lvl`, `#` is redefined as `ghist_shopkeeper` and `k` as `ghist_door2` ("Overrides merchant/shop_door but that's ok" comments, eggplantarea.lvl:48-49, cavebossarea.lvl:60-61). CONFIRMED (file).
- In `tidepoolarea.lvl`, `M` = `madametusk`, `b` = `bodyguard`, `<` = `shop_pagodawall` (tidepoolarea.lvl:68-73). CONFIRMED (file).
- `K`/`k`/`S`/`W` appearing in `abzu.lvl`, `olmecarea.lvl`, `basecamp*.lvl`, and all `Arena/*.lvl` are **different tile codes** (e.g. `K`=`kingu`/`ankh`, basecamp `S`=`sidetable`, `W`=`door_drop_held`, Arena `S`=arena spawn markers) — false positives, not shops. CONFIRMED (file).

### 1.2 Room templates (tile maps verbatim)

All from `generic.lvl` unless noted. `!flip`/`!dual`/`!ignore` are template directives, not tiles.

**`.shop`** — "Layer 1 shop facing right, flipped for other side" (generic.lvl:62-72). Maps to `ROOM_TEMPLATE.SHOP` (65) / `SHOP_LEFT` (66):

```
1111111111
111....111
11..;;...K
11.l000...
11.000W0.0
1..00000:0
1.$S0000k0
1:::::::::
```

**`.shop_entrance_up`** — "Two-story shop with attic (entrance)" (generic.lvl:119-129), `SHOP_ENTRANCE_UP` (67/68). The `L` column is a ladder continuing into the attic above:

```
11.....L.1
11.....L.1
11..;;.L.K
11.l000L..
11.000WL.0
1..0000L:0
1.$S000Lk0
::::::::::
```

**`.shop_entrance_down`** — "Two-story shop with basement (entrance)" (generic.lvl:132-142), `SHOP_ENTRANCE_DOWN` (69/70):

```
1111111111
111....111
11..;;...K
11.l000...
11.000W0.0
1..00000:0
1.$S000Lk0
1::::::P::
```

(`P` = `ladder_plat` leading down to the basement.)

**`.shop_attic`** — attic half of a two-story shop, `!dual` pairs front+back room (generic.lvl:75-116), `SHOP_ATTIC` (71/72). Four variants; representative first variant (left=attic, right=front room):

```
0000000000 1111111111
0000000000 1111111111
0022222200 1111111111
1111111111 1111111111
1::::::::1 1111111111
1:000000:1 1000000001
1:0/000L:1 100D0O0\01
1::::::P:1 1++++++++1
```

Variants differ in the right-hand room: a `\` (sleeping_hiredhand) or `t`/`f` (treasure/bone_block) spawn, torches `O`, a `+` stone floor, and a fourth variant with `l`/`L`/`t`/`P`/`D`/`O` elements (generic.lvl:98-116). `/` = `locked_door`, `D` = `door2`, `O` = `litwalltorch`.

**`.shop_basement`** — basement half, `!dual` (generic.lvl:145-186), `SHOP_BASEMENT` (73/74). Four variants; first:

```
1:00000L:1 1000000001
1:0/000L:1 100D0O0\01
1::::::::1 1++++++++1
1111111111 1111111111
6000060000 1111111111
0000000000 1111111111
0000000000 1111111111
0000000000 1111111111
```

Other variants contain `D`/`O`/`\`/`t`/`f`/`L`/`P`/`+` elements, including a row `6000060000` (6 = `chunk_air`? actually `6` = `chunk_air` per tile codes; used as decoration/hole marker — semantics UNVERIFIED) and treasure `t`, bones `f`.

**`.diceshop`** — "Layer 1 dice shop facing right" (generic.lvl:189-199), `DICESHOP` (75/76):

```
1111111111
1........1
..$0l000.K
.:::0000..
..'00W00.l
.S000000:0
.000%%00k0
::?:::::::
```

**`.curioshop`** — "Curio shop" (generic.lvl:202-213), `CURIOSHOP` (77/78). Surrounded by unbreakable `X`/`Y` hard floor; `#` = merchant (Tun):

```
XXXXXXXXXX
XXXYYYYYX0
XX11111110
XX.......0
XX.00lW0.0
XX.00000:0
XX#S0000k0
XX::::::::
```

**`.cavemanshop`** — "Caveman shop" (generic.lvl:215-226), `CAVEMANSHOP` (79/80). `&` = caveman shopkeeper, `O` = litwalltorches:

```
XXXXXXXXXX
XXXYYYYYX0
XX11111110
XX.......0
XX.00000.0
XX.O000O:0
XX&S0000k0
XX.....:::
```

**`.posse`** — generic.lvl:256-275, `POSSE` (24). Contains two `$` shopkeeper markers and `W` wanted posters in a symmetric 10×8 layout (two `!flip` variants). CONFIRMED (file); exact gameplay role of the "posse" room is UNVERIFIED (likely a multi-shopkeeper ambush room).

**Black Market shops** — `blackmarket.lvl`, templates `.setroom5-1`, `.setroom5-2`, `.setroom6-1`, `.setroom6-2`, `.setroom7-1`, `.setroom7-2` (six identical shop rooms) plus `.setroom6-3 // HEDJET`:

```
..........   (rows 0-1: shop_wall border)
K...22....
...l00l..0
0.000000.0
0:000000.0
0k0000S$k0
::::::::::
```

(setroom6-2 has `.`→`:` on right edge; setroom7-x have a `==========`/`0000000000` row 1 instead of wall — i.e. the same shop shell with different roof connections.) HEDJET shop (`.setroom6-3`, `!onlyflip`):

```
::P:::::::
::L00l00::
bbL00000::
0:L000S$::
0::::::::1
0=11111111
0===111111
```

(`bb` = bone_block `f`? No — `b` is not defined in blackmarket.lvl codes; likely `bone_block`/`b`unk variant — UNVERIFIED which entity `b` maps to here. `S`+`$` = the Hedjet item + shopkeeper.)

**Ghist shop** — two copies:
- `eggplantarea.lvl` `.ghistshop` (lines 403-415), `GHISTSHOP` (135), `!flip !dual`. Right-hand room is the shop; `#`=ghist_shopkeeper, `k`=ghist_door2, `A`=autowalltorch:

```
111200===1 XXXXXXXXXX
0V00000000 XXXXXXXXXX
000000==00 XXXXXXXXXX
000111==00 X00000000X
0001V====0 X00000000X
00==00===0 X0A0000A0X
000000=k== X#0S000D0X
1==200==== XXXXXXXXXX
```

- `cavebossarea.lvl` `.setroom3-2` (line 692, comment "Ghist shop"), same right-hand shop room:

```
1111111111 XXXXXXXXXX
1111111111 XXXXXXXXXX
1111111111 XXXXXXXXXX
1111111111 X00000000X
1111111111 X00000000X
1111111111 X0A0000A0X
1111111k11 X#0S000D0X
1111111111 XXXXXXXXXX
```

**Tusk dice shop** — `tidepoolarea.lvl`:
- `.tuskfrontdiceshop` (line 952), `TUSKFRONTDICESHOP` (47/48), `!dual`. Right room is a small shop interior with `l` lamp, `I` idol?, `=` pagoda floor; `b`=bodyguard in left room:

```
11==001111 XXXXXXXXXX
11==001111 X========X
000V000011 X0000l00=X
0/0V000011 XD000000=X
<<<V000010 X==00I00=X
000V000000 XX=00==0=X
b00V000000 XX=======X
<11=pp==11 XXXXXXXXXX
```

- `.tuskdiceshop` (line 966), `TUSKDICESHOP` (83/84), `!flip`. Pagoda-walled dice house; `M`=madametusk, `<`=shop_pagodawall:

```
.<.<<<..<<
.000l000<<
<0M000W0.K
<<<<0000..
..'00000.<
.S000000<<
.000%%00k0
<<?<<<<<<<
```

**Challenge shops** — `challenge_moon.lvl`, `challenge_star.lvl`, `challenge_sun.lvl` `.challenge_entrance` templates embed a small shop in the right half of the `!dual` room (visible `K`, `k`, `l`, `W`, `S`, `#` merchant tiles, e.g. challenge_sun rows `11.......K`, `1..0l00.......`, `1..0000W0.0`, `1.$S0000k0`-style layout with `#`). These are the shops inside the challenge waiting room area. CONFIRMED (file); exact ROOM_TEMPLATE mapping (`CHALLENGE_ENTRANCE`=81) CONFIRMED (room_templates.txt).

### 1.3 Mirroring

- Templates documented "facing right, flipped for other side" have engine-generated `_LEFT` ROOM_TEMPLATE variants (e.g. `SHOP_LEFT`=66). Whether the `.lvl` `!flip` directive or engine logic produces them is UNVERIFIED, but both ids exist in room_templates.txt.
- `.curioshop`/`.cavemanshop`/`.tuskdiceshop` say "flipped for other side" with no `!flip` directive — same engine-side mirroring.

---

## 2. What counts as "shop"

CONFIRMED (Overlunky docs + lua_enums.txt):
- `ENT_FLAG.SHOP_ITEM = 23` — marks shop-owned items.
- `ENT_FLAG.SHOP_FLOOR = 24` — marks shop floor tiles.
- `LevelGenSystem.shop_type`, `backlayer_shop_type`, `shop_music`, `backlayer_shop_music` — the level's shop configuration (spel2.lua docs).
- `ROOM_TEMPLATE_TYPE.SHOP = 3` — room-template behavior class (room_templates.txt / docs).
- `is_inside_active_shop_room(x, y, layer)` — true if coordinate is inside a room with a *living* shopkeeper. `is_inside_shop_zone(x, y, layer)` — true inside the camera-zoom "shop zone" rectangle, regardless of shopkeeper alive state.
- Shop BG/decoration entities: `BG_SHOP` (804-area id 803), `BG_SHOP_ENTRANCEDOOR` (804), `BG_SHOP_BACKDOOR` (805), `BG_SHOPWANTEDPOSTER` (806), `BG_SHOPWANTEDPORTRAIT` (807), `BG_SHOP_DICEPOSTER` (808), `DECORATION_SHOPSIGN` (149), `DECORATION_SHOPSIGNICON` (150), `DECORATION_SHOPFORE` (148), `FLOOR_SHOPKEEPER_GENERATOR` (76), `BG_VAT_SHOPKEEPER_PRIME` (831), `BG_DOOR_GHIST_SHOP` (789), `FLOOR_DOOR_GHISTSHOP` (28). IDs/dims from entities.json (CONFIRMED Modlunky2).
- `FLOOR_SHOPKEEPER_GENERATOR` (id 76, texture 281 tile 3,2) is the in-shop "shopkeeper generator" floor tile — presumably the tile that spawns/anchors the shopkeeper. Exact trigger semantics UNVERIFIED.
- When shop tiles are destroyed or the shopkeeper is angered/killed, the shop becomes inactive — items can then be taken freely (Overlunky `add_item_to_shop` example comment: "shop disabled by aggro"; `is_inside_active_shop_room` "checks whether the shopkeeper is still alive"). WIKI: angered shops stop functioning as shops. Exact tile-flag cleanup on destruction is UNVERIFIED (engine-side).

---

## 3. Shop types

`SHOP_TYPE` enum (lua_enums.txt / Overlunky docs, CONFIRMED):

| Name | Value |
|------|-------|
| `GENERAL_STORE` | 0 |
| `CLOTHING_SHOP` | 1 |
| `WEAPON_SHOP` | 2 |
| `SPECIALTY_SHOP` | 3 |
| `HIRED_HAND_SHOP` | 4 |
| `PET_SHOP` | 5 |
| `DICE_SHOP` | 6 |
| `HEDJET_SHOP` | 8 |
| `CURIO_SHOP` | 9 |
| `CAVEMAN_SHOP` | 10 |
| `TURKEY_SHOP` | 11 |
| `GHIST_SHOP` | 12 |
| `TUSK_DICE_SHOP` | 13 |

(Value 7 unused in the enum dump.)

Spawn rules (WIKI — spelunky.wiki/wiki/2:Shop):
- Shops can spawn on any level **except** Dwelling 1-1 and 1-4, The City of Gold, Duat, boss levels (3-1, 6-4, 7-4), and all levels after 7-4.
- Chance: **2/X where X = current level number** (1-3 → 2/3; 2-4 → 2/8). 1-3 has 100% chance if 1-2 had no shop. The 1-2 shop can never be Hired Hand / Pet / Dice House.
- Even on a successful roll, a shop only spawns if a free space exists on the main path to the exit (can be blocked by Yang's Pen, Udjat chest building, Vault).
- Black Market contains 7 shops and no other shop spawns on that level.
- Level generation exposes `SHOP_CHANCE = 47` logic step (lua_enums.txt `ON`/logic-step enum) — CONFIRMED the hook exists; the 2/X formula itself is WIKI only.

Shop types and stock (WIKI, spelunky.wiki/wiki/2:Shop):
- **General Store / Clothing / Weapon / Specialty**: 4 random items from their pool, equal chance, plus Presents can appear in any shop.
- **Pet Shop**: 2 Rope Piles + 1 Pet + one of Cave Turkey / Rock Dog / Axolotl.
- **Hired Hand Shop**: 1 Hired Hand + 1 random Clothing-shop item.
- **Dice House**: dice minigame (see §5/§6).
- **Hedjet Shop**: Black Market only, sells Hedjet $40,000.
- **Curio Shop**: run by merchant `#` (Tun) — WIKI: sells all Shopkeeper-pool items except Presents, Skeleton Keys, mounts; adds Royal Jelly and Plasma Cannon; 5% discount normally, 50% if shopkeepers are angered (WIKI, Tun (2) page — note discrepancy: "5% discount" vs Shopkeeper prices; exact base unclear).
- **Caveman Shop**: backlayer shops run by `&` caveman shopkeeper; "massive discount" per WIKI; item pool = Tun's pool minus Metal Shield at 1%? (WIKI wording ambiguous — see Caveman Shopkeeper (2): "Any item from Tun's Shop item pool except for Metal Shield (1% chance)" — the 1% likely refers to Metal Shield appearing rarely). Prices affected by Crown/True Crown like normal shops.
- **Turkey Shop** (`TURKEY_SHOP`=11): Yang's Pet Shop in Jungle/Volcana 2-1, sells three Cave Turkeys (WIKI, Yang (2)).
- **Ghist Shop** (`GHIST_SHOP`=12): Dwelling 1-4 backlayer + Eggplant World; cursed-player-only; sells Presents at $20,000 each containing high-tier loot (WIKI, Ghist Shopkeeper (2)).
- **Tusk Dice Shop** (`TUSK_DICE_SHOP`=13): Madame Tusk's Dice House in Tide Pool; $5,000/play, up to 5 prizes; cleaning it out unlocks Palace of Pleasure (WIKI).
- Black Market pet shop "always containing three Rope Piles and a Pet" and Hired Hand Shop per WIKI (Black Market (2)) — note this differs from the standard pet shop layout (2 ropes + pet + mount); flag as WIKI.

Item name strings for the shop UI are in strings00.str lines 1699–1745 (`# Shop item names`): Rope Pile, Bomb Bag, Bomb Box, Spectacles, Climbing Gloves, Pitcher's Mitt, Spring Shoes, Spike Shoes, Paste, Compass, Parachute, Hedjet, Skeleton Key, Royal Jelly, Jetpack, Cape, Telepack, Hoverpack, Powerpack, Webgun, Shotgun, Freeze Ray, Crossbow, Camera, Teleporter, Mattock, Boomerang, Machete, Plasma Cannon, Metal Shield, Turkey, Rock Dog, Axolotl, Monty, Percy, Poochi, Present, Skull, Rock, Pot, Arrow, Turkey. Shop type display names lines 1797–1802: General Store, Clothing Shop, Weapon Shop, Specialty Shop, Hired Hands Shop, Pets Shop, Dice House. CONFIRMED (file).

---

## 4. Items and prices

Formula (WIKI): `Price = BasePrice + LevelsCompleted × InflationCoefficient`.
- **Discrepancy**: spelunky.wiki renders the formula as `BasePrice + (LevelsCompleted + InflationCoefficient)` — almost certainly a wiki typo; the Fandom wiki and the worked example ($2,250 + 7×$250) support the multiplication form. However the same example then claims 2-4 costs $4,250, which implies **8** increments (1-1 through 2-4 counted inclusively?) rather than 7 — so the exact "levels completed" counter is ambiguous. Treat exact rounding/counting as UNVERIFIED → measure in-game (§A).
- Price randomness: no source documents random price variation; prices appear deterministic per level. UNVERIFIED either way.
- Rounding: unknown (integer math presumably; discounts produce e.g. 10%/50%/200% multipliers). UNVERIFIED.

Prices gathered (WIKI item infoboxes, "cost=$base + $coef"; label WIKI unless noted):

| Item | Base | +/level | Notes |
|------|------|---------|-------|
| Rope Pile | $2,250 | $250 | |
| Bomb Bag | $2,250 | $250 | wiki example item |
| Bomb Box | $2,250 | $250 | |
| Spectacles | $2,700 | $300 | |
| Boomerang | $2,700 | $300 | |
| Machete | $2,700 | $300 | "same price as Skeleton Key" |
| Skeleton Key | $2,700 | $300 | inferred from Machete note; infobox shows $2700+$300 |
| Pitcher's Mitt | $4,500 | $500 | |
| Spring Shoes | $4,500 | $500 | |
| Spike Shoes | $4,500 | $500 | |
| Paste | $4,500 | $500 | |
| Compass | $4,500 | $500 | |
| Camera | $4,500 | $500 | |
| Parachute | $900 | $100 | |
| Webgun | $1,800 | $200 | |
| Shotgun | $13,500 | $1,500 | |
| Freeze Ray | $9,000 | $1,000 | |
| Crossbow | $7,200 | $800 | |
| Teleporter | $9,000 | $1,000 | |
| Mattock | $7,200 | $800 | |
| Cape | $10,800 | $1,200 | |
| Telepack | $10,800 | $1,200 | |
| Hoverpack | $10,800 | $1,200 | (was $20,000 base pre-1.15.0a) |
| Powerpack | $16,000 | $1,600 | |
| Jetpack | $18,000 | $2,000 | (wikitext had typo "$18.000") |
| Royal Jelly | $18,000 | $2,000 | also sold by Tun for flat $20,000 base per page note |
| Plasma Cannon | $50,000 | — | coefficient not shown; likely 0 or n/a |
| Present | $8,000 | $800 | |
| Hedjet | $40,000 | $0 | static, Black Market only |
| Golden Idol (sold TO shop) | — | — | shop *buys* idols: "$5,000 base price, increases by $5,000 after every area" (WIKI Golden Idol (2)) |
| Dice game entry | $2,500 | $0 | Shopkeeper dice house (strings00.str: "You bet $%d!" + wiki) |
| Dice game entry (Tusk) | $5,000 | $0 | WIKI Madame Tusk (2) |
| Hired Hand | ? | ? | not found in sources → §A |
| Pet (cat/dog/hamster) | ? | ? | not found → §A |
| Cave Turkey / Rock Dog / Axolotl (pet shop mount) | ? | ? | not found → §A |

Discounts (WIKI):
- **Black Market**: all items at their 1-2 price (base + 1×coefficient); Big Spender discount still applies; Crown impossible there legitimately.
- **Crown**: 50% discount ("royalty").
- **The True Crown**: prices ×2 ("discount of 200%"), overrides Crown discount.
- **Big Spender**: buying out an entire shop (excluding Hired Hand Shops, Dice Houses, Black Market shops per Fandom; spelunky.wiki says "excluding Hired Hand Shops, Dice Houses, and shops in the Black Market") grants permanent 10% off all future Shopkeeper shops. Cannot be earned inside Black Market. Never lost, even if Association angered.
- All discounts stack; order of operations (Black Market reprice → discounts) per WIKI.
- Tun: 5% discount normally / 50% when Association angered (WIKI Tun (2)) — whether this stacks with Crown/Big Spender is UNVERIFIED.
- Caveman shopkeeper: "massive discount" vs treasure value (WIKI, qualitative only).

Special cases:
- Buying an Idol *from* the player: shopkeeper says "I'm happy to take that off your hands!" (strings00.str:1814 comment + line). Price = idol sale value above.
- Reentering a bought-out shop: "I'm completely sold out!" / Dice House: "The Dice House is closed! I'm out of items!" (strings00.str).
- "Wow, big spender! I'll remember you!" on buyout (strings00.str).

---

## 5. Buying

CONFIRMED:
- Prompt strings: `Use Door/Buy` (strings00.str:188 — button prompt), `Buy %ls`, `Hire %ls` (strings00.str:1697-1698).
- The buy button is the **Use Door/Buy** input = `BUTTON.DOOR`/`INPUTS.DOOR = 32` (lua_enums.txt). Default keyboard binding `A`, gamepad "Purchase/Bet" per secondary sources (WIKI/UNVERIFIED for exact pad mapping).
- Purchase sound: `shop_buy.wav`; failed/denied: `shop_nope.wav`; item focus: `shop_focus.wav`; picking up bought item: `shop_pick_up.wav`; entering shop: `shop_enter.wav` (soundbank/wav, CONFIRMED files; exact trigger mapping partially inferred).
- `Purchasable.equip(Entity who)` — virtual called after purchase; "changes the DummyPurchasableEntity into the real entity plus tries to equip it, or pick it up (for stuff like weapons), or give the powerup" (Overlunky docs, CONFIRMED). `ENTITY_OVERRIDE.EQUIP = 93`, `LIBERATE_FROM_SHOP = 35`.
- Shop items are `Purchasable` entities with an `int price` field (Entity docs) and tracked in `StateMemory.room_owners.owned_items` / `owned_rooms` (`RoomOwnersInfo`, CONFIRMED Overlunky docs).
- `ENT_TYPE_DUMMY*` purchasable dummies exist (`DummyPurchasableEntity` class, docs).
- Co-op: `get_current_money(player)` is per-player (docs `add_money`/`get_current_money`); each player buys with own gold — exact co-op edge cases (shared shop focus, who "owns" the purchase for aggro) UNVERIFIED → §A.
- Not enough money: `shop_nope.wav` exists; no dedicated dialogue string found in strings00.str shop section → likely just the sound + no purchase. UNVERIFIED.
- Ownership after buying: item leaves `owned_items` only via the buy path (Overlunky example comment); stolen/destroyed items do not grant Big Spender progress.
- Dice betting uses a separate "Purchase/Bet" prompt per control references (WIKI/secondary); `ITEM_DICE_BET` (id 449) is the bet item entity.

---

## 6. Theft and aggression

### 6.1 Triggers (WIKI + version history + docs)
- Taking an unpaid item out of the shop (stealing) → "Stop, thief!" and starts Sparrow's quest if before 3-1.
- Damaging the shopkeeper or shop property by any other means → "Vandal!".
- Re-rolling an already-rolled die / taking dice out of dice shop → "Cheater!".
- Damage to ANY shopkeeper in a level switches ALL shopkeepers in that level to attack state.
- Version history (WIKI): vendors anger if a player using Climbing Gloves drops anything over their heads; if a player drops their backpack on them; breaking a shop tile; explosions; ropes used to steal; throwing objects; hitting other NPCs/merchants (magmar tagging bug fixed). Frozen vendors don't spawn weapons when a bomb is thrown inside, when webbed, or when a shop tile is broken (1.20.3a).
- `RoomOwner.aggro_trigger` — "setting this makes him angry, if it's shopkeeper you get 2 aggro points" (Overlunky docs, CONFIRMED). `was_hurt` "also is set true if you set aggro to true, gets triggered even when whipping".

### 6.2 Consequences / wanted system (WIKI — Forgiveness (2), Shopkeeper (2))
- **Sin system**: Assault = 2 sin (once per level max), Murder = 4 sin per kill. Sin −1 per level exited (including crime levels). At 0 sin → forgiven ("You feel forgiven." — strings00.str:1819-ish feelings list includes "You feel forgiven.").
- Wanted state: wanted poster appears in all shops (`BG_SHOPWANTEDPOSTER`/`BG_SHOPWANTEDPORTRAIT` entities); hostile shopkeeper(s) spawn at the main exit door of subsequent levels; outposts with 2–4 shopkeepers spawn after ~5–8 shopkeeper kills ("sin equivalent").
- Stealing while already angry = free (no extra sin) unless you hurt shopkeepers/damage shop.
- Accountability rules: freeze-ray steal + leave before unfreeze = no sin; static traps (spikes, lava, totem, spark traps, untouched landmines/arrow traps, spikeballs, sacrificial altar, mantrap kill while calm) don't count as murder; clone-gun kills DO count; Drill through shop = assault + possible murder.
- Angered shops: goods remain but shop is inactive; prices/wanted poster change; items takeable freely.
- Exit-door ambush shopkeepers never spawn in Olmec's Lair, Abzu, Tiamat's Throne, Hundun's Hideaway, Cosmic Ocean (WIKI).
- `SAFE_SETTING.ANGRY_SHOPKEEPER = 28` — "Angry Shopkeeper Icon" toggle (strings00.str:284-285, lua_enums). `QUEST_FLAG.SHOP_SPAWNED=5`, `SHOP_BOUGHT_OUT=11`, `CAVEMAN_SHOPPIE_AGGROED=9`, `WADDLER_AGGROED=10` (lua_enums).

---

## 7. Shopkeeper NPCs

### 7.1 Regular Shopkeeper (`ENT_TYPE_MONS_SHOPKEEPER`, id 296; clone id 273)
Stats (entities.json, CONFIRMED Modlunky2): damage 1, height 1.25, width 1.25, jump 0.1, max_speed 0.04, acceleration 0.04, friction 0.015, life 10, weight 0.75, technique 7, sprint_factor 2.5, search_flags 4, collision side 0.35 / up −0.145..+0.395.
WIKI: 10 HP, damage 1+stun (throw) / 4+stun (shotgun), stunnable, has corpse, **whip-immune**, stun ≈1 s (longer vs Camera?), jumps up to 3 blocks, shotgun fires only within ~4 tiles horizontally and ~12 vertically, throws players at close range (1 dmg + stun), can pick up and fire Freeze Rays and Plasma Cannons (not other weapons), climbs ladders/ropes/vines/chains but won't start climbing if player is within ~3 tiles vertically, patrol→attack states, "lose interest" timer exists (`RoomOwner.lose_interest_timer`).
Drops (DROP enum): `SHOPKEEPER_GOLDCOIN`=62, `SHOPKEEPER_GOLDBAR`=63, `SHOPKEEPER_GENERATOR_1`=95. `has_key` field: drops key after stun/kill. `name` field: 0–27 name index (Ali, Bob, Comso…; >28 = random string, can crash — Overlunky docs). 28 names per wiki: Ali, Bob, Cosmo, Darwin, Ear, Earl, Frank, Garth, Hakim, Iggy, Ivan, Jimbo, Kinni, Lou, Micky, Nacho, Omar, Pancho, Quincy, Ron, Sparky, Tarn, Ulf, Vern, Wang, Willy, Xander, Yoshi, Ziggy (Ear/Earl both exist post-1.20.4a).
Armed with Shotgun; `shotgun_attack_delay`/`countdown_timer` gates firing. Animation frames documented in entities.json (walk 8f@5, angry variants 25/26 10f@5 on texture 117, etc.).

### 7.2 Other shop NPCs (entities.json stats, CONFIRMED Modlunky2; behavior WIKI where noted)

| Entity | id | dmg | life | notes |
|--------|----|-----|------|-------|
| `MONS_MERCHANT` (Tun) | 297 | 1 | 10 | RoomOwner; arrows_left, reload_timer, challenge_fee_paid, shop_entered, murdered, tiamat_encounter fields (docs). Angers like shopkeeper; spawns at exit 30 s after angering; 5%/50% discounts; accepts idols; dialogue = challenge merchant lines |
| `MONS_YANG` | 298 | 1 | 10 | RoomOwner; pet shop; turkey quest (turkeys_in_den set, quest_incomplete); special_message_shown for palace/black market/one-way door |
| `MONS_MADAMETUSK` | 305 | 2 | 10 | 2×2 size; dice house + palace; drops `MADAME_TUSK_KEY`=109 |
| `MONS_BODYGUARD` | 306 | 1 | 10 | Tusk's guards; position_state 0-3 (dice shop, palace entrances) |
| `MONS_CAVEMAN_SHOPKEEPER` | 226 | — | — | caveman shop; tripping, shop_entered fields; unique dialogue (strings00.str:1843+) |
| `MONS_GHIST_SHOPKEEPER` | 315 | 0 | 255 | life 255, damage 0, technique 17; behaves like Ghost when angered; sells $20k presents |
| `MONS_THIEF` | 304 | 1 | 10 | `thief` tile `J`; quest_thief rooms |
| `MONS_STORAGEGUY` (Waddler) | 308 | 2 | 10 | 2×2; storage room RoomOwner; `WADDLER_AGGROED` quest flag; can be made room owner via `spawn_roomowner` |
| `MONS_PROTOSHOPKEEPER` | 272 | 1 | 2 | prototype variant (Mothership area) |
| `MONS_SHOPKEEPERCLONE` | 273 | 1 | 10 | Clone Gun product |
| `MONS_PET_CAT/DOG/HAMSTER` | 327/326/328 | 1 | 3 | Pet class fields: petting_by_uid, yell_counter, sit_timer, active_state, petted_counter |
| `CHAR_HIREDHAND` | 215 | 1 | 4 | jump 0.18, max_speed 0.0725, accel 0.032, sprint 2.0 |
| `ITEM_DICE_BET` / `ITEM_DICE_PRIZE_DISPENSER` | 449/450 | 1 | — | texture 281 tiles (0,0)/(3,7) |
| `FLOOR_DICE_FORCEFIELD` | 86 | — | — | texture 281 tile (2,6) |

RoomOwner common fields (Overlunky docs, CONFIRMED): `room_index`, `climb_y_direction`, `ai_state`, `patrol_timer`, `lose_interest_timer`, `countdown_timer` ("can't shot when the timer is running"), `is_patrolling`, `aggro_trigger` (+2 aggro points for shopkeeper), `was_hurt`, `should_attack_on_sight()`, `is_angry_flag_set()`, `weapon_type()`.

Dialogue (strings00.str lines 1789–1868, CONFIRMED file): welcome lines incl. Crown/True Crown variants, "I'm completely sold out!", shop names, "You bet $%d! Now roll the dice!", "You rolled a %d!", "You lose./You win!/You win a prize!", "Stop, thief!/Vandal!/Cheater!/Wow, big spender!", idol-sale line; Caveman shopkeeper utterances; Yang pet-shop lines; Madame Tusk lines ($%d thank-you, roll results, "High roller… Palace of Pleasure", thief insults); Bodyguard lines; Storage Guy lines; "You feel forgiven." feeling.

---

## 8. Sounds

All files under `Spelunky2/Mods/Extracted/soundbank/` (CONFIRMED files exist; trigger mapping partly inferred/WIKI):

| File | When (inferred/WIKI) |
|------|----------------------|
| `wav/shop_enter.wav` | entering a shop zone |
| `wav/shop_focus.wav` | focusing/hovering a purchasable |
| `wav/shop_buy.wav` | successful purchase |
| `wav/shop_nope.wav` | denied purchase / invalid action |
| `wav/shop_pick_up.wav` | picking up purchased item |
| `wav/shopkeeper_die_01..03.wav` | shopkeeper death |
| `wav/npc_shopkeeper_neu_01..03.wav` | neutral shopkeeper barks |
| `wav/npc_shopkeeper_neg_01..03.wav` | negative barks |
| `wav/npc_shopkeeper_pos_01..03.wav` | positive barks |
| `wav/npc_shopkeeper_ang.wav` | angry shopkeeper bark |
| `wav/npc_merchant_{neu_01,neu_02,pos,neg}.wav` | Tun/merchant barks |
| `wav/npc_yang_{neu,pos,neg}.wav` | Yang barks |
| `wav/npc_tusk_{neu_01..03,pos_01..03,neg_01..03}.wav` | Madame Tusk barks |
| `wav/npc_caveman_shopkeeper_{neu,pos,neg}.wav` | caveman shopkeeper barks |
| `wav/npc_bodyguard_{neu,pos,neg}.wav` (spelled `ncp_` in file? — actual: `ncp_bodyguard_*`? listing shows `ncp_bodyguard_neg/neu/pos.wav` — see note) | Tusk bodyguards |
| `wav/bodyguard_die_01..03.wav`, `wav/tusk_die.wav`, `wav/yang_die.wav`, `wav/caveman_shopkeeper_die.wav` | respective deaths |
| `wav/pick_up_dice.wav`, `wav/collision_dice_01..05.wav` | dice minigame pickup/impacts |
| `wav/coin_bounce_01..05.wav`, `wav/gold01/02.wav` | money/coin sounds (shop purchases likely use coin sounds — UNVERIFIED) |
| `wav/ghist_a01..f05.wav` (30 files) | Ghist shopkeeper/ghost babble |
| `ogg/BGM_Vendor_A..E` + `_Caveman`, `_Egg`, `_Ghist`, `_Merchant`, `_Storage`, `_Tusk`, `_Yang` | shop background music per vendor type |
| `ogg/BGM_Black_Market_{Pre,Part_A,Part_B,Transition,Bazaar}.ogg` | Black Market music |

Note: the bodyguard file prefix in the extracted folder is `ncp_bodyguard_*.wav` (likely a typo in the original bank for `npc_`). Exact sound-event names/ids are inside `soundbank.bank`/`soundbank.strings.bank` (not decoded here).

---

## 9. Sprites

Texture indices from entities.json animations → `textures.json` paths (DDS names; extracted PNG equivalents live in this project's `public/textures/extracted/`):

| Entity | texture idx → sheet | Project PNG frames |
|--------|--------------------|--------------------|
| `MONS_SHOPKEEPER` (296) | 308 `monstersbasic01.DDS` (16×16 grid of 128px) + anim subtextures 90/96/97/105-109/112/117/127 | `extracted/MONS/mons_shopkeeper__a{0,1,2,3,7,8,11,12,13,15,16,17,18,25,26,33}.png` |
| `MONS_SHOPKEEPERCLONE` (273) | 308 same sheet | `mons_shopkeeperclone__a*.png` |
| `MONS_MERCHANT` (297, Tun) | 309 `monstersbasic02.DDS` + 218/224/225/233-237/240/245/255 | (people sheet; check `extracted/MONS` or store/) |
| `MONS_YANG` (298) | 310 | — |
| `MONS_CAVEMAN_SHOPKEEPER` (226) | per-anim: 80/81 (journal_stickers?), 91-96, 105-107, 64, 160/165 | `mons_caveman_shopkeeper__a*.png` |
| `MONS_GHIST_SHOPKEEPER` (315) | 341 `monsters_ghost.DDS` (anim keys 22, 41) | `mons_ghist_shopkeeper__a{22,41}.png` |
| `MONS_MADAMETUSK` (305) | 323 | `Entities/BigMonsters/madame_tusk.png` in game Textures |
| `MONS_BODYGUARD` (306) | 309 | — |
| `MONS_PET_*` (326-328) | 307 | — |
| `CHAR_HIREDHAND` (215) | 305 `char_hired.DDS` | — |
| Shop BG pieces | `BG_SHOP` tex 231 `floorstyled_wood.DDS`; `BG_SHOP_ENTRANCEDOOR` 231; `BG_SHOP_BACKDOOR` 235 `floorstyled_wood`; `BG_SHOPWANTEDPOSTER` 233 tile(3,3); `BG_SHOPWANTEDPORTRAIT` 285 `char_yellow.DDS` tile(2,11); `BG_SHOP_DICEPOSTER` 282 `floormisc.DDS` tile(3,3); `DECORATION_SHOPSIGN` 233 tile(2,4); `DECORATION_SHOPSIGNICON` 231; `DECORATION_SHOPFORE` 231; `BG_VAT_SHOPKEEPER_PRIME` 280 `deco_extra.DDS` tile(2,0) 4×6; `BG_DOOR_GHIST_SHOP` 133 `floor_cave.DDS` | `extracted/BG/bg_shop*.png`, `extracted/DECORATION/decoration_shop*.png`, `extracted/FLOOR/floor_shopkeeper_generator.png`, `extracted/BG/bg_vat_shopkeeper_prime.png`, `extracted/BG/bg_door_ghist_shop.png` |
| Dice entities | `ITEM_DICE_BET`/`PRIZE_DISPENSER`/`FLOOR_DICE_FORCEFIELD`/`SHOPKEEPER_GENERATOR` all tex 281 `floormisc.DDS` tiles (0,0),(3,7),(2,6),(3,2) | — |
| Sign icon per shop type | `DECORATION_SHOPSIGNICON` + `SHOP_TYPE` presumably selects icon (dog sign etc. — `decoration_basecampdogsign` exists but is basecamp) | UNVERIFIED exact icon mapping |

Shop floor/wall visuals: shop tiles are floor/activefloor entities flagged `SHOP_FLOOR` rendered with the area's `floorstyled_*` theme sheet (e.g. `floorstyled_wood` for shops, `floorstyled_pagoda` for Tusk's) plus `deco_extra` props — exact per-tile mapping UNVERIFIED (engine-side tile→entity resolution).

---

## A) Things measurable only in-game (+ suggested Overlunky tests)

1. **Exact price formula** — levels-completed counter, rounding, any random variance.
   Test: seed a run, `play_seeded`, enter 1-2 shop, read `get_entity(uid).price` on each `Purchasable` before buying; repeat at 2-4, after shortcut, in Black Market. Compare vs base+coef table.
2. **Discount stacking order & rounding** — Crown × Big Spender × Black Market reprice.
   Test: give Crown (`give`/`add_item`), force Big Spender flag, read `.price` in BM vs normal shop.
3. **Item pools & weights** — "equal chance" claim, Presents inclusion rate, no-duplicate rule, pet-shop mount weights (turkey/rockdog/axolotl), hired-hand/clothing item pick.
   Test: `define_procedural_spawn`/`set_seed` loop over many seeds; log `get_entity_type` of each shop item via `state.room_owners.owned_items`.
4. **Shop spawn chance 2/X** — exact level counter, interaction with other special rooms.
   Test: batch-seeded runs, `get_room_template` per level, count `SHOP*` templates vs level number.
5. **Hired Hand / Pet / mount prices** — not in any source.
   Test: spawn pet shop (`spawn_shopkeeper` + `add_item_to_shop` or find seeded one), read `.price` of `MONS_PET_*`, `MONS_HIREDHAND`/`CHAR_HIREDHAND`, turkey/rockdog/axolotl.
6. **Not-enough-money behavior** — exact feedback (sound only? dialogue? partial?).
   Test: set money to 0 (`add_money` negative?), attempt buy, watch `shop_nope` + speechbubble.
7. **Co-op purchase ownership & aggro attribution** — which player's sin/aggro triggers.
   Test: 2-player seeded run; P1 steals, P2 watches; check `angry_shopkeeper` flag per player, sin counters.
8. **Sin/aggro point values** — verify 2/4 sin, +2 aggro points (`aggro_trigger`), outpost threshold (5–8 kills), exit-ambush spawn timing.
   Test: scripted theft/murder sequences; inspect `savegame`/player flags and count exit-room shopkeeper spawns over levels.
9. **Shotgun firing delay & range** — `shotgun_attack_delay`/`countdown_timer` units, exact x/y trigger distances.
   Test: spawn angry shopkeeper (`aggro_trigger=true`), place player at varying offsets, log shot frames.
10. **Shop tile destruction semantics** — which tiles carry `SHOP_FLOOR`, what happens to items/owner when wall/floor destroyed (does shop deactivate? items freed?).
    Test: `kill_entity`/terrain edit on shop tiles; check `is_inside_active_shop_room`, `owned_items`, item `SHOP_ITEM` flag.
11. **Stun duration** — wiki "~1 s", Camera exception; verify frames.
    Test: `stun`/damage shopkeeper, count frames until `CHAR_STATE` exits STUNNED.
12. **Patrol/attack AI parameters** — patrol speed, `patrol_timer`, `lose_interest_timer` durations, ladder-climb 3-tile rule, throw range.
    Test: observe `ai_state`, timers via entity fields over frames.
13. **Weapon pickup rules** — confirm only Shotgun→Freeze Ray/Plasma Cannon substitution; drop tables (`SHOPKEEPER_GOLDCOIN/GOLDBAR/GENERATOR_1` chances).
    Test: kill shopkeeper N times, log `DROP` spawns.
14. **Dice minigame internals** — prize table (which pool items, weights), $5000 payout rule, 3-prize cap, Tusk 5-prize/5×$10k? rules, forcefield reward spawn.
    Test: `change_diceshop_prizes` exists; use it + scripted dice rolls (`ITEM_DICE_BET`); log `ITEM_DICE_PRIZE_DISPENSER` contents.
15. **Wanted poster/picture conditions** — when `BG_SHOPWANTEDPOSTER` vs `BG_SHOPWANTEDPORTRAIT` appears; per-player vs shared in co-op.
16. **Shop zone rectangle** — exact `is_inside_shop_zone` bounds vs room bounds (camera zoom area).
17. **Price display** — HUD rendering of price tags (which entity/draw depth; "price tags" sprites).
18. **Ghist shop $20,000 presents** — confirm flat price, loot table, curse requirement, anger behavior (ghost-like chase).
19. **Caveman shopkeeper pool/discount numbers** — exact discount %, item pool, anger→Tun replacement rule.
20. **Tun spawn rules** — backlayer spawn chance per level, mutual exclusion with shopkeeper shop, exit-ambush timing (30 s), discount %s.

## B) Could not find

- Exact per-item price table beyond the ~30 wiki infobox values collected (esp. **Hired Hand, pets, mounts, Metal Shield coefficient, Plasma Cannon coefficient**) — not in strings, entities.json, or lvl files; lives in exe code.
- Exact shop spawn probability implementation (2/X formula is WIKI; `SHOP_CHANCE` logic step exists but internals unknown).
- Which engine code assigns `SHOP_FLOOR`/`SHOP_ITEM` flags and how tile destruction updates them.
- Exact rounding rule for discounts (10%/50%/200% multipliers) and whether prices can be non-multiples of $50/$100.
- Whether prices have any random component.
- Exact buy-button edge cases: buying while moving, buying items that are also `PICKUPABLE`, co-op simultaneous buys.
- Sound-bank event names/ids mapping wav files to triggers (bank not decoded).
- Exact sign-icon → SHOP_TYPE texture mapping.
- `.posse` room gameplay role (template contains shopkeepers+posters but no docs found).
- `SHOP_JAIL_BACKLAYER` (44) and `GHISTSHOP_BACKLAYER` (87) exact usage.
- Whether `;` (`shop_wall%50`) and the attic/basement `6000060000` rows have special semantics beyond comments.
- Black Market shop assignment: how the 6 shop rooms map to SHOP_TYPEs and the 7th Hedjet stall (position-based? seeded?).

---

## Section completeness

| # | Section | Status |
|---|---------|--------|
| 1 | Layout | **Mostly complete** — all shop templates extracted verbatim; sign-icon mapping and a few tile semantics (`b`, `6`) unverified |
| 2 | Shop tiles/entities | **Mostly complete** — flags/APIs confirmed; destruction semantics partially unknown |
| 3 | Shop types | **Mostly complete** — enum + spawn rules + pools (WIKI); exact chances need in-game tests |
| 4 | Items/prices | **Partial** — ~30 prices from wiki; hired-hand/pet/mount prices and rounding missing |
| 5 | Buying | **Mostly complete** — button/prompts/sounds confirmed; edge cases listed in §A |
| 6 | Theft/aggression | **Mostly complete** — sin system WIKI-documented; exact point values/tags measurable |
| 7 | Shopkeeper | **Mostly complete** — stats/fields/dialogue confirmed; AI timings need measurement |
| 8 | Sounds | **Complete (files)** — every shop-related wav/ogg listed; event-name mapping inside .bank undecoded |
| 9 | Sprites | **Mostly complete** — entity→texture→PNG paths mapped; per-tile floorstyled mapping unverified |
