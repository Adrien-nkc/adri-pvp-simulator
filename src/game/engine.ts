import { CONFIG, type ObjectImpact } from './config';
import { ExplosionEffects, type TerrainMaterial } from './explosionEffects';
import { ItemDebris, type ItemFragment } from './itemDebris';
import { ImpactDebug } from './impactDebug';
import { ShopSystem } from './shop/shopSystem';
import type { ShopItemId, ShopStockItem } from './shop/types';
import { WorldContacts, crossesDuringStep, qualifiesAxis } from './worldPhysics';
import {
  TILE,
  PLAYER_W,
  PLAYER_H,
  atRest,
  isImpactBody,
  itemProfile,
  projectileProfile,
  type Movable as Projectile,
  type PlayerState,
  type RopeProjectile,
  type RopeState,
  type EnemyState,
  type PropState,
  type PropKind,
  type CrateLootKind,
  type CratePickup,
  type PendingCrateSpawn,
  type PickupPopup,
  type ShotgunPellet,
  type PendingShotgunShot,
  type ShotgunFlash,
  type ShotgunSmoke,
  type BloodParticle,
  type Rect,
  type SoundEvent,
  type WhipPhase,
} from './types';

interface Level {
  w: number; // tiles
  h: number; // tiles
  solid: Uint8Array; // 1 = solid tile, index = tx + ty * w
  material: TerrainMaterial[]; // visual source for each tile and its rubble
}

type ImpactSource = Projectile | RopeProjectile;
const byId = (a: ImpactSource, b: ImpactSource) => a.id - b.id;

interface ThrowerGuard {
  throwerId: number;
  throwerCleared: boolean;
}

interface ThrownState extends ThrowerGuard {
  bounceCount: number;
  body: boolean;
  hasLanded: boolean; // only limits a thrown body's push of a loose bomb
}

export type { ExplosionState } from './explosionEffects';

export interface DebugFlightTracePoint {
  x: number;
  y: number;
}

export interface DebugFlightTracePath {
  points: DebugFlightTracePoint[];
  impacts: DebugFlightTracePoint[];
}

type HeldToolItemType = PropKind | ShopItemId | 'dummy' | 'caveman' | 'corpse';
type HeldToolPose = 'idle' | 'walk' | 'jump' | 'crouch';

interface HeldToolPlacement {
  dx: number;
  dy: number;
  sizePx: number;
}

export const FIXED_DT = 1 / 60; // s — physics step
function velocityPx(tilesPerFrame: number): number {
  return (tilesPerFrame * TILE) / FIXED_DT;
}

const VIEW_W = CONFIG.viewTilesX * TILE;
const VIEW_H = CONFIG.viewTilesY * TILE;
const LEVEL_W = CONFIG.levelTilesX * TILE;
const LEVEL_H = CONFIG.levelTilesY * TILE;
const STAND_H = PLAYER_H;
const CROUCH_H = CONFIG.player.crouchHeightTiles * TILE;
const WALK_PX = CONFIG.player.walkSpeed * TILE;
const RUN_PX = CONFIG.player.runSpeed * TILE;
const CRAWL_PX = CONFIG.player.crawlSpeed * TILE;
const GRAVITY_PX = CONFIG.gravity * TILE;
const MAX_FALL_PX = CONFIG.maxFallSpeed * TILE;
const PLAYER_MAX_FALL_PX = CONFIG.player.maxFallSpeedTilesPerFrame * TILE * 60;
const COYOTE_FRAMES = CONFIG.player.coyoteFrames;
const WALK_OFF_HOLD_FRAMES = CONFIG.player.walkOffHoldFrames;
const WALK_OFF_VY_PX = CONFIG.player.walkOffVyTilesPerFrame * TILE * 60;
const JUMP_BUFFER_FRAMES = CONFIG.player.jumpBufferFrames;
// Official jump velocity: 0.1803 tiles per 1/60 s frame -> px/sec.
const JUMP_V = CONFIG.player.jumpVelocityTilesPerFrame * TILE * 60;
const ROPE_JUMP_V = CONFIG.rope.jumpVelocityTilesPerFrame * TILE * 60;
const AIR_ACCEL_PX = CONFIG.player.airAccelTilesPerFrame * TILE * 60;
const LEDGE_JUMP_V = CONFIG.player.ledgeJumpVelocityTilesPerFrame * TILE * 60;
const JUMP_CUT = CONFIG.player.jumpCutPerFrame;
const PAN_SPEED_TILES = CONFIG.lookPanTiles / CONFIG.lookPanTime; // unused legacy alias replaced by ease-in below
void PAN_SPEED_TILES;
const NO_GRAB_T = CONFIG.noGrabTime;
const GROUND = CONFIG.groundTopRow;
const WHIP = CONFIG.whip;
const ROPE = CONFIG.rope;
const SEGMENT = ROPE.segmentHeight * TILE;
// Feet are the player's origin. Keep the climber in the anchor tile even
// when a jump leaves only a sliver of the player overlapping the rope.
const highestRopeGrip = (rope: RopeState) => rope.top + SEGMENT;
// p.y is the feet. At the lower limit the player's top just touches the
// rope tip, so there is no longer any shared hitbox area.
const ropeReleaseY = (p: PlayerState, bottom: number) => bottom + p.h;
function overlapsRope(p: PlayerState, rope: RopeState): boolean {
  const halfWidth = ROPE.width * TILE / 2;
  return p.x < rope.x + halfWidth && p.x + p.w > rope.x - halfWidth &&
    p.y > rope.top && p.y < ropeReleaseY(p, rope.bottom);
}
const GROUND_FRICTION_PX = WHIP.groundFriction * TILE;
const AIR_DRAG_PX = WHIP.airDrag * TILE;
const BLOOD = CONFIG.blood;
const FLING_VX = WHIP.ledgeFlingVx * TILE;
const FLING_VY = WHIP.ledgeFlingVy * TILE;
const CAVEMAN_WALK_PX = CONFIG.cavemanWalkSpeed * TILE;
const CAVEMAN_CHARGE_PX = CONFIG.cavemanChargeSpeed * TILE;
const CAVEMAN_SIGHT_PX = CONFIG.cavemanSightTiles * TILE;
const CARRY = CONFIG.carry;
const CARRY_BODY_FWD_PX = CARRY.bodyFwdTiles * TILE;
const CARRY_BODY_LIFT_PX = CARRY.bodyLiftTiles * TILE;
const CARRY_ITEM_FWD_PX = CARRY.itemFwdTiles * TILE;
const CARRY_ITEM_LIFT_PX = CARRY.itemLiftTiles * TILE;
const CARRY_GAP_PX = CARRY.putdownGapTiles * TILE;
const BREAK_VX_PX = CARRY.breakFreeVx * TILE;
const BREAK_VY_PX = CARRY.breakFreeVy * TILE;

export function whipDuration(p: PlayerState): number {
  return p.onRope != null ? ROPE.whipFrames * FIXED_DT : WHIP.duration;
}

const SWING_FRAMES = CONFIG.whipSwing.reduce((n, g) => n + g.frames, 0);

// 0-based-free swing frame: 0 = press frame (whip not yet visible), 1-19 =
// the measured table frames shown on spec frames 2-20. tickWhip runs before
// input handling, so whipT = duration + one tick on the press frame.
export function whipFrame(p: PlayerState): number {
  if (p.whipT <= 0) return 0;
  const elapsed = whipDuration(p) + FIXED_DT - p.whipT;
  return Math.max(0, Math.min(SWING_FRAMES, Math.round(elapsed / FIXED_DT)));
}

export function whipSwingGroup(frame: number) {
  let start = 1;
  for (const g of CONFIG.whipSwing) {
    if (frame < start + g.frames) return g;
    start += g.frames;
  }
  return CONFIG.whipSwing[CONFIG.whipSwing.length - 1];
}

export function getWhipPhase(p: PlayerState): WhipPhase {
  const frame = whipFrame(p);
  if (frame <= 0) return 'none';
  return frame <= 9 ? 'back' : 'forward';
}

