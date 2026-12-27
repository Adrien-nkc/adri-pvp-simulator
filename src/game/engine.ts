import { CONFIG, type ObjectImpact } from './config';
import { ImpactDebug } from './impactDebug';
import {
  TILE,
  PLAYER_W,
  PLAYER_H,
  atRest,
  isImpactBody,
  projectileProfile,
  type Movable as Projectile,
  type PlayerState,
  type EnemyState,
  type PropState,
  type PropKind,
  type BloodParticle,
  type Rect,
  type SoundEvent,
  type WhipPhase,
} from './types';

interface Level {
  w: number; // tiles
  h: number; // tiles
  solid: Uint8Array; // 1 = solid tile, index = tx + ty * w
}

const byId = (a: Projectile, b: Projectile) => a.id - b.id;

interface ThrownState {
  throwerId: number;
  bounceCount: number;
  body: boolean;
  throwerCleared: boolean;
  hasLanded: boolean; // only limits a thrown body's push of a loose bomb
}

export interface ExplosionState {
  x: number;
  y: number;
  age: number;
}

export interface DebugFlightTracePoint {
  x: number;
  y: number;
}

export interface DebugFlightTracePath {
  points: DebugFlightTracePoint[];
  impacts: DebugFlightTracePoint[];
}

type HeldToolItemType = 'pot' | 'crate' | 'rock' | 'bomb' | 'dummy' | 'caveman' | 'corpse';
type HeldToolPose = 'idle' | 'walk' | 'jump' | 'crouch';

