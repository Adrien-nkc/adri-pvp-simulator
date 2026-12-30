// All tunable values live here. Speeds marked "estimate" are starting values.
// CONTACT_TESTS.md:5,27 confirm strict horizontal eligibility for players.
// Keep the symmetric vertical cutoff provisional, particularly for rising shots.
const standardImpact = {
  minVxTilesPerFrame: 0.15,
  minVyTilesPerFrame: 0.15,
  damage: 1,
  stunFrames: 120,
  invincibilityFrames: 15,
  // Supplied player measurements specify both velocity components.
  // The separate corpse gain remains a design setting, independent of weight.
  knockbackXScale: 0.8,
  corpseKnockbackXScale: 1,
  knockbackUpTilesPerFrame: 0.1,
};
export type ObjectImpact = typeof standardImpact & {
  enemyInvincibilityFrames?: number;
};

// Thrown-object response. Friction is the loss of horizontal speed (tiles/frame)
// per grounded frame. Restitution applies to the normal component only.
// The old 0.3 tiles/sec per tick equals 0.005 tiles/frame per tick.
const itemMotion = {
  gravityScale: 1,
  inclusiveFloorCutoff: false,
  wallElasticity: 0.5,
  floorElasticity: 0.5,
  ceilingElasticity: 0,
  friction: 0.005,
  airDragTilesPerSec2: 0,
  maxBounces: 1,
  minBounceVyTilesPerSec: 0,
  maxBounceVyTilesPerSec: Infinity,
  weightedBounce: false,
  breakOnImpact: false,
};

// Measured axis factors. Ceiling response beyond rocks and cavemen and
// the following-step timing of floor friction beyond rocks and bombs are generalisations.
const projectileMotion = {
  ...itemMotion,
  weightedBounce: true,
  maxBounces: Infinity,
  wallElasticity: 0.25,
  floorElasticity: 0.5,
  ceilingElasticity: 0.5,
};

const rockFriction = 0.04; // PHYSICS_TEST_LOG.md:40-42
const actorCenterAboveFeetTiles = 0.55; // standing origin, independent of the collision box

type ItemResponse = 'durable' | 'fragile' | 'container' | 'locked' | 'special';

// Artwork cells on the existing rubble sheet. Sizes are sprite dimensions
// in tiles; the terrain box is independent of the transparent sprite margins.
const debrisMaterials = {
  ceramic: { count: 4, size: [.25, .50], box: .18, cells: [[4, 0], [6, 1]] },
  bone: { count: 3, size: [.30, .60], box: .20, cells: [[5, 0], [6, 0], [5, 3]] },
  // S2 eggplant shatters into "worthless purple chunks" (wiki). The purple
  // fx_rubble cells are teardrop/shard/blob sprites matching the eggplant's
  // purple; [4,5] and [6,7] are pixel-identical duplicates on the sheet.
  eggplant: { count: 4, size: [.28, .55], box: .20, cells: [[4, 5], [4, 6], [4, 7], [4, 8]] },
} as const;

// Provisional item-to-item tuning, in tiles/frame. The lab script lists test
// inputs, not individual outcomes. Keep actor damage and body hits separate.
const contactLimits = { minX: .10, minY: .10, relativeX: .10, relativeY: .10 };
// Measured for a thrown body pushing loose items. Reusing the impulse for
// item chains is provisional, and independently tunable on either end.
const bodyPush = { scaleX: .8, up: .10, beforeLandingOnly: false, protectOverlap: true };
function worldContact(response: ItemResponse, options: {
  debris?: keyof typeof debrisMaterials;
  loose?: Partial<typeof contactLimits>;
  thrown?: Partial<typeof contactLimits>;
  incomingScale?: number;
  scaleX?: number;
  up?: number;
  bodyPush?: Partial<typeof bodyPush>;
  whipImpulse?: number;
  acceptsPellets?: boolean;
} = {}) {
  const loose = { ...contactLimits, ...options.loose };
  return {
    response, debris: options.debris, loose, thrown: { ...loose, ...options.thrown },
    incomingScale: options.incomingScale ?? 1,
    scaleX: options.scaleX ?? .8, up: options.up ?? .10,
    bodyPush: { ...bodyPush, ...options.bodyPush },
    whipImpulse: options.whipImpulse,
    acceptsPellets: options.acceptsPellets ?? true,
  };
}

// Carryables share terrain response but have independent, editable profiles.
function carryableMotion(weight: number, response: ItemResponse = 'durable',
  options?: Parameters<typeof worldContact>[1]) {
  return {
    ...projectileMotion, weight, friction: 0.04, elasticity: 1,
    breakOnImpact: response === 'fragile',
    world: worldContact(response, options),
    impact: { ...standardImpact },
  };
}

// Full collision dimensions in tiles. The sprite and its attachment use the
// item origin, with the hitbox centred horizontally and offset vertically (+Y up).
function itemMetric(
  width: number, height: number, centerOffsetY: number,
  holdX: number, holdY: number, holdYCrouch: number,
  spriteTiles: number, cell: readonly [number, number],
) {
  return { halfW: width / 2, halfH: height / 2, centerOffsetY,
    holdX, holdY, holdYCrouch, spriteTiles, cell };
}

const potItem = { cell: [3, 1] as const, opaqueH: 72, bottomPadPx: 28 };
const crateItem = { cell: [2, 0] as const, opaqueH: 88, bottomPadPx: 18 };
const rockItem = { cell: [0, 1] as const, opaqueH: 38, bottomPadPx: 46 };
const shotgunItem = { cell: [0, 3] as const };

// Retain the game's small, capped hop and slide for thrown bodies (estimates).
const bodyMotion = {
  ...itemMotion,
  weight: 1,
  elasticity: 1, // provisional corpse only
  airDragTilesPerSec2: 3,
  friction: 0.01, // 36 tiles/sec²
  minBounceVyTilesPerSec: 7,
  floorElasticity: 0.175,
  maxBounceVyTilesPerSec: 3.3,
};