export function getWhipBox(p: PlayerState, alpha = 1): Rect | null {
  const frame = whipFrame(p);
  if (frame <= 0) return null;
  // alpha blends the render-interpolated position; physics always uses 1.
  const x = p.prevX + (p.x - p.prevX) * alpha;
  const y = p.prevY + (p.y - p.prevY) * alpha;
  const cx = x + p.w / 2;
  const cy = y - CONFIG.actorCenterAboveFeetTiles * TILE;
  const f = p.facing;
  const hit = frame <= 9 ? WHIP.hitBack : WHIP.hitFwd;
  const hx = cx + f * hit.fwd * TILE;
  const hy = cy - hit.up * TILE;
  const w = hit.w * TILE;
  const h = hit.h * TILE;
  return { x: hx - w / 2, y: hy - h / 2, w, h };
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function hitPointBetween(a: Rect, b: Rect): [number, number] {
  const x0 = Math.max(a.x, b.x);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y0 = Math.max(a.y, b.y);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}

function approachZero(v: number, decel: number): number {
  if (v > 0) return Math.max(0, v - decel);
  if (v < 0) return Math.min(0, v + decel);
  return 0;
}

// Die enters its rolling state only above this speed; gentle put-downs and
// short drops stay under it while throws and whip launches go well over it.
const DIE_ROLL_MIN_SPEED = velocityPx(CONFIG.die.rollMinSpeedTilesPerFrame);

// S2 pick_up_<item>.wav per carryable prop. chestKey/lockedChest share the
// chest/key sounds and ushabti uses ushabti_gold (no dedicated pick_up file).
const PICKUP_SOUND: Record<PropKind, SoundEvent> = {
  rock: 'pickupRock',
  pot: 'pickupPot',
  skull: 'pickupSkull',
  crate: 'pickupCrate',
  idol: 'pickupIdol',
  ushabti: 'pickupUshabti',
  key: 'pickupKey',
  chestKey: 'pickupKey',
  chest: 'pickupChest',
  lockedChest: 'pickupChest',
  present: 'pickupPresent',
  eggplant: 'pickupEggplant',
  die: 'pickupDie',
  shotgun: 'pickupShotgun',
  bomb: 'pickupBomb',
};

// Minimum impact speed (px/s) before a thrown die clatters.
const DIE_CLATTER_MIN = velocityPx(0.05);

// Signed distances between logical centers at the damage step, in tiles (+Y up).
// Reach is decided by the existing blast hit test, independently of force.
export function blastVelocity(dx: number, dy: number) {
  const cfg = CONFIG.bomb.blastImpulse;
  const adjustedY = dy + cfg.verticalOffsetTiles;
  const magnitude = (offset: number) => (cfg.distanceOrigin - Math.abs(offset)) / cfg.divisor;
  return {
    vx: magnitude(dx) * (dx < 0 ? -1 : 1),
    vy: magnitude(adjustedY) * (Math.sign(adjustedY) || cfg.verticalDirectionAtZero),
  };
}
export const MAX_FRAME_ELAPSED = 0.1; // s — cap on real elapsed time per frame

// Advances the engine by whole fixed steps for the elapsed real time and
// returns the leftover accumulator time. The 1ns epsilon keeps exact-rate
// frames (e.g. 30 FPS = exactly 2 steps) from losing a step to float dust.
export function stepFixed(engine: Engine, acc: number, elapsed: number): number {
  let a = acc + Math.min(elapsed, MAX_FRAME_ELAPSED);
  while (a >= FIXED_DT - 1e-9) {
    engine.update(FIXED_DT);
    a -= FIXED_DT;
  }
  return a;
}

function makePlayer(id: number, x: number, y: number, human: boolean, kind: 'player' | 'dummy' | 'npc'): PlayerState {
  const hp = kind === 'dummy' ? WHIP.dummyHp : 4;
  return {
    id, kind,
    ownerId: null, lastOwnerId: null,
    x, y,
    prevX: x, prevY: y,
    vx: 0, vy: 0,
    w: PLAYER_W, h: STAND_H,
    facing: 1,
    onGround: false,
    crouching: false,
    lookUp: false,
    lookUpT: 0,
    hanging: false,
    crawlOff: null,
    onRope: null, ropeCount: ROPE.startingCount, bombCount: CONFIG.bomb.startingCount, floorJumpFrames: 0,
    ropeJumping: false, fallDistance: 0,
    hangDir: 1,
    noGrabT: 0,
    animT: 0,
    movingAgainstWall: false,
    human,
    hp, maxHp: hp,
    alive: true,
    stunT: 0,
    impactInvincibilityFrames: 0,
    whipT: 0,
    whipCd: 0,
    whipStrikeT: 0,
    whipHits: new Set<number>(),
    flingVx: 0,
    flingT: 0,
    jumping: false,
    airFrames: 0,
    walkOff: false,
    jumpBufferFrames: 0,
    held: null,
  };
}

function makeEnemy(id: number, x: number, y: number): EnemyState {
  return {
    id,
    kind: 'caveman',
    ownerId: null, lastOwnerId: null,
    x, y,
    prevX: x, prevY: y,
    vx: 0, vy: 0,
    w: WHIP.cavemanWidthTiles * TILE,
    h: WHIP.cavemanHeightTiles * TILE,
    facing: -1,
    onGround: false,
    hp: WHIP.cavemanHp,
    maxHp: WHIP.cavemanHp,
    alive: true,
    stunT: 0,
    impactInvincibilityFrames: 0,
    charging: false,
    animT: 0,
  };
}

function makeProp(id: number, kind: PropKind, x: number, y: number): PropState {
  const m = kind === 'bomb' ? null : CONFIG.itemMetrics[kind];
  const w = m ? m.halfW * 2 : CONFIG.bomb.widthTiles;
  const h = m ? m.halfH * 2 : CONFIG.bomb.heightTiles;
  return {
    id, kind,
    ownerId: null,
    lastOwnerId: null, damageSourceId: null,
    x, y,
    prevX: x, prevY: y,
    vx: 0, vy: 0,
    w: w * TILE,
    h: h * TILE,
    onGround: false,
    alive: true,
    rotation: kind === 'bomb' ? 0 : undefined,
    facing: kind === 'shotgun' ? 1 : undefined,
    crateHp: itemProfile(kind).world.response === 'container' ? CONFIG.crate.hp : undefined,
  };
}

// Independent deterministic streams keep new cosmetic draws out of existing effects.
function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

export class Engine {
  readonly level: Level;
  readonly players: PlayerState[];
  readonly enemies: EnemyState[];
  readonly props: PropState[] = [];
  readonly cratePickups: CratePickup[] = [];
  readonly pendingCrateSpawns: PendingCrateSpawn[] = [];
  readonly pickupPopups: PickupPopup[] = [];
  readonly shotgunPellets: ShotgunPellet[] = [];
  readonly pendingShotgunShots: PendingShotgunShot[] = [];
  readonly shotgunFlashes: ShotgunFlash[] = [];
  readonly shotgunSmoke: ShotgunSmoke[] = [];
  private readonly shotHitTargets = new Map<number, Set<number>>();
  private nextShotId = 1;
  readonly ropeProjectiles: RopeProjectile[] = [];
  readonly ropes: RopeState[] = [];
  readonly blood: BloodParticle[] = [];
  readonly explosionEffects = new ExplosionEffects(FIXED_DT, seededRandom(0x5eeda11));
  readonly explosions = this.explosionEffects.explosions;
  readonly itemDebris = new ItemDebris(FIXED_DT, seededRandom(0xdeb215));
  readonly viewW = VIEW_W;
  readonly viewH = VIEW_H;
  camX = 0;
  camY = 0;
  prevCamX = 0;
  prevCamY = 0;
  // Visual-only camera shake offsets (px), applied at render time. Driven by
  // CONFIG.bomb.explosionShake; measured from real S2 at Screen Shake = Medium.
  shakeX = 0;
  shakeY = 0;
  private shakeT = 0;
  private shakeDur = 0;

  private readonly keys = new Set<string>();
  private readonly pressed = new Set<string>(); // edge-triggered, cleared each update
  private readonly keyboard = { keys: this.keys, pressed: this.pressed };
  private readonly controls = new Map<number, { keys: Set<string>; pressed: Set<string> }>();
  private readonly soundQueue: SoundEvent[] = [];
  // PHYSICS_TEST_LOG.md:40-42 shows friction on the step AFTER floor contact.
  private readonly bounceFriction = new WeakSet<Projectile>();
  private readonly tossedPutdowns = new WeakSet<object>();
  private readonly itemActions = new Map<PlayerState, {
    kind: 'putDown' | 'throw';
    item: PropState | ShopStockItem;
    remaining: number;
  } | {
    kind: 'pickup';
    reach: Rect;
    item: PropState | ShopStockItem;
    remaining: number;
  }>();
  private readonly justReleasedPutdowns = new WeakSet<object>();
  // A stun can happen before or after the item's turn. Resume next tick in either case.
  private readonly stunReleases = new Set<Projectile>();
  // Carried players can precede their carrier in ID order. Step ledge drops
  // once after all players have had their turn, just like released items.
  private readonly ledgeDroppedPlayers = new Set<PlayerState>();
  private readonly justCreatedBombs = new WeakSet<PropState>();
  private readonly thrownEntities = new WeakMap<object, ThrownState>();
  // A pushed item inherits release protection without becoming a thrown item
  // for terrain breakage, outgoing thresholds or bounce counting.
  private readonly inheritedGuards = new WeakMap<Projectile, ThrowerGuard>();
  private readonly impactContacts = new WeakMap<ImpactSource, Set<number>>();
  readonly impactDebug = new ImpactDebug();
  private readonly worldContacts = new WorldContacts();
  // A launch replaces any earlier contact velocity for the same entity.
  private readonly pendingBodyHits = new Map<Projectile, {
    state?: ThrownState; vx: number; vy: number; launched: boolean;
  }>();
  // Temporary held-item tuning tool. Values are stored here by item type and pose.
  private heldItemToolEnabled = false;
  private readonly heldItemToolValues = new Map<string, HeldToolPlacement>();
  // Temporary T-key flight trace. Keep all trace bookkeeping here so it can be removed as one block.
  private debugFlightTraceEnabled = false;
  private debugGridEnabled = false;
  private readonly debugFlightTracePaths: DebugFlightTracePath[] = [];
  private readonly activeDebugFlightTraces = new Map<object, DebugFlightTracePath>();
  private nextId = 1;
  private readonly rand = seededRandom(0x12345678);
  private lookT = 0;
  private lookDir: -1 | 0 | 1 = 0;
  private lookPan = 0; // tiles, + = camera down
  private lookStartPan = 0;
  private lookTargetPan = 0;
  private lookElapsed = 0;

  // Shop enter/exit presence (P1 only). The committed state flips only after
  // the raw zone sample has held for the configured delay, so doorway jitter
  // and boundary jumps cannot retrigger the events every frame.
  private shopPresenceRaw = false;
  private shopPresenceRawT = 0;
  private shopPresenceActive = false;

  // Network peers can supply a shared match seed. Local reloads still vary.
  readonly shop: ShopSystem;
  private readonly shopRandom: () => number;
  private readonly lootRandom: () => number;
  private readonly pelletRandom: () => number;
  private readonly dieRandom: () => number;
  private readonly shakeRandom: () => number;
  constructor(lootSeed = Math.floor(Math.random() * 0x100000000)) {
    this.lootRandom = seededRandom(lootSeed);
    this.pelletRandom = seededRandom(lootSeed ^ 0x51a7);
    this.shopRandom = seededRandom(lootSeed ^ 0x5b09);
    this.dieRandom = seededRandom(lootSeed ^ 0xd1e);
    this.shakeRandom = seededRandom(lootSeed ^ 0x5a8e);
    this.level = this.buildLevel();
    this.shop = new ShopSystem(this.level.w, this.level.h);
    const shouldSpawnShop =
      CONFIG.shop.enabled &&
      (CONFIG.shop.spawnChance >= 1 ||
        (CONFIG.shop.spawnChance > 0 && this.shopRandom() < CONFIG.shop.spawnChance));
    if (shouldSpawnShop) {
      this.shop.placeRoom(
        this.level,
        CONFIG.shop.template,
        CONFIG.shop.originX,
        CONFIG.shop.originY,
        CONFIG.shop.facing,
        this.shopRandom,
      );
    }
    const floorY = GROUND * TILE;
    this.players = [
      makePlayer(this.nextId++, CONFIG.spawnTileX * TILE, floorY, true, 'player'),
      makePlayer(this.nextId++, CONFIG.dummyTileX * TILE, floorY, false, 'dummy'),
    ];
    for (const p of this.players) this.shop.registerPlayer(p.id);
    this.enemies = [
      makeEnemy(this.nextId++, CONFIG.testCavemanTileX * TILE, floorY),
    ];
    this.spawnProp('pot', CONFIG.testPotTileX * TILE, floorY);
    this.spawnProp('crate', CONFIG.testCrateTileX * TILE, floorY);
    this.spawnProp('rock', CONFIG.testRockTileX * TILE, floorY);
    this.spawnProp('rock', CONFIG.spawnRockTileX * TILE, floorY);
    this.spawnProp('shotgun', CONFIG.testShotgunTileX * TILE, floorY);
    this.snapCamera();
  }

  spawnProp(kind: PropKind, x: number, y: number) {
    const item = makeProp(this.nextId++, kind, x, y);
    if (item.crateHp != null) item.crateContents = this.rollCrateLoot();
    this.props.push(item);
    return item;
  }

  // Keep the playable layout separate from the base simulation used by
  // isolated physics scenarios. All peers populate it in the same order.
  static createMatch(lootSeed?: number) {
    const game = new Engine(lootSeed);
    const platform = CONFIG.platformItems;
    for (const [i, kind] of platform.kinds.entries()) {
      if (kind == null) continue;
      const x = platform.firstTileX + i * platform.spacing;
      game.spawnProp(kind, x * TILE, platform.row * TILE);
    }
    return game;
  }

  private inputFor(id: number) {
    // Preserve the shared keyboard for human players without an assigned input.
    return this.controls.get(id) ?? this.keyboard;
  }

  setKey(code: string, down: boolean, playerId?: number) {
    if (playerId != null && !this.controls.has(playerId)) {
      this.controls.set(playerId, { keys: new Set(), pressed: new Set() });
    }
    const { keys, pressed } = playerId == null ? this.keyboard : this.inputFor(playerId);
    if (down) {
      if (!keys.has(code)) pressed.add(code);
      keys.add(code);
    } else {
      keys.delete(code);
    }
  }

  get isDebugFlightTraceEnabled(): boolean {
    return this.debugFlightTraceEnabled;
  }

  get isDebugGridEnabled(): boolean {
    return this.debugGridEnabled;
  }

  drawDebugGrid(ctx: CanvasRenderingContext2D) {
    if (!this.debugGridEnabled) return;
    const grid = CONFIG.debugGrid;
    const tile = grid.tileSizeTiles * TILE;
    const roomW = grid.roomWidthTiles * tile;
    const roomH = grid.roomHeightTiles * tile;
    const left = Math.floor(this.camX / tile) * tile;
    const top = Math.floor(this.camY / tile) * tile;
    const right = this.camX + this.viewW;
    const bottom = this.camY + this.viewH;
    ctx.save();
    ctx.font = `${Math.max(10, TILE * 0.2)}px monospace`;
    ctx.textBaseline = 'top';
    for (let x = left; x <= right; x += tile) {
      const roomEdge = Math.abs(x / roomW - Math.round(x / roomW)) < 1e-8;
      ctx.strokeStyle = roomEdge ? 'rgba(255,255,255,0.58)' : 'rgba(255,255,255,0.18)';
      ctx.lineWidth = roomEdge ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke();
    }
    for (let y = top; y <= bottom; y += tile) {
      const roomEdge = Math.abs(y / roomH - Math.round(y / roomH)) < 1e-8;
      ctx.strokeStyle = roomEdge ? 'rgba(255,255,255,0.58)' : 'rgba(255,255,255,0.18)';
      ctx.lineWidth = roomEdge ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
    }
    const firstRoomX = Math.floor(left / roomW);
    const lastRoomX = Math.ceil(right / roomW);
    const firstRoomY = Math.floor(top / roomH);
    const lastRoomY = Math.ceil(bottom / roomH);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    for (let roomY = firstRoomY; roomY < lastRoomY; roomY++) {
      for (let roomX = firstRoomX; roomX < lastRoomX; roomX++) {
        ctx.fillText(`${roomX},${roomY}`, roomX * roomW + 3, roomY * roomH + 3);
      }
    }
    ctx.restore();
  }

  get flightTracePaths(): readonly DebugFlightTracePath[] {
    return this.debugFlightTracePaths;
  }

  get isHeldItemToolEnabled(): boolean {
    return this.heldItemToolEnabled;
  }

  // Some carry poses extend below the feet. The physical wall correction
  // then includes floor tiles. For drawing, only test the part above the
  // feet so real walls still push the sprite back. Never move the held box.
  getHeldSpriteCorrectionX(p: PlayerState, item: PropState): number {
    if (item.kind === 'bomb' || item.y <= p.y) return 0;
    const metric = CONFIG.itemMetrics[item.kind];
    const dx = this.heldItemToolEnabled && p.id === this.players[0].id
      ? this.heldItemToolPlacement(p, item, metric.spriteTiles * TILE).dx : 0;
    const probe = {
      x: p.x + (p.w - item.w) / 2 + p.facing * (metric.holdX * TILE + dx),
      y: p.y, w: item.w, h: item.h - (item.y - p.y),
    };
    this.adjustHeldPositionForWall(p, probe);
    return probe.x - item.x;
  }

  getHeldItemToolVisualSize(p: PlayerState, held: PlayerState | EnemyState | PropState | ShopStockItem, defaultSizePx: number): number {
    if (!this.heldItemToolEnabled || p.id !== this.players[0].id) {
      return this.heldToolDefaultPlacement(held, defaultSizePx).sizePx;
    }
    return this.heldItemToolPlacement(p, held, defaultSizePx).sizePx;
  }

  drawDebugFlightTrace(ctx: CanvasRenderingContext2D) {
    if (!this.debugFlightTraceEnabled) return;
    const colors = ['#ffd166', '#70e1d1', '#ff8fab'];
    ctx.save();
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Hitbox outlines: players/dummy (green), enemies (orange), and items/props (yellow).
    ctx.lineWidth = 1;
    for (const p of this.players) {
      ctx.strokeStyle = '#7dff8a';
      ctx.strokeRect(p.x, p.y - p.h, p.w, p.h);
      ctx.fillStyle = '#7dff8a';
      ctx.fillRect(p.x + p.w / 2 - 2, p.y - CONFIG.actorCenterAboveFeetTiles * TILE - 2, 4, 4);
      const whip = getWhipBox(p);
      if (whip) {
        ctx.strokeStyle = '#d18bff';
        ctx.strokeRect(whip.x, whip.y, whip.w, whip.h);
      }
    }
    for (const e of this.enemies) {
      ctx.strokeStyle = '#ffb35c';
      ctx.strokeRect(e.x, e.y - e.h, e.w, e.h);
      ctx.fillStyle = '#ffb35c';
      ctx.fillRect(e.x + e.w / 2 - 2, e.y - e.h / 2 + CONFIG.itemMetrics.caveman.centerOffsetY * TILE - 2, 4, 4);
    }
    for (const prop of this.props) {
      if (!prop.alive) continue;
      ctx.strokeStyle = '#ffe066';
      ctx.strokeRect(prop.x, prop.y - prop.h, prop.w, prop.h);
      const offY = prop.kind === 'bomb' ? 0 : CONFIG.itemMetrics[prop.kind].centerOffsetY;
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(prop.x + prop.w / 2 - 2, prop.y - prop.h / 2 + offY * TILE - 2, 4, 4);
      if (prop.kind === 'bomb') {
        const r = CONFIG.bomb.blastRadiusTiles * TILE;
        const cx = prop.x + prop.w / 2;
        const cy = prop.y - prop.h / 2;
        ctx.strokeStyle = '#ff5252';
        // At 64 px/tile the radii differ by less than half a pixel.
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 1;
        // Terrain-destruction circle from destroyBlastTerrain.
        const tr = CONFIG.bomb.terrainRadiusTiles * TILE;
        ctx.strokeStyle = '#ffab40';
        ctx.beginPath();
        ctx.arc(cx, cy, tr, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    for (const item of this.cratePickups) {
      if (!item.alive) continue;
      ctx.strokeStyle = item.kind === 'bombBox' ? '#4cff4c' : '#4ce6e6';
      ctx.strokeRect(item.x, item.y - item.h, item.w, item.h);
    }
    ctx.strokeStyle = '#ffec66';
    for (const pellet of this.shotgunPellets) {
      if (!pellet.alive) continue;
      ctx.strokeRect(pellet.x, pellet.y - pellet.h, pellet.w, pellet.h);
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ff708a';
    for (const shot of this.ropeProjectiles) ctx.strokeRect(shot.x, shot.y - shot.h, shot.w, shot.h);
    ctx.strokeStyle = '#70e1d1';
    const width = ROPE.width * TILE;
    for (const rope of this.ropes) {
      for (let i = 0; i < rope.segments; i++) {
        ctx.strokeRect(rope.x - width / 2, rope.top + i * SEGMENT, width, SEGMENT);
      }
    }
    this.debugFlightTracePaths.forEach((path, index) => {
      const color = colors[index % colors.length];
      if (path.points.length > 1) {
        ctx.strokeStyle = color;
        ctx.beginPath();
        path.points.forEach((point, pointIndex) => {
          if (pointIndex === 0) ctx.moveTo(point.x, point.y);
          else ctx.lineTo(point.x, point.y);
        });
        ctx.stroke();
      }
      ctx.fillStyle = color;
      for (const impact of path.impacts) {
        ctx.beginPath();
        ctx.arc(impact.x, impact.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    ctx.restore();
  }

  private startDebugFlightTrace(entity: { x: number; y: number; w: number; h: number }) {
    if (!this.debugFlightTraceEnabled) return;
    const path: DebugFlightTracePath = { points: [], impacts: [] };
    this.debugFlightTracePaths.push(path);
    if (this.debugFlightTracePaths.length > 3) {
      const removed = this.debugFlightTracePaths.shift();
      if (removed) {
        for (const [activeEntity, activePath] of this.activeDebugFlightTraces) {
          if (activePath === removed) this.activeDebugFlightTraces.delete(activeEntity);
        }
      }
    }
    this.activeDebugFlightTraces.set(entity, path);
  }

  private markDebugFlightImpact(entity: Projectile, surface: 'wall' | 'floor') {
    this.impactDebug.record(entity, surface);
    if (!this.debugFlightTraceEnabled) return;
    const path = this.activeDebugFlightTraces.get(entity);
    if (path) path.impacts.push({ x: entity.x + entity.w / 2, y: entity.y - entity.h / 2 });
  }

  private sampleDebugFlightTraces() {
    if (!this.debugFlightTraceEnabled) return;
    for (const [entity, path] of this.activeDebugFlightTraces) {
      const body = entity as { x: number; y: number; w: number; h: number; vx: number; vy: number; onGround: boolean; alive?: boolean };
      path.points.push({ x: body.x + body.w / 2, y: body.y - body.h / 2 });
      if (
        this.isHeld(entity) ||
        (body.alive === false && !this.thrownEntities.has(entity) && !this.tossedPutdowns.has(entity)) ||
        (body.onGround && body.vx === 0 && body.vy === 0)
      ) {
        this.activeDebugFlightTraces.delete(entity);
      }
    }
  }

  private heldToolItemType(held: PlayerState | EnemyState | PropState | ShopStockItem): HeldToolItemType {
    if ('charging' in held) return held.alive ? 'caveman' : 'corpse';
    if ('human' in held) return 'dummy';
    return held.kind === 'shopItem' ? held.itemId : held.kind;
  }

  private heldToolPose(p: PlayerState): HeldToolPose {
    if (!p.onGround) return 'jump';
    if (p.crouching) return 'crouch';
    if (this.keys.has('KeyA') || this.keys.has('KeyD')) return 'walk';
    return 'idle';
  }

  private heldToolDefaultSize(held: PlayerState | EnemyState | PropState | ShopStockItem): number {
    if ('charging' in held) return CONFIG.cavemanBoxTiles * TILE;
    if ('human' in held) return CONFIG.player.spriteBoxTiles * TILE;
    if (held.kind === 'shopItem') return CONFIG.shop.itemSpecs[held.itemId].spriteTiles * TILE;
    if (held.kind === 'rock' || held.kind === 'bomb') {
      return CONFIG.carry.heldItemToolDefaults[held.kind].sizePx;
    }
    // Keep the calibration tool's original size baselines for existing props.
    if (held.kind === 'pot' || held.kind === 'crate') return held.h;
    return CONFIG.itemMetrics[held.kind].spriteTiles * TILE;
  }

  private heldToolDefaultPlacement(
    held: PlayerState | EnemyState | PropState | ShopStockItem,
    defaultSizePx: number,
  ): HeldToolPlacement {
    if ('kind' in held && (held.kind === 'rock' || held.kind === 'bomb')) {
      const value = CONFIG.carry.heldItemToolDefaults[held.kind];
      return { dx: value.xPx, dy: value.yPx, sizePx: value.sizePx };
    }
    return { dx: 0, dy: 0, sizePx: defaultSizePx };
  }

  private heldItemToolPlacement(
    p: PlayerState,
    held: PlayerState | EnemyState | PropState | ShopStockItem,
    defaultSizePx: number,
  ): HeldToolPlacement {
    const key = `${this.heldToolItemType(held)}/${this.heldToolPose(p)}`;
    let value = this.heldItemToolValues.get(key);
    if (!value) {
      value = this.heldToolDefaultPlacement(held, defaultSizePx);
      this.heldItemToolValues.set(key, value);
    }
    return value;
  }

  private logHeldItemToolValue(p: PlayerState, held: PlayerState | EnemyState | PropState | ShopStockItem) {
    const value = this.heldItemToolPlacement(p, held, this.heldToolDefaultSize(held));
    console.log(`[Held item tool] ${this.heldToolItemType(held)}/${this.heldToolPose(p)} ` +
      `x=${value.dx}px y=${value.dy}px size=${value.sizePx.toFixed(2)}px`);
  }

  private updateHeldItemTool(p: PlayerState) {
    if (!this.heldItemToolEnabled || p.id !== this.players[0].id || !p.held) return;
    const value = this.heldItemToolPlacement(p, p.held, this.heldToolDefaultSize(p.held));
    const horizontal = Number(this.pressed.has('ArrowRight')) - Number(this.pressed.has('ArrowLeft'));
    const vertical = Number(this.pressed.has('ArrowDown')) - Number(this.pressed.has('ArrowUp'));
    const size = Number(this.pressed.has('BracketRight')) - Number(this.pressed.has('BracketLeft'));
    if (horizontal === 0 && vertical === 0 && size === 0) return;
    value.dx += horizontal * p.facing;
    value.dy += vertical;
    value.sizePx = Math.max(1, value.sizePx + size);
    this.logHeldItemToolValue(p, p.held);
  }

  private positionHeld(p: PlayerState, held: PlayerState | EnemyState | PropState | ShopStockItem) {
    const metric =
      'charging' in held ? CONFIG.itemMetrics.caveman :
      'human' in held || held.kind === 'bomb' ? null :
      held.kind === 'shopItem' ? CONFIG.shop.itemSpecs[held.itemId] : CONFIG.itemMetrics[held.kind];
    if (metric) {
      if ('facing' in held && (held.kind === 'shotgun' || held.kind === 'shopItem')) held.facing = p.facing;
      // Measured center-to-center offset (+y up, converted to engine +y down).
      const pCx = p.x + p.w / 2;
      const pCy = p.y - CONFIG.actorCenterAboveFeetTiles * TILE;
      const offY = p.crouching ? metric.holdYCrouch : metric.holdY;
      const itemCx = pCx + p.facing * metric.holdX * TILE;
      const itemCy = pCy - offY * TILE;
      // Hitbox center = item center - centerOffsetY (since +y is up in the spec).
      const hbCy = itemCy - metric.centerOffsetY * TILE;
      held.x = itemCx - held.w / 2;
      held.y = hbCy + held.h / 2;
      if (this.heldItemToolEnabled && p.id === this.players[0].id) {
        const value = this.heldItemToolPlacement(p, held, metric.spriteTiles * TILE);
        held.x += p.facing * value.dx;
        held.y += value.dy;
      }
    } else {
      // Unlisted items (bomb, dummy) keep existing anchors until specified.
      const isBody = 'human' in held;
      const fwd = isBody ? CARRY_BODY_FWD_PX : CARRY_ITEM_FWD_PX;
      const lift = isBody ? CARRY_BODY_LIFT_PX : CARRY_ITEM_LIFT_PX;
      held.x = p.x + p.w / 2 + p.facing * fwd - held.w / 2;
      held.y = p.y - lift;
      const value = this.heldItemToolEnabled && p.id === this.players[0].id
        ? this.heldItemToolPlacement(p, held, this.heldToolDefaultSize(held))
        : this.heldToolDefaultPlacement(held, this.heldToolDefaultSize(held));
      held.x += p.facing * value.dx;
      held.y += value.dy;
    }
    this.adjustHeldPositionForWall(p, held);
    held.vx = 0;
    held.vy = 0;
    held.onGround = true;
    if ('facing' in held) held.facing = p.facing;
  }

  drawHeldItemToolOverlay(ctx: CanvasRenderingContext2D) {
    if (!this.heldItemToolEnabled) return;
    const p = this.players[0];
    const held = p.held;
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
    ctx.fillRect(12, 12, 360, held ? 62 : 38);
    ctx.fillStyle = '#ffffff';
    ctx.font = '12px monospace';
    if (!held) {
      ctx.fillText('Held item tool ON (H toggles); hold an item to tune it', 20, 35);
    } else {
      const value = this.heldItemToolPlacement(p, held, this.heldToolDefaultSize(held));
      ctx.fillText(`Held item tool: ${this.heldToolItemType(held)} / ${this.heldToolPose(p)}`, 20, 30);
      ctx.fillText(`x ${value.dx}px  y ${value.dy}px  size ${value.sizePx.toFixed(2)}px`, 20, 48);
      ctx.fillText('Arrows move; [ ] resize; H toggles', 20, 66);
    }
    ctx.restore();
  }

  drainSounds(): SoundEvent[] {
    if (this.soundQueue.length === 0) return [];
    return this.soundQueue.splice(0, this.soundQueue.length);
  }

  private emitSound(ev: SoundEvent) {
    this.soundQueue.push(ev);
  }

  private rollCrateLoot(): CrateLootKind {
    const table = CONFIG.crate.loot;
    const total = table.reduce((sum, entry) => sum + entry.weight, 0);
    let r = this.lootRandom() * total;
    for (const entry of table) {
      r -= entry.weight;
      if (r <= 0) return entry.kind;
    }
    return table[table.length - 1].kind;
  }

  private spawnCratePickup(
    kind: CrateLootKind,
    cx: number,
    cy: number,
    vxTilesPerFrame: number,
    vyTilesPerFrame: number,
    collectDelayFrames = 0,
  ) {
    const entry = CONFIG.crate.loot.find(l => l.kind === kind) ?? CONFIG.crate.loot[0];
    const w = entry.wTiles * TILE;
    const h = entry.hTiles * TILE;
    const x = cx - w / 2;
    const y = cy + h / 2;
    this.cratePickups.push({
      id: this.nextId++,
      kind,
      x, y,
      prevX: x, prevY: y,
      vx: velocityPx(vxTilesPerFrame),
      vy: -velocityPx(vyTilesPerFrame), // +y up in spec -> -vy in engine
      w, h,
      onGround: false,
      alive: true,
      collectDelayFrames,
    });
  }

  private releaseContents(kind: CrateLootKind, cx: number, cy: number) {
    const cfg = CONFIG.crate.openWhip;
    const steps = Math.round((cfg.vxMax - cfg.vxMin) / cfg.vxStep);
    const stepIdx = Math.floor(this.lootRandom() * (steps + 1));
    const vx = Number((cfg.vxMin + stepIdx * cfg.vxStep).toFixed(2));
    this.spawnCratePickup(kind, cx, cy, vx, cfg.vy);
  }

  private stepCrateSpawnsAndPickups(dt: number, players: PlayerState[]) {
    for (let i = this.pendingCrateSpawns.length - 1; i >= 0; i--) {
      const s = this.pendingCrateSpawns[i];
      s.delayFrames--;
      if (s.delayFrames <= 0) {
        this.releaseContents(s.kind, s.cx, s.cy);
        this.pendingCrateSpawns.splice(i, 1);
      }
    }

    for (const item of this.cratePickups) {
      if (!item.alive) continue;
      item.prevX = item.x;
      item.prevY = item.y;
      if (item.collectDelayFrames > 0) item.collectDelayFrames--;
      item.vy = Math.min(item.vy + GRAVITY_PX * dt, MAX_FALL_PX);
      item.x += item.vx * dt;
      if (this.collideX(item)) item.vx = 0;
      item.onGround = false;
      item.y += item.vy * dt;
      this.collideY(item);
      if (item.onGround) item.vx = approachZero(item.vx, GROUND_FRICTION_PX * dt);

      if (item.collectDelayFrames > 0) continue;
      const box = { x: item.x, y: item.y - item.h, w: item.w, h: item.h };
      for (const p of players) {
        if (!p.alive || !p.human || p.stunT > 0) continue;
        if (!overlaps(box, { x: p.x, y: p.y - p.h, w: p.w, h: p.h })) continue;
        const entry = CONFIG.crate.loot.find(l => l.kind === item.kind);
        if (entry) {
          p.bombCount = Math.min(CONFIG.inventoryCap, p.bombCount + entry.bombs);
          p.ropeCount = Math.min(CONFIG.inventoryCap, p.ropeCount + entry.ropes);
        }
        const pop = CONFIG.crate.pickupPopup;
        const x = p.prevX + p.w / 2;
        const y = p.prevY - p.h - pop.startAboveHeadTiles * TILE;
        this.pickupPopups.push({
          kind: item.kind, collector: p,
          x, y, prevX: x, prevY: y,
          life: pop.durationSec,
          maxLife: pop.durationSec,
        });
        item.alive = false;
        this.emitSound('pickupSting');
        break;
      }
    }

    const popup = CONFIG.crate.pickupPopup;
    for (let i = this.pickupPopups.length - 1; i >= 0; i--) {
      const pop = this.pickupPopups[i];
      const p = pop.collector;
      pop.prevX = pop.x;
      pop.prevY = pop.y;
      pop.life -= dt;
      pop.x = p.x + p.w / 2;
      const rise = (pop.maxLife - pop.life) * popup.riseTilesPerSec;
      pop.y = p.y - p.h - (popup.startAboveHeadTiles + rise) * TILE;
      if (pop.life <= 0) this.pickupPopups.splice(i, 1);
    }
  }

  private fireShotgun(p: PlayerState) {
    const cfg = CONFIG.shotgun;
    const pCx = p.x + p.w / 2;
    const pCy = p.y - CONFIG.actorCenterAboveFeetTiles * TILE;
    const muzzleX = pCx + p.facing * cfg.pelletSpawnFwdTiles * TILE;
    const muzzleY = pCy - cfg.pelletSpawnUpTiles * TILE;

    p.shotgunCd = cfg.cooldownFrames;
    const shotId = this.nextShotId++;
    this.shotHitTargets.set(shotId, new Set());
    // stepShotgun runs later in the same press tick (frame 0), so +1 ensures
    // pellets spawn strictly on frame 2.
    this.pendingShotgunShots.push({
      shotId,
      ownerId: p.id,
      facing: p.facing,
      delayFrames: cfg.pelletDelayFrames + 1,
    });

    // Recoil: add (-0.20 * facing) to current vx, and (+0.05 up) to vy when airborne.
    // On the ground, keeping vy at 0 reproduces the measured grounded slide sequences:
    //   standing: press=-0.200, then -0.185, -0.170, ... -> slides back 1.235 (~1.24) tiles
    //   running (0.145): press=-0.055, then -0.040, -0.025, -0.010, 0, 0
    //   jumping (vy 0.04): press=-0.200, vy=0.080 (0.04 + 0.05 - 0.01 gravity)
    p.vx += -p.facing * velocityPx(cfg.recoilVx);
    if (!p.onGround) {
      p.vy += -velocityPx(cfg.recoilVy);
    }
    p.jumping = false;
    p.recoilActive = true;
    p.recoilLockFrames = cfg.recoilLockFrames;
    p.recoilSkipMove = true;

    this.shotgunFlashes.push({ x: muzzleX, y: muzzleY, facing: p.facing, ageFrames: 0 });
    const smoke = cfg.muzzleSmoke;
    for (let i = 0; i < smoke.count; i++) {
      this.shotgunSmoke.push({
        x: muzzleX,
        y: muzzleY,
        prevX: muzzleX,
        prevY: muzzleY,
        vx: p.facing * velocityPx(smoke.driftFwdTilesPerFrame * (0.7 + this.rand() * 0.6)),
        vy: -velocityPx(smoke.riseTilesPerFrame * (0.7 + this.rand() * 0.6)),
        ageFrames: 0,
        maxLifeFrames: smoke.lifeFrames,
      });
    }
    this.emitSound('shotgunFire');
    // Reload sound (= pickup sound) plays during the cooldown and stops
    // when it ends: pick_up_shotgun.wav is ~0.38 s (~23 frames), so start
    // it cooldownFrames - reloadSoundFrames frames after the shot.
    p.shotgunReloadT = Math.max(0, cfg.cooldownFrames - cfg.reloadSoundFrames);
  }

  private tickShotgunCd(p: PlayerState) {
    if (p.shotgunReloadT && p.shotgunReloadT > 0) {
      p.shotgunReloadT--;
      if (p.shotgunReloadT === 0) this.emitSound('pickupShotgun');
    }
    if (!p.shotgunCd || p.shotgunCd <= 0) return;
    p.shotgunCd--;
  }

  private stepShotgun(dt: number, players: PlayerState[]) {
    const cfg = CONFIG.shotgun;
    for (const p of players) {
      if (p.pelletIgnoreFrames && p.pelletIgnoreFrames > 0) p.pelletIgnoreFrames--;
    }
    for (const e of this.enemies) {
      if (e.pelletIgnoreFrames && e.pelletIgnoreFrames > 0) e.pelletIgnoreFrames--;
    }
    const existingCount = this.shotgunPellets.length;
    for (let i = this.pendingShotgunShots.length - 1; i >= 0; i--) {
      const s = this.pendingShotgunShots[i];
      s.delayFrames--;
      if (s.delayFrames > 0) continue;
      const owner = players.find(p => p.id === s.ownerId);
      if (owner) {
        const pCx = owner.x + owner.w / 2;
        const pCy = owner.y - CONFIG.actorCenterAboveFeetTiles * TILE;
        const mx = pCx + s.facing * cfg.pelletSpawnFwdTiles * TILE;
        const my = pCy - cfg.pelletSpawnUpTiles * TILE;
        const pw = cfg.pelletHalfW * 2 * TILE;
        const ph = cfg.pelletHalfH * 2 * TILE;
        for (let k = 0; k < cfg.pelletCount; k++) {
          const speedX = cfg.pelletVxMin + this.pelletRandom() * (cfg.pelletVxMax - cfg.pelletVxMin);
          const speedY = cfg.pelletVyMin + this.pelletRandom() * (cfg.pelletVyMax - cfg.pelletVyMin);
          const x = mx - pw / 2;
          const y = my + ph / 2;
          this.shotgunPellets.push({
            id: this.nextId++,
            shotId: s.shotId,
            ownerId: s.ownerId,
            facing: s.facing,
            x,
            y,
            prevX: x,
            prevY: y,
            vx: s.facing * velocityPx(speedX),
            vy: -velocityPx(speedY),
            w: pw,
            h: ph,
            ageFrames: 0,
            alive: true,
          });
        }
      }
      this.pendingShotgunShots.splice(i, 1);
    }

    const kbVx = velocityPx(cfg.knockbackVx);
    const kbVy = velocityPx(cfg.knockbackVy);
    const pelletTargets = existingCount ? [...this.props].sort(byId) : [];
    let playedRicochet = false;

    for (let i = existingCount - 1; i >= 0; i--) {
      const pellet = this.shotgunPellets[i];
      if (!pellet.alive) {
        this.shotgunPellets.splice(i, 1);
        continue;
      }
      pellet.prevX = pellet.x;
      pellet.prevY = pellet.y;
      pellet.x += pellet.vx * dt;
      pellet.y += pellet.vy * dt;
      pellet.ageFrames++;
      const box = { x: pellet.x, y: pellet.y - pellet.h, w: pellet.w, h: pellet.h };

      if (pellet.ageFrames > cfg.pelletMaxLifeFrames) {
        pellet.alive = false;
        this.shotgunPellets.splice(i, 1);
        continue;
      }
      if (this.rectHitsSolid(box)) {
        pellet.alive = false;
        if (!playedRicochet) {
          this.emitSound('shotgunRicochet');
          playedRicochet = true;
        }
        this.shotgunPellets.splice(i, 1);
        continue;
      }

      const hitSet = this.shotHitTargets.get(pellet.shotId) ?? new Set<number>();
      this.shotHitTargets.set(pellet.shotId, hitSet);

      // 1) Players / dummy:
      //    - Living: 4 damage once per shot, stun 120, push (0.10 away, 0.10 up).
      //    - Dead: valid pellet target; sets velocity (0.10 away, 0.10 up) replacing old velocity,
      //      removes only the hitting pellet, then ignores pellets for ~15 frames (others pass through).
      let consumed = false;
      for (const target of players) {
        if (target.id === pellet.ownerId || target.kind === 'npc') continue;
        if (!overlaps(box, { x: target.x, y: target.y - target.h, w: target.w, h: target.h })) continue;
        if (!target.alive) {
          if (target.pelletIgnoreFrames && target.pelletIgnoreFrames > 0) continue;
          this.thrownEntities.delete(target);
          this.tossedPutdowns.delete(target);
          this.justReleasedPutdowns.delete(target);
          this.bounceFriction.delete(target);
          target.jumping = false;
          target.walkOff = false;
          target.vx = pellet.facing * kbVx;
          target.vy = -kbVy;
          target.onGround = false;
          target.pelletIgnoreFrames = cfg.pelletBodyIgnoreFrames;
          pellet.alive = false;
          consumed = true;
          break;
        }
        if (!hitSet.has(target.id)) {
          hitSet.add(target.id);
          this.knockOffRope(target);
          target.jumping = false;
          target.walkOff = false;
          target.vx = pellet.facing * kbVx;
          target.vy = -kbVy;
          target.onGround = false;
          this.damagePlayer(target, cfg.damagePlayer, pellet.x + pellet.w / 2, pellet.y - pellet.h / 2, pellet.facing);
          if (target.alive) this.applyStun(target, cfg.stunPlayerFrames * FIXED_DT);
          else target.pelletIgnoreFrames = cfg.pelletBodyIgnoreFrames;
        }
        pellet.alive = false;
        consumed = true;
        break;
      }
      if (consumed) {
        this.shotgunPellets.splice(i, 1);
        continue;
      }

      // 2) Caveman:
      //    - Living: 3 damage once per shot, pushed (0.10 away, 0.10 up).
      //    - Dead: valid pellet target; sets velocity (0.10 away, 0.10 up) replacing old velocity,
      //      removes only the hitting pellet, ignores pellets for ~15 frames (others pass through),
      //      uses caveman projectileMotion (gravity 0.01, friction 0.015) until rest.
      for (const enemy of this.enemies) {
        if (!overlaps(box, { x: enemy.x, y: enemy.y - enemy.h, w: enemy.w, h: enemy.h })) continue;
        if (!enemy.alive) {
          if (enemy.pelletIgnoreFrames && enemy.pelletIgnoreFrames > 0) continue;
          this.thrownEntities.delete(enemy);
          this.tossedPutdowns.delete(enemy);
          this.justReleasedPutdowns.delete(enemy);
          this.bounceFriction.delete(enemy);
          enemy.blastMotion = 'flight';
          enemy.vx = pellet.facing * kbVx;
          enemy.vy = -kbVy;
          enemy.onGround = false;
          enemy.pelletIgnoreFrames = cfg.pelletBodyIgnoreFrames;
          pellet.alive = false;
          consumed = true;
          break;
        }
        if (!hitSet.has(enemy.id)) {
          hitSet.add(enemy.id);
          enemy.vx = pellet.facing * kbVx;
          enemy.vy = -kbVy;
          enemy.onGround = false;
          enemy.hp = Math.max(0, enemy.hp - cfg.damageCaveman);
          this.spawnBlood(pellet.x + pellet.w / 2, pellet.y - pellet.h / 2, pellet.facing);
          if (enemy.hp === 0) {
            enemy.alive = false;
            enemy.stunT = 0;
            enemy.pelletIgnoreFrames = cfg.pelletBodyIgnoreFrames;
            this.emitSound('enemyDie');
          }
        }
        pellet.alive = false;
        consumed = true;
        break;
      }
      if (consumed) {
        this.shotgunPellets.splice(i, 1);
        continue;
      }

      // A volley can hit each item once. Later pellets still stop on a solid item.
      for (const prop of pelletTargets) {
        if (!this.availableItem(prop) || !itemProfile(prop.kind).world.acceptsPellets) continue;
        if (!overlaps(box, { x: prop.x, y: prop.y - prop.h, w: prop.w, h: prop.h })) continue;
        if (!hitSet.has(prop.id)) {
          hitSet.add(prop.id);
          this.pushItem(prop, pellet.facing * kbVx, -kbVy);
          this.assignOwner(prop, pellet.ownerId, 'shotgun');
          this.respondToHit(prop);
          if (prop.crateHp === 0) prop.alive = false;
          if (prop.alive && !playedRicochet) {
            this.emitSound('rockPush');
            playedRicochet = true;
          }
        }
        pellet.alive = false;
        consumed = true;
        break;
      }
      if (consumed) {
        this.shotgunPellets.splice(i, 1);
      }
    }

    // Prune hit-tracking sets for completed shots.
    if (this.pendingShotgunShots.length === 0 && this.shotgunPellets.length === 0) {
      this.shotHitTargets.clear();
    }

    const flashTotal = cfg.muzzleFlash.cells.length * cfg.muzzleFlash.intervalFrames;
    for (let i = this.shotgunFlashes.length - 1; i >= 0; i--) {
      const f = this.shotgunFlashes[i];
      f.ageFrames++;
      if (f.ageFrames >= flashTotal) this.shotgunFlashes.splice(i, 1);
    }
    for (let i = this.shotgunSmoke.length - 1; i >= 0; i--) {
      const s = this.shotgunSmoke[i];
      s.prevX = s.x;
      s.prevY = s.y;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.ageFrames++;
      if (s.ageFrames >= s.maxLifeFrames) this.shotgunSmoke.splice(i, 1);
    }
  }

  private openHeldCrate(p: PlayerState, crate: PropState) {
    const kind = crate.crateContents ?? this.rollCrateLoot();
    const cfg = CONFIG.crate.openHeld;
    const pCx = p.x + p.w / 2;
    const pCy = p.y - CONFIG.actorCenterAboveFeetTiles * TILE;
    const speed = cfg.vxOptions[this.rand() < 0.5 ? 0 : 1];
    this.spawnCratePickup(
      kind,
      pCx + p.facing * cfg.forwardTiles * TILE,
      pCy - cfg.upTiles * TILE,
      p.facing * speed,
      cfg.vy,
      15, // brief grace so the player sees the item pop out before auto-collecting
    );
    crate.alive = false;
    p.held = null;
    this.emitSound('crateBreak');
  }

  private damageContainer(crate: PropState, attacker?: PlayerState) {
    if (!crate.alive || crate.crateHp === 0) return;
    crate.crateHp = (crate.crateHp ?? CONFIG.crate.hp) - 1;
    if (crate.crateHp > 0) return;
    for (const player of this.players) {
      if (player.held === crate) player.held = null;
    }
    const kind = crate.crateContents ?? this.rollCrateLoot();
    const elapsedFrames = attacker ? whipFrame(attacker) : 0;
    const delayFrames = attacker ? Math.max(0, CONFIG.crate.openWhip.delayFrames - elapsedFrames) : 0;
    const cx = crate.x + crate.w / 2;
    const cy = crate.y - crate.h / 2;
    this.emitSound('crateBreak');
    if (delayFrames <= 0) {
      this.releaseContents(kind, cx, cy);
    } else {
      this.pendingCrateSpawns.push({ kind, cx, cy, delayFrames });
    }
  }

  private spawnBlood(x: number, y: number, pushDir: 1 | -1) {
    const size = BLOOD.sizeTiles * TILE;
    for (let i = 0; i < BLOOD.countPerHit; i++) {
      const spd = (BLOOD.minSpeedTiles + this.rand() * (BLOOD.maxSpeedTiles - BLOOD.minSpeedTiles)) * TILE;
      const spreadDir = this.rand() < 0.7 ? pushDir : -pushDir;
      const up = (BLOOD.upSpeedMinTiles + this.rand() * (BLOOD.upSpeedMaxTiles - BLOOD.upSpeedMinTiles)) * TILE;
      this.blood.push({
        x, y,
        prevX: x, prevY: y,
        vx: spreadDir * spd * (0.4 + this.rand() * 0.8),
        vy: -up,
        size,
        life: BLOOD.lifetime,
        maxLife: BLOOD.lifetime,
        landed: false,
      });
    }
    if (this.blood.length > BLOOD.maxParticles) {
      this.blood.splice(0, this.blood.length - BLOOD.maxParticles);
    }
  }

  /** Apply damage to a living player/dummy character, spraying blood from the hit point. */
  damagePlayer(target: PlayerState, amount: number, hitX?: number, hitY?: number, pushDir?: 1 | -1) {
    if (!target.alive || amount <= 0 || target.kind === 'npc') return;
    target.hp = Math.max(0, target.hp - amount);
    const bx = hitX ?? target.x + target.w / 2;
    const by = hitY ?? target.y - target.h / 2;
    this.spawnBlood(bx, by, pushDir ?? target.facing);
    if (target.hp <= 0) {
      this.knockOffRope(target);
      target.alive = false;
      target.stunT = 0;
      this.emitSound('enemyDie');
    } else {
      this.emitSound('damage');
    }
  }

  update(dt: number) {
    this.stunReleases.clear();
    this.impactDebug.beginStep(this.pressed.has('KeyV'));
    if (this.pressed.has('KeyH')) {
      this.heldItemToolEnabled = !this.heldItemToolEnabled;
      console.log(`[Held item tool] ${this.heldItemToolEnabled ? 'ON' : 'OFF'}`);
      const held = this.players[0].held;
      if (this.heldItemToolEnabled && held) this.logHeldItemToolValue(this.players[0], held);
    }
    if (this.pressed.has('KeyT')) {
      this.debugFlightTraceEnabled = !this.debugFlightTraceEnabled;
      this.debugFlightTracePaths.length = 0;
      this.activeDebugFlightTraces.clear();
    }
    if (this.pressed.has('KeyG')) this.debugGridEnabled = !this.debugGridEnabled;
    this.explosionEffects.step(this.level);
    if (this.itemDebris.pieces.length) {
      this.itemDebris.step(piece => this.stepProjectile(piece, CONFIG.itemDebris.motion, dt));
    }
    // Snapshot render-interpolation positions before this physics step.
    // Count the impact step itself as the first protected frame.
    for (const actor of [...this.players, ...this.enemies]) {
      actor.prevX = actor.x;
      actor.prevY = actor.y;
      if (actor.impactInvincibilityFrames > 0) actor.impactInvincibilityFrames--;
    }
    for (const prop of this.props) {
      if (prop.crateHp === 0) prop.alive = false;
      prop.prevX = prop.x;
      prop.prevY = prop.y;
    }
    for (const item of this.shop.allStockItems()) {
      item.prevX = item.x;
      item.prevY = item.y;
    }
    for (const b of this.blood) { b.prevX = b.x; b.prevY = b.y; }
    this.prevCamX = this.camX;
    this.prevCamY = this.camY;
    const players = [...this.players].sort(byId);
    this.extendRopes();
    for (const p of players) {
      const wasOnGround = p.onGround;
      const wasAlive = p.alive;
      this.stepPlayer(p, dt);
      if (p.ledgeFall && (p.onGround || p.hanging || p.onRope != null || p.vy < 0)) p.ledgeFall = false;
      // Track descent separately from HP; check fall damage when a non-controlled player lands.
      if (!wasOnGround && p.onGround && wasAlive && p.alive && !p.hanging && p.onRope == null && !this.isHeld(p)) {
        this.applyFallDamage(p, p.fallDistance + Math.max(0, p.y - p.prevY));
      }
      if (p.onGround || p.hanging || p.crawlOff || p.onRope != null || p.vy < 0 || this.isHeld(p)) p.fallDistance = 0;
      else p.fallDistance += Math.max(0, p.y - p.prevY);
    }
    for (const body of this.ledgeDroppedPlayers) {
      if (this.isHeld(body)) continue;
      // First movement uses the full release speed. No held input or extra drag.
      if (body.alive && body.stunT === 0) this.stepBody(body, dt, { applyFriction: false });
      else this.stepIncapacitatedBody(body, dt);
      if (body.onGround) body.ledgeFall = false;
      body.fallDistance = body.onGround ? 0 : Math.max(0, body.y - body.prevY);
    }
    this.ledgeDroppedPlayers.clear();
    for (const e of [...this.enemies].sort(byId)) this.stepEnemy(e, dt);
    // Sweep against both sets of resolved positions. Apply the impulse after
    // enemy movement so it gets the same first movement frame as a player.
    if (this.ropeProjectiles.length) this.stepRopeProjectiles(dt);
    // Sample every target after its movement, including props with IDs after
    // the bomb. An impulse first moves its target on the next fixed step.
    const expired: PropState[] = [];
    for (const prop of [...this.props].sort(byId)) this.stepProp(prop, dt, expired);
    for (const item of this.shop.allStockItems()) {
      if (!item.alive || this.isHeld(item) || this.stunReleases.has(item)) continue;
      if (this.justReleasedPutdowns.delete(item)) continue;
      this.stepProjectile(item, projectileProfile(item), dt, this.thrownEntities.get(item));
    }
    this.worldContacts.resolve(velocityPx(1), (a, b, ab, ba) => {
      // Reciprocal hits exchange credit from the same pre-contact snapshot.
      const ownerA = a.item.ownerId, ownerB = b.item.ownerId;
      const guardA = this.throwerGuard(a.item), guardB = this.throwerGuard(b.item);
      if (ab) this.pushFromItem(b.item, a.item, a.vx, ownerA, guardA);
      if (ba) this.pushFromItem(a.item, b.item, b.vx, ownerB, guardB);
      this.respondToHit(a.item);
      this.respondToHit(b.item);
    });
    for (const bomb of expired) this.detonateBomb(bomb);
    this.stepCrateSpawnsAndPickups(dt, players);
    this.stepShotgun(dt, players);
    for (const p of players) this.checkWhipHits(p);
    this.resolveBodyHits();
    this.resolveCavemanContact(players);
    for (const p of players) this.carryUpdate(p, dt);
    // Bodies expire at rest. Use the same rule for loose items by design.
    // A planted bomb keeps its independent damageSourceId.
    for (const entity of [...this.players, ...this.enemies, ...this.props]) {
      if (!atRest(entity) || this.isHeld(entity)) continue;
      if ('hp' in entity) entity.blastMotion = undefined;
      if (entity.ownerId != null) this.assignOwner(entity, null, 'rest');
    }
    this.stepBlood(dt);
    this.updateShopPresence(dt);
    this.updateCamera(dt);
    this.stepShake();
    this.sampleDebugFlightTraces();
    this.pressed.clear();
    for (const input of this.controls.values()) input.pressed.clear();
  }

  // --- level ---

  private buildLevel(): Level {
    const w = CONFIG.levelTilesX;
    const h = CONFIG.levelTilesY;
    const solid = new Uint8Array(w * h);
    const set = (tx: number, ty: number) => { solid[tx + ty * w] = 1; };
    for (let x = 0; x < w; x++) {
      set(x, 0); // ceiling
      for (let y = GROUND; y < h; y++) set(x, y); // 2-row ground fill
    }
    for (let y = 0; y < h; y++) {
      set(0, y); // left wall
      set(w - 1, y); // right wall
    }
    // Staircase to the platform: 8 steps, 2 tiles wide, heights 1-8.
    for (let i = 0; i < 8; i++) {
      const height = i + 1;
      const x0 = 10 + 2 * i;
      for (let x = x0; x <= x0 + 1; x++) {
        for (let y = GROUND - height; y < GROUND; y++) set(x, y);
      }
    }
    // Platform: top surface 8 tiles above the floor (row 24 top = y 24T).
    for (let x = 26; x <= 52; x++) set(x, 24);
    // Under-platform block (2 tiles high).
    for (let x = 42; x <= 45; x++) {
      set(x, 30); set(x, 31);
    }
    return { w, h, solid, material: new Array<TerrainMaterial>(solid.length).fill('brown') };
  }

  private solidAt(tx: number, ty: number): boolean {
    if (tx < 0 || ty < 0 || tx >= this.level.w || ty >= this.level.h) return true;
    return this.level.solid[tx + ty * this.level.w] === 1;
  }

  // --- player ---

  private startWhip(p: PlayerState) {
    if (p.held || (p.crouching && p.onGround)) return;
    // One tick past the duration: the press frame itself shows no whip
    // (whipFrame 0); the 19 table frames appear on the next 19 updates.
    p.whipT = whipDuration(p) + FIXED_DT;
    p.whipCd = WHIP.cooldown;
    p.whipHits.clear();
    this.emitSound('whip');
  }

  private tickWhip(p: PlayerState, dt: number) {
    if (p.whipT > 0) {
      const prev = p.whipT;
      p.whipT = Math.max(0, p.whipT - dt);
      if (p.whipT > 0 && p.whipT < 1e-9) p.whipT = 0;
      const dur = whipDuration(p);
      // Strike sound is scheduled once when the swing reaches the forward
      // phase, hit or miss, after a tiny delay.
      if (dur - prev < WHIP.backDuration && dur - p.whipT >= WHIP.backDuration) {
        p.whipStrikeT = WHIP.strikeSoundDelay;
      }
      if (p.onRope != null && p.whipT < 1e-9) p.whipT = 0;
    } else if (p.whipCd > 0) {
      p.whipCd = Math.max(0, p.whipCd - dt);
    }
    if (p.whipStrikeT > 0) {
      p.whipStrikeT = Math.max(0, p.whipStrikeT - dt);
      if (p.whipStrikeT === 0) this.emitSound('whipHit');
    }
  }

  private useRope(p: PlayerState) {
    if (p.ropeCount <= 0) return;
    const center = p.x + p.w / 2;
    const hangingDown = p.hanging && this.inputFor(p.id).keys.has('KeyS');
    if (hangingDown || (p.crouching && p.onGround)) {
      const col = Math.floor(center / TILE) + (hangingDown ? 0 : p.facing);
      const row = Math.floor((p.y - p.h / 2) / TILE);
      if (this.solidAt(col, row)) return;
      this.anchorRope(this.nextId++, col, row);
      p.ropeCount--;
      this.emitSound('ropeThrow');
      return;
    }
    p.ropeCount--;
    this.emitSound('ropeThrow');
    const w = ROPE.shotWidth * TILE, h = ROPE.shotHeight * TILE;
    const x = center - w / 2;
    const y = p.y - ROPE.centerAboveFeet * TILE + h / 2;
    this.ropeProjectiles.push({
      id: this.nextId++, kind: 'rope', ownerId: p.id, facing: p.facing,
      x, y, prevX: x, prevY: y, vx: 0, vy: -velocityPx(ROPE.launchUp),
      w, h, onGround: false, ageFrames: 0,
    });
  }

  private anchorRope(id: number, col: number, row: number): boolean {
    if (this.solidAt(col, row)) return false;
    const top = row * TILE;
    this.ropes.push({
      id, x: (col + 0.5) * TILE, top, bottom: top + SEGMENT,
      segments: 1, ageFrames: 0, complete: ROPE.maxSegments <= 1 || this.solidAt(col, row + 1),
    });
    return true;
  }

  private extendRopes() {
    for (const rope of this.ropes) {
      if (rope.complete) continue;
      const elapsed = ++rope.ageFrames - ROPE.firstSegmentDelay;
      if (elapsed < 0 || elapsed % ROPE.segmentInterval !== 0) continue;
      const col = Math.floor(rope.x / TILE);
      if (!this.solidAt(col, Math.floor(rope.bottom / TILE))) {
        rope.segments++;
        rope.bottom = rope.top + rope.segments * SEGMENT;
      }
      rope.complete = rope.segments >= ROPE.maxSegments || this.solidAt(col, Math.floor(rope.bottom / TILE));
    }
  }

  private stepRopeProjectiles(dt: number) {
    const targets = [...this.players, ...this.enemies,
      ...this.props.filter(o => itemProfile(o.kind).world.response === 'container' && o.alive)].sort(byId);
    let active = 0;
    for (const shot of this.ropeProjectiles) {
      const launch = shot.ageFrames++ === 0;
      shot.prevY = shot.y;
      if (!launch) {
        shot.vy = Math.min(0, shot.vy + GRAVITY_PX * dt);
        shot.y += shot.vy * dt;
      }
      this.collideY(shot);
      const box = { x: shot.x, y: shot.y - shot.h, w: shot.w, h: shot.h };
      for (const target of targets) {
        if (target.id === shot.ownerId || target.kind === 'npc' || this.isHeld(target) || this.stunReleases.has(target)) continue;
        // The release has no previous path. Subsequent sweeps stop at the ceiling.
        const contact = launch ? overlaps(box, { x: target.x, y: target.y - target.h, w: target.w, h: target.h })
          : crossesDuringStep(shot, target);
        let contacts = this.impactContacts.get(shot);
        if (!contact) {
          contacts?.delete(target.id);
          continue;
        }
        if (contacts?.has(target.id)) continue;
        if (!contacts) {
          contacts = new Set();
          this.impactContacts.set(shot, contacts);
        }
        contacts.add(target.id);
        if ('hp' in target) this.applyProjectileImpact(target, shot, box, shot.vx, ROPE.impact, false);
        else this.respondToHit(target);
      }
      if (shot.vy < 0) {
        this.ropeProjectiles[active++] = shot;
      } else {
        // World tile centers are half-integers. Never round the flying X coordinate.
        if (this.anchorRope(shot.id, Math.floor((shot.x + shot.w / 2) / TILE),
          Math.floor((shot.y - shot.h / 2) / TILE))) {
          this.emitSound('ropeAttach');
        }
      }
    }
    this.ropeProjectiles.length = active;
  }

  private knockOffRope(p: PlayerState) {
    if (p.onRope == null) return;
    p.onRope = null;
    p.whipT = 0;
    p.whipStrikeT = 0;
  }

  private grabRope(p: PlayerState) {
    const cx = p.x + p.w / 2;
    const cy = p.y - ROPE.centerAboveFeet * TILE;
    let best: RopeState | undefined;
    let closest = ROPE.grabRangeTiles * TILE;
    for (const rope of this.ropes) {
      const topReach = rope.top + SEGMENT / 2 - ROPE.topGrabAboveCenterTiles * TILE;
      if (cy < topReach || p.y >= ropeReleaseY(p, rope.bottom)) continue;
      const distance = Math.abs(rope.x - cx);
      if (distance > closest || (distance === closest && best && rope.id > best.id)) continue;
      const feet = Math.max(p.y, highestRopeGrip(rope));
      if (this.rectHitsSolid({ x: rope.x - p.w / 2, y: feet - STAND_H, w: p.w, h: STAND_H })) continue;
      best = rope;
      closest = distance;
    }
    if (!best) return;
    p.crawlOff = null;
    p.onRope = best.id;
    this.emitSound('ropeGrab');
    p.x = p.prevX = best.x - p.w / 2;
    // The catch window extends above the highest supported climbing pose.
    p.y = p.prevY = Math.max(p.y, highestRopeGrip(best));
    p.h = STAND_H;
    p.vx = p.vy = p.fallDistance = p.flingT = p.animT = 0;
    p.jumping = p.hanging = p.crouching = p.onGround = p.lookUp = false;
    p.walkOff = false;
    p.airFrames = 0;
    p.jumpBufferFrames = 0;
    p.ropeJumping = false;
    p.lookUpT = 0;
    if (p.id === this.players[0].id) this.lookDir = this.lookT = 0;
  }

  private connectedRopeChain(seed: RopeState): { top: number; bottom: number; ropes: RopeState[] } {
    const eps = 1e-4;
    const sameCol = this.ropes.filter(r => Math.abs(r.x - seed.x) <= eps);
    let top = seed.top;
    let bottom = seed.bottom;
    const inChain = new Set<RopeState>([seed]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const r of sameCol) {
        if (inChain.has(r)) continue;
        if (r.top <= bottom + eps && r.bottom >= top - eps) {
          inChain.add(r);
          top = Math.min(top, r.top);
          bottom = Math.max(bottom, r.bottom);
          grew = true;
        }
      }
    }
    return { top, bottom, ropes: [...inChain] };
  }

  private climb(p: PlayerState, rope: RopeState, dt: number) {
    const { keys, pressed } = this.inputFor(p.id);
    const turn = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
    if (turn && p.whipT <= 0) p.facing = turn < 0 ? -1 : 1;
    if (p.whipT <= 0 && pressed.has('KeyJ')) {
      if (this.isHeldShotgun(p.held)) {
        // Shotgun never throws on J; cooldown presses stay on the rope.
      } else if (p.held) this.throwHeld(p);
      else if (p.whipCd <= 0) this.startWhip(p);
    }
    if (p.whipT <= 0 && pressed.has('KeyK')) this.throwNewBomb(p, 'throw');
    if (p.whipT <= 0 && pressed.has('KeyL')) this.useRope(p);
    p.vx = 0;
    const dir = Number(keys.has('KeyS')) - Number(keys.has('KeyW'));
    if (!dir || p.whipT > 0) {
      p.vy = 0;
      if (!overlapsRope(p, rope)) {
        p.onRope = this.connectedRopeChain(rope).ropes.find(r => overlapsRope(p, r))?.id ?? null;
      }
      return;
    }
    const chain = this.connectedRopeChain(rope);
    if (dir < 0) {
      p.vy = -velocityPx(ROPE.climbUpSpeed);
    } else {
      const speed = dir * p.vy > 0 ? Math.abs(p.vy) + velocityPx(ROPE.climbAcceleration)
        : velocityPx(ROPE.climbStart);
      p.vy = dir * Math.min(velocityPx(ROPE.climbMax), speed);
    }
    // Clamp to the combined connected chain so overlapping/touching ropes climb continuously.
    const remaining = dir < 0 ? p.y - (chain.top + SEGMENT) : ropeReleaseY(p, chain.bottom) - p.y;
    const distance = Math.max(0, Math.min(remaining, Math.abs(p.vy * dt)));
    p.onGround = false;
    p.y += dir * distance;
    this.collideY(p);
    // Keep onRope pointing at the segment the player is currently on.
    const eps = 1e-4;
    if (!(p.y >= rope.top + SEGMENT - eps && p.y <= rope.bottom + eps)) {
      const target =
        chain.ropes.find(r => p.y >= r.top + SEGMENT - eps && p.y <= r.bottom + eps) ??
        chain.ropes.find(r => p.y >= r.top - eps && p.y <= r.bottom + eps);
      if (target) p.onRope = target.id;
    }
    if (distance >= remaining) p.vy = 0;
    // Test the resolved position: a floor can stop descent before separation.
    if (!chain.ropes.some(r => overlapsRope(p, r))) p.onRope = null;
    if (distance > 0) p.animT += dt;
  }

  private stepPlayer(p: PlayerState, dt: number) {
    if (this.stunReleases.has(p) || this.ledgeDroppedPlayers.has(p)) return;
    // Also enforce the invariant for restored or externally supplied states.
    if (p.stunT > 0 && p.held) this.forceRelease(p, 'STUN_DROP');
    if (p.crawlOff && (!p.alive || p.stunT > 0 || p.flingT > 0 || this.isHeld(p) ||
        p.blastMotion || this.thrownEntities.has(p))) {
      p.crawlOff = null;
    }
    if (!p.alive || p.stunT > 0 || this.isHeld(p) || p.blastMotion || p.hanging || p.onRope != null) {
      this.itemActions.delete(p);
    }
    p.movingAgainstWall = false;
    if (p.onRope != null && (!p.alive || p.stunT > 0 || this.isHeld(p))) this.knockOffRope(p);
    if (this.isHeld(p)) return;
    if (p.ledgeFall && (!p.alive || p.blastMotion || p.flingT > 0 || this.thrownEntities.has(p))) {
      p.ledgeFall = false;
    }
    if (p.ledgeFall && p.stunT === 0 && !p.human) {
      // No input for a conscious dummy. Block against terrain without body rebounds.
      p.vx = approachZero(p.vx, velocityPx(CARRY.consciousDropDeceleration));
      this.stepBody(p, dt, { applyFriction: false });
      return;
    }
    if (!p.alive) {
      // Death disables controls. Body motion still uses the actor's profile.
      this.stepIncapacitatedBody(p, dt);
      return;
    }
    if (!p.human || this.thrownEntities.has(p) || p.blastMotion) {
      // A surviving actor must not overwrite the blast impulse with locomotion.
      this.stepIncapacitatedBody(p, dt);
      return;
    }
    if (p.noGrabT > 0) p.noGrabT -= dt;
    this.tickStun(p, dt);
    const canControl = p.stunT === 0;

    if (!canControl) {
      p.hanging = false;
      p.jumping = false;
      p.walkOff = false;
      p.airFrames = 0;
      p.jumpBufferFrames = 0;
      this.tickWhip(p, dt);
      this.tickShotgunCd(p);
      p.animT += dt;
      this.stepBody(p, dt);
      return;
    }

    this.tickWhip(p, dt);
    this.tickShotgunCd(p);

    const { keys, pressed } = this.inputFor(p.id);
    if (p.hanging) {
      this.stepHanging(p, dt, canControl);
      return;
    }
    // Grab checks sample the previous resolved step. Positive engine Y means
    // falling, so the apex itself is still blocked, even after releasing Space.
    if ((!p.jumping && !p.recoilActive) || p.vy > 0 || p.onGround) p.ropeJumping = false;
    if (!p.jumping) p.floorJumpFrames = 0;
    else if (p.floorJumpFrames > 0) p.floorJumpFrames--;
    const floorJump = p.onGround && pressed.has('Space');
    if (p.onRope == null && !this.itemActions.has(p) && !floorJump && !p.ropeJumping && !p.floorJumpFrames &&
        p.flingT <= 0 && p.whipT <= 0 && keys.has('KeyW')) {
      this.grabRope(p);
      // Climb acceleration starts on the next tick.
      if (p.onRope != null && !pressed.has('Space') && !pressed.has('KeyJ') &&
          !pressed.has('KeyK') && !pressed.has('KeyL')) return;
    }
    // An explicit rope catch above can interrupt lowering. Releasing movement
    // alone lets the committed transition finish (provisional input rule).
    if (p.crawlOff && this.stepCrawlOff(p, p.crawlOff)) return;
    let jumpPressed = pressed.has('Space');
    let ropeJump = false;
    if (p.onRope != null) {
      const rope = this.ropes.find(r => r.id === p.onRope);
      if (p.human && canControl && pressed.has(CONFIG.shop.buyKeyCode)) {
        this.tryBuyInShop(p);
      }
      if (rope && this.isHeldShotgun(p.held) && p.whipT <= 0 && pressed.has('KeyJ') && (p.shotgunCd ?? 0) <= 0) {
        // Shotgun recoil knocks the player off the rope while keeping the shotgun held.
        // Reuse the existing ropeJumping dismount lock and normal shotgun recoil values.
        p.onRope = null;
        p.ropeJumping = true;
        p.onGround = false;
        p.vx = 0;
        p.vy = 0;
        jumpPressed = false;
        this.fireShotgun(p);
      } else if (rope && (!jumpPressed || p.whipT > 0)) {
        this.climb(p, rope, dt);
        return;
      } else {
        p.onRope = null;
        if (rope && keys.has('KeyS')) {
          // Consume Space for both jump checks, including a same-frame landing.
          jumpPressed = false;
          p.vy = 0;
          p.noGrabT = NO_GRAB_T;
          p.walkOff = false;
          p.airFrames = 0;
          p.jumpBufferFrames = 0;
        } else {
          ropeJump = true;
          p.ropeJumping = true;
        }
      }
    }
    const wasOnGround = p.onGround;
    if (!keys.has('Space')) {
      p.jumpBufferFrames = 0;
    } else if (p.jumpBufferFrames > 0) {
      p.jumpBufferFrames--;
    }
    if (jumpPressed && keys.has('Space')) {
      p.jumpBufferFrames = JUMP_BUFFER_FRAMES + 1;
    }
    const wasCrouching = p.onGround && p.crouching;
    let pickupStride = false;
    const bombPressed = p.human && canControl && p.whipT <= 0 && pressed.has('KeyK');
    let dir = 0;
    if (p.human && canControl) {
      dir = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);

      // Crouch: S on ground crouches immediately; releasing S stands if room.
      const action = this.itemActions.get(p);
      if (p.onGround && (keys.has('KeyS') || action?.kind === 'putDown')) {
        p.crouching = true;
        p.h = CROUCH_H;
      } else if (p.crouching && this.canStand(p)) {
        p.crouching = false;
        p.h = STAND_H;
      }

      if (p.onGround && keys.has('KeyS') && dir !== 0 && !action && !jumpPressed &&
          p.flingT <= 0 && p.whipT <= 0 && this.tryCrawlOff(p, dir > 0 ? 1 : -1, dt)) return;

      if (p.id === this.players[0].id) {
        if (this.heldItemToolEnabled) {
          this.updateHeldItemTool(p);
        }
      }
      // Resolve the held pose before release input. Throws and put-downs begin
      // at the same position that was shown in the player's hands this frame.
      if (p.held) this.positionHeld(p, p.held);

      if (p.human && canControl && pressed.has(CONFIG.shop.buyKeyCode)) {
        this.tryBuyInShop(p);
      }

      // S + J on ground carries or puts down (including while running); W + J opens a held crate; J alone throws.
      if (action) {
        if (--action.remaining <= 0) {
          this.itemActions.delete(p);
          if (action.kind === 'pickup') {
            if (!p.held && p.onGround) this.pickUp(p, action.item, action.reach);
          } else if (p.held === action.item && action.item.alive) {
            if (action.kind === 'throw') this.throwHeld(p, false, true);
            else this.putDown(p);
          }
        }
      } else if (p.whipT <= 0 && pressed.has('KeyJ')) {
        const heldCrate = p.held && 'kind' in p.held && p.held.kind === 'crate' ? p.held : null;
        if (this.isHeldShotgun(p.held)) {
          if (p.crouching && p.onGround && keys.has('KeyS')) {
            this.putDown(p);
          } else if ((p.shotgunCd ?? 0) <= 0) {
            this.fireShotgun(p);
          }
        } else if (heldCrate && keys.has('KeyW')) {
          this.openHeldCrate(p, heldCrate);
        } else if (!wasCrouching && p.onGround && keys.has('KeyS') && p.held?.kind === 'rock') {
          // Simultaneous down + throw is forward. Already crouched still puts down.
          this.throwHeld(p);
        } else if (p.crouching && p.onGround) {
          if (keys.has('KeyS')) this.tryCarry(p);
          else if (p.held) this.throwHeld(p);
          else this.tryCarry(p);
        } else if (heldCrate && p.onGround) {
          this.itemActions.set(p, { kind: 'throw', item: heldCrate, remaining: CARRY.crateThrowFrame - 1 });
        } else if (p.held) {
          this.throwHeld(p);
        } else if (!p.crouching && p.whipCd <= 0) {
          this.startWhip(p);
        }
      }

      // Use the same horizontal movement path as a body pickup. A running
      // S+J tap selects the item without interrupting the current stride.
      if ((action ?? this.itemActions.get(p))?.kind === 'pickup') {
        pickupStride = !action && !wasCrouching && dir * p.vx > 0;
        jumpPressed = false;
        p.jumpBufferFrames = 0;
      }
      this.updateLook(p, dt);
    } else {
      p.lookUp = false;
      p.lookUpT = 0;
    }

    // Jump: edge-triggered on ground, rope, or within coyote frames after walk-off.
    // Press frame sets vy = 0.1803 tiles/frame but does not move vertically.
    const canCoyote = p.walkOff && p.airFrames > 0 && p.airFrames <= COYOTE_FRAMES;
    let jumped = false;
    if (p.human && canControl && jumpPressed && (p.onGround || ropeJump || canCoyote)) {
      p.vy = ropeJump ? -ROPE_JUMP_V : -JUMP_V;
      p.jumping = true;
      p.walkOff = false;
      p.airFrames = 0;
      p.jumpBufferFrames = 0;
      p.floorJumpFrames = ropeJump ? 0 : ROPE.floorJumpBlockedFrames;
      jumped = true;
      this.emitSound('jump');
      if (p.crouching && this.canStand(p)) {
        p.crouching = false;
        p.h = STAND_H;
      }
    } else if (p.walkOff && p.airFrames < WALK_OFF_HOLD_FRAMES) {
      // Walk-off hold: vy stays -0.01 tiles/frame (+y up) for the first 4 airborne frames.
      p.vy = WALK_OFF_VY_PX;
    } else {
      p.vy = Math.min(p.vy + GRAVITY_PX * dt, PLAYER_MAX_FALL_PX);
    }

    let skipRecoilMove = false;
    if (p.human) {
      if (p.flingT > 0) {
        p.flingT = Math.max(0, p.flingT - dt);
        p.vx = p.flingVx;
      } else if (p.recoilActive) {
        if (p.recoilSkipMove) {
          p.recoilSkipMove = false;
          skipRecoilMove = p.onGround;
        } else {
          if (p.recoilLockFrames && p.recoilLockFrames > 0) p.recoilLockFrames--;
          if (p.onGround) {
            p.vx = approachZero(p.vx, velocityPx(CONFIG.shotgun.recoilFriction));
          }
          if ((!p.recoilLockFrames || p.recoilLockFrames <= 0) && (!p.onGround || p.vx === 0)) {
            p.recoilActive = false;
            if (p.onGround && dir !== 0) {
              const walking = keys.has('ShiftLeft') || keys.has('ShiftRight');
              const speed = p.crouching ? CRAWL_PX : walking ? WALK_PX : RUN_PX;
              p.vx = dir * speed;
            }
          }
        }
      } else if (ropeJump) {
        p.vx = 0;
      } else {
        const walking = keys.has('ShiftLeft') || keys.has('ShiftRight');
        const speed = p.crouching && !pickupStride ? CRAWL_PX : walking ? WALK_PX : RUN_PX;
        if (!p.onGround && dir !== 0) {
          p.ledgeFall = false; // Steering takes over from passive release drift.
          const target = dir * speed;
          const delta = target - p.vx;
          p.vx = Math.abs(delta) <= AIR_ACCEL_PX ? target : p.vx + Math.sign(delta) * AIR_ACCEL_PX;
        } else if (p.ledgeFall && !p.onGround) {
          p.vx = approachZero(p.vx, velocityPx(CARRY.consciousDropDeceleration));
        } else {
          p.vx = dir * speed;
        }
      }
      // No turning around while whipping or locked in shotgun recoil.
      if (dir !== 0 && p.whipT <= 0 && !(p.recoilLockFrames && p.recoilLockFrames > 0)) p.facing = dir as 1 | -1;
    }

    p.animT = !p.onGround || dir !== 0 || p.lookUp ? p.animT + dt : 0;

    // A rope jump releases at the rope center. Both axes move from the next tick.
    if (!ropeJump && !skipRecoilMove) p.x += p.vx * dt;
    const hitWall = this.collideX(p);
    if (hitWall) {
      // The next held throw samples this resolved velocity before processing input.
      p.vx = 0;
      p.movingAgainstWall = dir !== 0;
    }

    // Y axis — skipped on the jump-press frame (vy is set but no move yet).
    p.onGround = false;
    if (!jumped) {
      p.y += p.vy * dt;
      this.collideY(p);
    }

    // Variable jump: each airborne frame spent rising without Space held damps the
    // stored vy by jumpCutPerFrame, applied after this frame's move.
    if (!jumped && p.jumping && p.vy < 0 && !keys.has('Space')) p.vy *= JUMP_CUT;
    if (!wasOnGround && p.onGround && !jumped && p.alive) {
      // Check fall damage before the jump buffer so a damaging fall always bounces & stuns.
      this.applyFallDamage(p, p.fallDistance + Math.max(0, p.y - p.prevY));
    }
    if (p.onGround) {
      p.jumping = false;
      p.walkOff = false;
      p.airFrames = 0;
    } else if (!jumped) {
      if (wasOnGround) {
        p.walkOff = true;
        p.airFrames = 1;
      } else {
        p.airFrames++;
      }
    }

    // Zero landing delay & jump buffer: a press still held from the landing
    // frame or up to 2 frames before it jumps immediately on landing.
    if (!jumped && p.human && canControl && p.onGround && p.jumpBufferFrames > 0 && keys.has('Space')) {
      p.vy = -JUMP_V;
      p.jumping = true;
      p.floorJumpFrames = ROPE.floorJumpBlockedFrames;
      p.onGround = false;
      p.walkOff = false;
      p.airFrames = 0;
      p.jumpBufferFrames = 0;
      this.emitSound('jump');
      if (p.crouching && this.canStand(p)) {
        p.crouching = false;
        p.h = STAND_H;
      }
    }

    if (!p.human) {
      const decel = p.onGround ? GROUND_FRICTION_PX : AIR_DRAG_PX;
      p.vx = approachZero(p.vx, decel * dt);
    }

    // Ledge grab: at apex or falling, facing a ledge, not whipping, re-grab allowed.
    if (p.human && !p.onGround && p.vy >= 0 && p.whipT <= 0 && p.noGrabT <= 0) {
      this.tryLedgeGrab(p, p.facing);
    }

    // K samples the resolved player position. J above samples pre-movement momentum.
    if (pressed.has('KeyL') && p.whipT <= 0) this.useRope(p);
    if (bombPressed) this.throwNewBomb(p, wasCrouching && keys.has('KeyS') ? 'place' : 'throw');
  }

  private applyFallDamage(p: PlayerState, fallPx: number): boolean {
    const fallTiles = fallPx / TILE;
    const tier = CONFIG.player.fallDamage.find((t) => fallTiles + 1e-6 >= t.minTiles);
    if (!tier) return false;
    p.fallDistance = 0;
    p.jumping = false;
    p.walkOff = false;
    p.airFrames = 0;
    p.jumpBufferFrames = 0;
    this.damagePlayer(p, tier.damage, p.x + p.w / 2, p.y, p.facing);
    // Landing resolves before carryUpdate. Preserve lethal fall releases too.
    if (p.held) this.positionHeld(p, p.held);
    if (!p.alive) this.forceRelease(p, 'STUN_DROP');
    if (tier.bounceVy > 0) {
      // Bounce applies even on a lethal 24..31 tile fall; 32+ kills with no bounce.
      p.vy = -velocityPx(tier.bounceVy);
      p.onGround = false;
      if (p.alive && tier.stunFrames > 0) {
        this.applyStun(p, tier.stunFrames * FIXED_DT);
      }
    }
    return true;
  }

  private stepHanging(p: PlayerState, dt: number, allowControls = true) {
    const { keys, pressed } = this.inputFor(p.id);
    this.updateLook(p, dt);
    if (allowControls && p.human && pressed.has('KeyL')) this.useRope(p);
    p.vx = 0;
    p.vy = 0;
    p.jumping = false; // ledge hangs and whip-flings are not jumps
    p.walkOff = false;
    p.airFrames = 0;
    p.jumpBufferFrames = 0;
    if (allowControls && p.human && pressed.has('KeyK')) {
      this.throwNewBomb(p, 'hang');
      return;
    }
    if (allowControls && p.human && pressed.has('KeyJ') && p.held) {
      this.throwHeld(p, true);
      return;
    }
    if (allowControls && p.human && pressed.has('KeyJ') && p.whipCd <= 0 && p.whipT <= 0) {
      // Whipping while hanging flings the player off the ledge.
      this.startWhip(p);
      p.hanging = false;
      p.noGrabT = NO_GRAB_T;
      p.flingVx = -p.hangDir * FLING_VX;
      p.flingT = WHIP.ledgeFlingTime;
      p.vx = p.flingVx;
      p.vy = -FLING_VY;
      return;
    }
    if (allowControls && p.human && pressed.has('Space')) {
      p.hanging = false;
      if (keys.has('KeyS')) {
        // Drop without re-grabbing the same ledge.
        p.noGrabT = NO_GRAB_T;
      } else {
        // Jump up from the hang: measured launch is weaker than a ground jump.
        p.vy = -LEDGE_JUMP_V;
        p.jumping = true;
        this.emitSound('jump');
      }
    }
    p.animT += dt;
  }

  // --- enemies & props ---

  private assignOwner(entity: Projectile, id: number | null, reason: string) {
    this.inheritedGuards.delete(entity);
    if (id != null) entity.lastOwnerId = id;
    else if (entity.ownerId != null) entity.lastOwnerId = entity.ownerId;
    if (entity.ownerId === id) return;
    entity.ownerId = id;
    if (this.impactDebug.enabled) this.impactDebug.record(entity, `${reason} → owner ${id ?? 'none'}`);
  }

  private transferOwner(entity: Projectile, source: ImpactSource, reason: 'blast' | 'impact' | 'body impact',
    owner = source.ownerId) {
    const id = source.kind === 'bomb' && reason === 'blast'
      ? source.damageSourceId ?? owner : owner;
    if (id != null || CONFIG.ownership.clearOnOwnerlessLaunch) this.assignOwner(entity, id ?? null, reason);
  }

  private queueBodyHit(body: Projectile, launched = false, vx = body.vx, vy = body.vy) {
    if (!isImpactBody(body) || this.isHeld(body)) return;
    this.pendingBodyHits.set(body, { vx, vy, state: this.thrownEntities.get(body), launched });
  }

  private resolveBodyHits() {
    // Props, blasts and whips have finished. Process their launches first,
    // breaking simultaneous ties by stable entity ID. Each pair is consumed
    // until separation, so a chain cannot feed back through the same contact.
    while (this.pendingBodyHits.size) {
      const [body, hit] = [...this.pendingBodyHits].sort(([a, x], [b, y]) =>
        Number(y.launched) - Number(x.launched) || byId(a, b))[0];
      this.pendingBodyHits.delete(body);
      if (!this.isHeld(body)) this.resolveProjectileContacts(body, hit.vx, hit.vy, hit.state, hit.launched);
    }
  }

  // Provisional priority: resolve projectile and whip hits first. Recheck
  // the existing hitboxes each step, including the first unprotected step.
  private resolveCavemanContact(players: PlayerState[]) {
    const contact = CONFIG.cavemanContact;
    for (const enemy of [...this.enemies].sort(byId)) {
      if (!enemy.alive || enemy.stunT > 0 || this.isHeld(enemy)) continue;
      const box = { x: enemy.x, y: enemy.y - enemy.h, w: enemy.w, h: enemy.h };
      for (const p of players) {
        if (!p.alive || p.kind === 'npc' || this.isHeld(p) || p.impactInvincibilityFrames > 0) continue;
        const playerBox = { x: p.x, y: p.y - p.h, w: p.w, h: p.h };
        if (!overlaps(box, playerBox)) continue;
        const dx = p.x + p.w / 2 - (enemy.x + enemy.w / 2);
        const dir = dx === 0 ? enemy.facing : dx < 0 ? -1 : 1;
        const [x, y] = hitPointBetween(box, playerBox);
        this.knockOffRope(p);
        this.damagePlayer(p, contact.damage, x, y, dir);
        p.vx = dir * velocityPx(contact.knockbackXTilesPerFrame);
        p.vy = -velocityPx(contact.upTilesPerFrame);
        p.blastMotion = undefined;
        p.jumping = false;
        p.walkOff = false;
        p.onGround = false;
        p.impactInvincibilityFrames = contact.invincibilityFrames;
        if (contact.stunFrames > 0) this.applyStun(p, Math.max(p.stunT, contact.stunFrames * FIXED_DT));
        if (p.human && p.alive && p.stunT === 0) {
          p.flingVx = p.vx;
          p.flingT = contact.impulseFrames * FIXED_DT;
        }
        this.assignOwner(p, enemy.id, 'caveman contact');
        if (this.impactDebug.enabled) this.impactDebug.record(enemy, `contact → #${p.id}  damage ${contact.damage}`);
      }
    }
  }

  private stepBody(
    body: Projectile,
    dt: number,
    options?: { applyFriction?: boolean },
  ): boolean {
    if (this.justReleasedPutdowns.has(body)) {
      this.justReleasedPutdowns.delete(body);
      return false;
    }
    const thrown = this.thrownEntities.get(body);
    const spec = projectileProfile(body);
    const applyFriction = options?.applyFriction ?? true;
    if (thrown || (applyFriction && spec.weightedBounce)) {
      return this.stepProjectile(body, spec, dt, thrown);
    }
    if (this.tossedPutdowns.has(body)) {
      const hitWall = this.stepCorpsePutDown(body, dt);
      this.queueBodyHit(body);
      return hitWall;
    }
    // Active patrols and unmeasured corpses retain the old response.
    const wasOnGround = body.onGround;
    const maxFall = 'human' in body && body.alive ? PLAYER_MAX_FALL_PX : MAX_FALL_PX;
    body.vy = Math.min(body.vy + GRAVITY_PX * dt, maxFall);
    body.x += body.vx * dt;
    const hitWall = this.collideX(body);
    if (hitWall) this.markDebugFlightImpact(body, 'wall');
    if (hitWall) body.vx = 0;
    const prevVy = body.vy;
    body.onGround = false;
    body.y += body.vy * dt;
    this.collideY(body);
    if (!wasOnGround && body.onGround) {
      this.markDebugFlightImpact(body, 'floor');
      if ('hp' in body && !body.alive && prevVy > CONFIG.corpseBounceMinVy * TILE) {
        body.vy = -prevVy * CONFIG.corpseElasticity;
        body.onGround = false;
      }
    }
    if (applyFriction) {
      const decel = body.onGround ? GROUND_FRICTION_PX : AIR_DRAG_PX;
      this.queueBodyHit(body);
      if (!hitWall) body.vx = approachZero(body.vx, decel * dt);
    }
    return hitWall;
  }

  // Measured in Spelunky 2: the stun counter stays frozen while the body is
  // airborne and counts down one step per grounded physics frame after landing.
  private tickStun(body: { alive: boolean; stunT: number; onGround: boolean }, dt: number) {
    if (!body.alive || body.stunT <= 0 || !body.onGround) return;
    body.stunT = Math.max(0, body.stunT - dt);
    if (body.stunT < 1e-9) body.stunT = 0;
    if (body.stunT === 0) this.emitSound('stunWake');
  }

  private stepIncapacitatedBody(
    body: PlayerState | EnemyState,
    dt: number,
  ) {
    const inThrownFlight = this.thrownEntities.has(body);
    if (!inThrownFlight) this.tickStun(body, dt);
    this.stepBody(body, dt);
  }

  private stepEnemy(e: EnemyState, dt: number) {
    e.animT += dt;
    if (this.isHeld(e) || this.stunReleases.has(e)) return;
    if (!e.alive || e.stunT > 0 || e.blastMotion) {
      // Stunned and dead bodies use their own motion profiles.
      this.stepIncapacitatedBody(e, dt);
      return;
    }

    // Active caveman AI (only while grounded and not being knocked back).
    if (e.onGround) {
      if (!e.charging) {
        const player = this.players[0];
        if (player && player.alive) {
          const pcx = player.x + player.w / 2;
          const ecx = e.x + e.w / 2;
          const dx = pcx - ecx;
          const dy = Math.abs(player.y - e.y);
          const inFront = e.facing > 0 ? dx > 0 : dx < 0;
          if (inFront && Math.abs(dx) <= CAVEMAN_SIGHT_PX && dy < TILE) {
            e.charging = true;
          }
        }
      }
      e.vx = e.facing * (e.charging ? CAVEMAN_CHARGE_PX : CAVEMAN_WALK_PX);
      const hitWall = this.stepBody(e, dt, { applyFriction: false });
      if (hitWall) {
        if (e.charging) {
          e.charging = false; // hitting a wall calms a charging caveman
        } else {
          e.facing = -e.facing as 1 | -1; // patrolling caveman turns around at walls
        }
      }
      return;
    }

    this.stepIncapacitatedBody(e, dt);
  }

  private stepProp(prop: PropState, dt: number, expired: PropState[]) {
    if (!prop.alive || prop.crateHp === 0) return;
    if (prop.kind === 'bomb') {
      if (this.justCreatedBombs.delete(prop)) {
        this.justReleasedPutdowns.delete(prop);
        return;
      }
      if (this.stepBombFuse(prop, dt)) {
        expired.push(prop);
        return;
      }
    }
    if (this.isHeld(prop) || this.stunReleases.has(prop)) return;
    if (this.justReleasedPutdowns.has(prop)) {
      this.justReleasedPutdowns.delete(prop);
      return;
    }
    const previousX = prop.x;
    this.stepProjectile(prop, itemProfile(prop.kind), dt, this.thrownEntities.get(prop));
    if (prop.kind === 'bomb') {
      prop.rotation = (prop.rotation ?? 0) +
        (prop.x - previousX) / (CONFIG.bomb.rotationRadiusTiles * TILE);
    }
    this.updateDie(prop);
  }

  // Die (kind 'die'): tumbles while moving fast enough and settles on a
  // resolved face 1-6 once it comes to rest. Runs for thrown props too since
  // stepProp drives stepProjectile for every non-held prop each fixed step.
  private startDieRoll(prop: PropState, forcedFace?: number) {
    prop.dieRolling = true;
    prop.dieFace = forcedFace ?? 1 + Math.floor(this.dieRandom() * 6);
    prop.dieSpin = 0;
  }

  private dieIsRolling(prop: PropState): boolean {
    return !!prop.dieRolling && !atRest(prop) ||
      Math.hypot(prop.vx, prop.vy) > DIE_ROLL_MIN_SPEED;
  }

  private updateDie(prop: PropState) {
    if (prop.kind !== 'die') return;
    if (!prop.dieRolling) {
      if (Math.hypot(prop.vx, prop.vy) > DIE_ROLL_MIN_SPEED) this.startDieRoll(prop);
      return;
    }
    if (atRest(prop)) {
      prop.dieRolling = false;
      prop.dieSpin = 0;
    } else {
      prop.dieSpin = (prop.dieSpin ?? 0) + 1;
    }
  }

  private stepCorpsePutDown(body: Projectile, dt: number): boolean {
    const rock = CONFIG.putDownRock;
    const frameScale = dt / FIXED_DT;

    if (body.onGround) {
      body.vx = approachZero(
        body.vx,
        velocityPx(rock.groundFrictionTilesPerUpdate) * frameScale,
      );
      body.x += body.vx * dt;
      const hitWall = this.collideX(body);
      if (hitWall) this.markDebugFlightImpact(body, 'wall');
      if (hitWall) body.vx = 0;
      if (body.vx === 0) this.tossedPutdowns.delete(body);
      return hitWall;
    }

    // Velocities are stored in pixels/second; these increments reproduce the
    // measured per-update values at the engine's fixed 60 Hz step.
    body.vy += GRAVITY_PX * dt;
    body.x += body.vx * dt;
    const hitWall = this.collideX(body);
    if (hitWall) this.markDebugFlightImpact(body, 'wall');
    if (hitWall) body.vx = 0;

    const impactVy = body.vy;
    body.onGround = false;
    body.y += body.vy * dt;
    this.collideY(body);
    if (body.onGround && impactVy > 0) {
      this.markDebugFlightImpact(body, 'floor');
      if (impactVy > velocityPx(rock.bounceImpactTilesPerUpdate)) {
        body.vy = -impactVy * rock.bounceUpwardSpeedScale;
        body.vx *= rock.bounceHorizontalSpeedScale;
        body.onGround = false;
      }
    }
    return hitWall;
  }

  private stepProjectile(body: Projectile | ItemFragment,
    spec: ReturnType<typeof projectileProfile> | typeof CONFIG.itemDebris.motion, dt: number, state?: ThrownState) {
    const cosmetic = body.kind === 'fragment';
    const friction = velocityPx(spec.friction) * (dt / FIXED_DT);
    const wasOnGround = body.onGround;
    // The measured first player step behaves like the transition into
    // incapacitated flight: one friction step and a blocking wall response.
    const playerStart = 'human' in body && body.blastMotion === 'playerStart';
    if (playerStart) body.blastMotion = 'flight';
    const maxFall = 'human' in body && body.alive ? PLAYER_MAX_FALL_PX : MAX_FALL_PX;
    body.vy = Math.min(body.vy + GRAVITY_PX * spec.gravityScale * dt, maxFall);
    if (!cosmetic && this.impactDebug.enabled) this.impactDebug.afterGravity(body, FIXED_DT);
    if ((!cosmetic && this.bounceFriction.delete(body)) || playerStart || (wasOnGround && spec.weightedBounce)) {
      body.vx = approachZero(body.vx, friction);
    } else if (!wasOnGround && spec.airDragTilesPerSec2) {
      body.vx = approachZero(body.vx, spec.airDragTilesPerSec2 * TILE * dt);
    }
    // Actors along this step's path receive the incoming velocity. Terrain
    // clips the path, and its rebound velocity drives the next step.
    const impactVx = body.vx;
    const impactVy = body.vy;
    body.x += body.vx * dt;
    const hitWall = this.collideX(body);
    if (hitWall) {
      if (!cosmetic) {
        this.markDebugFlightImpact(body, 'wall');
        if (this.breakOnTerrain(body, impactVx, state)) return true;
        if (body.kind === 'die' && Math.abs(impactVx) > DIE_CLATTER_MIN) this.emitSound('dieCollision');
      }
      body.vx = playerStart ? 0 : -body.vx * spec.wallElasticity * spec.elasticity;
    }
    body.onGround = false;
    body.y += body.vy * dt;
    this.collideY(body);
    if (!cosmetic && !wasOnGround && body.onGround) {
      this.markDebugFlightImpact(body, 'floor');
      // A stunned passenger or natural dummy fall can rebound before the outer landing check.
      // Resolve the fall tier first, leaving projectile and blast flight alone.
      if ('human' in body && body.alive && !state && !body.blastMotion &&
          (body.ledgeFall || (!body.human && body.kind === 'dummy' && body.stunT === 0)) &&
          this.applyFallDamage(body, body.fallDistance + Math.max(0, body.y - body.prevY))) {
        return hitWall;
      }
    }
    const hitCeiling = impactVy < 0 && body.vy === 0;
    if (hitCeiling && !cosmetic) this.impactDebug.record(body, 'ceiling');
    if (hitCeiling || (body.onGround && impactVy > 0)) {
      if (!cosmetic && this.breakOnTerrain(body, impactVy, state)) return hitWall;
      if (!cosmetic && body.kind === 'die' && Math.abs(impactVy) > DIE_CLATTER_MIN) this.emitSound('dieCollision');
      if (!hitCeiling && state) state.hasLanded = true;
      const retention = (hitCeiling ? spec.ceilingElasticity : spec.floorElasticity)
        * spec.elasticity * (spec.weightedBounce ? spec.weight : 1);
      const cutoff = spec.weightedBounce ? velocityPx(CONFIG.bounceCutoff) : spec.minBounceVyTilesPerSec * TILE;
      // The high downward K trajectory rebounds on its second floor hit at exactly 0.105.
      const canBounce = spec.inclusiveFloorCutoff && !hitCeiling
        ? impactVy >= cutoff : Math.abs(impactVy) > cutoff;
      if ((hitCeiling || !wasOnGround) && canBounce && retention > 0 &&
          (hitCeiling || !state || state.bounceCount < spec.maxBounces)) {
        body.vy = -Math.sign(impactVy) * Math.min(Math.abs(impactVy) * retention, spec.maxBounceVyTilesPerSec * TILE);
        body.onGround = false;
        if (!hitCeiling) {
          if (!cosmetic && spec.weightedBounce) this.bounceFriction.add(body);
          if (state) state.bounceCount++;
        }
      }
      if (cosmetic && !hitCeiling) this.itemDebris.land(body);
    }
    if (cosmetic) return hitWall;

    // A gentle loose pot placement already slides on its first floor tick.
    // Consume friction once here, then once per grounded step above.
    if (body.onGround && (!spec.weightedBounce || (spec.breakOnImpact && !wasOnGround))) {
      body.vx = approachZero(body.vx, friction);
    }
    if ('hp' in body) this.queueBodyHit(body, false, impactVx, impactVy);
    else {
      this.resolveProjectileContacts(body, impactVx, impactVy, state);
      if (body.alive && body.kind !== 'shopItem') {
        this.worldContacts.record(body, impactVx, wasOnGround && body.onGround ? 0 : impactVy, !!state);
      }
    }
    if (atRest(body)) {
      this.thrownEntities.delete(body);
      this.tossedPutdowns.delete(body);
    }
    return hitWall;
  }

  private breakOnTerrain(body: Projectile, speed: number, state?: ThrownState) {
    if ('hp' in body || body.kind === 'shopItem' || !itemProfile(body.kind).breakOnImpact) return false;
    // Thrown fragile items break even on a soft terrain hit. Loose ones can settle.
    if (!state && Math.abs(speed) <= velocityPx(CARRY.fragileImpactSpeed)) return false;
    this.breakProjectile(body);
    return true;
  }

  private breakProjectile(body: Projectile) {
    if (!body.alive) return;
    body.alive = false;
    this.thrownEntities.delete(body);
    if (!('hp' in body) && body.kind !== 'shopItem') {
      const material = itemProfile(body.kind).world.debris;
      if (material) this.itemDebris.burst(material, body.x + body.w / 2, body.y - body.h / 2);
      // S2 has dedicated break sounds per material (ceramic/bone/eggplant).
      this.emitSound(
        material === 'eggplant' ? 'eggplantBreak' :
        material === 'bone' ? 'boneBreak' : 'potBreak');
    } else {
      this.emitSound('potBreak');
    }
  }

  // Swept box covering this tick's motion so fast thrown bodies can't tunnel.
  private sweptHitbox(body: { x: number; y: number; prevX?: number; prevY?: number; w: number; h: number }): Rect {
    const px = body.prevX ?? body.x;
    const py = body.prevY ?? body.y;
    const x0 = Math.min(px, body.x);
    const x1 = Math.max(px + body.w, body.x + body.w);
    const y0 = Math.min(py - body.h, body.y - body.h);
    const y1 = Math.max(py, body.y);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  private availableItem(item: PropState) {
    return item.alive && item.crateHp !== 0 && !this.isHeld(item) && !this.stunReleases.has(item);
  }

  private pushItem(item: PropState, vx: number, vy: number) {
    const scale = itemProfile(item.kind).world.incomingScale;
    item.vx = vx * scale;
    item.vy = vy * scale;
    item.onGround = false;
    this.bounceFriction.delete(item);
    this.tossedPutdowns.delete(item);
    this.justReleasedPutdowns.delete(item);
  }

  private throwerGuard(item: Projectile, state = this.thrownEntities.get(item)): ThrowerGuard | undefined {
    return this.inheritedGuards.get(item) ?? state;
  }

  private pushFromItem(target: PropState, source: PropState, vx: number, owner: number | null,
    guard?: ThrowerGuard) {
    const rule = itemProfile(source.kind).world;
    this.pushItem(target, vx * rule.scaleX, -velocityPx(rule.up));
    this.transferOwner(target, source, 'impact', owner);
    // Each launch must clear the thrower independently, even if the source
    // has already cleared. Attribution alone (e.g. a blast) isn't a throw.
    if (source.kind !== 'bomb' && target.kind !== 'bomb' && guard && guard.throwerId === owner) {
      this.inheritedGuards.set(target, { throwerId: owner, throwerCleared: false });
    }
    if (this.impactDebug.enabled) this.impactDebug.record(source, `→ ${target.kind}#${target.id}`);
  }

  // One response per qualifying contact, independent of the attack's hitbox.
  // Locked containers and durable/special items retain their impulse intact.
  private respondToHit(item: PropState, attacker?: PlayerState) {
    const spec = itemProfile(item.kind);
    if (spec.breakOnImpact) this.breakProjectile(item);
    else if (spec.world.response === 'container') this.damageContainer(item, attacker);
  }

  private hitContainers(source: PlayerState | EnemyState, launched: boolean, vx: number, vy: number) {
    const cfg = CONFIG.crate.bodyImpact;
    const box = { x: source.x, y: source.y - source.h, w: source.w, h: source.h };
    for (const target of [...this.props].sort(byId)) {
      if (itemProfile(target.kind).world.response !== 'container' || !this.availableItem(target)) continue;
      if (!overlaps(box, { x: target.x, y: target.y - target.h, w: target.w, h: target.h }) &&
          (launched || !crossesDuringStep(source, target))) continue;
      if ('human' in source && source.alive &&
          !qualifiesAxis(vx, target.vx, velocityPx(cfg.minX), velocityPx(cfg.minX)) &&
          !qualifiesAxis(vy, target.vy, velocityPx(cfg.minY), velocityPx(cfg.minY))) continue;
      this.pushItem(target, vx * cfg.scaleX, -velocityPx(cfg.up));
      this.transferOwner(target, source, 'body impact');
      this.respondToHit(target);
    }
  }

  private resolveProjectileContacts(
    body: Projectile,
    impactVx: number,
    impactVy: number,
    state?: ThrownState,
    launched = false,
  ) {
    const spec = projectileProfile(body);
    const impact = spec.impact;
    // Only the projectile's current velocity qualifies a hit, including after landing.
    const dangerous = Math.abs(impactVx) > velocityPx(impact.minVxTilesPerFrame) ||
      Math.abs(impactVy) > velocityPx(impact.minVyTilesPerFrame);
    let contacts = this.impactContacts.get(body);
    if (isImpactBody(body)) {
      if (dangerous || ('human' in body && body.alive)) this.hitContainers(body, launched, impactVx, impactVy);
    }
    const guard = this.throwerGuard(body, state);
    if (!dangerous && !contacts?.size && !guard) return;
    const isBody = isImpactBody(body);
    // A newly launched body has not traversed its previous path with the
    // new owner's velocity. Only process contacts at the launch position.
    const hitbox = isBody && !launched
      ? this.sweptHitbox(body)
      : { x: body.x, y: body.y - body.h, w: body.w, h: body.h };
    // A contact stays consumed through slow frames and timer expiry. Separation
    // re-arms that pair, even when the bomb still has the same fuse.
    const enter = (target: Projectile, eligible: boolean) => {
      if (target === body) return false;
      const held = this.isHeld(target) || this.stunReleases.has(target);
      const touching = !held && overlaps(hitbox, {
        x: target.x, y: target.y - target.h, w: target.w, h: target.h,
      });
      const ownerBlocked = isBody && body.ownerId === target.id;
      // A bomb can enter and exit a corner between samples. Such a contact
      // is already separated at the end of this tick, so don't latch it.
      const crossed = !touching && !held && eligible && body.kind === 'bomb' &&
        !contacts?.has(target.id) && crossesDuringStep(body, target);
      this.impactDebug.contact(body, target, touching || crossed, eligible, ownerBlocked && eligible);
      if (!touching) {
        if (target.kind !== 'bomb') contacts?.delete(target.id);
        return crossed;
      }
      if (ownerBlocked || !eligible || contacts?.has(target.id)) return false;
      if (!contacts) {
        contacts = new Set();
        this.impactContacts.set(body, contacts);
      }
      contacts.add(target.id);
      return true;
    };
    const thrower = !isBody && guard ? this.players.find(player => player.id === guard.throwerId) : undefined;
    // Do not sweep the initial overlap back into a hit on the separation tick.
    const clearedBeforeStep = guard?.throwerCleared;
    let throwerApproached = false;
    if (thrower && guard) {
      const throwerBox = { x: thrower.x, y: thrower.y - thrower.h, w: thrower.w, h: thrower.h };
      const dx = body.x + body.w / 2 - (thrower.x + thrower.w / 2);
      const dy = body.y - body.h / 2 - (thrower.y - thrower.h / 2);
      const relativeVx = body.vx - thrower.vx;
      const relativeVy = body.vy - thrower.vy;
      const horizontalSeparated = hitbox.x >= throwerBox.x + throwerBox.w ||
        hitbox.x + hitbox.w <= throwerBox.x;
      const verticalSeparated = hitbox.y >= throwerBox.y + throwerBox.h ||
        hitbox.y + hitbox.h <= throwerBox.y;
      const movingAway = (horizontalSeparated && dx * relativeVx > 0) ||
        (verticalSeparated && dy * relativeVy > 0);
      throwerApproached = dx * relativeVx < 0 || dy * relativeVy < 0;
      if (!guard.throwerCleared && !overlaps(hitbox, throwerBox) && movingAway) {
        guard.throwerCleared = true;
      }
    }
    for (const target of [...this.players, ...this.enemies].sort(byId)) {
      if (target.kind === 'npc') continue;
      const safeRelease = target === thrower && (!clearedBeforeStep || !throwerApproached);
      if (!enter(target, dangerous && !safeRelease)) continue;
      const before = target.hp;
      const blocked = target.alive && target.impactInvincibilityFrames > 0;
      this.applyProjectileImpact(target, body, hitbox, impactVx, impact, target === thrower);
      if (this.impactDebug.enabled) {
        this.impactDebug.record(body, `→ ${target.kind}#${target.id}  damage ${before - target.hp}${blocked ? ' (invincible)' : ''}`);
      }
      if (spec.breakOnImpact) {
        this.breakProjectile(body);
        return;
      }
    }
    // A moving thrown body pushes loose objects without spending momentum.
    if (state?.body) {
      for (const prop of [...this.props].sort(byId)) {
        const { response, bodyPush } = itemProfile(prop.kind).world;
        if (!this.availableItem(prop) || response === 'container' ||
            !enter(prop, bodyPush.beforeLandingOnly ? !state.hasLanded : body.vx !== 0 || body.vy !== 0)) continue;
        if (this.impactDebug.enabled) this.impactDebug.record(body, `→ ${prop.kind}#${prop.id}`);
        this.pushItem(prop, body.vx * bodyPush.scaleX, -velocityPx(bodyPush.up));
        if (bodyPush.protectOverlap) {
          // An overlap that predates the push is part of this contact.
          // The normal separation check re-arms a later return to the thrower.
          const player = this.players.find(p => p.id === state.throwerId);
          if (player && player.id === body.ownerId && overlaps(
            { x: prop.x, y: prop.y - prop.h, w: prop.w, h: prop.h },
            { x: player.x, y: player.y - player.h, w: player.w, h: player.h },
          )) this.suppressReturnContact(prop, player);
        }
        this.transferOwner(prop, body, 'body impact');
        this.suppressReturnContact(prop, body);
        this.startDebugFlightTrace(prop);
      }
    }
  }

  // The struck body must not immediately hit the projectile that launched it.
  private suppressReturnContact(target: Projectile, source: ImpactSource) {
    let contacts = this.impactContacts.get(target);
    if (!contacts) {
      contacts = new Set();
      this.impactContacts.set(target, contacts);
    }
    contacts.add(source.id);
  }

  private launchFromImpact(target: PlayerState | EnemyState, source: ImpactSource) {
    if (!target.vx && !target.vy) return;
    if ('human' in target) this.knockOffRope(target);
    target.blastMotion = undefined;
    this.transferOwner(target, source, 'impact');
    this.bounceFriction.delete(target);
    this.tossedPutdowns.delete(target);
    this.justReleasedPutdowns.delete(target);
    if ((source.kind !== 'rope' && isImpactBody(source)) || this.thrownEntities.has(target)) this.suppressReturnContact(target, source);
    this.queueBodyHit(target, true);
  }

  private applyProjectileImpact(
    target: PlayerState | EnemyState,
    body: ImpactSource,
    hitbox: Rect,
    vx: number,
    impact: ObjectImpact,
    isThrower: boolean,
  ) {
    this.emitSound('bodyHit');
    // Rope knockback uses launch facing even for corpses. Its actual VX is zero.
    if (!target.alive && target.kind !== 'dummy' && body.kind !== 'rope') {
      this.pushThrownCorpse(target, vx, impact);
      this.launchFromImpact(target, body);
      return;
    }
    if (target.alive && target.impactInvincibilityFrames > 0) return;
    const damage = impact.damage;
    const dir = body.kind === 'rope' ? body.facing : vx < 0 ? -1 : 1;
    if (target.alive && damage > 0) {
      if ('human' in target) {
        this.damagePlayer(target, damage, body.x + body.w / 2, body.y - body.h / 2, dir);
      } else {
        target.hp = Math.max(0, target.hp - damage);
        const [x, y] = hitPointBetween(hitbox, {
          x: target.x, y: target.y - target.h, w: target.w, h: target.h,
        });
        this.spawnBlood(x, y, dir);
        if (target.hp === 0) {
          target.alive = false;
          target.stunT = 0;
          this.emitSound('enemyDie');
        }
      }
    }

    target.vx = body.kind === 'rope' ? dir * velocityPx(ROPE.impact.knockbackXTilesPerFrame)
      : vx * impact.knockbackXScale;
    target.vy = -velocityPx(impact.knockbackUpTilesPerFrame);
    if (target.vy !== 0) target.onGround = false;
    if (!target.alive) {
      this.launchFromImpact(target, body);
      return;
    }

    target.impactInvincibilityFrames = target.kind === 'caveman'
      ? impact.enemyInvincibilityFrames ?? impact.invincibilityFrames
      : impact.invincibilityFrames;
    this.applyStun(target, impact.stunFrames * FIXED_DT);
    if ('charging' in target) {
      target.charging = false;
    } else if (isThrower || (target.human && impact.stunFrames > 0)) {
      target.hanging = false;
      target.jumping = false;
    }
    this.launchFromImpact(target, body);
  }

  private pushThrownCorpse(
    corpse: { x: number; y: number; w: number; h: number; vx: number; vy: number; onGround: boolean },
    thrownVx: number,
    impact: ObjectImpact,
  ) {
    corpse.vx = thrownVx * impact.corpseKnockbackXScale;
    corpse.vy = -CONFIG.throwing.corpsePushUpVyTilesPerSecond * TILE;
    corpse.onGround = false;
  }

  applyStun(target: PlayerState | EnemyState, seconds: number) {
    if (!target.alive || seconds <= 0) return;
    target.stunT = seconds;
    if ('held' in target) this.forceRelease(target, 'STUN_DROP');
  }

  private forceRelease(target: PlayerState, reason: 'STUN_DROP' | 'LEDGE_DROP') {
    this.itemActions.delete(target);
    const held = target.held;
    if (!held) return;
    target.held = null;
    const impulse = reason === 'LEDGE_DROP' ? CARRY.ledgeReleaseSpeed : CARRY.forcedReleaseSpeed;
    const speed = velocityPx(impulse * projectileProfile(held).weight);
    this.emitSound('dropItem');
    held.prevX = held.x;
    held.prevY = held.y;
    held.vx = target.facing * speed;
    held.vy = reason === 'STUN_DROP' ? -speed : 0;
    held.onGround = false;
    this.bounceFriction.delete(held);
    this.tossedPutdowns.delete(held);
    this.thrownEntities.delete(held);
    this.justReleasedPutdowns.delete(held);
    // Ledge drops integrate normally in the current tick, including bomb fuses.
    if (reason === 'STUN_DROP') this.stunReleases.add(held);
    else if ('human' in held) {
      held.ledgeFall = held.alive;
      held.fallDistance = 0;
      held.walkOff = held.jumping = false;
      this.ledgeDroppedPlayers.add(held);
    }
    this.startDebugFlightTrace(held);
  }

  private stepBlood(dt: number) {
    const g = GRAVITY_PX * BLOOD.gravityScale;
    for (let i = this.blood.length - 1; i >= 0; i--) {
      const b = this.blood[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.blood.splice(i, 1);
        continue;
      }
      if (b.landed) continue;

      b.vy = Math.min(b.vy + g * dt, MAX_FALL_PX);
      const r = b.size / 2;

      const nx = b.x + b.vx * dt;
      const tx = Math.floor((b.vx >= 0 ? nx + r : nx - r) / TILE);
      const tyMid = Math.floor(b.y / TILE);
      if (b.vx !== 0 && this.solidAt(tx, tyMid)) {
        b.x = b.vx > 0 ? tx * TILE - r : (tx + 1) * TILE + r;
        b.vx = 0;
      } else {
        b.x = nx;
      }

      const ny = b.y + b.vy * dt;
      const txMid = Math.floor(b.x / TILE);
      if (b.vy > 0) {
        const ty = Math.floor((ny + r) / TILE);
        if (this.solidAt(txMid, ty)) {
          b.y = ty * TILE - r;
          b.vy = 0;
          b.vx = 0;
          b.landed = true;
        } else {
          b.y = ny;
        }
      } else if (b.vy < 0) {
        const ty = Math.floor((ny - r) / TILE);
        if (this.solidAt(txMid, ty)) {
          b.y = (ty + 1) * TILE + r;
          b.vy = 0;
        } else {
          b.y = ny;
        }
      } else {
        b.y = ny;
      }
    }
  }

  // --- whip combat ---

  private applyWhipImpulse(target: Projectile, attacker: PlayerState): 1 | -1 {
    if ('human' in target) {
      this.knockOffRope(target);
      target.jumping = false;
      target.walkOff = false;
    }
    if ('hp' in target) target.blastMotion = undefined;
    const dx = target.x + target.w / 2 - (attacker.x + attacker.w / 2);
    const dir = dx === 0 ? attacker.facing : dx < 0 ? -1 : 1;
    const override = 'hp' in target || target.kind === 'shopItem' ? undefined : itemProfile(target.kind).world.whipImpulse;
    const speed = velocityPx(override ?? WHIP.impulseTilesPerFrame * projectileProfile(target).weight);
    target.vx = dir * speed;
    target.vy = -speed;
    target.onGround = false;
    this.bounceFriction.delete(target);
    this.tossedPutdowns.delete(target);
    this.justReleasedPutdowns.delete(target);
    this.assignOwner(target, attacker.id, 'whip');
    return dir;
  }

  private hitCharacter(
    attacker: PlayerState,
    target: PlayerState | EnemyState,
    box: Rect,
  ) {
    if (attacker.whipHits.has(target.id)) return;
    if (this.isHeld(target)) return;
    const targetRect: Rect = { x: target.x, y: target.y - target.h, w: target.w, h: target.h };
    if (!overlaps(box, targetRect)) return;
    attacker.whipHits.add(target.id);
    const pushDir = this.applyWhipImpulse(target, attacker);
    this.emitSound('bodyHit');
    if (!target.alive || target.stunT > 0) {
      // Corpses and already-stunned targets only receive a push.
      this.queueBodyHit(target, true);
      return;
    }
    // Players & dummy: the whip only stuns — never damage, blood, or death.
    if ('human' in target) {
      if (target.held) attacker.whipHits.add(target.held.id);
      this.applyStun(target, WHIP.playerStunFrames * FIXED_DT);
      this.queueBodyHit(target, true);
      return;
    }
    // Amnesia: stunning resets charging hostility so caveman wakes up passive.
    if ('charging' in target) target.charging = false;
    const [hx, hy] = hitPointBetween(box, targetRect);
    target.hp = Math.max(0, target.hp - WHIP.damage);
    this.spawnBlood(hx, hy, pushDir);
    if (target.hp <= 0) {
      target.alive = false;
      target.stunT = 0;
      this.emitSound('enemyDie');
    } else {
      this.applyStun(target, WHIP.stunDuration);
    }
    this.queueBodyHit(target, true);
  }

  private checkWhipHits(attacker: PlayerState) {
    if (!attacker.alive || attacker.whipT <= 0) return;
    const box = getWhipBox(attacker);
    if (!box) return;

    // Enemies (living and corpses)
    for (const e of this.enemies) {
      this.hitCharacter(attacker, e, box);
    }

    // Other actors (players & dummy take no whip damage — stun only; NPCs are ignored entirely)
    for (const target of this.players) {
      if (target === attacker || attacker.whipHits.has(target.id)) continue;
      if (target.kind === 'npc') {
        if (overlaps(box, { x: target.x, y: target.y - target.h, w: target.w, h: target.h })) {
          attacker.whipHits.add(target.id);
        }
        continue;
      }
      this.hitCharacter(attacker, target, box);
    }

    // Fragile items shatter, crates use their loot path and other items are pushed.
    for (const prop of this.props) {
      if (!this.availableItem(prop) || attacker.whipHits.has(prop.id)) continue;
      if (!overlaps(box, { x: prop.x, y: prop.y - prop.h, w: prop.w, h: prop.h })) continue;
      attacker.whipHits.add(prop.id);
      // A die already tumbling is forced to 1 or 6; a settled die that the
      // whip launches simply starts a normal roll on landing.
      const dieWasRolling = prop.kind === 'die' && this.dieIsRolling(prop);
      if (!itemProfile(prop.kind).breakOnImpact) this.applyWhipImpulse(prop, attacker);
      if (prop.kind === 'die') {
        if (dieWasRolling) prop.dieFace = this.dieRandom() < 0.5 ? 1 : 6;
        else this.startDieRoll(prop);
      }
      this.respondToHit(prop, attacker);
      if (prop.alive && prop.crateHp !== 0) {
        if (prop.kind === 'bomb' && !this.thrownEntities.has(prop)) {
          this.impactContacts.delete(prop);
          this.thrownEntities.set(prop, {
            throwerId: attacker.id,
            bounceCount: 0,
            body: false,
            throwerCleared: false,
            hasLanded: false,
          });
        }
        this.emitSound('rockPush');
      }
    }
  }

  // --- carry / pick up & put down ---

  private isHeld(e: object): boolean {
    return this.players.some(pl => pl.held === e);
  }

  // True while an entity is in thrown flight (registered by throwHeld and
  // cleared once it comes to rest). Render-only query; no logic change.
  isThrown(e: object): boolean {
    return this.thrownEntities.has(e);
  }

  private tryCarry(p: PlayerState) {
    if (p.held?.kind === 'rock' || p.held?.kind === 'crate') {
      this.itemActions.set(p, { kind: 'putDown', item: p.held, remaining: CARRY.putDownFrame - 1 });
    } else if (p.held) {
      this.putDown(p);
    } else {
      this.pickUp(p);
    }
  }

  private pickUp(p: PlayerState, pending?: PropState | ShopStockItem, initialReach?: Rect) {
    if (p.stunT > 0) return;
    const prect = { x: p.x, y: p.y - p.h, w: p.w, h: p.h };
    const pcx = p.x + p.w / 2;
    const pcy = p.y - p.h / 2;
    const candidates: Array<PropState | EnemyState | PlayerState | ShopStockItem> = [];
    const consider = (e: PropState | EnemyState | PlayerState | ShopStockItem, eligible: boolean) => {
      if (!eligible || (pending && pending !== e) || this.isHeld(e) || this.stunReleases.has(e) || e === p) return;
      // A runner can pass the selected item before frame six. Revalidate
      // that exact item at the original contact or at the player's current box.
      const box = { x: e.x, y: e.y - e.h, w: e.w, h: e.h };
      if (overlaps(prect, box) || (initialReach && overlaps(initialReach, box))) candidates.push(e);
    };
    // Props: pot, crate, rock. Corpses and stunned cavemen can be carried;
    // an awake hostile caveman cannot. The dummy can be carried in any state.
    for (const prop of this.props) {
      consider(prop, prop.alive && prop.crateHp !== 0 &&
        !(prop.kind === 'die' && this.dieIsRolling(prop)));
    }
    for (const item of this.shop.allStockItems()) consider(item, item.alive);
    for (const e of this.enemies) consider(e, !e.alive || e.stunT > 0);
    for (const t of this.players) consider(t, t.kind === 'dummy' || isImpactBody(t));
    let best: PropState | EnemyState | PlayerState | ShopStockItem | null = null;
    let bestD = Infinity;
    for (const e of candidates) {
      const ecx = e.x + e.w / 2;
      const ecy = e.y - e.h / 2;
      const d = (ecx - pcx) ** 2 + (ecy - pcy) ** 2;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    if (!best) return;
    if (!pending && !('hp' in best)) {
      this.itemActions.set(p, { kind: 'pickup', item: best, reach: prect, remaining: CARRY.pickupFrame - 1 });
      return;
    }
    if ('hp' in best) best.blastMotion = undefined;
    if ('human' in best) best.ledgeFall = false;
    if (best.kind !== 'bomb') {
      this.thrownEntities.delete(best);
      this.impactContacts.delete(best);
    }
    this.bounceFriction.delete(best);
    this.tossedPutdowns.delete(best);
    this.justReleasedPutdowns.delete(best);
    this.activeDebugFlightTraces.delete(best);
    p.held = best;
    this.assignOwner(best, p.id, 'pickup');
    this.emitSound(
      'hp' in best
        ? 'pickupBody'
        : best.kind === 'shopItem'
          ? (best.itemId === 'shotgun' ? 'pickupShotgun' : 'pickupRock')
          : PICKUP_SOUND[best.kind],
    );
    best.vx = 0;
    best.vy = 0;
    if ('facing' in best) best.facing = p.facing;
    if (this.heldItemToolEnabled && p.id === this.players[0].id) {
      this.logHeldItemToolValue(p, best);
    }
  }

  private rectHitsSolid(r: Rect): boolean {
    const tx0 = Math.floor(r.x / TILE);
    const tx1 = Math.floor((r.x + r.w - 0.001) / TILE);
    const ty0 = Math.floor(r.y / TILE);
    const ty1 = Math.floor((r.y + r.h - 0.001) / TILE);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (this.solidAt(tx, ty)) return true;
      }
    }
    return false;
  }

  // Sample momentum before this tick's jump and player movement. Timed crate
  // releases include their first gravity step. Other throws step next tick.
  private launch(p: PlayerState, item: Projectile, fromHang: boolean) {
    const { keys } = this.inputFor(p.id);
    this.emitSound('dropItem');
    const down = keys.has('KeyS') && !p.onGround;
    const up = keys.has('KeyW') && !down;
    const base = CONFIG.throwing.base;
    const playerBody = item.kind === 'dummy' || ('human' in item && item.alive);
    let inherit = !playerBody;
    let weight = playerBody ? 1 : projectileProfile(item).weight;
    let x = velocityPx(base.vx);
    let y = -velocityPx(down ? base.down : up ? base.up : base.forward);
    if (fromHang && item.kind === 'bomb') {
      // Separate measured ledge gesture, also used for a newly created bomb.
      const h = CONFIG.bomb.hangingRelease;
      x = velocityPx(down ? h.downForwardVxTilesPerUpdate : h.forwardVxTilesPerUpdate);
      y = velocityPx(down ? h.downVyTilesPerUpdate : up ? -h.upVyTilesPerUpdate : -h.forwardUpVyTilesPerUpdate);
      weight = 1;
      inherit = false;
    } else if (!playerBody && 'hp' in item && !item.alive) {
      // The dummy always uses the player launch, including after death.
      const running = (keys.has('KeyA') || keys.has('KeyD')) &&
        !(keys.has('ShiftLeft') || keys.has('ShiftRight'));
      const b = CONFIG.throwing.body;
      x = TILE * (down ? (running ? b.runDownForwardVx : b.downForwardVx)
        : up ? p.jumping ? (running ? b.runJumpUpVx : b.jumpUpVx) : b.standUpVx
        : p.jumping ? (running ? b.runJumpForwardVx : b.jumpForwardVx)
        : running ? b.runForwardVx : b.standForwardVx);
      y = TILE * (down ? b.downVy : !up ? -b.forwardUpVy : !p.jumping ? -b.upVy
        : running ? -b.runJumpUpVy : -b.jumpUpVy);
      weight = 1;
    }
    x *= p.facing;
    const inheritedX = inherit ? p.vx : 0;
    const inheritedY = inherit ? p.vy : 0;
    item.vx = x * weight + inheritedX;
    item.vy = y * weight + inheritedY;
    if (this.impactDebug.enabled) {
      this.impactDebug.release(item, FIXED_DT, x, y, weight, inheritedX, inheritedY);
    }
  }

  private throwHeld(p: PlayerState, fromHang = false, moveOnRelease = false) {
    const held = p.held;
    if (!held) return;
    const isBody = 'hp' in held;
    this.launch(p, held, fromHang);
    if ('human' in held && held.kind === 'dummy' && held.alive) {
      this.applyStun(held, CONFIG.throwing.body.dummyRecoveryStunSeconds);
    }
    held.prevX = held.x;
    held.prevY = held.y;
    held.onGround = false;
    this.assignOwner(held, p.id, 'throw');
    this.impactContacts.delete(held);
    this.thrownEntities.set(held, {
      throwerId: p.id,
      bounceCount: 0,
      body: isBody,
      throwerCleared: false,
      hasLanded: false,
    });
    if (held.kind === 'die') this.startDieRoll(held);
    this.startDebugFlightTrace(held);
    // Players run in ID order before props and enemies. A held player
    // already visited this tick must be free to move on the next tick.
    if (!moveOnRelease && (!('human' in held) || held.id > p.id)) this.justReleasedPutdowns.add(held);
    p.held = null;
    this.emitSound('dropItem');
  }

  private newBomb(p: PlayerState, x: number, y: number, thrown: boolean): PropState | null {
    const bomb = makeProp(this.nextId++, 'bomb', x, y);
    if (this.rectHitsSolid({ x: bomb.x, y: bomb.y - bomb.h, w: bomb.w, h: bomb.h })) return null;
    bomb.fuseT = CONFIG.bomb.fuseSeconds;
    bomb.damageSourceId = p.id;
    this.assignOwner(bomb, p.id, thrown ? 'throw' : 'plant');
    this.props.push(bomb);
    this.justCreatedBombs.add(bomb);
    return bomb;
  }

  private throwNewBomb(p: PlayerState, mode: 'throw' | 'place' | 'hang') {
    if (p.bombCount <= 0) return;
    const { keys } = this.inputFor(p.id);
    const { widthTiles, heightTiles, nativeLaunch: launch } = CONFIG.bomb;
    const place = mode === 'place';
    // Coordinates are left edge and feet. The measured center is independent of crouch hitbox height.
    const centerHeight = launch.centerAboveFeetTiles - (place ? launch.crouch.lowerByTiles : 0);
    const placement = {
      x: p.x + (p.w - widthTiles * TILE) / 2,
      y: p.y - (centerHeight - heightTiles / 2) * TILE,
      w: widthTiles * TILE,
      h: heightTiles * TILE,
    };
    if (mode === 'hang') {
      const held = CONFIG.carry.heldItemToolDefaults.bomb;
      placement.x += p.facing * (CARRY_ITEM_FWD_PX + held.xPx);
      placement.y = p.y - CARRY_ITEM_LIFT_PX + held.yPx;
      this.adjustHeldPositionForWall(p, placement);
    }
    const bomb = this.newBomb(p, placement.x, placement.y, !place);
    if (!bomb) return;
    p.bombCount--;
    if (mode === 'hang') {
      this.launch(p, bomb, true);
    } else {
      this.emitSound('dropItem');
      const vy = keys.has('KeyS') ? launch.down : keys.has('KeyW') ? launch.up : launch.forward;
      bomb.vx = p.facing * velocityPx(place ? launch.crouch.vx : launch.vx);
      bomb.vy = -velocityPx(place ? launch.crouch.vy : vy);
      if (this.impactDebug.enabled) this.impactDebug.release(bomb, FIXED_DT, bomb.vx, bomb.vy, 1, 0, 0);
    }
    this.thrownEntities.set(bomb, {
      throwerId: p.id, bounceCount: 0, body: false,
      throwerCleared: false, hasLanded: false,
    });
    this.startDebugFlightTrace(bomb);
  }

  private stepBombFuse(bomb: PropState, dt: number): boolean {
    if (bomb.fuseT === undefined) return false;
    if (bomb.fuseT > dt + CONFIG.bomb.fuseExpiryEpsilonSeconds) {
      bomb.fuseT -= dt;
      return false;
    }
    bomb.fuseT = 0;
    bomb.alive = false;
    for (const player of this.players) {
      if (player.held === bomb) player.held = null;
    }
    this.tossedPutdowns.delete(bomb);
    this.thrownEntities.delete(bomb);
    this.activeDebugFlightTraces.delete(bomb);
    this.explosionEffects.detonate(bomb.x + bomb.w / 2, bomb.y - bomb.h / 2);
    this.emitSound('bombExplode');
    return true;
  }

  private destroyBlastTerrain(bx: number, by: number) {
    const { w, h, solid } = this.level;
    // Work in tiles. Allow for rounding when subtracting world coordinates at tangency.
    const radius = CONFIG.bomb.terrainRadiusTiles + Number.EPSILON * Math.max(1, Math.abs(bx), Math.abs(by));
    const radiusSquared = radius * radius;
    // Include touching edges on both sides, excluding the indestructible perimeter.
    const x0 = Math.max(1, Math.ceil(bx - radius) - 1);
    const x1 = Math.min(w - 2, Math.floor(bx + radius));
    const y0 = Math.max(1, Math.ceil(by - radius) - 1);
    const y1 = Math.min(h - 2, Math.floor(by + radius));
    for (let y = y0; y <= y1; y++) {
      const dy = Math.max(Math.abs(y + 0.5 - by) - 0.5, 0);
      for (let x = x0; x <= x1; x++) {
        const dx = Math.max(Math.abs(x + 0.5 - bx) - 0.5, 0);
        const index = x + y * w;
        if (solid[index] && dx * dx + dy * dy <= radiusSquared) {
          solid[index] = 0;
          this.explosionEffects.breakTile(x, y, this.level.material[index]);
        }
      }
    }
    this.shop.syncDestroyedTiles(solid);
  }

  private detonateBomb(bomb: PropState) {
    this.startExplosionShake();
    const cx = bomb.x + bomb.w / 2;
    const cy = bomb.y - bomb.h / 2;
    this.destroyBlastTerrain(cx / TILE, cy / TILE);

    const r = CONFIG.bomb.blastRadiusTiles * TILE;
    const knock = (e: Projectile) => {
      if (this.stunReleases.has(e)) return;
      // x and y already describe the offset physical box's left and bottom edges.
      const gapX = cx - Math.max(e.x, Math.min(cx, e.x + e.w));
      const gapY = cy - Math.max(e.y - e.h, Math.min(cy, e.y));
      if (gapX * gapX + gapY * gapY > r * r) return;
      // The engine stores feet. Use the same logical origins on the floor
      // and in flight, without shifting hitboxes or flattening common-floor dy.
      const centers = CONFIG.bomb.blastImpulse.centerAboveFeetTiles;
      const height = 'hp' in e ? centers.actor : e.kind === 'rock' ? centers.rock : e.h / (2 * TILE);
      const dx = (e.x + e.w / 2 - cx) / TILE;
      const dy = (cy - e.y) / TILE + height;
      const launch = blastVelocity(dx, dy);
      if ('human' in e) {
        this.knockOffRope(e);
        e.jumping = false;
        e.walkOff = false;
      }
      e.vx = velocityPx(launch.vx);
      e.vy = -velocityPx(launch.vy);
      e.onGround = false;
      if ('hp' in e) {
        // Classify at contact, before a lethal hit can change alive.
        const playerStart = (e.kind === 'player' || e.kind === 'dummy') &&
          (e.alive || CONFIG.bomb.blastImpulse.deadPlayerUsesStartStep);
        e.blastMotion = playerStart ? 'playerStart' : 'flight';
        this.thrownEntities.delete(e);
        this.tossedPutdowns.delete(e);
        this.justReleasedPutdowns.delete(e);
      }
      this.bounceFriction.delete(e);
      this.transferOwner(e, bomb, 'blast');
      if (!('hp' in e) && e.kind !== 'shopItem' && itemProfile(e.kind).world.response === 'container') this.respondToHit(e);
      if ('hp' in e && e.alive) {
        this.blastDamageEntity(e);
        this.applyStun(e, CONFIG.bomb.blastStunFrames * FIXED_DT);
      }
      this.queueBodyHit(e, true);
    };
    for (const p of this.players) knock(p);
    for (const e of this.enemies) knock(e);
    for (const prop of [...this.props].sort(byId)) {
      if (prop !== bomb && prop.alive && prop.crateHp !== 0) knock(prop);
    }
  }

  private blastDamageEntity(e: PlayerState | EnemyState) {
    if ('human' in e) {
      this.damagePlayer(e, CONFIG.bomb.blastDamage, e.x + e.w / 2, e.y - e.h / 2);
      return;
    }
    const enemy = e;
    enemy.hp = Math.max(0, enemy.hp - CONFIG.bomb.blastDamage);
    if (enemy.hp === 0) {
      enemy.alive = false;
      enemy.stunT = 0;
      this.emitSound('enemyDie');
    }
  }

  private putDown(p: PlayerState, noSideThrow = false) {
    const e = p.held;
    if (!e) return;
    const isTossedPutdown = e.kind === 'rock' || e.kind === 'crate' ||
      e.kind === 'dummy' || 'charging' in e;
    const centered = p.x + p.w / 2 - e.w / 2;
    const front = p.facing > 0 ? p.x + p.w + CARRY_GAP_PX : p.x - CARRY_GAP_PX - e.w;
    const behind = p.facing > 0 ? p.x - CARRY_GAP_PX - e.w : p.x + p.w + CARRY_GAP_PX;
    const forward = e.kind === 'crate' ? CONFIG.itemMetrics.crate.holdX : CONFIG.putDownRock.releaseForwardTiles;
    const tossReleaseX = p.x + p.w / 2 + p.facing * forward * TILE - e.w / 2;
    const defaultSpots = isTossedPutdown
      ? [
          { x: tossReleaseX, y: p.y },
          { x: e.x, y: e.y },
          { x: front, y: e.y },
          { x: behind, y: e.y },
          { x: centered, y: e.y },
        ]
      : [e.x, front, behind, centered].map(x => ({ x, y: e.y }));
    const spots = [{ x: e.x, y: e.y }, ...defaultSpots];
    // Tossed items and bodies use the same release point; blocked placements
    // keep the same held/front/behind/centered wall fallbacks.
    for (const spot of spots) {
      if (this.rectHitsSolid({ x: spot.x, y: spot.y - e.h, w: e.w, h: e.h })) continue;
      e.x = spot.x;
      e.y = spot.y;
      e.prevX = e.x;
      e.prevY = e.y;
      e.vx = isTossedPutdown
        ? p.facing * velocityPx(CONFIG.putDownRock.releaseVxTilesPerUpdate)
        : noSideThrow ? 0 : p.facing * 4.5 * TILE;
      e.vy = isTossedPutdown
        ? -velocityPx(CONFIG.putDownRock.releaseVyUpTilesPerUpdate)
        : 0;
      e.onGround = false;
      this.assignOwner(e, p.id, 'put-down');
      if (isTossedPutdown) {
        this.tossedPutdowns.add(e);
        // Measured item release includes the first gravity and movement step.
        if ('hp' in e) this.justReleasedPutdowns.add(e);
      } else if (noSideThrow) {
        this.justReleasedPutdowns.add(e);
      }
      this.startDebugFlightTrace(e);
      // Putting down an awake friendly (dummy) stuns it briefly; a stunned one
      // keeps its remaining stun, corpses stay dead.
      if ('human' in e && e.kind === 'dummy' && e.alive && e.stunT === 0) {
        this.applyStun(e, CARRY.putdownStun);
      }
      p.held = null;
      this.emitSound('dropItem');
      return;
    }
    // No clear spot at held height: keep holding.
  }

  private carryUpdate(p: PlayerState, dt: number) {
    const held = p.held;
    if (!held) return;
    // The carrier died: the item drops and resumes normal physics.
    if (!p.alive) {
      p.held = null;
      this.emitSound('dropItem');
      held.onGround = false;
      this.startDebugFlightTrace(held);
      return;
    }
    // Held stunned bodies count down their stun. A live caveman breaks free
    // the moment it ends; anything else (dummy, corpse can't be stunned) just
    // wakes up in your hand. Dead held things never tick.
    if ('stunT' in held && held.alive && held.stunT > 0) {
      held.stunT = Math.max(0, held.stunT - dt);
      if (held.stunT === 0 && 'charging' in held) {
        p.held = null;
        held.onGround = false;
        held.vx = p.facing * BREAK_VX_PX;
        held.vy = BREAK_VY_PX;
        this.startDebugFlightTrace(held);
        return;
      }
    }
    // Bodies and props share the same pose-aware anchor and optional tuning offsets.
    this.positionHeld(p, held);
    if (!('hp' in held)) {
      // Interpolate carrier movement only. Turn and posture changes are immediate.
      held.prevX = held.x + (p.prevX - p.x);
      held.prevY = held.y + (p.prevY - p.y);
    }
  }

  private adjustHeldPositionForWall(p: PlayerState, held: { x: number; y: number; w: number; h: number }) {
    const [y0, y1] = this.tileRangeY(held);
    const [x0, x1] = this.tileRangeX(held);

    if (p.facing > 0) {
      // Facing right: check if held box overlaps any solid tile to the right
      let overlapDist = 0;
      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          if (this.solidAt(tx, ty)) {
            // Held box overlaps this tile; calculate how far to push back
            const tileLeft = tx * TILE;
            const overlap = (held.x + held.w) - tileLeft;
            if (overlap > 0) {
              overlapDist = Math.max(overlapDist, overlap);
            }
          }
        }
      }
      if (overlapDist > 0) {
        held.x -= overlapDist;
      }
    } else {
      // Facing left: check if held box overlaps any solid tile to the left
      let overlapDist = 0;
      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          if (this.solidAt(tx, ty)) {
            // Held box overlaps this tile; calculate how far to push back
            const tileRight = (tx + 1) * TILE;
            const overlap = tileRight - held.x;
            if (overlap > 0) {
              overlapDist = Math.max(overlapDist, overlap);
            }
          }
        }
      }
      if (overlapDist > 0) {
        held.x += overlapDist;
      }
    }
  }

  // --- ledge grab ---

  private tryCrawlOff(p: PlayerState, dir: 1 | -1, dt: number): boolean {
    // The trailing foot still needs support when the next crawl step crosses the trigger.
    const tx = Math.floor((dir > 0 ? p.x : p.x + p.w) / TILE);
    const ty = Math.round(p.y / TILE);
    const edge = (dir > 0 ? tx + 1 : tx) * TILE;
    const past = dir * (p.x + p.w / 2 - edge);
    if (past + CRAWL_PX * dt < CONFIG.player.crawlOff.triggerTiles * TILE ||
        !this.solidAt(tx, ty) || this.solidAt(tx, ty - 1)) return false;

    const x = dir > 0 ? edge : edge - p.w;
    const top = ty * TILE;
    const yTarget = top + CONFIG.player.ledgeHangDepthTiles * TILE;
    // Check the whole swept standing hitbox, including headroom outside the lip.
    if (this.rectHitsSolid({ x, y: top - STAND_H, w: p.w, h: STAND_H + yTarget - top })) return false;

    p.crawlOff = { dir, frame: 0, tx, ty, yTarget };
    p.x = p.prevX = x;
    p.y = p.prevY = top;
    p.h = STAND_H;
    p.facing = dir;
    p.vx = p.vy = p.lookUpT = 0;
    p.onGround = p.crouching = p.lookUp = p.walkOff = p.jumping = false;
    p.airFrames = p.jumpBufferFrames = 0;
    if (p.held) {
      this.positionHeld(p, p.held);
      this.forceRelease(p, 'LEDGE_DROP');
    }
    return true;
  }

  private stepCrawlOff(p: PlayerState, lower: NonNullable<PlayerState['crawlOff']>): boolean {
    if (!this.solidAt(lower.tx, lower.ty)) {
      // The ledge can be destroyed while lowering. Resume ordinary airborne motion.
      p.crawlOff = null;
      return false;
    }
    const { frames, descentTilesPerFrame } = CONFIG.player.crawlOff;
    if (++lower.frame >= frames) {
      this.enterHang(p, lower.dir > 0 ? -1 : 1, p.x, lower.yTarget);
    } else {
      p.vy = velocityPx(descentTilesPerFrame);
      p.y = (lower.ty + lower.frame * descentTilesPerFrame) * TILE;
    }
    return true;
  }

  private tryLedgeGrab(p: PlayerState, dir: number) {
    const sign = dir > 0 ? 1 : -1;
    // Probe the column just past the player's leading edge.
    const probeX = sign > 0 ? p.x + p.w + 2 : p.x - 2;
    const tx = Math.floor(probeX / TILE);

    // Find the topmost solid tile in that column near the player's top.
    const top = p.y - p.h;
    const ty0 = Math.floor((top - 1.5 * TILE) / TILE);
    const ty1 = Math.floor((top + 0.5 * TILE) / TILE);
    let ledgeTy = -1;
    for (let ty = ty0; ty <= ty1; ty++) {
      if (this.solidAt(tx, ty)) {
        ledgeTy = ty;
        break;
      }
    }
    if (ledgeTy < 0) return;

    // Space above the ledge must be free (true corner, not mid-wall).
    if (this.solidAt(tx, ledgeTy - 1) || this.solidAt(tx, ledgeTy - 2)) return;

    const ledgeTopY = ledgeTy * TILE;
    // Grab window: player top crossing the ledge top.
    if (top > ledgeTopY + 0.3 * TILE || top < ledgeTopY - 1.0 * TILE) return;

    // Snap into the hang: feet hang below the ledge top (measured 0.7 tiles).
    this.enterHang(p, sign, sign > 0 ? tx * TILE - p.w : (tx + 1) * TILE,
      ledgeTopY + CONFIG.player.ledgeHangDepthTiles * TILE);
  }

  private enterHang(p: PlayerState, sign: 1 | -1, x: number, y: number) {
    p.crawlOff = null;
    p.h = STAND_H;
    p.crouching = false;
    p.y = y;
    p.x = x;
    p.vx = 0;
    p.vy = 0;
    p.fallDistance = 0;
    p.onGround = false;
    p.hanging = true;
    p.hangDir = sign;
    p.facing = sign;
    // Teleport into the hang: don't let render interpolation slide to it.
    p.prevX = p.x;
    p.prevY = p.y;
    this.emitSound('ledgeGrab');
  }

  // --- crouch / look ---

  private canStand(p: PlayerState): boolean {
    const top = p.y - STAND_H;
    const bot = p.y;
    const x0 = Math.floor(p.x / TILE);
    const x1 = Math.floor((p.x + p.w - 0.001) / TILE);
    const y0 = Math.floor(top / TILE);
    const y1 = Math.floor((bot - 0.001) / TILE);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (this.solidAt(tx, ty)) return false;
      }
    }
    return true;
  }

  private updateLook(p: PlayerState, dt: number) {
    const { keys } = this.inputFor(p.id);
    const still = !keys.has('KeyA') && !keys.has('KeyD');
    // Hanging players look with W/S directly (no crouch state); the ledge
    // hang sprite preempts the look-up animation frames in frameIndex.
    const canLook = (p.onGround && still) || p.hanging;
    const up = canLook && keys.has('KeyW') && (p.hanging || !p.crouching);
    const down = canLook && keys.has('KeyS') && (p.hanging || p.crouching);
    p.lookUp = up;
    p.lookUpT = up ? p.lookUpT + dt : 0;

    if (p.id !== this.players[0].id) return;
    const dir = up ? -1 : down ? 1 : 0;
    // The delay restarts on every direction change, not only on release:
    // switching W->S (or S->W) must wait lookDelay again.
    if (dir !== 0 && dir !== this.lookDir) this.lookT = 0;
    this.lookDir = dir;
    if (this.lookDir !== 0) this.lookT += dt;
    else this.lookT = 0;
  }

  // --- collision ---

  private tileRangeX(p: { x: number; w: number }): [number, number] {
    return [Math.floor(p.x / TILE), Math.floor((p.x + p.w - 0.001) / TILE)];
  }

  private tileRangeY(p: { y: number; h: number }): [number, number] {
    return [Math.floor((p.y - p.h) / TILE), Math.floor((p.y - 0.001) / TILE)];
  }

  private collideX(p: { x: number; y: number; vx: number; w: number; h: number }): boolean {
    if (p.vx === 0) return false;
    const [y0, y1] = this.tileRangeY(p);
    const [x0, x1] = this.tileRangeX(p);
    if (p.vx > 0) {
      let push = Infinity;
      for (let ty = y0; ty <= y1; ty++) {
        for (let cx = x0; cx <= x1; cx++) {
          if (this.solidAt(cx, ty)) push = Math.min(push, cx * TILE - p.w);
        }
      }
      if (push !== Infinity) {
        p.x = Math.min(p.x, push);
        return true;
      }
    } else {
      let push = -Infinity;
      for (let ty = y0; ty <= y1; ty++) {
        for (let cx = x0; cx <= x1; cx++) {
          if (this.solidAt(cx, ty)) push = Math.max(push, (cx + 1) * TILE);
        }
      }
      if (push !== -Infinity) {
        p.x = Math.max(p.x, push);
        return true;
      }
    }
    return false;
  }

  private collideY(p: { x: number; y: number; vy: number; w: number; h: number; onGround: boolean }) {
    const [x0, x1] = this.tileRangeX(p);
    if (p.vy > 0) {
      // feet row
      const ty = Math.floor(p.y / TILE);
      let land = -Infinity;
      for (let tx = x0; tx <= x1; tx++) {
        if (this.solidAt(tx, ty)) land = Math.max(land, ty * TILE);
      }
      if (land !== -Infinity) {
        p.y = land;
        p.vy = 0;
        p.onGround = true;
      }
    } else if (p.vy < 0) {
      const ty = Math.floor((p.y - p.h) / TILE);
      let ceil = Infinity;
      for (let tx = x0; tx <= x1; tx++) {
        if (this.solidAt(tx, ty)) ceil = Math.min(ceil, (ty + 1) * TILE + p.h);
      }
      if (ceil !== Infinity) {
        p.y = ceil;
        p.vy = 0;
      }
    }
  }

  private isHeldShotgun(held: PlayerState['held']): boolean {
    if (!held) return false;
    if ('kind' in held && held.kind === 'shotgun') return true;
    return 'kind' in held && held.kind === 'shopItem' && held.bought && held.itemId === 'shotgun';
  }

  private tryBuyInShop(p: PlayerState) {
    if (!this.shop.isInsideShopZone(p.x + p.w / 2, p.y)) return;
    const prect: Rect = { x: p.x, y: p.y - p.h, w: p.w, h: p.h };
    const heldFilter = p.held && 'kind' in p.held && p.held.kind === 'shopItem' ? p.held : null;
    const target = this.shop.findBuyTarget(prect, heldFilter, item => this.isHeld(item));
    if (!target) return;
    const res = this.shop.tryBuyItem(p.id, target);
    if (res.status === 'not_enough_money') {
      this.emitSound('shopNope');
      return;
    }
    if (res.status === 'bought') {
      this.emitSound('shopBuy');
      if (res.grants) {
        p.bombCount = Math.min(CONFIG.inventoryCap, p.bombCount + res.grants.bombs);
        p.ropeCount = Math.min(CONFIG.inventoryCap, p.ropeCount + res.grants.ropes);
        if (p.held === res.item) p.held = null;
      }
    }
  }

  // --- shop presence ---

  private updateShopPresence(dt: number) {
    this.shop.tickDialogue(dt);
    const p = this.players[0];
    const audio = CONFIG.shop.audio;
    if (!p.alive) {
      // Death ends shop presence immediately; no debounce on the way out.
      if (this.shopPresenceActive) {
        this.shopPresenceActive = false;
        this.shopPresenceRaw = false;
        this.shopPresenceRawT = 0;
        this.shop.onExitShop();
        this.emitSound('shopExit');
      }
      return;
    }
    // Feet-center sample: standing on the shop floor counts as inside even
    // while jumping; only leaving the room bounds flips the raw sample.
    const inside = this.shop.isInsideShopZone(p.x + p.w / 2, p.y);
    if (inside === this.shopPresenceRaw) this.shopPresenceRawT += dt;
    else {
      this.shopPresenceRaw = inside;
      this.shopPresenceRawT = 0;
    }
    if (!this.shopPresenceActive && inside && this.shopPresenceRawT >= audio.enterDelaySeconds) {
      this.shopPresenceActive = true;
      this.shop.onEnterShop(p.x + p.w / 2, p.y);
      this.emitSound('shopEnter');
    } else if (this.shopPresenceActive && !inside && this.shopPresenceRawT >= audio.exitDelaySeconds) {
      this.shopPresenceActive = false;
      this.shop.onExitShop();
      this.emitSound('shopExit');
    }
  }

  // --- camera ---

  private snapCamera() {
    const p = this.players[0];
    this.camX = this.clampCam(p.x + p.w / 2 - VIEW_W / 2, LEVEL_W - VIEW_W);
    this.camY = this.clampCam(p.y - p.h / 2 - VIEW_H / 2, LEVEL_H - VIEW_H);
    this.prevCamX = this.camX;
    this.prevCamY = this.camY;
  }

  private clampCam(v: number, max: number): number {
    if (max <= 0) return max / 2; // level smaller than view: centre it
    return Math.max(0, Math.min(v, max));
  }

  // S2 explosion shake (Medium): ~3-frame attack to peak, then decay over
  // durationFrames; independent random X/Y offsets (uniform_shake=false).
  private startExplosionShake() {
    const s = CONFIG.bomb.explosionShake;
    this.shakeDur = s.durationFrames;
    this.shakeT = s.durationFrames;
  }

  private stepShake() {
    if (this.shakeT <= 0) {
      this.shakeX = 0;
      this.shakeY = 0;
      return;
    }
    const s = CONFIG.bomb.explosionShake;
    const progress = (this.shakeDur - this.shakeT) / Math.max(1, this.shakeDur - 1);
    const attackEnd = s.attackFrames / s.durationFrames;
    const env = progress < attackEnd
      ? progress / attackEnd
      : (1 - progress) / (1 - attackEnd);
    const amp = s.amplitudeTiles * TILE * env;
    this.shakeX = (this.shakeRandom() * 2 - 1) * amp;
    this.shakeY = (this.shakeRandom() * 2 - 1) * amp;
    this.shakeT--;
  }

  private updateCamera(dt: number) {
    const p = this.players[0];
    const cx = p.x + p.w / 2;
    // Standing-height center: the crouch hitbox must not move the camera.
    const cy = p.y - STAND_H / 2;
    this.camX = this.clampCam(cx - VIEW_W / 2, LEVEL_W - VIEW_W);

    // Look up/down pan: quadratic ease-in over lookPanTime, both directions.
    // Releasing or redirecting starts smoothly from the current lookPan with no jump.
    const target = this.lookT >= CONFIG.lookDelay
      ? this.lookDir * CONFIG.lookPanTiles
      : 0;
    if (target !== this.lookTargetPan) {
      this.lookStartPan = this.lookPan;
      this.lookTargetPan = target;
      this.lookElapsed = 0;
    }
    if (this.lookPan !== this.lookTargetPan) {
      this.lookElapsed = Math.min(CONFIG.lookPanTime, this.lookElapsed + dt);
      const t = this.lookElapsed / CONFIG.lookPanTime;
      const eased = t * t; // quadratic ease-in
      this.lookPan = this.lookStartPan + (this.lookTargetPan - this.lookStartPan) * eased;
    }

    // Clamp the follow position first, then add the look offset and clamp
    // again — the pan keeps its full distance until it reaches the level edge.
    const baseY = this.clampCam(cy - VIEW_H / 2, LEVEL_H - VIEW_H);
    this.camY = this.clampCam(
      baseY + this.lookPan * TILE,
      LEVEL_H - VIEW_H,
    );
  }
}