interface HeldToolPlacement {
  dx: number;
  dy: number;
  sizePx: number;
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
// Official jump velocity: 0.18031 tiles per 1/60 s frame -> px/sec.
const JUMP_V = CONFIG.player.jumpVelocityTilesPerFrame * TILE * 60;
const LEDGE_JUMP_V = CONFIG.player.ledgeJumpVelocityTilesPerFrame * TILE * 60;
const JUMP_CUT = CONFIG.player.jumpCutPerFrame;
const PAN_SPEED_TILES = CONFIG.lookPanTiles / CONFIG.lookPanTime; // tiles/sec glide
const NO_GRAB_T = CONFIG.noGrabTime;
const GROUND = CONFIG.groundTopRow;
const WHIP = CONFIG.whip;
const GROUND_FRICTION_PX = WHIP.groundFriction * TILE;
const AIR_DRAG_PX = WHIP.airDrag * TILE;
const BLOOD = CONFIG.blood;
const BODY = CONFIG.throwing.body;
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
const CARRY_ROCK_LIFT_PX = CARRY.rockHeldLiftTiles * TILE;
const CARRY_ROCK_FWD_PX = CARRY.rockHeldForwardOfSpriteHeight * CONFIG.player.spriteBoxTiles * TILE;
const CARRY_GAP_PX = CARRY.putdownGapTiles * TILE;
const BREAK_VX_PX = CARRY.breakFreeVx * TILE;
const BREAK_VY_PX = CARRY.breakFreeVy * TILE;

export function getWhipPhase(p: PlayerState): WhipPhase {
  if (p.whipT <= 0) return 'none';
  const elapsed = WHIP.duration - p.whipT;
  return elapsed < WHIP.backDuration ? 'back' : 'forward';
}

export function getWhipBox(p: PlayerState, alpha = 1): Rect | null {
  const phase = getWhipPhase(p);
  if (phase === 'none') return null;
  // alpha blends the render-interpolated position; physics always uses 1.
  const x = p.prevX + (p.x - p.prevX) * alpha;
  const y = p.prevY + (p.y - p.prevY) * alpha;
  const cx = x + p.w / 2;
  const f = p.facing;
  if (phase === 'back') {
    const x1 = cx - f * WHIP.backBehindTiles * TILE;
    const x2 = cx + f * WHIP.backFrontTiles * TILE;
    const top = y - WHIP.backTopTiles * TILE;
    const bot = y - WHIP.backBottomTiles * TILE;
    return { x: Math.min(x1, x2), y: top, w: Math.abs(x2 - x1), h: bot - top };
  }
  const x1 = cx + f * WHIP.fwdStartTiles * TILE;
  const x2 = cx + f * WHIP.fwdReachTiles * TILE;
  const top = y - WHIP.fwdTopTiles * TILE;
  const bot = y - WHIP.fwdBottomTiles * TILE;
  return { x: Math.min(x1, x2), y: top, w: Math.abs(x2 - x1), h: bot - top };
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

// Exact overlap interval for two translating boxes between fixed-step samples.
// Use the terrain-clipped endpoints. Both axes must overlap at the same time,
// so passing diagonally around a corner does not count as a hit.
function crossesDuringStep(bomb: PropState, target: Projectile): boolean {
  let enter = 0, exit = 1;
  function axis(start: number, end: number, min: number, max: number) {
    const delta = end - start;
    if (delta === 0) return start > min && start < max;
    const a = (min - start) / delta, b = (max - start) / delta;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    return enter < exit;
  }
  // X is the left edge, Y the bottom edge.
  return axis(bomb.prevX - target.prevX, bomb.x - target.x, -bomb.w, target.w) &&
    axis(bomb.prevY - target.prevY, bomb.y - target.y, -target.h, bomb.h);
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

export const FIXED_DT = 1 / 60; // s — physics step
const velocityPx = (tilesPerFrame: number) => tilesPerFrame * TILE / FIXED_DT;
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
    ownerId: null,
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
    hangDir: 1,
    noGrabT: 0,
    animT: 0,
    human,
    hp, maxHp: hp,
    alive: true,
    stunT: 0,
    impactInvincibilityFrames: 0,
    whipT: 0,
    whipCd: 0,
    whipHits: new Set<number>(),
    flingVx: 0,
    flingT: 0,
    jumping: false,
    held: null,
  };
}

function makeEnemy(id: number, x: number, y: number): EnemyState {
  return {
    id,
    kind: 'caveman',
    ownerId: null,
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
  const size =
    kind === 'pot' ? WHIP.potSizeTiles :
    kind === 'crate' ? WHIP.crateSizeTiles :
    kind === 'bomb' ? CONFIG.bomb.widthTiles :
    WHIP.rockSizeTiles;
  const height = kind === 'bomb' ? CONFIG.bomb.heightTiles : size;
  return {
    id, kind,
    ownerId: null,
    damageSourceId: null,
    x, y,
    prevX: x, prevY: y,
    vx: 0, vy: 0,
    w: size * TILE,
    h: height * TILE,
    onGround: false,
    alive: true,
    rotation: kind === 'bomb' ? 0 : undefined,
  };
}

export class Engine {
  readonly level: Level;
  readonly players: PlayerState[];
  readonly enemies: EnemyState[];
  readonly props: PropState[];
  readonly blood: BloodParticle[] = [];
  readonly explosions: ExplosionState[] = [];
  readonly viewW = VIEW_W;
  readonly viewH = VIEW_H;
  camX = 0;
  camY = 0;
  prevCamX = 0;
  prevCamY = 0;

  private readonly keys = new Set<string>();
  private readonly pressed = new Set<string>(); // edge-triggered, cleared each update
  private readonly soundQueue: SoundEvent[] = [];
  // PHYSICS_TEST_LOG.md:40-42 shows friction on the step AFTER floor contact.
  private readonly bounceFriction = new WeakSet<Projectile>();
  private readonly tossedPutdowns = new WeakSet<object>();
  private readonly justReleasedPutdowns = new WeakSet<object>();
  private readonly justCreatedBombs = new WeakSet<PropState>();
  private readonly thrownEntities = new WeakMap<object, ThrownState>();
  private readonly impactContacts = new WeakMap<Projectile, Set<number>>();
  readonly impactDebug = new ImpactDebug();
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
  private rngState = 0x12345678;
  private lookT = 0;
  private lookDir: -1 | 0 | 1 = 0;
  private lookPan = 0; // tiles, + = camera down

  constructor() {
    this.level = this.buildLevel();
    const floorY = GROUND * TILE;
    this.players = [
      makePlayer(this.nextId++, CONFIG.spawnTileX * TILE, floorY, true, 'player'),
      makePlayer(this.nextId++, CONFIG.dummyTileX * TILE, floorY, false, 'dummy'),
    ];
    this.enemies = [
      makeEnemy(this.nextId++, CONFIG.testCavemanTileX * TILE, floorY),
    ];
    this.props = [
      makeProp(this.nextId++, 'pot', CONFIG.testPotTileX * TILE, floorY),
      makeProp(this.nextId++, 'crate', CONFIG.testCrateTileX * TILE, floorY),
      makeProp(this.nextId++, 'rock', CONFIG.testRockTileX * TILE, floorY),
      makeProp(this.nextId++, 'rock', CONFIG.spawnRockTileX * TILE, floorY),
    ];
    this.snapCamera();
  }

  setKey(code: string, down: boolean) {
    if (down) {
      if (!this.keys.has(code)) {
        this.keys.add(code);
        this.pressed.add(code);
      }
    } else {
      this.keys.delete(code);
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

  getHeldItemToolVisualSize(p: PlayerState, held: PlayerState | EnemyState | PropState, defaultSizePx: number): number {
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
    // Hitbox outlines: players/dummy (green) and enemies (orange).
    ctx.lineWidth = 1;
    for (const p of this.players) {
      ctx.strokeStyle = '#7dff8a';
      ctx.strokeRect(p.x, p.y - p.h, p.w, p.h);
    }
    for (const e of this.enemies) {
      ctx.strokeStyle = '#ffb35c';
      ctx.strokeRect(e.x, e.y - e.h, e.w, e.h);
    }
    ctx.lineWidth = 2;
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

  private heldToolItemType(held: PlayerState | EnemyState | PropState): HeldToolItemType {
    if ('charging' in held) return held.alive ? 'caveman' : 'corpse';
    if ('kind' in held && (held.kind === 'pot' || held.kind === 'crate' || held.kind === 'rock' || held.kind === 'bomb')) {
      return held.kind;
    }
    return 'dummy';
  }

  private heldToolPose(p: PlayerState): HeldToolPose {
    if (!p.onGround) return 'jump';
    if (p.crouching) return 'crouch';
    if (this.keys.has('KeyA') || this.keys.has('KeyD')) return 'walk';
    return 'idle';
  }

  private heldToolDefaultSize(held: PlayerState | EnemyState | PropState): number {
    if ('charging' in held) return CONFIG.cavemanBoxTiles * TILE;
    if ('kind' in held && (held.kind === 'rock' || held.kind === 'bomb')) {
      return CONFIG.carry.heldItemToolDefaults[held.kind].sizePx;
    }
    if ('kind' in held && (held.kind === 'pot' || held.kind === 'crate')) return held.h;
    return CONFIG.player.spriteBoxTiles * TILE;
  }

  private heldToolDefaultPlacement(
    held: PlayerState | EnemyState | PropState,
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
    held: PlayerState | EnemyState | PropState,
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

  private logHeldItemToolValue(p: PlayerState, held: PlayerState | EnemyState | PropState) {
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

  private positionHeld(p: PlayerState, held: PlayerState | EnemyState | PropState) {
    const isBody = 'human' in held || 'charging' in held;
    const isRock = 'kind' in held && held.kind === 'rock';
    const fwd = isBody ? CARRY_BODY_FWD_PX : isRock ? CARRY_ROCK_FWD_PX : CARRY_ITEM_FWD_PX;
    const lift = isBody
      ? CARRY_BODY_LIFT_PX
      : isRock ? CARRY_ROCK_LIFT_PX : CARRY_ITEM_LIFT_PX;
    held.x = p.x + p.w / 2 + p.facing * fwd - held.w / 2;
    held.y = p.y - lift;
    const value = this.heldItemToolEnabled && p.id === this.players[0].id
      ? this.heldItemToolPlacement(p, held, this.heldToolDefaultSize(held))
      : this.heldToolDefaultPlacement(held, this.heldToolDefaultSize(held));
    held.x += p.facing * value.dx;
    held.y += value.dy;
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

  private rand(): number {
    this.rngState = (Math.imul(1664525, this.rngState) + 1013904223) >>> 0;
    return this.rngState / 0x100000000;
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
      target.alive = false;
      target.stunT = 0;
      this.emitSound('enemyDie');
    } else {
      this.emitSound('damage');
    }
  }

  update(dt: number) {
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
    this.stepExplosions(dt);
    // Snapshot render-interpolation positions before this physics step.
    // Count the impact step itself as the first protected frame.
    for (const actor of [...this.players, ...this.enemies]) {
      actor.prevX = actor.x;
      actor.prevY = actor.y;
      if (actor.impactInvincibilityFrames > 0) actor.impactInvincibilityFrames--;
    }
    for (const prop of this.props) { prop.prevX = prop.x; prop.prevY = prop.y; }
    for (const b of this.blood) { b.prevX = b.x; b.prevY = b.y; }
    this.prevCamX = this.camX;
    this.prevCamY = this.camY;
    const players = [...this.players].sort(byId);
    for (const p of players) this.stepPlayer(p, dt);
    for (const e of [...this.enemies].sort(byId)) this.stepEnemy(e, dt);
    for (const prop of [...this.props].sort(byId)) this.stepProp(prop, dt);
    for (const p of players) this.checkWhipHits(p);
    this.resolveBodyHits();
    this.resolveCavemanContact(players);
    for (const p of players) this.carryUpdate(p, dt);
    // Bodies expire at rest. Use the same rule for loose items by design.
    // A planted bomb keeps its independent damageSourceId.
    for (const entity of [...this.players, ...this.enemies, ...this.props]) {
      if (entity.ownerId != null && atRest(entity) && !this.isHeld(entity)) {
        this.assignOwner(entity, null, 'rest');
      }
    }
    this.stepBlood(dt);
    this.updateCamera(dt);
    this.sampleDebugFlightTraces();
    this.pressed.clear();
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
    return { w, h, solid };
  }

  private solidAt(tx: number, ty: number): boolean {
    if (tx < 0 || ty < 0 || tx >= this.level.w || ty >= this.level.h) return true;
    return this.level.solid[tx + ty * this.level.w] === 1;
  }

  // --- player ---

  private startWhip(p: PlayerState) {
    if (p.held) return;
    p.whipT = WHIP.duration;
    p.whipCd = WHIP.cooldown;
    p.whipHits.clear();
    this.emitSound('whip');
  }

  private tickWhip(p: PlayerState, dt: number) {
    if (p.whipT > 0) {
      p.whipT = Math.max(0, p.whipT - dt);
    } else if (p.whipCd > 0) {
      p.whipCd = Math.max(0, p.whipCd - dt);
    }
  }

  private stepPlayer(p: PlayerState, dt: number) {
    if (this.isHeld(p)) return;
    if (!p.alive) {
      // Death disables controls. Body motion still uses the actor's profile.
      this.stepIncapacitatedBody(p, dt);
      return;
    }
    if (!p.human || this.thrownEntities.has(p)) {
      // Dummy and NPC share body integration with the caveman.
      this.stepIncapacitatedBody(p, dt);
      return;
    }
    if (p.noGrabT > 0) p.noGrabT -= dt;
    this.tickStun(p, dt);
    const canControl = p.stunT === 0;

    if (!canControl) {
      p.hanging = false;
      this.tickWhip(p, dt);
      p.animT += dt;
      this.stepBody(p, dt);
      return;
    }

    this.tickWhip(p, dt);

    if (p.hanging) {
      this.stepHanging(p, dt, canControl);
      return;
    }

    const wasCrouching = p.onGround && p.crouching;
    const bombPressed = p.human && canControl && p.whipT <= 0 && this.pressed.has('KeyK');
    let dir = 0;
    if (p.human && canControl) {
      dir = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);

      // Crouch: S on ground crouches immediately; releasing S stands if room.
      if (p.onGround && this.keys.has('KeyS')) {
        p.crouching = true;
        p.h = CROUCH_H;
      } else if (p.crouching && this.canStand(p)) {
        p.crouching = false;
        p.h = STAND_H;
      }

      if (p.id === this.players[0].id) {
        if (this.heldItemToolEnabled) {
          this.updateHeldItemTool(p);
        }
      }
      // Resolve the held pose before release input. Throws and put-downs begin
      // at the same position that was shown in the player's hands this frame.
      if (p.held) this.positionHeld(p, p.held);

      // S + J on ground carries or puts down; J while holding throws.
      if (p.whipT <= 0 && this.pressed.has('KeyJ')) {
        const heldCrate = p.held && 'kind' in p.held && p.held.kind === 'crate' ? p.held : null;
        if (heldCrate && this.keys.has('KeyW')) {
          heldCrate.alive = false;
          p.held = null;
        } else if (heldCrate) {
          const direction = Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'));
          if (direction !== 0) {
            p.facing = direction as 1 | -1;
            this.throwHeld(p);
          } else {
            this.putDown(p, true);
          }
        } else if (!wasCrouching && p.onGround && this.keys.has('KeyS') && p.held?.kind === 'rock') {
          // Simultaneous down + throw is forward. Already crouched still puts down.
          this.throwHeld(p);
        } else if (p.crouching && p.onGround) {
          if (this.keys.has('KeyS')) this.tryCarry(p);
          else if (p.held) this.throwHeld(p);
          else this.tryCarry(p);
        } else if (p.held) {
          this.throwHeld(p);
        } else if (!p.crouching && p.whipCd <= 0) {
          this.startWhip(p);
        }
      }

      this.updateLook(p, dt);
    } else {
      p.lookUp = false;
      p.lookUpT = 0;
    }

    // Jump: edge-triggered, grounded only. Same height from crouch.
    // Press frame sets vy but does not move vertically.
    let jumped = false;
    if (p.human && canControl && this.pressed.has('Space') && p.onGround) {
      p.vy = -JUMP_V;
      p.jumping = true;
      jumped = true;
      this.emitSound('jump');
      if (p.crouching && this.canStand(p)) {
        p.crouching = false;
        p.h = STAND_H;
      }
    } else {
      p.vy = Math.min(p.vy + GRAVITY_PX * dt, MAX_FALL_PX);
    }

    if (p.human) {
      if (p.flingT > 0) {
        p.flingT = Math.max(0, p.flingT - dt);
        p.vx = p.flingVx;
      } else {
        const walking = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
        const speed = p.crouching ? CRAWL_PX : walking ? WALK_PX : RUN_PX;
        p.vx = dir * speed;
      }
      // No turning around while whipping.
      if (dir !== 0 && p.whipT <= 0) p.facing = dir as 1 | -1;
    }

    p.animT = !p.onGround || dir !== 0 || p.lookUp ? p.animT + dt : 0;

    // X axis
    p.x += p.vx * dt;
    const hitWall = this.collideX(p);
    if (!p.human && hitWall) p.vx = 0;

    // Y axis — skipped on the jump-press frame (vy is set but no move yet).
    p.onGround = false;
    if (!jumped) {
      p.y += p.vy * dt;
      this.collideY(p);
    }

    // Variable jump: each frame spent rising without Space held damps the
    // stored vy by jumpCutPerFrame, applied after this frame's move.
    if (p.jumping && p.vy < 0 && !this.keys.has('Space')) p.vy *= JUMP_CUT;
    if (p.onGround) p.jumping = false;

    // Zero landing delay: if Space was pressed on the exact frame the player landed, jump immediately.
    if (!jumped && p.human && canControl && this.pressed.has('Space') && p.onGround) {
      p.vy = -JUMP_V;
      p.jumping = true;
      p.onGround = false;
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
    if (bombPressed) this.throwNewBomb(p, wasCrouching && this.keys.has('KeyS') ? 'place' : 'throw');
  }

  private stepHanging(p: PlayerState, dt: number, allowControls = true) {
    p.vx = 0;
    p.vy = 0;
    p.jumping = false; // ledge hangs and whip-flings are not jumps
    if (allowControls && p.human && this.pressed.has('KeyK')) {
      this.throwNewBomb(p, 'hang');
      return;
    }
    if (allowControls && p.human && this.pressed.has('KeyJ') && p.held) {
      this.throwHeld(p, true);
      return;
    }
    if (allowControls && p.human && this.pressed.has('KeyJ') && p.whipCd <= 0 && p.whipT <= 0) {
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
    if (allowControls && p.human && this.pressed.has('Space')) {
      p.hanging = false;
      if (this.keys.has('KeyS')) {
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
    if (entity.ownerId === id) return;
    entity.ownerId = id;
    if (this.impactDebug.enabled) this.impactDebug.record(entity, `${reason} → owner ${id ?? 'none'}`);
  }

  private transferOwner(entity: Projectile, source: Projectile, reason: 'blast' | 'impact' | 'body impact') {
    const id = source.kind === 'bomb' && reason === 'blast'
      ? source.damageSourceId ?? source.ownerId : source.ownerId;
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
        this.damagePlayer(p, contact.damage, x, y, dir);
        p.vx = dir * velocityPx(contact.knockbackXTilesPerFrame);
        p.vy = -velocityPx(contact.upTilesPerFrame);
        p.onGround = false;
        p.impactInvincibilityFrames = contact.invincibilityFrames;
        if (p.alive) p.stunT = Math.max(p.stunT, contact.stunFrames * FIXED_DT);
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
    // Active patrols, loose breakables and unmeasured corpses retain the old response.
    const wasOnGround = body.onGround;
    body.vy = Math.min(body.vy + GRAVITY_PX * dt, MAX_FALL_PX);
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
      let decel = body.onGround ? GROUND_FRICTION_PX : AIR_DRAG_PX;
      if (body.kind === 'pot' || body.kind === 'crate') {
        this.resolveProjectileContacts(body, body.vx, body.vy);
        const loose = CONFIG.objectPhysics[body.kind].loose;
        decel = (body.onGround ? loose.groundFrictionTilesPerSec2 : loose.airDragTilesPerSec2) * TILE;
      }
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
    if (this.isHeld(e)) return;
    if (!e.alive || e.stunT > 0) {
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

  private stepProp(prop: PropState, dt: number) {
    if (!prop.alive) return;
    if (prop.kind === 'bomb') {
      if (this.justCreatedBombs.delete(prop)) {
        this.justReleasedPutdowns.delete(prop);
        return;
      }
      if (this.stepBombFuse(prop, dt)) return;
    }
    if (this.isHeld(prop)) return;
    if (this.justReleasedPutdowns.has(prop)) {
      this.justReleasedPutdowns.delete(prop);
      return;
    }
    const previousX = prop.x;
    this.stepBody(prop, dt);
    if (prop.kind === 'bomb') {
      prop.rotation = (prop.rotation ?? 0) +
        (prop.x - previousX) / (CONFIG.bomb.rotationRadiusTiles * TILE);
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

  private stepProjectile(body: Projectile, spec: ReturnType<typeof projectileProfile>, dt: number, state?: ThrownState) {
    const friction = velocityPx(spec.friction) * (dt / FIXED_DT);
    const wasOnGround = body.onGround;
    body.vy = Math.min(body.vy + GRAVITY_PX * dt, MAX_FALL_PX);
    if (this.impactDebug.enabled) this.impactDebug.afterGravity(body, FIXED_DT);
    if (this.bounceFriction.delete(body) || (wasOnGround && spec.weightedBounce)) {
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
      this.markDebugFlightImpact(body, 'wall');
      if (spec.breakOnImpact) {
        this.breakProjectile(body);
        return true;
      }
      body.vx = -body.vx * spec.wallElasticity * spec.elasticity;
    }
    body.onGround = false;
    body.y += body.vy * dt;
    this.collideY(body);
    if (!wasOnGround && body.onGround) {
      this.markDebugFlightImpact(body, 'floor');
    }
    const hitCeiling = impactVy < 0 && body.vy === 0;
    if (hitCeiling) this.impactDebug.record(body, 'ceiling');
    if (hitCeiling || (body.onGround && impactVy > 0)) {
      if (spec.breakOnImpact) {
        this.breakProjectile(body);
        return hitWall;
      }
      if (!hitCeiling && state) state.hasLanded = true;
      const retention = (hitCeiling ? spec.ceilingElasticity : spec.floorElasticity)
        * spec.elasticity * (spec.weightedBounce ? spec.weight : 1);
      const cutoff = spec.weightedBounce ? velocityPx(CONFIG.bounceCutoff) : spec.minBounceVyTilesPerSec * TILE;
      // The high downward K trajectory rebounds on its second floor hit at exactly 0.105.
      const canBounce = body.kind === 'bomb' && !hitCeiling
        ? impactVy >= cutoff : Math.abs(impactVy) > cutoff;
      if ((hitCeiling || !wasOnGround) && canBounce && retention > 0 &&
          (hitCeiling || !state || state.bounceCount < spec.maxBounces)) {
        body.vy = -Math.sign(impactVy) * Math.min(Math.abs(impactVy) * retention, spec.maxBounceVyTilesPerSec * TILE);
        body.onGround = false;
        if (!hitCeiling) {
          if (spec.weightedBounce) this.bounceFriction.add(body);
          if (state) state.bounceCount++;
        }
      }
    }

    if (body.onGround && !spec.weightedBounce) body.vx = approachZero(body.vx, friction);
    if ('hp' in body) this.queueBodyHit(body, false, impactVx, impactVy);
    else this.resolveProjectileContacts(body, impactVx, impactVy, state);
    if (atRest(body)) {
      this.thrownEntities.delete(body);
      this.tossedPutdowns.delete(body);
    }
    return hitWall;
  }

  private breakProjectile(body: Projectile) {
    body.alive = false;
    this.thrownEntities.delete(body);
    this.emitSound(body.kind === 'crate' ? 'crateBreak' : 'potBreak');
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

  private resolveProjectileContacts(
    body: Projectile,
    impactVx: number,
    impactVy: number,
    state?: ThrownState,
    launched = false,
  ) {
    const spec = projectileProfile(body);
    const impact = 'impact' in spec ? spec.impact : null;
    const rules = impact ?? CONFIG.bomb.contact;
    // Only the projectile's current velocity qualifies a hit, including after landing.
    const dangerous = Math.abs(impactVx) > velocityPx(rules.minVxTilesPerFrame) ||
      Math.abs(impactVy) > velocityPx(rules.minVyTilesPerFrame);
    let contacts = this.impactContacts.get(body);
    if (!dangerous && !contacts?.size && !state) return;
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
      const held = this.isHeld(target);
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
    const thrower = !isBody && state ? this.players.find(player => player.id === state.throwerId) : undefined;
    // Do not sweep the initial overlap back into a hit on the separation tick.
    const clearedBeforeStep = state?.throwerCleared;
    let throwerApproached = false;
    if (thrower && state) {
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
      if (!state.throwerCleared && !overlaps(hitbox, throwerBox) && movingAway) {
        state.throwerCleared = true;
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
        const bomb = prop.kind === 'bomb';
        if (!prop.alive || !enter(prop, bomb ? !state.hasLanded : body.vx !== 0 || body.vy !== 0)) continue;
        if (this.impactDebug.enabled) this.impactDebug.record(body, `→ ${prop.kind}#${prop.id}`);
        if (bomb) {
          prop.vx = body.vx * BODY.bombPushSpeedScale;
          prop.vy = -BODY.bombPushUpTilesPerSecond * TILE;
        } else {
          prop.vx = body.vx * BODY.propPushSpeedScale;
          prop.vy = -velocityPx(BODY.propPushUpTilesPerFrame);
          // An overlap that predates the push is part of this contact.
          // The normal separation check re-arms a later return to the thrower.
          const player = this.players.find(p => p.id === state.throwerId);
          if (player && player.id === body.ownerId && overlaps(
            { x: prop.x, y: prop.y - prop.h, w: prop.w, h: prop.h },
            { x: player.x, y: player.y - player.h, w: player.w, h: player.h },
          )) this.suppressReturnContact(prop, player);
        }
        prop.onGround = false;
        this.bounceFriction.delete(prop);
        this.transferOwner(prop, body, 'body impact');
        this.suppressReturnContact(prop, body);
        this.tossedPutdowns.delete(prop);
        this.justReleasedPutdowns.delete(prop);
        this.startDebugFlightTrace(prop);
      }
    }
  }

  // The struck body must not immediately hit the projectile that launched it.
  private suppressReturnContact(target: Projectile, source: Projectile) {
    let contacts = this.impactContacts.get(target);
    if (!contacts) {
      contacts = new Set();
      this.impactContacts.set(target, contacts);
    }
    contacts.add(source.id);
  }

  private launchFromImpact(target: PlayerState | EnemyState, source: Projectile) {
    if (!target.vx && !target.vy) return;
    this.transferOwner(target, source, 'impact');
    this.bounceFriction.delete(target);
    this.tossedPutdowns.delete(target);
    this.justReleasedPutdowns.delete(target);
    if (isImpactBody(source) || this.thrownEntities.has(target)) this.suppressReturnContact(target, source);
    this.queueBodyHit(target, true);
  }

  private applyProjectileImpact(
    target: PlayerState | EnemyState,
    body: Projectile,
    hitbox: Rect,
    vx: number,
    impact: ObjectImpact | null,
    isThrower: boolean,
  ) {
    if (!target.alive && target.kind !== 'dummy') {
      this.pushThrownCorpse(target, vx, impact);
      this.launchFromImpact(target, body);
      return;
    }
    // Direct bomb impacts retain their original damage, stun and fixed impulse.
    if (target.alive && target.impactInvincibilityFrames > 0) return;
    const damage = impact?.damage ?? CONFIG.throwing.damage;
    const dir = vx < 0 ? -1 : 1;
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

    if (impact) {
      target.vx = vx * impact.knockbackXScale;
      target.vy = -velocityPx(impact.knockbackUpTilesPerFrame);
    } else {
      target.vx = dir * Math.sqrt(2 * AIR_DRAG_PX * CONFIG.throwing.knockbackDistanceTiles * TILE);
      target.vy = -Math.sqrt(2 * GRAVITY_PX * CONFIG.throwing.knockbackHeightTiles * TILE);
    }
    if (target.vy !== 0) target.onGround = false;
    if (!target.alive) {
      this.launchFromImpact(target, body);
      return;
    }

    target.impactInvincibilityFrames = (impact ?? CONFIG.bomb.contact).invincibilityFrames;
    if (impact) {
      if (impact.stunFrames > 0) target.stunT = impact.stunFrames * FIXED_DT;
    } else {
      target.stunT = isThrower ? CONFIG.throwing.throwerStunSeconds : WHIP.stunDuration;
    }
    if ('charging' in target) {
      target.charging = false;
    } else if (isThrower || (impact && target.human && impact.stunFrames > 0)) {
      target.hanging = false;
      target.jumping = false;
      this.dropHeldAfterThrownHit(target);
    }
    this.launchFromImpact(target, body);
  }

  private pushThrownCorpse(
    corpse: { x: number; y: number; w: number; h: number; vx: number; vy: number; onGround: boolean },
    thrownVx: number,
    impact: ObjectImpact | null,
  ) {
    corpse.vx = thrownVx * (impact?.corpseKnockbackXScale ?? CONFIG.throwing.corpsePushSpeedScale);
    corpse.vy = -CONFIG.throwing.corpsePushUpVyTilesPerSecond * TILE;
    corpse.onGround = false;
  }

  private dropHeldAfterThrownHit(target: PlayerState) {
    const held = target.held;
    if (!held) return;
    target.held = null;
    held.prevX = held.x;
    held.prevY = held.y;
    held.vx = 0;
    held.vy = 0;
    held.onGround = false;
    this.tossedPutdowns.delete(held);
    this.thrownEntities.delete(held);
    this.justReleasedPutdowns.add(held);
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
    const dx = target.x + target.w / 2 - (attacker.x + attacker.w / 2);
    const dir = dx === 0 ? attacker.facing : dx < 0 ? -1 : 1;
    const speed = velocityPx(WHIP.impulseTilesPerFrame * projectileProfile(target).weight);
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
    if (!target.alive || target.stunT > 0) {
      // Corpses and already-stunned targets only receive a push.
      this.queueBodyHit(target, true);
      this.emitSound('whipHit');
      return;
    }
    // Players & dummy: the whip only stuns — never damage, blood, or death.
    if ('human' in target) {
      target.stunT = WHIP.playerStunFrames * FIXED_DT;
      this.queueBodyHit(target, true);
      this.emitSound('whipHit');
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
      target.stunT = WHIP.stunDuration;
      this.emitSound('whipHit');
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

    // Props: break pots/crates, push loose rocks (never spray blood).
    for (const prop of this.props) {
      if (!prop.alive || attacker.whipHits.has(prop.id) || this.isHeld(prop)) continue;
      if (!overlaps(box, { x: prop.x, y: prop.y - prop.h, w: prop.w, h: prop.h })) continue;
      attacker.whipHits.add(prop.id);
      if (prop.kind === 'pot') {
        prop.alive = false;
        this.emitSound('potBreak');
      } else if (prop.kind === 'crate') {
        prop.alive = false;
        this.emitSound('crateBreak');
      } else {
        this.applyWhipImpulse(prop, attacker);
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

  private tryCarry(p: PlayerState) {
    if (p.held) {
      this.putDown(p);
    } else {
      this.pickUp(p);
    }
  }

  private pickUp(p: PlayerState) {
    const prect = { x: p.x, y: p.y - p.h, w: p.w, h: p.h };
    const pcx = p.x + p.w / 2;
    const pcy = p.y - p.h / 2;
    const candidates: Array<PropState | EnemyState | PlayerState> = [];
    const consider = (e: PropState | EnemyState | PlayerState, eligible: boolean) => {
      if (!eligible || this.isHeld(e) || e === p) return;
      if (overlaps(prect, { x: e.x, y: e.y - e.h, w: e.w, h: e.h })) candidates.push(e);
    };
    // Props: pot, crate, rock. Corpses and stunned cavemen can be carried;
    // an awake hostile caveman cannot. The dummy can be carried in any state.
    for (const prop of this.props) consider(prop, prop.alive);
    for (const e of this.enemies) consider(e, !e.alive || e.stunT > 0);
    for (const t of this.players) consider(t, t.kind === 'dummy' || isImpactBody(t));
    let best: PropState | EnemyState | PlayerState | null = null;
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
    this.emitSound('hp' in best ? 'pickupBody'
      : best.kind === 'rock' ? 'pickupRock'
      : best.kind === 'pot' ? 'pickupPot'
      : best.kind === 'crate' ? 'pickupCrate'
      : 'pickupBomb');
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

  // Release precedes this tick's jump and player movement. The projectile
  // takes its first gravity step on the next update, before displacement.
  private launch(p: PlayerState, item: Projectile, fromHang: boolean) {
    this.emitSound('throw');
    const down = this.keys.has('KeyS') && !p.onGround;
    const up = this.keys.has('KeyW') && !down;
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
      const running = (this.keys.has('KeyA') || this.keys.has('KeyD')) &&
        !(this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'));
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

  private throwHeld(p: PlayerState, fromHang = false) {
    const held = p.held;
    if (!held) return;
    const isBody = 'hp' in held;
    this.launch(p, held, fromHang);
    if ('human' in held && held.kind === 'dummy' && held.alive) {
      held.stunT = CONFIG.throwing.body.dummyRecoveryStunSeconds;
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
    this.startDebugFlightTrace(held);
    // Players run in ID order before props and enemies. A held player
    // already visited this tick must be free to move on the next tick.
    if (!('human' in held) || held.id > p.id) this.justReleasedPutdowns.add(held);
    p.held = null;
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
    if (mode === 'hang') {
      this.launch(p, bomb, true);
    } else {
      if (!place) this.emitSound('throw');
      const vy = this.keys.has('KeyS') ? launch.down : this.keys.has('KeyW') ? launch.up : launch.forward;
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
    this.detonateBomb(bomb);
    this.explosions.push({ x: bomb.x + bomb.w / 2, y: bomb.y - bomb.h / 2, age: 0 });
    this.emitSound('bombExplode');
    return true;
  }

  // Official blast: square region +-blastRadiusTiles around the bomb centre
  // (ENT_TYPE_FX_EXPLOSION is 4x4 tiles; "radius ~2 tiles in all directions").
  // Border tiles are FLOOR_BORDERTILE-equivalent bedrock and never break.
  private detonateBomb(bomb: PropState) {
    const cx = bomb.x + bomb.w / 2;
    const cy = bomb.y - bomb.h / 2;
    const r = CONFIG.bomb.blastRadiusTiles * TILE;
    const blast = { x: cx - r, y: cy - r, w: r * 2, h: r * 2 };
    const tx0 = Math.max(1, Math.floor(blast.x / TILE));
    const tx1 = Math.min(this.level.w - 2, Math.floor((blast.x + blast.w) / TILE));
    const ty0 = Math.max(1, Math.floor(blast.y / TILE));
    const ty1 = Math.min(this.level.h - 2, Math.floor((blast.y + blast.h) / TILE));
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (overlaps(blast, { x: tx * TILE, y: ty * TILE, w: TILE, h: TILE })) {
          this.level.solid[tx + ty * this.level.w] = 0;
        }
      }
    }
    const knock = (e: Projectile, alive: boolean) => {
      const box = { x: e.x, y: e.y - e.h, w: e.w, h: e.h };
      if (!overlaps(blast, box)) return;
      const impulse = CONFIG.bomb.blastImpulse;
      const dx = (e.x + e.w / 2 - cx) / TILE;
      // Treat a common floor as level even for different collider heights.
      // Otherwise use centre distance. Keep the original square hit test.
      const dy = e.y === bomb.y ? 0 : (e.y - e.h / 2 - cy) / TILE;
      const distance = Math.hypot(dx, dy);
      const speed = Math.max(0, impulse.distanceOrigin - distance) / impulse.divisor;
      e.vx = (dx < 0 ? -1 : 1) * velocityPx(speed);
      const kind = e.kind === 'player' ? 'dummy' : e.kind;
      // Only the level one-tile separation was measured. Avoid extending
      // this vertical sample to a different distance or elevation.
      const sampled = Math.abs(dy) < 1e-9 && Math.abs(distance - impulse.sampleDistance) < 1e-9 &&
        (kind === 'rock' || kind === 'caveman' || kind === 'dummy');
      e.vy = sampled ? -velocityPx(impulse.upAtSample[kind]) : -impulse.fallbackUpTilesPerSecond * TILE;
      e.onGround = false;
      this.bounceFriction.delete(e);
      this.transferOwner(e, bomb, 'blast');
      if (alive) this.blastDamageEntity(e);
      this.queueBodyHit(e, true);
    };
    for (const p of this.players) knock(p, p.alive);
    for (const e of this.enemies) knock(e, e.alive);
    for (const prop of this.props) if (prop !== bomb) knock(prop, false);
  }

  private blastDamageEntity(e: { x: number; y: number; w: number; h: number }) {
    if ('human' in e) {
      this.damagePlayer(e as PlayerState, CONFIG.bomb.blastDamage, e.x + e.w / 2, e.y - e.h / 2);
      return;
    }
    const enemy = e as EnemyState;
    enemy.hp = Math.max(0, enemy.hp - CONFIG.bomb.blastDamage);
    if (enemy.hp === 0) {
      enemy.alive = false;
      enemy.stunT = 0;
      this.emitSound('enemyDie');
    }
  }

  private stepExplosions(dt: number) {
    const duration = CONFIG.bomb.explosionFrameCount * CONFIG.bomb.explosionFrameIntervalUpdates * FIXED_DT;
    for (let index = this.explosions.length - 1; index >= 0; index--) {
      const explosion = this.explosions[index];
      explosion.age += dt;
      if (explosion.age >= duration) this.explosions.splice(index, 1);
    }
  }

  private putDown(p: PlayerState, noSideThrow = false) {
    const e = p.held;
    if (!e) return;
    const isTossedPutdown =
      ('kind' in e && (e.kind === 'rock' || e.kind === 'dummy')) ||
      'charging' in e;
    const centered = p.x + p.w / 2 - e.w / 2;
    const front = p.facing > 0 ? p.x + p.w + CARRY_GAP_PX : p.x - CARRY_GAP_PX - e.w;
    const behind = p.facing > 0 ? p.x - CARRY_GAP_PX - e.w : p.x + p.w + CARRY_GAP_PX;
    const tossReleaseX = p.x + p.w / 2 + p.facing * CONFIG.putDownRock.releaseForwardTiles * TILE - e.w / 2;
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
        this.justReleasedPutdowns.add(e);
      } else if (noSideThrow) {
        this.justReleasedPutdowns.add(e);
      }
      this.startDebugFlightTrace(e);
      // Putting down an awake friendly (dummy) stuns it briefly; a stunned one
      // keeps its remaining stun, corpses stay dead.
      if ('human' in e && e.kind === 'dummy' && e.alive && e.stunT === 0) {
        e.stunT = CARRY.putdownStun;
      }
      p.held = null;
      return;
    }
    // No clear spot at held height: keep holding.
  }

  private carryUpdate(p: PlayerState, dt: number) {
    const held = p.held;
    if (!held) return;
    // The carrier died: the item drops and resumes normal physics.
    if (!p.alive || !p.human) {
      p.held = null;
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
    p.h = STAND_H;
    p.crouching = false;
    p.y = ledgeTopY + CONFIG.player.ledgeHangDepthTiles * TILE;
    p.x = sign > 0 ? tx * TILE - p.w : (tx + 1) * TILE;
    p.vx = 0;
    p.vy = 0;
    p.onGround = false;
    p.hanging = true;
    p.hangDir = sign as 1 | -1;
    p.facing = sign as 1 | -1;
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
    const still = !this.keys.has('KeyA') && !this.keys.has('KeyD');
    const canLook = p.onGround && still;
    const up = canLook && !p.crouching && this.keys.has('KeyW');
    const down = canLook && p.crouching && this.keys.has('KeyS');
    p.lookUp = up;
    p.lookUpT = up ? p.lookUpT + dt : 0;

    this.lookDir = up ? -1 : down ? 1 : 0;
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

  private updateCamera(dt: number) {
    const p = this.players[0];
    const cx = p.x + p.w / 2;
    // Standing-height center: the crouch hitbox must not move the camera.
    const cy = p.y - STAND_H / 2;
    this.camX = this.clampCam(cx - VIEW_W / 2, LEVEL_W - VIEW_W);

    // Look up/down pan: glides toward target, returns on release/move/jump.
    const target = this.lookT >= CONFIG.lookDelay
      ? this.lookDir * CONFIG.lookPanTiles
      : 0;
    const step = PAN_SPEED_TILES * dt;
    const d = target - this.lookPan;
    this.lookPan += Math.max(-step, Math.min(step, d));

    // Clamp the follow position first, then add the look offset and clamp
    // again — the pan keeps its full distance until it reaches the level edge.
    const baseY = this.clampCam(cy - VIEW_H / 2, LEVEL_H - VIEW_H);
    this.camY = this.clampCam(
      baseY + this.lookPan * TILE,
      LEVEL_H - VIEW_H,
    );
  }
}