export const CONFIG = {
  tile: 64, // px per tile; 1 tile = player height
  ownership: {
    // Design default for an unmeasured case: replace stale credit on launch.
    clearOnOwnerlessLaunch: true,
  },
  impactDebug: {
    eventLimit: 5,
    panelWidth: 922,
    lineHeight: 18,
    padding: 10,
    fontPx: 13,
  },

  // Camera: visible area exactly 20 x 11.25 tiles (16:9), scaled to window,
  // black bars elsewhere. Never shows more level.
  viewTilesX: 20,
  viewTilesY: 11.25,

  // Look up/down: pan starts after lookDelay, eases in over lookPanTime (both directions).
  lookDelay: 0.5, // sec
  lookPanTiles: 3.5,
  lookPanTime: 0.2, // sec for the full ease-in pan (50% faster than 0.3s)

  // Test room, bigger than the view so camera edges can be tested.
  // Expanded by 10 tiles on the right (64 -> 74) for the Phase 1 shop room so x=0..62 is unchanged.
  levelTilesX: 74,
  levelTilesY: 34,
  groundTopRow: 32, // ground is only 2 rows thick (rows 32-33)

  // World textures (official Spelunky 2 sheets in public/textures/world/).
  // floor_cave.png is a 12x12 grid of 128px cells; bg_cave.png is 512x512.
  // Edge trim cells are centered on the 128px cell midpoint (64px) and drawn
  // straddling the exposed tile boundary. border_main.png is the separate
  // gray stone perimeter sheet (not cave dirt).
  floorSheetUrl: "/textures/world/floor_cave.png",
  // Material is per tile. The existing room is entirely brown dirt.
  terrainMaterials: {
    brown: { filter: "none", rubbleCell: [0, 0] },
    green: { filter: "hue-rotate(78deg)", rubbleCell: [0, 1] },
  },
  floorCellPx: 128,
  tileInnerCell: [1, 1], // plain wavy dirt fill (H/V wrap diff ~0.31/0.69)
  tileSurfaceCell: [5, 6], // top-exposed horizontal crust overlay (centered at y=64)
  tileBottomCell: [5, 7], // bottom-exposed overhang + shadow overlay (centered at y=64)
  tileEdgeCell: [5, 5], // side-exposed vertical edge overlay (right; flipX for left)
  borderSheetUrl: "/textures/world/border_main.png", // gray stone FLOOR_BORDERTILE sheet
  borderCellPx: 128,
  borderInnerCell: [0, 1], // gray stone fill
  borderTopCell: [2, 1], // horizontal strip in LOWER half (centered on top edge)
  borderTopShiftPx: 4, // (2,1) first fully solid row is y=68 (68-64=4px below center); shift up so outline starts on tile edge
  borderSideOutlinePx: 15, // (2,0) outer solid black outline is at x=79 (79-64=15px past center); clip dirt-adjacent top border to meet it cleanly
  borderBottomCell: [2, 2], // horizontal strip in UPPER half (centered on bottom edge)
  borderEdgeCell: [2, 0], // vertical strip (right; flipX for left)
  cavemanSheetUrl: "/textures/monsters/cave_man.png",
  cavemanCellPx: 128,
  cavemanIdleCell: [0, 2],
  cavemanWalkCells: [
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
    [4, 0],
    [5, 0],
    [6, 0],
    [7, 0],
    [0, 1],
    [1, 1],
  ] as const, // 10 frames (official entities.json key 2)
  cavemanChargeCells: [
    [3, 6],
    [4, 6],
    [5, 6],
    [6, 6],
    [7, 6],
    [0, 7],
    [1, 7],
    [2, 7],
  ] as const, // 8 frames (official entities.json key 32)
  cavemanTumbleCells: [
    [6, 3],
    [7, 3],
    [0, 4],
    [1, 4],
  ] as const,
  cavemanCorpseCell: [4, 3], // face-down knocked-out pose (also used while stunned)
  cavemanBoxTiles: 1.1, // estimate
  cavemanWalkFps: 15, // official interval 4 at 60 FPS
  cavemanChargeFps: 30, // official interval 2 at 60 FPS
  cavemanTumbleFps: 10, // estimate
  // Official ENT_TYPE_MONS_CAVEMAN physics from Spelunky 2 entities.json
  cavemanWalkSpeed: 1.2, // max_speed 0.02 tiles/frame * 60
  cavemanChargeSpeed: 4.5, // max_speed 0.02 * sprint_factor 3.75 * 60
  corpseElasticity: 0.5, // legacy loose corpse response
  corpseBounceMinVy: 2.5, // tiles/sec threshold to stop micro-bouncing (estimate)
  cavemanSightTiles: 6, // horizontal line-of-sight range when facing player
  // Body Impact Lab v3.1 recovered caveman contact, as supplied.
  cavemanContact: {
    damage: 1,
    knockbackXTilesPerFrame: 0.2,
    upTilesPerFrame: 0.1,
    stunFrames: 0,
    invincibilityFrames: 80,
    // Provisional: integrate the horizontal kick once before normal input
    // can replace it. No control lock or stun timer is added.
    impulseFrames: 1,
  },

  // Official ENT_TYPE_CHAR_* animations from Spelunky 2 entities.json (char_cyan.png, 16x16 grid)
  // Measured Spelunky 2 whip table: one 19-frame swing at 60 fps drives the
  // player arm cell, the whip lash cell, the lash centre and the hitbox.
  // Cells are flat 16x16 sheet indices (row * 16 + col). spriteFwd/spriteUp:
  // lash centre offset (forward, up) in tiles from the player centre,
  // mirrored by facing.
  whipSwing: [
    { frames: 3, player: 64, whip: 202, spriteFwd: -0.52, spriteUp: 0.32 },
    { frames: 3, player: 65, whip: 203, spriteFwd: -0.52, spriteUp: 0.32 },
    { frames: 3, player: 66, whip: 204, spriteFwd: -0.52, spriteUp: 0.32 },
    { frames: 3, player: 67, whip: 205, spriteFwd: 0.45, spriteUp: 0.05 },
    { frames: 3, player: 68, whip: 206, spriteFwd: 0.62, spriteUp: -0.3 },
    { frames: 4, player: 69, whip: 207, spriteFwd: 0.62, spriteUp: -0.3 },
  ] as const,
  dummyCorpseGroundCell: [2, 1] as const, // single still frame while dead/stunned on the floor
  dummyCorpseAirCell: [2, 2] as const, // single still frame while dead/stunned in midair
  itemsSheetUrl: "/textures/items/items.png",
  itemsCellPx: 128,
  // Uncropped 128x128 cell coords + opaque height & bottom transparent margin
  // so every prop renders uncropped and flush on the floor.
  potItem, crateItem, rockItem, shotgunItem,
  // Shotgun rules (tiles, frames at 60 Hz, +y up). Unmeasured effect timings are marked as guesses.
  shotgun: {
    cooldownFrames: 50,
    reloadSoundFrames: 23, // pick_up_shotgun.wav is ~0.38 s; reload sound starts cooldownFrames - this, ends with the cooldown
    pelletDelayFrames: 2, // pellets appear on frame 2 (press = frame 0)
    pelletCount: 6,
    pelletSpawnFwdTiles: 0.65, // from player center
    pelletSpawnUpTiles: -0.15, // from player center
    pelletVxMin: 0.2,
    pelletVxMax: 0.4,
    pelletVyMin: -0.025,
    pelletVyMax: 0.025,
    pelletHalfW: 0.2, // ENT_TYPE_ITEM_BULLET rect_collision side=0.2
    pelletHalfH: 0.1, // ENT_TYPE_ITEM_BULLET rect_collision up_plus_down=0.1
    pelletMaxLifeFrames: 120, // guess (at least 118 measured; max unknown)
    pelletSpriteCell: [0, 14] as const, // ENT_TYPE_ITEM_BULLET in items.png (entities.json:20184-20186)
    pelletSpriteTiles: 1.0, // ENT_TYPE_ITEM_BULLET width/height=1.0
    damagePlayer: 4, // per shot (not per pellet)
    damageCaveman: 3,
    stunPlayerFrames: 120,
    pelletBodyIgnoreFrames: 15, // dead body ignores pellets for ~15 frames after a hit (pass through)
    knockbackVx: 0.1,
    knockbackVy: 0.1,
    recoilVx: 0.2,
    recoilVy: 0.05,
    recoilFriction: 0.015, // grounded slide friction matching -0.185, -0.170, -0.155... (1.24 tiles)
    recoilLockFrames: 6, // held movement does not cancel recoil in first 6 frames
    // ENT_TYPE_FX_SHOTGUNBLAST in fx_big.png (entities.json:18727-18760): 5 frames, interval 2
    muzzleFlash: {
      sheetUrl: "/textures/items/fx_big.png",
      cellPx: 256,
      cells: [[0, 0], [1, 0], [2, 0], [3, 0], [0, 1]] as const,
      intervalFrames: 2,
      sizeTiles: 1.25,
    },
    // Muzzle smoke puffs using fx_small.png white smoke cell (0,2). ALL timings/sizes are guesses.
    muzzleSmoke: {
      cell: [0, 2] as const,
      count: 2, // guess
      lifeFrames: 24, // guess
      sizeStartTiles: 0.45, // guess
      sizeEndTiles: 0.9, // guess
      driftFwdTilesPerFrame: 0.02, // guess
      riseTilesPerFrame: 0.015, // guess
      opacity: 0.6, // guess
    },
  },
  // Existing crate loot items only (preserving exact relative weights from the full table).
  // Missing (not implemented in game yet): Parachute, Compass, Machete, Paste, Spring Shoes,
  // Spike Shoes, Boomerang, Web Gun, Camera, Pitcher's Mitt, Climbing Gloves, Spectacles,
  // Shotgun, Mattock, Teleporter, Crossbow, Freeze Ray, Cape, Powerpack, Jetpack, Plasma Cannon.
  crate: {
    hp: 1,
    // Horizontal measured for stunned players. Vertical and either-axis
    // eligibility are provisional. Crates have no stun timer.
    bodyImpact: { minX: 0.1, minY: 0.1, scaleX: 0.8, up: 0.1 },
    loot: [
      {
        kind: "bombBag" as const,
        weight: 34.06,
        cell: [0, 2] as const,
        bombs: 3,
        ropes: 0,
        wTiles: 0.4,
        hTiles: 0.56,
        spriteTiles: 1.0,
        bottomPadPx: 20,
      },
      {
        kind: "ropePile" as const,
        weight: 34.06,
        cell: [0, 6] as const,
        bombs: 0,
        ropes: 3,
        wTiles: 0.4,
        hTiles: 0.56,
        spriteTiles: 1.0,
        bottomPadPx: 28,
      },
      {
        kind: "bombBox" as const,
        weight: 2.04,
        cell: [1, 2] as const,
        bombs: 12,
        ropes: 0,
        wTiles: 0.78,
        hTiles: 0.78,
        spriteTiles: 1.25,
        bottomPadPx: 22,
      },
    ] as const,
    openHeld: {
      forwardTiles: 0.42,
      upTiles: 0.04,
      vxOptions: [0.02, 0.03] as const, // tiles/frame forward
      vy: 0.1, // tiles/frame up
    },
    openWhip: {
      delayFrames: 12, // frames after whip press
      vxMin: -0.05,
      vxMax: 0.05,
      vxStep: 0.01,
      vy: 0.1, // tiles/frame up
    },
    pickupPopup: {
      durationSec: 0.75, // float + fade duration (estimate)
      riseTilesPerSec: 1.4, // upward drift above player head (estimate)
      startAboveHeadTiles: 0.45,
      sizeTiles: 0.75,
    },
  },
  // Stun/carry birds: 12 frames in the sheet's second-to-last row (row 14
  // counting from 1), looped above the head. Speed and height are guesses.
  stunBirdsRow: 13,
  stunBirdsFrames: 12,
  stunBirdsFps: 12, // guess: bird cycle speed
  stunBirdsHeightFactor: 0.75, // guess: bird band sits this fraction of bird width above the hitbox top
  blood: {
    sheetUrl: "/textures/items/fx_small.png",
    cellPx: 128,
    cell: [0, 0] as const, // official glossy red blood drop
    countPerHit: 8, // estimate
    minSpeedTiles: 2, // estimate
    maxSpeedTiles: 6, // estimate
    upSpeedMinTiles: 3, // estimate
    upSpeedMaxTiles: 7, // estimate
    gravityScale: 1, // falls with CONFIG.gravity
    sizeTiles: 0.22, // estimate
    lifetime: 1.5, // sec (estimate)
    fadeTime: 0.6, // sec fade out at end of lifetime (estimate)
    maxParticles: 120, // hard cap on active particles
  },
  bgUrl: "/textures/world/bg_cave.png",
  bgTilePx: 512, // world px per background repeat (seamless 512x512; ~2.5x1.4 repeats in view)

  // Player-1 HUD. All boxes are CSS px relative to origin (originX, originY)
  // at the canvas top-left, multiplied by scale. Icon cells are pixel rects in
  // the 32px-chunk hud.png atlas (modlunky2 hud.rs chunk map); each sprite is
  // alpha-cropped, then fitted inside its box (aspect kept, centred, bottom-aligned).
  hud: {
    sheetUrl: "/textures/ui/hud.png",
    scale: 1,
    originX: 16,
    originY: 12,
    tint: "#4b7a9c",
    heartCell: [0, 192, 64, 256] as const, // hud_heart chunk (0,6)-(2,8)
    bombCell: [128, 64, 192, 128] as const, // hud_bomb chunk (4,2)-(6,4)
    ropeCell: [192, 64, 256, 128] as const, // hud_rope chunk (6,2)-(8,4)
    dollarCell: [256, 64, 320, 128] as const, // hud_dollar chunk (8,2)-(10,4)
    heartBox: [0, 0, 62, 54] as const,
    healthText: { x: 50, y: 30, h: 26 } as const,
    bombBox: [100, 16, 35, 38] as const,
    bombText: { x: 128, y: 37, h: 17 } as const,
    ropeBox: [155, 18, 48, 36] as const,
    ropeText: { x: 200, y: 37, h: 17 } as const,
    money: { iconSize: 34, gap: 6, textH: 22 } as const, // provisional top-right layout
    iconAlpha: 0.85,
    textColor: "#d6d6d6",
    outlineColor: "#222222",
    outlinePx: 2,
  },

  // Official extracted WAV effects copied into public/sounds/.
  sounds: {
    whip: "/sounds/whip01b.wav",
    whipHit: "/sounds/whip02b.wav",
    potBreak: "/sounds/destructible_ceramic01.wav",
    crateBreak: "/sounds/crate_break_01.wav",
    rockPush: "/sounds/collision_rock_hard_01.wav",
    enemyDie: "/sounds/caveman_death01.wav",
    stunWake: "/sounds/stun_wake_01.wav",
    jump: "/sounds/player_jump04.wav",
    ledgeGrab: "/sounds/grab_ledge_solid_01.wav",
    bombExplode: "/sounds/explosion_a01_limit.wav",
    damage: [
      "/sounds/blood_splurt01.wav",
      "/sounds/blood_splurt02.wav",
      "/sounds/blood_splurt03.wav",
      "/sounds/blood_splurt04.wav",
      "/sounds/blood_splurt05.wav",
    ],
    pickupRock: "/sounds/pick_up_rock.wav",
    pickupPot: "/sounds/pick_up_pot.wav",
    pickupCrate: "/sounds/pick_up_crate.wav",
    pickupBomb: "/sounds/pick_up_bomb.wav",
    pickupBody: "/sounds/pick_up_body.wav",
    pickupShotgun: "/sounds/pick_up_shotgun.wav",
    pickupSkull: "/sounds/pick_up_skull.wav",
    pickupIdol: "/sounds/pick_up_idol.wav",
    pickupKey: "/sounds/pick_up_key.wav",
    pickupChest: "/sounds/pick_up_chest.wav",
    pickupPresent: "/sounds/pick_up_present.wav",
    pickupEggplant: "/sounds/pick_up_eggplant.wav",
    pickupDie: "/sounds/pick_up_dice.wav",
    pickupUshabti: "/sounds/ushabti_gold.wav", // provisional: no pick_up_ushabti exists
    dieCollision: [
      "/sounds/collision_dice_01.wav",
      "/sounds/collision_dice_02.wav",
      "/sounds/collision_dice_03.wav",
      "/sounds/collision_dice_04.wav",
      "/sounds/collision_dice_05.wav",
    ],
    eggplantBreak: [
      "/sounds/eggplant_break_01.wav",
      "/sounds/eggplant_break_02.wav",
      "/sounds/eggplant_break_03.wav",
      "/sounds/eggplant_break_04.wav",
      "/sounds/eggplant_break_05.wav",
      "/sounds/eggplant_break_06.wav",
      "/sounds/eggplant_break_07.wav",
      "/sounds/eggplant_break_08.wav",
      "/sounds/eggplant_break_09.wav",
      "/sounds/eggplant_break_10.wav",
    ],
    boneBreak: [
      "/sounds/destructible_bone_01.wav",
      "/sounds/destructible_bone_02.wav",
      "/sounds/destructible_bone_03.wav",
      "/sounds/destructible_bone_04.wav",
      "/sounds/destructible_bone_05.wav",
    ],
    shotgunFire: [
      "/sounds/shotgun_fire01.wav",
      "/sounds/shotgun_fire02.wav",
      "/sounds/shotgun_fire03.wav",
      "/sounds/shotgun_fire04.wav",
    ],
    shotgunRicochet: [
      "/sounds/ricochet01.wav",
      "/sounds/ricochet02.wav",
      "/sounds/ricochet03.wav",
    ],
    shotgunSnap: [
      "/sounds/shotgun_snap01.wav",
      "/sounds/shotgun_snap02.wav",
    ],
    pickupSting: "/sounds/item_get_sting.wav",
    shopEnter: "/sounds/store/shop_enter.wav",
    shopBuy: "/sounds/store/shop_buy.wav",
    shopNope: "/sounds/store/shop_nope.wav",
    dropItem: "/sounds/imp_drop.wav",
    ropeGrab: "/sounds/climb_ladder07.wav",
    ropeThrow: [
      "/sounds/rope_toss_01.wav",
      "/sounds/rope_toss_02.wav",
      "/sounds/rope_toss_03.wav",
      "/sounds/rope_toss_04.wav",
    ],
    ropeAttach: [
      "/sounds/rope_attach.wav",
      "/sounds/rope_attach01.wav",
      "/sounds/rope_attach02.wav",
      "/sounds/rope_attach03.wav",
      "/sounds/rope_attach04.wav",
      "/sounds/rope_attach05.wav",
      "/sounds/rope_attach06.wav",
      "/sounds/rope_attach07.wav",
      "/sounds/rope_attach08.wav",
      "/sounds/rope_attach09.wav",
    ],
    bodyHit: [
      "/sounds/body_thud01.wav",
      "/sounds/body_thud02.wav",
      "/sounds/body_thud03.wav",
      "/sounds/body_thud04.wav",
      "/sounds/body_thud05.wav",
      "/sounds/body_thud06.wav",
      "/sounds/body_thud07.wav",
      "/sounds/body_thud08.wav",
    ],
  },
  soundMasterVolume: 0.7, // post-normalization master gain for all SFX
  inventoryCap: 99, // hard limit for bomb/rope counters

  player: {
    widthTiles: 0.56, // 2 * half-width 0.28 (measured)
    heightTiles: 0.7, // 2 * half-height 0.35 (measured)
    crouchHeightTiles: 0.5, // estimate
    walkSpeed: 4.35, // tiles/sec (estimate)
    runSpeed: 8.7, // tiles/sec (estimate)
    airAccelTilesPerFrame: 0.032, // measured horizontal air accel per frame toward walk (0.0725) or run (0.145)
    crawlSpeed: 2, // tiles/sec
    walkAnimFps: 12, // walk cycle frames 2-9
    // Official ENT_TYPE_CHAR look-up (animation key 29): 4 frames, interval 2
    // at 60 FPS, repeat 0 — tilts once then holds the last frame.
    lookUpAnimFps: 30,
    lookUpStartFrame: 128, // sheet frame index of looking_up_1 (row 8, col 0)
    lookUpFrameCount: 4,
    crawlAnimFps: 8, // crawl cycle frames 22-28 (estimate)
    // Official ENT_TYPE_CHAR jump = 0.1803 tiles per 1/60 s frame.
    jumpVelocityTilesPerFrame: 0.1803,
    ledgeJumpVelocityTilesPerFrame: 0.1603, // Overlunky-measured hang jump launch
    ledgeHangDepthTiles: 0.7, // Overlunky-measured hang position below ledge top
    crawlOff: {
      // Provisional crossing threshold. Last observed crawl centre was 0.15296 past the edge.
      triggerTiles: 0.16,
      frames: 29,
      descentTilesPerFrame: 0.02302,
      cells: [36, 37, 38, 39, 40, 41, 42], // Existing reach, turn and lower poses.
    },
    jumpCutPerFrame: 0.8, // vy multiplier each airborne rising frame without Space held
    maxFallSpeedTilesPerFrame: 0.4, // player terminal velocity (24 tiles/sec)
    coyoteFrames: 4, // airborne frames after walk-off where jump is still accepted
    walkOffHoldFrames: 4, // first airborne frames after walk-off held at -walkOffVy
    walkOffVyTilesPerFrame: 0.01, // downward speed during walk-off hold
    jumpBufferFrames: 2, // frames before landing where a held press still triggers jump
    fallDamage: [
      { minTiles: 32, damage: 99, stunFrames: 0, bounceVy: 0 },
      { minTiles: 24, damage: 4, stunFrames: 100, bounceVy: 0.25 },
      { minTiles: 16, damage: 2, stunFrames: 100, bounceVy: 0.18 },
      { minTiles: 8, damage: 1, stunFrames: 100, bounceVy: 0.1 },
    ] as const,
    spriteBoxTiles: 1.25, // 1.25 x 1.25 sprite centered on player center (0.55 above feet)
    holdFrame: 43, // official "Hold" pose — char_cyan.png 'holding' tile (row 2, col 11); entities.json key 1
    heldStillFrame: 151, // still "hands up" pose while carried (row 9, col 7)
    carriedStunFrame: 33, // carried + stunned/dead pose (row 3, col 2 counting from 1)
  },

  rope: {
    startingCount: 99, // TEST: unlimited-ish rope inventory
    grabRangeTiles: 0.45, // estimate (measured between 0.38 and 0.61 tiles from rope center)
    topGrabAboveCenterTiles: 0.5,
    floorJumpBlockedFrames: 6, // Includes the press frame.
    jumpVelocityTilesPerFrame: 0.18, // Measured rope jump-off vy (tiles/frame)
    // Launch is sampled before gravity. Use the player's logical center.
    launchUp: 0.34,
    centerAboveFeet: actorCenterAboveFeetTiles,
    maxSegments: 7,
    firstSegmentDelay: 1,
    segmentInterval: 4,
    climbUpSpeed: 0.0725, // Measured climbing speed up (tiles/frame)
    climbStart: 0.032,
    climbAcceleration: 0.017,
    climbMax: 0.0725,
    whipFrames: 19,
    // Provisional hitbox estimates in tiles.
    shotWidth: 0.2,
    shotHeight: 0.62,
    width: 0.5,
    segmentHeight: 1,
    // Damage and direction measured. Tune X for ~2 tiles on a flat floor,
    // using the standard upward impulse, stun and protection provisionally.
    impact: { ...standardImpact, damage: 1, knockbackXTilesPerFrame: 0.09 },
    // Existing character sheet, zero-based cells. Climb cadence is visual tuning.
    shotCell: [12, 9],
    anchorCell: [13, 9],
    singleCell: [14, 9],
    middleCell: [0, 12],
    endCell: [5, 12],
    unrollingCell: [4, 12],
    climbRow: 7,
    climbFrames: 10,
    climbFps: 15,
    restColumn: 0,
  },

  // Measured center-to-center held offsets (+y up, x mirrored by facing) and hitboxes.
  // Player center origin is actorCenterAboveFeetTiles (0.55) above feet.
  // Unlisted items (bomb, dummy) keep their existing behaviour until specified.
  itemMetrics: {
    // Width, height, hitbox Y, standing X/Y, crouch Y, visual size, atlas cell.
    // New standing attachments use local entity metadata. Crouch heights for
    // the additional kinds follow similarly sized items and remain provisional.
    rock:        itemMetric(.32, .28,  -.020,  .25, -.25, -.389, 1.25, rockItem.cell),
    pot:         itemMetric(.40, .65,  -.025,  .35, -.15, -.199, 1.25, potItem.cell),
    skull:       itemMetric(.50, .45,   .025,  .35, -.25, -.349, 1.05, [15, 3]),
    crate:       itemMetric(.80, .80,  -.040,  .40, -.05, -.109, 1.25, crateItem.cell),
    idol:        itemMetric(.46, .78,  -.050,  .40, -.05, -.109, 1.25, [15, 1]),
    // Use the silver figurine on the existing game sheet for the ushabti.
    ushabti:     itemMetric(.50, .775, -.0375, .40, -.05, -.109, 1.25, [12, 10]),
    key:         itemMetric(.60, .34,   0,     .30, -.25, -.349, 1,    [1, 13]),
    chestKey:    itemMetric(.60, .34,   0,     .30, -.25, -.349, 1,    [8, 1]),
    chest:       itemMetric(.80, .70,  -.050,  .40, -.05, -.109, 1.25, [0, 0]),
    lockedChest: itemMetric(.70, .65,  -.125,  .40, -.05, -.109, 1.25, [9, 1]),
    present:     itemMetric(.60, .70,  -.050,  .40, -.05, -.109, 1,    [13, 15]),
    eggplant:    itemMetric(.36, .50,  -.050,  .35, -.15, -.199, 1,    [13, 10]),
    die:         itemMetric(.62, .53,  -.005,  .28, -.18, -.28,  .8,   [10, 15]),
    shotgun:     itemMetric(.80, .36,  -.010,  .35, -.25, -.359, 1.25, shotgunItem.cell),
    caveman: {
      halfW: 0.35,
      halfH: 0.425,
      centerOffsetY: -0.125,
      spriteTiles: 1.25,
      holdX: 0.25,
      holdY: 0.0,
      holdYCrouch: 0.0,
    },
  },

  // 6-sided die (ENT_TYPE_ITEM_DIE). Settled faces are items.png row
  // `faceRow`, columns faceFirstCol..faceFirstCol+5 (faces 1-6 verified by pip
  // count). The roll animation is the real S2 tumble strip (anim key 22).
  die: {
    // Enter rolling only above this speed (~288 px/s): gentle put-downs and
    // short drops stay under it, throws/whips go well over it.
    rollMinSpeedTilesPerFrame: 0.15,
    faceRow: 15,
    faceFirstCol: 5, // face N -> cell column faceFirstCol + N - 1
    rollSheetUrl: "/textures/extracted/ITEM/item_die__a22.png",
    rollCellPx: 128,
    rollFrames: 6,
    rollIntervalTicks: 3, // S2 animation interval for key 22
  },
  actorCenterAboveFeetTiles,

  // Carry / pick up & put down (S + J while crouching).
  // Legacy anchors below are still used only for unlisted items (bomb, dummy).
  carry: {
    forcedReleaseSpeed: 0.1, // Measured on falls. Shared by all stun sources by design.
    ledgeReleaseSpeed: 0.1, // Outward tiles/frame before weight. No vertical impulse.
    consciousDropDeceleration: 0.015, // Per frame, starting after the release step.
    // Provisional loose-impact cutoff. Gentle placements survive, 1–2 tile drops break.
    fragileImpactSpeed: 0.10,
    pickupFrame: 6,
    putDownFrame: 6,
    crateThrowFrame: 3,
    bodyFwdTiles: 0.3, // held body bottom-center in front of player centre
    bodyLiftTiles: 0.02, // held body bottom just above the feet
    itemFwdTiles: 0.35, // held item bottom-center at the hands, across the chest
    itemLiftTiles: 0.58, // held item bottom at the hand height
    rockHeldLiftTiles: 0.08, // held rock bottom lowered about 0.5 tile into the hands
    rockHeldSizeOfSpriteHeight: 0.33,
    rockHeldForwardOfSpriteHeight: 0.35,
    heldItemToolDefaults: {
      rock: { xPx: -12, yPx: -7, sizePx: 27.46 },
      bomb: { xPx: 0, yPx: 25, sizePx: 80 },
    },
    putdownGapTiles: 0.3, // gap between player edge and put-down spot
    putdownStun: 0.5, // seconds an awake friendly (dummy) stays stunned after put down
    breakFreeVx: 1.5, // tiles/sec a freed caveman is shoved (estimate)
    breakFreeVy: -2, // tiles/sec upward pop on break-free (estimate)
  },

  // Rocks released by putDown; values are in tiles per 1/60 s update.
  putDownRock: {
    releaseForwardTiles: 0.25,
    releaseVxTilesPerUpdate: 0.08,
    releaseVyUpTilesPerUpdate: 0.04,
    // Legacy unmeasured corpse put-down only.
    bounceImpactTilesPerUpdate: 0.095,
    bounceUpwardSpeedScale: 0.5,
    bounceHorizontalSpeedScale: 0.5,
    groundFrictionTilesPerUpdate: rockFriction,
  },

  // Lit bombs use the shared thrown-object flight/collision code.
  bomb: {
    ...projectileMotion,
    inclusiveFloorCutoff: true,
    world: worldContact('special', {
      acceptsPellets: false,
      // Existing thrown-body exception. The previous upward speed was 2 tiles/sec.
      bodyPush: { scaleX: 1, up: 2 / 60, beforeLandingOnly: true, protectOverlap: false },
    }),
    weight: 1,
    friction: 0.015,
    elasticity: 1,
    impact: {
      ...standardImpact,
      invincibilityFrames: 0, // RANGE_TESTS.md:7, direct hits still respect active protection
      corpseKnockbackXScale: 1.3, // legacy enemy corpse scale
    },
    widthTiles: 0.4,
    heightTiles: 0.4, // Bomb Physics Lab v1.0 collision box
    spriteSizeTiles: 1.25, // original ENT_TYPE_ITEM_BOMB artwork scale
    // Native K only. Tiles per 60 Hz frame, positive Y up.
    nativeLaunch: {
      vx: 0.23,
      forward: 0.15,
      up: 0.3,
      down: -0.15,
      centerAboveFeetTiles: actorCenterAboveFeetTiles, // 0.35 clearance plus 0.20 bomb half-height
      // Measured stationary facing right. Mirror for left and keep fixed while crawling.
      crouch: { vx: 0.15, vy: -0.075, lowerByTiles: 0.25 },
    },
    fuseSeconds: 151 / 60, // release is age zero, all nine fuse trials disappeared at age 151
    startingCount: 99, // TEST: bomb inventory per player
    fuseExpiryEpsilonSeconds: 1e-12, // rounding guard for fixed-step countdown
    // Camera shake on detonation. Medium setting measured via Overlunky:
    // 12 frames, ~3-frame attack, linear-ish decay, peak ~0.6 tiles, independent
    // X/Y random offsets (uniform_shake=false). amplitudeTiles is provisional.
    explosionShake: {
      durationFrames: 12,
      attackFrames: 3,
      amplitudeTiles: 0.6,
    },
    flashFastLastSeconds: 0.5,
    flashSlowIntervalSeconds: 0.25, // approved estimate
    flashFastIntervalSeconds: 0.06, // approved estimate
    itemCells: [
      [0, 5],
      [1, 5],
    ] as const, // normal/red bomb cells with matching alpha bounds
    itemBottomPadPx: [28, 28] as const, // measured transparent pixels below the two bomb cells
    itemVisibleCenterPx: [63, 65] as const, // center of their shared opaque bounds in items.png
    rotationRadiusTiles: 0.625, // original visual rolling radius
    terrainRadiusTiles: 1.6, // Explosion Terrain Lab v1.0, circle touching a tile's nearest edge or corner
    blastRadiusTiles: 1.607, // Empirical entity boundary [1.60421, 1.61000), independent of terrain.
    blastDamage: 11, // 10 explosive + 1 fire (spelunky.wiki 2:Bomb); power bomb variant would be 3 tiles / 20 damage
    blastStunFrames: 200,
    blastImpulse: {
      distanceOrigin: 3,
      divisor: 9,
      verticalOffsetTiles: 0.8,
      verticalDirectionAtZero: 1, // provisional upward tie-break
      // GROUND_TESTS.md:1,3,5,7. Relative to the resting bomb center at 0.20.
      centerAboveFeetTiles: { actor: actorCenterAboveFeetTiles, rock: 0.16 },
      deadPlayerUsesStartStep: false, // unmeasured: use ordinary body friction and wall rebound
    },
    explosionSheetUrl: "/textures/items/fx_explosion.png",
    explosionCellPx: 256,
    explosionFrameCount: 16,
    explosionFirstFrameUpdates: 3,
    explosionFrameIntervalUpdates: 2,
    explosionSizeTiles: 4,
    // Hanging releases measured from the requested bomb targets. Values are
    // tiles per 1/60 s update; thrown bomb gravity remains 0.01 tiles/update².
    hangingRelease: {
      forwardVxTilesPerUpdate: 0.057,
      forwardUpVyTilesPerUpdate: 0.134,
      upVyTilesPerUpdate: 0.283,
      downForwardVxTilesPerUpdate: 0.042,
      downVyTilesPerUpdate: 0.167,
    },
  },

  // Cosmetic only. Speeds in tiles/update, spins in radians/update at 60 Hz.
  itemDebris: {
    materials: debrisMaterials,
    motion: { ...projectileMotion, weight: 1, elasticity: 1, friction: 0 },
    // Suggested launch ranges in tiles and radians per 60 Hz step.
    speedX: .10, up: [.10, .20], spin: .20,
    // Provisional visual cleanup policy, independent of gameplay.
    maxActive: 128, maxFrames: 150, slowWallSpeed: .025,
    reboundChance: .35, shortFrames: 2, reboundFrames: 9,
  },
  explosionEffects: {
    rubbleSheetUrl: "/textures/items/fx_rubble.png",
    rubbleCellPx: 128,
    gravity: 0.01,
    primary: {
      count: 4,
      spread: 0.4,
      size: [0.3, 0.6],
      up: [0.1, 0.3],
      spin: 0.2,
      speedX: 0.2, // symmetric design range (observed -0.20 to +0.18)
      maxFrames: 180, // safety cleanup for missed floors, not a measured lifetime
    },
    secondary: {
      count: 2,
      size: [0.12, 0.24],
      up: [0.07, 0.15],
      speedX: 0.07,
      lifeFrames: [19, 33], // sample observed range as a design limit
      spin: 0.25,
      fadeFrames: 7, // visual tuning
    },
    // Attached warmth on flying rubble, no separate emitter. These cells
    // and the clouds use the same fx_small sheet as the blood sprite.
    flame: {
      cell: [2, 5],
      length: 1.9,
      width: 1.35,
      opacity: 0.85,
      fadeFrames: 40,
    },
    // Counts, radii, sizes, drift and linear growth in tiles are design choices.
    // Opacity, growth coefficients and ordinary smoke lifetime are measured.
    smoke: {
      lateralDrift: 0.006,
      rise: [0.004, 0.014],
      ordinary: {
        cell: [1, 2],
        count: 8,
        spread: 1.35,
        size: [0.55, 1.05],
        lifeFrames: [60, 80],
        growth: 0.01,
        opacity: 0.7,
      },
      white: {
        cell: [0, 2],
        count: 3,
        spread: 0.9,
        size: [1.1, 1.45],
        lifeFrames: [60, 80],
        growth: 0.02,
        opacity: 1, // only the upper lifetime bound is known
      },
    },
  },

  // Phase 3 measurements supplied by the user. Weight scales the base
  // throw and vertical restitution, never inherited momentum or impact damage.
  bounceCutoff: 0.105, // provisional midpoint of the 0.100–0.110 interval
  objectPhysics: {
    rock: {
      ...carryableMotion(1),
      friction: rockFriction,
      // Zero additional protection was measured for players. Preserve the enemy timer.
      impact: {
        ...standardImpact,
        invincibilityFrames: 0,
        enemyInvincibilityFrames: standardImpact.invincibilityFrames,
      },
    },
    dummy: {
      ...projectileMotion,
      weight: 1,
      friction: 0.015,
      elasticity: 1,
      impact: { ...standardImpact },
    },
    caveman: {
      ...projectileMotion,
      weight: 0.75,
      friction: 0.015,
      elasticity: 0.5,
      impact: { ...standardImpact },
    },
    pot: carryableMotion(1, 'fragile', { debris: 'ceramic' }),
    skull: carryableMotion(1, 'fragile', { debris: 'bone' }),
    crate: carryableMotion(0.75, 'container', { whipImpulse: .1 }),
    idol: carryableMotion(0.75),
    ushabti: carryableMotion(0.50),
    key: carryableMotion(1),
    chestKey: carryableMotion(0.75),
    chest: carryableMotion(0.75, 'container'),
    lockedChest: carryableMotion(0.50, 'locked'),
    present: carryableMotion(0.75, 'container'),
    eggplant: carryableMotion(1, 'fragile', { debris: 'eggplant' }),
    die: carryableMotion(0.75),
    shotgun: carryableMotion(1, 'special'),
    corpse: { ...bodyMotion, impact: { ...standardImpact } },
  },

  throwing: {
    // Tiles/frame, positive up, before the first movement step.
    base: { vx: 0.23, forward: 0.12, up: 0.24, down: -0.12 },
    // Legacy values referenced by older throw tests. Impacts use entity profiles.
    damage: 1,
    throwerStunSeconds: 3,
    corpsePushUpVyTilesPerSecond: 5, // shared small upward arc on corpse hits
    body: {
      // Legacy launch estimates (tiles/sec) retained only for unmeasured corpses.
      standForwardVx: 10.0,
      jumpForwardVx: 10.5,
      runForwardVx: 8.5,
      runJumpForwardVx: 11.0,
      standUpVx: 10.7,
      jumpUpVx: 11.9,
      runJumpUpVx: 12.15,
      upVy: 10.55,
      jumpUpVy: 12.0, // upward launch while jumping (estimate)
      runJumpUpVy: 11.5, // upward launch while running-jumping (estimate)
      forwardUpVy: 5.19,
      downVy: 4.81, // downward throw launch speed while airborne
      downForwardVx: 9.5, // horizontal launch for down throws (estimate)
      runDownForwardVx: 7.5, // down-throw launch while running (estimate)
      dummyRecoveryStunSeconds: 1,
    },
  },

  noGrabTime: 0.5, // sec after S+Space drop before ledge re-grab (estimate)

  gravity: 36, // tiles/sec² = 0.01 tiles/frame² at 60 Hz
  debugGrid: {
    tileSizeTiles: 1,
    roomWidthTiles: 10,
    roomHeightTiles: 8,
  },
  maxFallSpeed: 25, // tiles/sec

  spawnTileX: 47, // next to the dummy (dummyTileX) for quick whip testing
  dummyTileX: 48,

  // Test objects spawned on the flat floor (row groundTopRow), next to spawn.
  testCavemanTileX: 32,
  testPotTileX: 49.5,
  testCrateTileX: 51.5,
  testRockTileX: 40.5,
  testShotgunTileX: 45.8, // right next to player spawn for immediate shotgun testing
  spawnRockTileX: 46.7, // overlaps the player's spawn edge for immediate pickup testing
  // Non-weapon carryables on the existing upper test platform, left to right.
  platformItems: {
    row: 24, firstTileX: 28, spacing: 2,
    // Leave the removed locked chest's slot empty to preserve other positions.
    kinds: ['skull', 'idol', 'ushabti', 'key', 'chestKey', 'chest', null, 'present', 'eggplant', 'die'],
  },

  // Whip & combat. Exact requested values are unmarked; tuning values are marked "estimate".
  whip: {
    damage: 1,
    cavemanHp: 3,
    dummyHp: 4,
    cavemanWidthTiles: 0.7, // 2 * half-width 0.35 (measured)
    cavemanHeightTiles: 0.85, // 2 * half-height 0.425 (measured)
    potSizeTiles: 0.65, // legacy fallback (pot uses itemMetrics.pot)
    crateSizeTiles: 0.8, // 2 * half-width/height 0.40 (measured)
    rockSizeTiles: 0.32, // legacy fallback (rock uses itemMetrics.rock)

    duration: 19 / 60, // one swing = 19 frames at 60 fps (measured)
    backDuration: 9 / 60, // frames 1-9 use the back hitbox; strike sound at frame 10
    cooldown: 0, // no post-swing lockout (measured: next press frame 21)
    strikeSoundDelay: 0.03, // tiny delay between swing whoosh and strike sound

    // Measured hitboxes: centre offset (forward, up) in tiles from the player
    // centre (0.55 above feet), size in tiles, mirrored by facing.
    hitBack: { fwd: -0.61, up: 0.37, w: 0.68, h: 0.78 }, // frames 1-9
    hitFwd: { fwd: 0.75, up: -0.13, w: 0.66, h: 0.44 }, // frames 10-19

    impulseTilesPerFrame: 0.1, // each axis, scaled by target weight
    playerStunFrames: 25, // clean whip sample, no player damage
    stunDuration: 6, // enemy whip stun (seconds)
    groundFriction: 20, // legacy corpse deceleration in tiles/sec²
    airDrag: 20, // legacy corpse drag

    // Whipping while hanging flings the player off the ledge (estimates).
    ledgeFlingVx: 3.5, // tiles/sec away from wall
    ledgeFlingVy: 5.5, // tiles/sec upward hop off ledge
    ledgeFlingTime: 0.15, // sec fling horizontal impulse holds before normal air control
  },

  // Shop subsystem. Every value marked "provisional" is an unmeasured design
  // choice or unverified price retained pending confirmation.
  shop: {
    enabled: true, // provisional: mount one .shop room in the playground
    spawnChance: 1, // provisional: probability (0..1) that a shop appears in the level
    startingMoney: 20000, // provisional: per-player starting money for testing
    buyKeyCode: "Semicolon", // Use Door/Buy key ";"
    template: "shop" as const, // generic.lvl:62-72 (.shop, 10x8)
    facing: "left" as const, // provisional: mirrored so entrance opens toward the playground at x=63
    originX: 63, // provisional: leaves x=0..62 untouched; col 72 touches bedrock col 73
    originY: 25, // aligns template row 7 (:::::::::1) with groundTopRow (32)
    // Measured shop type weights (500 warped second levels; total = 207).
    typeWeights: {
      hired_hand: 40,
      clothing: 32,
      weapon: 30,
      general: 29,
      specialty: 29,
      dice: 29,
      pets: 18,
    },
    woodSheetUrl: "/textures/store/floorstyled_wood.png", // 10x10 of 128px (floorstyled_sheet.rs:166-177)
    woodCellPx: 128,
    woodInteriorBgCell: [0, 8] as const, // provisional: dark interior wood rafter cell
    woodDoorCell: [9, 0] as const, // shop_door (floorstyled_sheet.rs:174)
    woodSignCell: [4, 8] as const, // shop_sign 2x2 wooden board (floorstyled_sheet.rs:173)
    woodSignTiles: 2,
    // DECORATION_SHOPSIGNICON (entities.json: 1x1 on 10x10 floorstyled_wood.png, 128px cells).
    // Verified visually: frame 56 [6,5] is two sparkles/stars (NOT the sign board).
    signIconCellPx: 128,
    signIconTiles: 1,
    signIconCells: {
      general: [6, 8] as const, // frame 86 (sack)
      weapon: [7, 8] as const, // frame 87 (pistol)
      specialty: [8, 8] as const, // frame 88 (magnifying glass)
      pets: [9, 8] as const, // frame 89 (dog head)
      dice: [6, 9] as const, // frame 96 (die)
      clothing: [7, 9] as const, // frame 97 (hanger)
      hired_hand: [8, 9] as const, // frame 98 (fist)
    },
    // Prices (all marked provisional; docs/SHOP_RESEARCH.md values where documented,
    // and provisional $4,500 + $500/level for items missing from research).
    itemPrices: {
      compass: { base: 4500, perLevel: 500 }, // provisional
      parachute: { base: 900, perLevel: 100 }, // provisional
      paste: { base: 4500, perLevel: 500 }, // provisional
      ropePile: { base: 2250, perLevel: 250 }, // provisional
      bombBag: { base: 2250, perLevel: 250 }, // provisional
      bombBox: { base: 2250, perLevel: 250 }, // provisional
      present: { base: 8000, perLevel: 800 }, // provisional
      cape: { base: 10800, perLevel: 1200 }, // provisional
      springShoes: { base: 4500, perLevel: 500 }, // provisional
      spikeShoes: { base: 4500, perLevel: 500 }, // provisional
      spectacles: { base: 2700, perLevel: 300 }, // provisional
      climbingGloves: { base: 4500, perLevel: 500 }, // provisional (unverified in SHOP_RESEARCH)
      pitchersMitt: { base: 4500, perLevel: 500 }, // provisional
      shotgun: { base: 13500, perLevel: 1500 }, // provisional
      freezeRay: { base: 9000, perLevel: 1000 }, // provisional
      crossbow: { base: 7200, perLevel: 800 }, // provisional
      webGun: { base: 1800, perLevel: 200 }, // provisional
      machete: { base: 2700, perLevel: 300 }, // provisional
      boomerang: { base: 2700, perLevel: 300 }, // provisional
      metalShield: { base: 4500, perLevel: 500 }, // provisional (unverified in SHOP_RESEARCH)
      powerpack: { base: 16000, perLevel: 1600 }, // provisional
      jetpack: { base: 18000, perLevel: 2000 }, // provisional
      hoverpack: { base: 10800, perLevel: 1200 }, // provisional
      telepack: { base: 10800, perLevel: 1200 }, // provisional
      teleporter: { base: 9000, perLevel: 1000 }, // provisional
      camera: { base: 4500, perLevel: 500 }, // provisional
      mattock: { base: 7200, perLevel: 800 }, // provisional
      skeletonKey: { base: 2700, perLevel: 300 }, // provisional
      hiredHand: { base: 4500, perLevel: 500 }, // provisional (unverified in SHOP_RESEARCH)
      petDog: { base: 4500, perLevel: 500 }, // provisional (unverified in SHOP_RESEARCH)
      petCat: { base: 4500, perLevel: 500 }, // provisional (unverified in SHOP_RESEARCH)
      petHamster: { base: 4500, perLevel: 500 }, // provisional (unverified in SHOP_RESEARCH)
      rockDog: { base: 4500, perLevel: 500 }, // provisional (unverified in SHOP_RESEARCH)
      axolotl: { base: 4500, perLevel: 500 }, // provisional (unverified in SHOP_RESEARCH)
      turkey: { base: 4500, perLevel: 500 }, // provisional (unverified in SHOP_RESEARCH)
    },
    // Real sprite coordinates & collision metrics (from entities.json, crate.loot,
    // and itemMetrics). Held offsets for shop-only items are provisional.
    itemSpecs: {
      compass: { name: "Compass", cell: [3, 2] as const, spriteUrl: null, spriteTiles: 1.0, bottomPadPx: 19, halfW: 0.25, halfH: 0.25, centerOffsetY: 0, holdX: 0.35, holdY: -0.15, holdYCrouch: -0.25, weight: 0.75, flipWithFacing: false, grants: null },
      parachute: { name: "Parachute", cell: [11, 2] as const, spriteUrl: null, spriteTiles: 1.0, bottomPadPx: 19, halfW: 0.25, halfH: 0.25, centerOffsetY: 0, holdX: 0.35, holdY: -0.15, holdYCrouch: -0.25, weight: 0.75, flipWithFacing: false, grants: null },
      paste: { name: "Paste", cell: [2, 2] as const, spriteUrl: null, spriteTiles: 1.0, bottomPadPx: 20, halfW: 0.25, halfH: 0.25, centerOffsetY: 0, holdX: 0.35, holdY: -0.15, holdYCrouch: -0.25, weight: 0.75, flipWithFacing: false, grants: null },
      ropePile: { name: "Rope Pile", cell: [0, 6] as const, spriteUrl: null, spriteTiles: 1.0, bottomPadPx: 28, halfW: 0.20, halfH: 0.28, centerOffsetY: 0, holdX: 0.35, holdY: -0.15, holdYCrouch: -0.25, weight: 0.75, flipWithFacing: false, grants: { bombs: 0, ropes: 3 } },
      bombBag: { name: "Bomb Bag", cell: [0, 2] as const, spriteUrl: null, spriteTiles: 1.0, bottomPadPx: 20, halfW: 0.20, halfH: 0.28, centerOffsetY: 0, holdX: 0.35, holdY: -0.15, holdYCrouch: -0.25, weight: 0.75, flipWithFacing: false, grants: { bombs: 3, ropes: 0 } },
      bombBox: { name: "Bomb Box", cell: [1, 2] as const, spriteUrl: null, spriteTiles: 1.25, bottomPadPx: 22, halfW: 0.39, halfH: 0.39, centerOffsetY: 0, holdX: 0.40, holdY: -0.05, holdYCrouch: -0.109, weight: 0.75, flipWithFacing: false, grants: { bombs: 12, ropes: 0 } },
      present: { name: "Present", cell: [13, 15] as const, spriteUrl: null, spriteTiles: 1.0, bottomPadPx: 11, halfW: 0.30, halfH: 0.35, centerOffsetY: -0.05, holdX: 0.40, holdY: -0.05, holdYCrouch: -0.109, weight: 0.75, flipWithFacing: false, grants: null },
      cape: { name: "Cape", cell: [8, 2] as const, spriteUrl: null, spriteTiles: 1.25, bottomPadPx: 19, halfW: 0.30, halfH: 0.35, centerOffsetY: -0.03, holdX: 0.35, holdY: -0.10, holdYCrouch: -0.20, weight: 0.75, flipWithFacing: false, grants: null },
      springShoes: { name: "Spring Shoes", cell: [7, 2] as const, spriteUrl: null, spriteTiles: 1.0, bottomPadPx: 21, halfW: 0.25, halfH: 0.25, centerOffsetY: 0, holdX: 0.35, holdY: -0.15, holdYCrouch: -0.25, weight: 0.75, flipWithFacing: false, grants: null },
      spikeShoes: { name: "Spike Shoes", cell: [6, 2] as const, spriteUrl: null, spriteTiles: 1.0, bottomPadPx: 20, halfW: 0.25, halfH: 0.25, centerOffsetY: 0, holdX: 0.35, holdY: -0.15, holdYCrouch: -0.25, weight: 0.75, flipWithFacing: false, grants: null },
      spectacles: { name: "Spectacles", cell: [10, 3] as const, spriteUrl: null, spriteTiles: 1.0, bottomPadPx: 43, halfW: 0.25, halfH: 0.20, centerOffsetY: 0, holdX: 0.35, holdY: -0.15, holdYCrouch: -0.25, weight: 0.75, flipWithFacing: false, grants: null },
      climbingGloves: { name: "Climbing Gloves", cell: [4, 2] as const, spriteUrl: null, spriteTiles: 1.0, bottomPadPx: 18, halfW: 0.25, halfH: 0.25, centerOffsetY: 0, holdX: 0.35, holdY: -0.15, holdYCrouch: -0.25, weight: 0.75, flipWithFacing: false, grants: null },
      pitchersMitt: { name: "Pitcher's Mitt", cell: [5, 2] as const, spriteUrl: null, spriteTiles: 1.0, bottomPadPx: 21, halfW: 0.25, halfH: 0.25, centerOffsetY: 0, holdX: 0.35, holdY: -0.15, holdYCrouch: -0.25, weight: 0.75, flipWithFacing: false, grants: null },
      shotgun: { name: "Shotgun", cell: [0, 3] as const, spriteUrl: null, spriteTiles: 1.25, bottomPadPx: 41, halfW: 0.40, halfH: 0.18, centerOffsetY: -0.01, holdX: 0.35, holdY: -0.25, holdYCrouch: -0.359, weight: 1.0, flipWithFacing: true, grants: null },
      freezeRay: { name: "Freeze Ray", cell: [2, 3] as const, spriteUrl: null, spriteTiles: 1.25, bottomPadPx: 35, halfW: 0.30, halfH: 0.24, centerOffsetY: 0, holdX: 0.35, holdY: -0.22, holdYCrouch: -0.32, weight: 1.0, flipWithFacing: true, grants: null },
      crossbow: { name: "Crossbow", cell: [0, 4] as const, spriteUrl: null, spriteTiles: 1.25, bottomPadPx: 27, halfW: 0.20, halfH: 0.30, centerOffsetY: 0, holdX: 0.35, holdY: -0.22, holdYCrouch: -0.32, weight: 1.0, flipWithFacing: true, grants: null },
      webGun: { name: "Webgun", cell: [1, 3] as const, spriteUrl: null, spriteTiles: 1.25, bottomPadPx: 37, halfW: 0.30, halfH: 0.24, centerOffsetY: 0, holdX: 0.35, holdY: -0.22, holdYCrouch: -0.32, weight: 1.0, flipWithFacing: true, grants: null },
      machete: { name: "Machete", cell: [0, 7] as const, spriteUrl: null, spriteTiles: 1.0, bottomPadPx: 46, halfW: 0.45, halfH: 0.255, centerOffsetY: 0.095, holdX: 0.35, holdY: -0.20, holdYCrouch: -0.30, weight: 0.75, flipWithFacing: true, grants: null },
      boomerang: { name: "Boomerang", cell: [7, 3] as const, spriteUrl: null, spriteTiles: 1.25, bottomPadPx: 43, halfW: 0.25, halfH: 0.225, centerOffsetY: 0.025, holdX: 0.35, holdY: -0.20, holdYCrouch: -0.30, weight: 0.75, flipWithFacing: true, grants: null },
      metalShield: { name: "Metal Shield", cell: [6, 13] as const, spriteUrl: null, spriteTiles: 1.25, bottomPadPx: 11, halfW: 0.30, halfH: 0.39, centerOffsetY: -0.01, holdX: 0.35, holdY: -0.10, holdYCrouch: -0.20, weight: 1.0, flipWithFacing: true, grants: null },
      powerpack: { name: "Powerpack", cell: [7, 11] as const, spriteUrl: null, spriteTiles: 1.25, bottomPadPx: 23, halfW: 0.30, halfH: 0.3875, centerOffsetY: 0.0125, holdX: 0.35, holdY: -0.10, holdYCrouch: -0.20, weight: 0.75, flipWithFacing: false, grants: null },
      jetpack: { name: "Jetpack", cell: [9, 2] as const, spriteUrl: null, spriteTiles: 1.25, bottomPadPx: 21, halfW: 0.30, halfH: 0.40, centerOffsetY: 0, holdX: 0.35, holdY: -0.10, holdYCrouch: -0.20, weight: 0.75, flipWithFacing: false, grants: null },
      hoverpack: { name: "Hoverpack", cell: [4, 9] as const, spriteUrl: null, spriteTiles: 1.25, bottomPadPx: 21, halfW: 0.30, halfH: 0.40, centerOffsetY: 0, holdX: 0.35, holdY: -0.10, holdYCrouch: -0.20, weight: 0.75, flipWithFacing: false, grants: null },
      telepack: { name: "Telepack", cell: [7, 4] as const, spriteUrl: null, spriteTiles: 1.0, bottomPadPx: 8, halfW: 0.30, halfH: 0.40, centerOffsetY: 0, holdX: 0.35, holdY: -0.10, holdYCrouch: -0.20, weight: 0.75, flipWithFacing: false, grants: null },
      teleporter: { name: "Teleporter", cell: [6, 3] as const, spriteUrl: null, spriteTiles: 1.25, bottomPadPx: 24, halfW: 0.20, halfH: 0.38, centerOffsetY: 0.02, holdX: 0.35, holdY: -0.15, holdYCrouch: -0.25, weight: 0.75, flipWithFacing: false, grants: null },
      camera: { name: "Camera", cell: [10, 4] as const, spriteUrl: null, spriteTiles: 1.25, bottomPadPx: 30, halfW: 0.35, halfH: 0.335, centerOffsetY: 0.015, holdX: 0.35, holdY: -0.15, holdYCrouch: -0.25, weight: 0.75, flipWithFacing: true, grants: null },
      mattock: { name: "Mattock", cell: [0, 8] as const, spriteUrl: null, spriteTiles: 1.25, bottomPadPx: 20, halfW: 0.30, halfH: 0.325, centerOffsetY: -0.025, holdX: 0.35, holdY: -0.15, holdYCrouch: -0.25, weight: 0.75, flipWithFacing: true, grants: null },
      skeletonKey: { name: "Skeleton Key", cell: [2, 13] as const, spriteUrl: null, spriteTiles: 1.0, bottomPadPx: 37, halfW: 0.30, halfH: 0.20, centerOffsetY: 0, holdX: 0.30, holdY: -0.25, holdYCrouch: -0.349, weight: 0.75, flipWithFacing: true, grants: null },
      hiredHand: { name: "Hired Hand", cell: null, spriteUrl: "/textures/extracted/CHAR/char_hiredhand__a0.png", spriteTiles: 1.25, bottomPadPx: 6, halfW: 0.28, halfH: 0.35, centerOffsetY: -0.20, holdX: 0.25, holdY: 0.0, holdYCrouch: 0.0, weight: 1.0, flipWithFacing: true, grants: null },
      petDog: { name: "Monty", cell: null, spriteUrl: "/textures/extracted/MONS/mons_pet_dog__a0.png", spriteTiles: 1.25, bottomPadPx: 13, halfW: 0.40, halfH: 0.36, centerOffsetY: -0.11, holdX: 0.30, holdY: -0.05, holdYCrouch: -0.10, weight: 0.75, flipWithFacing: true, grants: null },
      petCat: { name: "Percy", cell: null, spriteUrl: "/textures/extracted/MONS/mons_pet_cat__a0.png", spriteTiles: 1.25, bottomPadPx: 13, halfW: 0.40, halfH: 0.36, centerOffsetY: -0.11, holdX: 0.30, holdY: -0.05, holdYCrouch: -0.10, weight: 0.75, flipWithFacing: true, grants: null },
      petHamster: { name: "Poochi", cell: null, spriteUrl: "/textures/extracted/MONS/mons_pet_hamster__a0.png", spriteTiles: 1.25, bottomPadPx: 13, halfW: 0.40, halfH: 0.36, centerOffsetY: -0.11, holdX: 0.30, holdY: -0.05, holdYCrouch: -0.10, weight: 0.75, flipWithFacing: true, grants: null },
      rockDog: { name: "Rock Dog", cell: null, spriteUrl: "/textures/extracted/MOUNT/mount_rockdog__a0.png", spriteTiles: 1.25, bottomPadPx: 2, halfW: 0.30, halfH: 0.55, centerOffsetY: -0.03, holdX: 0.30, holdY: -0.05, holdYCrouch: -0.10, weight: 0.75, flipWithFacing: true, grants: null },
      axolotl: { name: "Axolotl", cell: null, spriteUrl: "/textures/extracted/MOUNT/mount_axolotl__a0.png", spriteTiles: 1.25, bottomPadPx: 4, halfW: 0.30, halfH: 0.55, centerOffsetY: -0.03, holdX: 0.30, holdY: -0.05, holdYCrouch: -0.10, weight: 0.75, flipWithFacing: true, grants: null },
      turkey: { name: "Turkey", cell: null, spriteUrl: "/textures/extracted/MOUNT/mount_turkey__a0.png", spriteTiles: 1.25, bottomPadPx: 1, halfW: 0.30, halfH: 0.55, centerOffsetY: -0.03, holdX: 0.30, holdY: -0.05, holdYCrouch: -0.10, weight: 0.75, flipWithFacing: true, grants: null },
    },
    priceTag: {
      rowHeightAboveFloorTiles: 0.96, // provisional: hover cleanly above sitting items
      heldOffsetPx: 6, // provisional: gap above carried item top
      fontPx: 14,
      textColor: "#ffd84d",
      outlineColor: "#1b1208",
      outlinePx: 3,
    },
    // Provisional display offsets from the '$' shopkeeper tile toward the entrance
    // (mirrored room with '$' at x=70 places items at x=69, 68, 67, 66; x=69 is 'S').
    itemSlotOffsetsFromKeeper: [1, 2, 3, 4] as const,
    woodWantedPosterCell: [6, 6] as const, // wanted_poster 2x2 (floorstyled_sheet.rs:172)
    woodWantedPosterTiles: 2,
    lampItemCell: [1, 10] as const, // ENT_TYPE_ITEM_LAMP in items.png (entities.json:22266-22290)
    // Weapon-shop-only American flag (custom pixel sprite, no S2 equivalent).
    usaFlagUrl: "/textures/store/usa_flag.png",
    usaFlagWidthTiles: 2, // provisional display width
    levelsCompleted: 0, // provisional: default for price formula in later phases
    shopType: "general" as const, // fallback if shopType explicitly requested
    // Idle shopkeeper sprite (visual only; no AI/movement/combat/collision).
    // shopkeeper.png cell [0,0] is pixel-identical to monstersbasic01.png cell [0,6].
    shopkeeperSheetUrl: "/textures/store/shopkeeper.png",
    shopkeeperCellPx: 128,
    shopkeeperIdleCell: [0, 0] as const,
    shopkeeperSpriteTiles: 1.25, // ENT_TYPE_MONS_SHOPKEEPER width/height = 1.25 (entities.json)
    shopkeeperBottomPadPx: 6, // measured opaque y_max=121 in 128px cell (127 - 121 = 6)
    // Welcome dialogue banner & speech tail measured from non-transparent regions in hud_text.png.
    hudTextSheetUrl: "/textures/store/hud_text.png",
    dialogue: {
      bannerRect: { x: 0, y: 3, w: 1021, h: 118 }, // aspect 8.65:1 parchment banner
      bannerTopOutlineBottomPx: 13, // first parchment row below dark outline (rows 9..12)
      tailRect: { x: 35, y: 282, w: 46, h: 62 }, // left small tail, cropped at row 62 to join flush
      widthFraction: 0.8, // ~80% of viewport width
      bottomMarginFraction: 0.012, // sits over bottom 2 floor rows below the shopkeeper's feet (provisional)
      tailMinXFraction: 0.07, // keep tail off left parchment corner
      tailMaxXFraction: 0.93, // keep tail off right parchment corner
      durationSeconds: 4, // provisional: auto-hide after a few seconds
      fontFamily: "FiraSans", // loaded from /fonts/FiraSans-SemiBold.ttf
      fontSizeFractionOfHeight: 0.42, // provisional: proportional to banner height
      textColor: "#1f160e", // provisional: dark ink on parchment
    },
    // Shop enter/exit audio. enterDelay/exitDelay are provisional debounces so
    // standing in the doorway or jumping on the zone boundary cannot retrigger.
    audio: {
      // One random track is picked per MusicPlayer (per game/session). loopStart
      // skips leading encoder silence; loopEnd trims the Vorbis tail so the
      // WebAudio loop is seamless. Values measured from the decoded 48 kHz PCM.
      tracks: [
        { url: "/OST/90s chords store music.ogg", loopStart: 0, loopEnd: 74.1466 },
        { url: "/OST/90s try store music.ogg", loopStart: 0, loopEnd: 100.39 },
        { url: "/OST/JAZZ TRY store music.ogg", loopStart: 0, loopEnd: 51.7873 },
        { url: "/OST/Relax Jazz store music.ogg", loopStart: 0.0079, loopEnd: 54.3439 },
        { url: "/OST/SOMEDAY Tatsuro Yamashita store music.ogg", loopStart: 0, loopEnd: 18.5587 },
        { url: "/OST/bossa nova act II store music.ogg", loopStart: 0, loopEnd: 50.5487 },
        { url: "/OST/bossa nova tutorial store music.ogg", loopStart: 0, loopEnd: 120.7557 },
        { url: "/OST/fruity awgo store music.ogg", loopStart: 0.042, loopEnd: 133.7179 },
        { url: "/OST/morning weather store music.ogg", loopStart: 0, loopEnd: 134.0145 },
        { url: "/OST/sky beat store music.ogg", loopStart: 0, loopEnd: 63.2301 },
        { url: "/OST/the stash store music.ogg", loopStart: 0, loopEnd: 13.0565 },
        { url: "/OST/the stash original store music.ogg", loopStart: 0, loopEnd: 163.3347 },
      ],
      // Provisional vibe mapping (unverified by ear): each shop type gets the
      // OST tracks that best match its feel; one is picked per game.
      typeTracks: {
        general: ["/OST/90s chords store music.ogg", "/OST/90s try store music.ogg"],
        clothing: ["/OST/Relax Jazz store music.ogg", "/OST/bossa nova act II store music.ogg"],
        weapon: ["/OST/SOMEDAY Tatsuro Yamashita store music.ogg"],
        specialty: ["/OST/the stash original store music.ogg", "/OST/fruity awgo store music.ogg"],
        hired_hand: ["/OST/JAZZ TRY store music.ogg", "/OST/sky beat store music.ogg"],
        pets: ["/OST/morning weather store music.ogg", "/OST/bossa nova tutorial store music.ogg"],
        dice: ["/OST/sky beat store music.ogg", "/OST/90s try store music.ogg"],
      },
      fadeSeconds: 1, // ~1 s fade in/out for the shop track
      enterDelaySeconds: 0.25,
      exitDelaySeconds: 0.25,
    },
  },
} as const;

export function shopItemMotion(itemId: keyof typeof CONFIG.shop.itemSpecs) {
  return {
    ...projectileMotion,
    weight: CONFIG.shop.itemSpecs[itemId].weight,
    friction: 0.04,
    elasticity: 1,
    breakOnImpact: false,
    world: worldContact('durable'),
    impact: { ...standardImpact },
  };
}
