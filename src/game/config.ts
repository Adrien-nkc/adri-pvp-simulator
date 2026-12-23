// All tunable values live here. Speeds marked "estimate" are starting values.
export const CONFIG = {
  tile: 64, // px per tile; 1 tile = player height

  // Camera: visible area exactly 20 x 11.25 tiles (16:9), scaled to window,
  // black bars elsewhere. Never shows more level.
  viewTilesX: 20,
  viewTilesY: 11.25,

  // Look up/down: pan starts after lookDelay, glides lookPanTiles over lookPanTime.
  lookDelay: 0.5, // sec
  lookPanTiles: 3.5,
  lookPanTime: 0.3, // sec for the full glide, both directions

  // Test room, bigger than the view so camera edges can be tested.
  levelTilesX: 64,
  levelTilesY: 34,
  groundTopRow: 32, // ground is only 2 rows thick (rows 32-33)

  // World textures (official Spelunky 2 sheets in public/textures/world/).
  // floor_cave.png is a 12x12 grid of 128px cells; bg_cave.png is 512x512.
  // Edge trim cells are centered on the 128px cell midpoint (64px) and drawn
  // straddling the exposed tile boundary. border_main.png is the separate
  // gray stone perimeter sheet (not cave dirt).
  floorSheetUrl: '/textures/world/floor_cave.png',
  floorCellPx: 128,
  tileInnerCell: [1, 1],   // plain wavy dirt fill (H/V wrap diff ~0.31/0.69)
  tileSurfaceCell: [5, 6], // top-exposed horizontal crust overlay (centered at y=64)
  tileBottomCell: [5, 7],  // bottom-exposed overhang + shadow overlay (centered at y=64)
  tileEdgeCell: [5, 5],    // side-exposed vertical edge overlay (right; flipped for left)
  borderSheetUrl: '/textures/world/border_main.png', // gray stone FLOOR_BORDERTILE sheet
  borderCellPx: 128,
  borderInnerCell: [0, 1],  // gray stone fill
  borderTopCell: [2, 2],    // exposed top stone edge
  borderBottomCell: [2, 1], // exposed bottom stone edge
  borderEdgeCell: [2, 0],   // exposed side stone edge (right; flipped for left)
  cavemanSheetUrl: '/textures/monsters/cave_man.png',
  cavemanCellPx: 128,
  cavemanIdleCell: [0, 2],
  cavemanWalkCells: [
    [0, 0], [1, 0], [2, 0], [3, 0], [4, 0],
    [5, 0], [6, 0], [7, 0], [0, 1], [1, 1],
  ] as const, // 10 frames (official entities.json key 2)
  cavemanChargeCells: [
    [3, 6], [4, 6], [5, 6], [6, 6],
    [7, 6], [0, 7], [1, 7], [2, 7],
  ] as const, // 8 frames (official entities.json key 32)
  cavemanTumbleCells: [[6, 3], [7, 3], [0, 4], [1, 4]] as const,
  cavemanCorpseCell: [4, 3], // face-down knocked-out pose (also used while stunned)
  cavemanBoxTiles: 1.1, // estimate
  cavemanWalkFps: 15,   // official interval 4 at 60 FPS
  cavemanChargeFps: 30, // official interval 2 at 60 FPS
  cavemanTumbleFps: 10, // estimate
  // Official ENT_TYPE_MONS_CAVEMAN physics from Spelunky 2 entities.json
  cavemanWalkSpeed: 1.2,      // max_speed 0.02 tiles/frame * 60
  cavemanChargeSpeed: 4.5,    // max_speed 0.02 * sprint_factor 3.75 * 60
  cavemanElasticity: 0.5,     // floor bounce restitution on landing
  cavemanBounceMinVy: 2.5,    // tiles/sec threshold to stop micro-bouncing (estimate)
  cavemanSightTiles: 6,       // horizontal line-of-sight range when facing player

  // Official ENT_TYPE_CHAR_* animations from Spelunky 2 entities.json (char_cyan.png, 16x16 grid)
  playerWhipCells: [[0, 4], [1, 4], [2, 4], [3, 4], [4, 4], [5, 4]] as const, // key 19, 6 frames
  whipLashRow: 12,
  whipLashBackCols: [10, 11, 12] as const, // coiled -> back curl -> wide arc
  whipLashFwdCols: [13, 14, 15] as const,  // crescent smear -> curved tip -> straight lash
  dummyCorpseGroundCell: [2, 1] as const, // single still frame while dead/stunned on the floor
  dummyCorpseAirCell: [2, 2] as const,    // single still frame while dead/stunned in midair
  itemsSheetUrl: '/textures/items/items.png',
  itemsCellPx: 128,
  // Uncropped 128x128 cell coords + opaque height & bottom transparent margin
  // so every prop renders uncropped and flush on the floor.
  potItem: { cell: [3, 1] as const, opaqueH: 72, bottomPadPx: 28 },
  crateItem: { cell: [2, 0] as const, opaqueH: 88, bottomPadPx: 18 },
  rockItem: { cell: [0, 1] as const, opaqueH: 38, bottomPadPx: 46 },
  stunBirdsRow: 13,
  stunBirdsFrames: 12,
  stunBirdsFps: 12,
  blood: {
    sheetUrl: '/textures/items/fx_small.png',
    cellPx: 128,
    cell: [0, 0] as const,  // official glossy red blood drop
    countPerHit: 8,         // estimate
    minSpeedTiles: 2,       // estimate
    maxSpeedTiles: 6,       // estimate
    upSpeedMinTiles: 3,     // estimate
    upSpeedMaxTiles: 7,     // estimate
    gravityScale: 1,        // falls with CONFIG.gravity
    sizeTiles: 0.22,        // estimate
    lifetime: 1.5,          // sec (estimate)
    fadeTime: 0.6,          // sec fade out at end of lifetime (estimate)
    maxParticles: 120,      // hard cap on active particles
  },
  bgUrl: '/textures/world/bg_cave.png',
  bgTilePx: 512, // world px per background repeat (seamless 512x512; ~2.5x1.4 repeats in view)

  // Official extracted WAV effects copied into public/sounds/.
  sounds: {
    whip: '/sounds/whip01a.wav',
    whipHit: '/sounds/whip_snap.wav',
    potBreak: '/sounds/destructible_ceramic01.wav',
    crateBreak: '/sounds/crate_break_01.wav',
    rockPush: '/sounds/collision_rock_hard_01.wav',
    enemyDie: '/sounds/caveman_death01.wav',
    stunWake: '/sounds/stun_wake_01.wav',
    jump: '/sounds/player_jump04.wav',
    ledgeGrab: '/sounds/grab_ledge_solid_01.wav',
  },

  player: {
    widthTiles: 0.5, // estimate
    heightTiles: 1.0,
    crouchHeightTiles: 0.5, // estimate
    walkSpeed: 4.35, // tiles/sec (estimate)
    runSpeed: 8.7, // tiles/sec (estimate)
    crawlSpeed: 2, // tiles/sec
    walkAnimFps: 12, // walk cycle frames 2-9
    // Official ENT_TYPE_CHAR look-up (animation key 29): 4 frames, interval 2
    // at 60 FPS, repeat 0 — tilts once then holds the last frame.
    lookUpAnimFps: 30,
    lookUpStartFrame: 128, // sheet frame index of looking_up_1 (row 8, col 0)
    lookUpFrameCount: 4,
    crawlAnimFps: 8, // crawl cycle frames 22-28 (estimate)
    // Official ENT_TYPE_CHAR jump = 0.18 tiles per 1/60 s frame (entities.json).
    jumpVelocityTilesPerFrame: 0.18031,
    jumpCutPerFrame: 0.8, // vy multiplier each airborne rising frame without Space held
    spriteBoxTiles: 1.3, // sprite drawn this many tiles tall, feet anchored (estimate)
    holdFrame: 43, // official "Hold" pose — char_cyan.png 'holding' tile (row 2, col 11); entities.json key 1
  },

  // Carry / pick up & put down (S + J while crouching).
  // Anchors are the held entity's bottom-center, in tiles relative to the
  // player's centre-x and feet-y. Body = characters (caveman, dummy); item = props.
  carry: {
    bodyFwdTiles: 0.3,    // held body bottom-center in front of player centre
    bodyLiftTiles: 0.02,  // held body bottom just above the feet
    itemFwdTiles: 0.35,   // held item bottom-center at the hands, across the chest
    itemLiftTiles: 0.58,  // held item bottom at the hand height
    rockHeldLiftTiles: 0.08, // held rock bottom lowered about 0.5 tile into the hands
    rockHeldSizeOfSpriteHeight: 0.33,
    rockHeldForwardOfSpriteHeight: 0.35,
    putdownGapTiles: 0.3, // gap between player edge and put-down spot
    putdownStun: 0.5,     // seconds an awake friendly (dummy) stays stunned after put down
    breakFreeVx: 1.5,     // tiles/sec a freed caveman is shoved (estimate)
    breakFreeVy: -2,      // tiles/sec upward pop on break-free (estimate)
  },

  // Rocks released by putDown; values are in tiles per 1/60 s update.
  putDownRock: {
    releaseForwardTiles: 0.25,
    releaseVxTilesPerUpdate: 0.08,
    releaseVyUpTilesPerUpdate: 0.04,
    gravityTilesPerUpdate: 0.01,
    bounceImpactTilesPerUpdate: 0.095,
    bounceUpwardSpeedScale: 0.5,
    bounceHorizontalSpeedScale: 0.5,
    groundFrictionTilesPerUpdate: 0.04,
  },

  throwing: {
    damage: 1,
    throwerStunSeconds: 3,
    knockbackDistanceTiles: 3, // estimate: total travel after impact under existing body air/floor friction
    knockbackHeightTiles: 0.5, // estimate: small upward arc for living targets
    bounceElasticity: 0.5, // estimate; Modlunky items list elasticity 1.0 (crate 20645, pot 24263, rock 25146), meaning unknown here
    floorFrictionTilesPerUpdate: 0.3, // estimate: subtract this many tiles/sec from vx each grounded update; Modlunky lists friction 0.04 (crate 20646, pot 24264, rock 25147), meaning unknown here
    corpsePushSpeedScale: 1.3, // estimate: with body physics, a standing rock throw pushes a corpse about 5 tiles
    corpsePushUpVyTilesPerSecond: 5, // estimate: small upward arc on corpse hits
    rock: {
      standForwardVx: 10.9,
      jumpForwardVx: 10.0,
      runForwardVx: 8.3,
      runJumpForwardVx: 11.0,
      standUpVx: 10.4,
      jumpUpVx: 10.4,
      runJumpUpVx: 5.8,
      upVy: 16,
      forwardUpVy: 6,
      maxBounces: 1,
    },
    body: {
      speedScale: 0.9, // estimate: lower launch speed; shorter flight keeps total distance near 78% of the rock W+J throw
      heightScale: 0.85, // estimate: body jump + up throw reaches about 7 tiles
      maxBounces: 1,
      dummyRecoveryStunSeconds: 1,
    },
  },

  noGrabTime: 0.5, // sec after S+Space drop before ledge re-grab (estimate)

  // Physics (estimates; rope/bomb values come later).
  gravity: 36, // tiles/sec^2
  maxFallSpeed: 25, // tiles/sec

  spawnTileX: 47, // next to the dummy (dummyTileX) for quick whip testing
  dummyTileX: 48,

  // Test objects spawned on the flat floor (row groundTopRow).
  testCavemanTileX: 32,
  testPotTileX: 5,
  testCrateTileX: 6.2,
  testRockTileX: 3.5,
  spawnRockTileX: 46.7, // overlaps the player's spawn edge for immediate pickup testing

  // Whip & combat. Exact requested values are unmarked; tuning values are marked "estimate".
  whip: {
    damage: 1,
    cavemanHp: 3,
    dummyHp: 4,
    cavemanWidthTiles: 0.6,  // estimate
    cavemanHeightTiles: 0.9, // estimate
    potSizeTiles: 0.65,      // estimate
    crateSizeTiles: 0.85,    // estimate
    rockSizeTiles: 0.45,     // estimate

    duration: 0.25,        // sec total swing time (estimate)
    backDuration: 0.1,     // sec early back + above phase (estimate)
    cooldown: 0.08,        // sec recovery before next swing (estimate)

    // Hitboxes relative to player center X and feet Y, mirrored by facing (estimates).
    backBehindTiles: 1.05, // reach behind center
    backFrontTiles: 0.15,  // slight reach forward over head
    backTopTiles: 1.45,    // height above feet
    backBottomTiles: 0.25, // bottom height above feet

    fwdStartTiles: 0.0,    // starts at player center
    fwdReachTiles: 1.5,    // reach forward from center
    fwdTopTiles: 0.95,     // height above feet
    fwdBottomTiles: 0.1,   // bottom height above feet

    // Knockback distances & pop height (easy-to-edit constants in tiles).
    knockbackGroundTiles: 3,
    knockbackAirTiles: 5,
    knockbackHeightTiles: 0.5,
    stunDuration: 6,       // sec (exact requested duration)
    groundFriction: 20,    // tiles/sec^2 deceleration for grounded enemies & loose objects (estimate)
    airDrag: 20,           // tiles/sec^2 horizontal decel in midair (estimate; matches groundFriction so arc stops at ~3 or ~5 tiles)
    rockPushSpeed: 8,      // tiles/sec push velocity on loose objects (estimate)

    // Whipping while hanging flings the player off the ledge (estimates).
    ledgeFlingVx: 3.5,     // tiles/sec away from wall
    ledgeFlingVy: 5.5,     // tiles/sec upward hop off ledge
    ledgeFlingTime: 0.15,  // sec fling horizontal impulse holds before normal air control
  },
} as const;
