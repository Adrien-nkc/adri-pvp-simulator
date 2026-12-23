import { CONFIG } from './config';
import {
  TILE,
  PLAYER_W,
  PLAYER_H,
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

interface ThrownState {
  throwerId: number;
  hitIds: Set<number>;
  bounceCount: number;
  body: boolean;
  throwerCleared: boolean;
}

export interface DebugFlightTracePoint {
  x: number;
  y: number;
}

export interface DebugFlightTracePath {
  points: DebugFlightTracePoint[];
  impacts: DebugFlightTracePoint[];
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
const JUMP_CUT = CONFIG.player.jumpCutPerFrame;
const PAN_SPEED_TILES = CONFIG.lookPanTiles / CONFIG.lookPanTime; // tiles/sec glide
const NO_GRAB_T = CONFIG.noGrabTime;
const GROUND = CONFIG.groundTopRow;
const WHIP = CONFIG.whip;
const GROUND_FRICTION_PX = WHIP.groundFriction * TILE;
const AIR_DRAG_PX = WHIP.airDrag * TILE;
const KB_GROUND_V = Math.sqrt(2 * GROUND_FRICTION_PX * WHIP.knockbackGroundTiles * TILE);
const KB_AIR_V = Math.sqrt(2 * AIR_DRAG_PX * WHIP.knockbackAirTiles * TILE);
const KB_POP_VY = Math.sqrt(2 * GRAVITY_PX * WHIP.knockbackHeightTiles * TILE);
const ROCK_PUSH_V = WHIP.rockPushSpeed * TILE;
const BLOOD = CONFIG.blood;
const FLING_VX = WHIP.ledgeFlingVx * TILE;
const FLING_VY = WHIP.ledgeFlingVy * TILE;
const CAVEMAN_WALK_PX = CONFIG.cavemanWalkSpeed * TILE;
const CAVEMAN_CHARGE_PX = CONFIG.cavemanChargeSpeed * TILE;
const CAVEMAN_ELASTICITY = CONFIG.cavemanElasticity;
const CAVEMAN_BOUNCE_MIN_VY = CONFIG.cavemanBounceMinVy * TILE;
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
    charging: false,
    animT: 0,
  };
}

function makeProp(id: number, kind: PropKind, x: number, y: number): PropState {
  const size =
    kind === 'pot' ? WHIP.potSizeTiles :
    kind === 'crate' ? WHIP.crateSizeTiles :
    WHIP.rockSizeTiles;
  return {
    id, kind,
    x, y,
    prevX: x, prevY: y,
    vx: 0, vy: 0,
    w: size * TILE,
    h: size * TILE,
    onGround: false,
    alive: true,
  };
}

export class Engine {
  readonly level: Level;
  readonly players: PlayerState[];
  readonly enemies: EnemyState[];
  readonly props: PropState[];
  readonly blood: BloodParticle[] = [];
  readonly viewW = VIEW_W;
  readonly viewH = VIEW_H;
  camX = 0;
  camY = 0;
  prevCamX = 0;
  prevCamY = 0;

  private readonly keys = new Set<string>();
  private readonly pressed = new Set<string>(); // edge-triggered, cleared each update
  private readonly soundQueue: SoundEvent[] = [];
  private readonly tossedPutdowns = new WeakSet<object>();
  private readonly justReleasedPutdowns = new WeakSet<object>();
  private readonly thrownEntities = new WeakMap<object, ThrownState>();
  private readonly thrownHitStunnedPlayers = new WeakSet<PlayerState>();
  // Temporary T-key flight trace. Keep all trace bookkeeping here so it can be removed as one block.
  private debugFlightTraceEnabled = false;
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

  get flightTracePaths(): readonly DebugFlightTracePath[] {
    return this.debugFlightTracePaths;
  }

  drawDebugFlightTrace(ctx: CanvasRenderingContext2D) {
    if (!this.debugFlightTraceEnabled) return;
    const colors = ['#ffd166', '#70e1d1', '#ff8fab'];
    ctx.save();
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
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

  private markDebugFlightImpact(entity: object, x: number, y: number) {
    if (!this.debugFlightTraceEnabled) return;
    const path = this.activeDebugFlightTraces.get(entity);
    if (path) path.impacts.push({ x, y });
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
    }
  }

  update(dt: number) {
    if (this.pressed.has('KeyT')) {
      this.debugFlightTraceEnabled = !this.debugFlightTraceEnabled;
      this.debugFlightTracePaths.length = 0;
      this.activeDebugFlightTraces.clear();
    }
    // Snapshot render-interpolation positions before this physics step.
    for (const p of this.players) { p.prevX = p.x; p.prevY = p.y; }
    for (const e of this.enemies) { e.prevX = e.x; e.prevY = e.y; }
    for (const prop of this.props) { prop.prevX = prop.x; prop.prevY = prop.y; }
    for (const b of this.blood) { b.prevX = b.x; b.prevY = b.y; }
    this.prevCamX = this.camX;
    this.prevCamY = this.camY;
    for (const p of this.players) this.stepPlayer(p, dt);
    for (const e of this.enemies) this.stepEnemy(e, dt);
    for (const prop of this.props) this.stepProp(prop, dt);
    for (const p of this.players) this.carryUpdate(p, dt);
    for (const p of this.players) this.checkWhipHits(p);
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
    if (!p.alive) {
      // Corpses stay in the level and use the exact same physics as caveman corpses.
      if (p.kind !== 'player' && !this.isHeld(p)) this.stepIncapacitatedBody(p, dt);
      return;
    }
    if (!p.human) {
      // Dummy / NPC uses the exact same physics & stun tick as caveman.
      if (!this.isHeld(p)) this.stepIncapacitatedBody(p, dt);
      return;
    }
    if (p.noGrabT > 0) p.noGrabT -= dt;
    if (p.stunT > 0) {
      p.stunT = Math.max(0, p.stunT - dt);
      if (this.thrownHitStunnedPlayers.has(p) && p.stunT < 1e-9) p.stunT = 0;
      if (p.stunT === 0) this.emitSound('stunWake');
    }
    const thrownHitStun = this.thrownHitStunnedPlayers.has(p);
    if (thrownHitStun && p.stunT === 0) this.thrownHitStunnedPlayers.delete(p);
    const canControl = p.stunT === 0;

    if (thrownHitStun && !canControl) {
      p.hanging = false;
      this.tickWhip(p, dt);
      p.animT += dt;
      this.stepBody(p, dt, { bounceElasticity: CAVEMAN_ELASTICITY });
      return;
    }

    this.tickWhip(p, dt);

    if (p.hanging) {
      this.stepHanging(p, dt, canControl);
      return;
    }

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

      // S + J on ground carries or puts down; J while holding throws.
      if (p.whipT <= 0 && this.pressed.has('KeyJ')) {
        if (p.crouching && p.onGround) {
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
  }

  private stepHanging(p: PlayerState, dt: number, allowControls = true) {
    p.vx = 0;
    p.vy = 0;
    p.jumping = false; // ledge hangs and whip-flings are not jumps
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
        // Jump up from the hang.
        p.vy = -JUMP_V;
        p.jumping = true;
        this.emitSound('jump');
      }
    }
    p.animT += dt;
  }

  // --- enemies & props ---

  private stepBody(
    body: { x: number; y: number; vx: number; vy: number; w: number; h: number; onGround: boolean },
    dt: number,
    options?: { applyFriction?: boolean; bounceElasticity?: number },
  ): boolean {
    if (this.justReleasedPutdowns.has(body)) {
      this.justReleasedPutdowns.delete(body);
      return false;
    }
    if (this.tossedPutdowns.has(body)) return this.stepPutDownToss(body, dt);
    const thrown = this.thrownEntities.get(body);
    if (thrown) return this.stepThrown(body, thrown, dt);
    const applyFriction = options?.applyFriction ?? true;
    const bounce = options?.bounceElasticity ?? 0;
    const wasOnGround = body.onGround;
    body.vy = Math.min(body.vy + GRAVITY_PX * dt, MAX_FALL_PX);
    body.x += body.vx * dt;
    const hitWall = this.collideX(body);
    if (hitWall) this.markDebugFlightImpact(body, body.x + body.w / 2, body.y - body.h / 2);
    if (hitWall) body.vx = 0;
    const prevVy = body.vy;
    body.onGround = false;
    body.y += body.vy * dt;
    this.collideY(body);
    if (!wasOnGround && body.onGround) {
      this.markDebugFlightImpact(body, body.x + body.w / 2, body.y - body.h / 2);
    }
    if (bounce > 0 && !wasOnGround && body.onGround && prevVy > CAVEMAN_BOUNCE_MIN_VY) {
      // Official caveman floor bounce (elasticity 0.5) when falling/knocked back.
      body.vy = -prevVy * bounce;
      body.onGround = false;
    }
    if (applyFriction) {
      const decel = body.onGround ? GROUND_FRICTION_PX : AIR_DRAG_PX;
      body.vx = approachZero(body.vx, decel * dt);
    }
    return hitWall;
  }

  private stepIncapacitatedBody(
    body: { x: number; y: number; vx: number; vy: number; w: number; h: number; onGround: boolean; alive: boolean; stunT: number },
    dt: number,
  ) {
    const inThrownFlight = this.thrownEntities.has(body);
    if (body.alive && body.stunT > 0 && !inThrownFlight) {
      body.stunT = Math.max(0, body.stunT - dt);
      if (body.stunT === 0) this.emitSound('stunWake');
    }
    this.stepBody(body, dt, { bounceElasticity: CAVEMAN_ELASTICITY });
  }

  private stepEnemy(e: EnemyState, dt: number) {
    e.animT += dt;
    if (this.isHeld(e)) return;
    if (!e.alive || e.stunT > 0) {
      // Shared physics for dead/stunned bodies (matches dummy identically).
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
    if (!prop.alive || this.isHeld(prop)) return;
    if (this.justReleasedPutdowns.has(prop)) {
      this.justReleasedPutdowns.delete(prop);
      return;
    }
    this.stepBody(prop, dt);
  }

  private stepPutDownToss(body: { x: number; y: number; vx: number; vy: number; w: number; h: number; onGround: boolean }, dt: number): boolean {
    const rock = CONFIG.putDownRock;
    const frameScale = dt / FIXED_DT;
    const pxPerUpdatePerSecond = TILE / FIXED_DT;

    if (body.onGround) {
      body.vx = approachZero(
        body.vx,
        rock.groundFrictionTilesPerUpdate * pxPerUpdatePerSecond * frameScale,
      );
      body.x += body.vx * dt;
      const hitWall = this.collideX(body);
      if (hitWall) this.markDebugFlightImpact(body, body.x + body.w / 2, body.y - body.h / 2);
      if (hitWall) body.vx = 0;
      if (body.vx === 0) this.tossedPutdowns.delete(body);
      return hitWall;
    }

    // Velocities are stored in pixels/second; these increments reproduce the
    // measured per-update values at the engine's fixed 60 Hz step.
    body.vy += rock.gravityTilesPerUpdate * pxPerUpdatePerSecond * frameScale;
    body.x += body.vx * dt;
    const hitWall = this.collideX(body);
    if (hitWall) this.markDebugFlightImpact(body, body.x + body.w / 2, body.y - body.h / 2);
    if (hitWall) body.vx = 0;

    const impactVy = body.vy;
    body.onGround = false;
    body.y += body.vy * dt;
    this.collideY(body);
    if (body.onGround && impactVy > 0) {
      this.markDebugFlightImpact(body, body.x + body.w / 2, body.y - body.h / 2);
    }
    if (body.onGround && impactVy > 0) {
      const impactTilesPerUpdate = impactVy / pxPerUpdatePerSecond;
      if (impactTilesPerUpdate > rock.bounceImpactTilesPerUpdate) {
        body.vy = -impactVy * rock.bounceUpwardSpeedScale;
        body.vx *= rock.bounceHorizontalSpeedScale;
        body.onGround = false;
      }
    }
    return hitWall;
  }

  private stepThrown(body: { kind?: string; x: number; y: number; vx: number; vy: number; w: number; h: number; onGround: boolean; alive?: boolean }, state: ThrownState, dt: number): boolean {
    const spec = state.body ? CONFIG.throwing.body : CONFIG.throwing.rock;
    const wasOnGround = body.onGround;
    body.vy = Math.min(body.vy + GRAVITY_PX * dt, MAX_FALL_PX);
    body.x += body.vx * dt;
    const hitWall = this.collideX(body);
    if (hitWall) {
      this.markDebugFlightImpact(body, body.x + body.w / 2, body.y - body.h / 2);
      if (body.kind === 'pot') {
        this.breakThrownPot(body);
        return true;
      }
      body.vx = -body.vx * CONFIG.throwing.bounceElasticity;
    }
    // Preserve the direction at contact before floor friction can reduce vx to zero.
    const impactVx = body.vx;

    const impactVy = body.vy;
    body.onGround = false;
    body.y += body.vy * dt;
    this.collideY(body);
    if (!wasOnGround && body.onGround) {
      this.markDebugFlightImpact(body, body.x + body.w / 2, body.y - body.h / 2);
    }
    if (body.onGround && impactVy > 0) {
      if (body.kind === 'pot') {
        this.breakThrownPot(body);
        return hitWall;
      }
      if (state.bounceCount < spec.maxBounces) {
        body.vy = -impactVy * CONFIG.throwing.bounceElasticity;
        body.onGround = false;
        state.bounceCount++;
      }
    }

    if (body.onGround) {
      const frictionPxPerSecondSquared = CONFIG.throwing.floorFrictionTilesPerUpdate * TILE / FIXED_DT;
      body.vx = approachZero(body.vx, frictionPxPerSecondSquared * dt);
    }
    this.damageThrownTargets(body, state, impactVx);
    if (body.onGround && body.vx === 0) this.thrownEntities.delete(body);
    return hitWall;
  }

  private breakThrownPot(body: { alive?: boolean }) {
    body.alive = false;
    this.thrownEntities.delete(body);
    this.emitSound('potBreak');
  }

  private damageThrownTargets(
    body: { x: number; y: number; w: number; h: number; vx: number; vy: number },
    state: ThrownState,
    impactVx: number,
  ) {
    if (state.bounceCount > 0) return;
    const hitbox = { x: body.x, y: body.y - body.h, w: body.w, h: body.h };
    const pushDir = (impactVx < 0 ? -1 : 1) as 1 | -1;
    const thrower = this.players.find(player => player.id === state.throwerId);
    let throwerApproached = false;
    if (thrower && !state.throwerCleared) {
      const throwerBox = { x: thrower.x, y: thrower.y - thrower.h, w: thrower.w, h: thrower.h };
      const dx = body.x + body.w / 2 - (thrower.x + thrower.w / 2);
      const dy = body.y - body.h / 2 - (thrower.y - thrower.h / 2);
      const relativeMotion = dx * (body.vx - thrower.vx) + dy * (body.vy - thrower.vy);
      throwerApproached = relativeMotion < 0;
      if (!overlaps(hitbox, throwerBox) && relativeMotion > 0) state.throwerCleared = true;
    } else if (thrower) {
      const dx = body.x + body.w / 2 - (thrower.x + thrower.w / 2);
      const dy = body.y - body.h / 2 - (thrower.y - thrower.h / 2);
      throwerApproached = dx * (body.vx - thrower.vx) + dy * (body.vy - thrower.vy) < 0;
    }
    for (const player of this.players) {
      if (player.id === state.throwerId && !state.throwerCleared) continue;
      if (player.id === state.throwerId && !throwerApproached) continue;
      if (state.hitIds.has(player.id) || player.kind === 'npc' || this.isHeld(player)) continue;
      if (!overlaps(hitbox, { x: player.x, y: player.y - player.h, w: player.w, h: player.h })) continue;
      state.hitIds.add(player.id);
      if (!player.alive) {
        this.pushThrownCorpse(player, impactVx);
        continue;
      }
      this.damagePlayer(player, CONFIG.throwing.damage, body.x + body.w / 2, body.y - body.h / 2, pushDir);
      this.applyThrownKnockback(player, impactVx);
      if (player.alive) {
        player.stunT = player.id === state.throwerId
          ? CONFIG.throwing.throwerStunSeconds
          : WHIP.stunDuration;
      }
      if (player.id === state.throwerId && player.alive) {
        this.thrownHitStunnedPlayers.add(player);
        player.hanging = false;
        player.jumping = false;
        this.dropHeldAfterThrownHit(player);
      }
    }
    for (const enemy of this.enemies) {
      if (state.hitIds.has(enemy.id) || this.isHeld(enemy)) continue;
      const target = { x: enemy.x, y: enemy.y - enemy.h, w: enemy.w, h: enemy.h };
      if (!overlaps(hitbox, target)) continue;
      state.hitIds.add(enemy.id);
      if (!enemy.alive) {
        this.pushThrownCorpse(enemy, impactVx);
        continue;
      }
      enemy.hp = Math.max(0, enemy.hp - CONFIG.throwing.damage);
      this.applyThrownKnockback(enemy, impactVx);
      const hx = (Math.max(hitbox.x, target.x) + Math.min(hitbox.x + hitbox.w, target.x + target.w)) / 2;
      const hy = (Math.max(hitbox.y, target.y) + Math.min(hitbox.y + hitbox.h, target.y + target.h)) / 2;
      this.spawnBlood(hx, hy, pushDir);
      if (enemy.hp === 0) {
        enemy.alive = false;
        enemy.stunT = 0;
        this.emitSound('enemyDie');
      } else {
        enemy.stunT = WHIP.stunDuration;
        enemy.charging = false;
      }
    }
  }

  private applyThrownKnockback(
    target: { vx: number; vy: number; onGround: boolean },
    impactVx: number,
  ) {
    const pushDir = (impactVx < 0 ? -1 : 1) as 1 | -1;
    const speed = Math.sqrt(2 * AIR_DRAG_PX * CONFIG.throwing.knockbackDistanceTiles * TILE);
    const upSpeed = Math.sqrt(2 * GRAVITY_PX * CONFIG.throwing.knockbackHeightTiles * TILE);
    target.vx = pushDir * speed;
    target.vy = -upSpeed;
    target.onGround = false;
  }

  private pushThrownCorpse(
    corpse: { x: number; y: number; w: number; h: number; vx: number; vy: number; onGround: boolean },
    thrownVx: number,
  ) {
    const pushDir = (thrownVx < 0 ? -1 : 1) as 1 | -1;
    corpse.vx = pushDir * Math.abs(thrownVx) * CONFIG.throwing.corpsePushSpeedScale;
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

  private applyKnockback(
    target: { x: number; w: number; vx: number; vy: number; onGround: boolean },
    pushDir: 1 | -1,
  ): 1 | -1 {
    const speed = target.onGround ? KB_GROUND_V : KB_AIR_V;
    target.vx = pushDir * speed;
    target.vy = -KB_POP_VY;
    target.onGround = false;
    return pushDir;
  }

  private hitCharacter(
    attacker: PlayerState,
    target: { id: number; x: number; y: number; w: number; h: number; vx: number; vy: number; onGround: boolean; hp: number; alive: boolean; stunT: number; charging?: boolean },
    box: Rect,
  ) {
    if (attacker.whipHits.has(target.id)) return;
    if (this.isHeld(target)) return;
    const targetRect: Rect = { x: target.x, y: target.y - target.h, w: target.w, h: target.h };
    if (!overlaps(box, targetRect)) return;
    attacker.whipHits.add(target.id);
    this.tossedPutdowns.delete(target);
    this.justReleasedPutdowns.delete(target);
    // Knockback follows the whip's motion at contact: the back phase throws
    // targets backward (-facing), the forward phase throws them forward.
    // Width-independent, so the caveman and the dummy always match.
    const pushDir = (getWhipPhase(attacker) === 'back' ? -attacker.facing : attacker.facing) as 1 | -1;

    if (!target.alive) {
      // Corpse: can be pushed by the whip, no damage, no stun, no blood.
      this.applyKnockback(target, pushDir);
      this.emitSound('whipHit');
      return;
    }
    if (target.stunT > 0) {
      // Already-stunned: no damage, no new stun, no blood, still push.
      this.applyKnockback(target, pushDir);
      this.emitSound('whipHit');
      return;
    }
    // Amnesia: stunning resets charging hostility so caveman wakes up passive.
    if ('charging' in target) target.charging = false;
    this.applyKnockback(target, pushDir);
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
  }

  private checkWhipHits(attacker: PlayerState) {
    if (!attacker.alive || attacker.whipT <= 0) return;
    const box = getWhipBox(attacker);
    if (!box) return;
    const acx = attacker.x + attacker.w / 2;

    // Enemies (living and corpses)
    for (const e of this.enemies) {
      this.hitCharacter(attacker, e, box);
    }

    // Other actors (dummy mirrors caveman with 4 HP; NPCs take no damage or blood)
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
        const pcx = prop.x + prop.w / 2;
        const pushDir = pcx === acx ? attacker.facing : (pcx > acx ? 1 : -1);
        this.tossedPutdowns.delete(prop);
        this.justReleasedPutdowns.delete(prop);
        prop.vx = pushDir * ROCK_PUSH_V;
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
    for (const t of this.players) consider(t, t.kind === 'dummy');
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
    this.tossedPutdowns.delete(best);
    this.justReleasedPutdowns.delete(best);
    this.activeDebugFlightTraces.delete(best);
    p.held = best;
    best.vx = 0;
    best.vy = 0;
    if ('facing' in best) best.facing = p.facing;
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

  private throwHeld(p: PlayerState) {
    const held = p.held;
    if (!held) return;
    const isBody = 'human' in held || 'charging' in held;
    const running = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) &&
      (this.keys.has('KeyA') || this.keys.has('KeyD'));
    const jumping = p.jumping;
    const up = this.keys.has('KeyW');
    const rock = CONFIG.throwing.rock;
    const baseVx = up
      ? jumping ? (running ? rock.runJumpUpVx : rock.jumpUpVx) : rock.standUpVx
      : jumping ? (running ? rock.runJumpForwardVx : rock.jumpForwardVx)
        : running ? rock.runForwardVx : rock.standForwardVx;
    const bodyScale = isBody ? CONFIG.throwing.body.speedScale : 1;
    const heightScale = isBody ? CONFIG.throwing.body.heightScale : 1;
    held.vx = p.facing * baseVx * TILE * bodyScale + p.vx * bodyScale;
    held.vy = p.vy * heightScale - (up
      ? rock.upVy * TILE * heightScale
      : rock.forwardUpVy * TILE);
    if ('human' in held && held.kind === 'dummy' && held.alive) {
      held.stunT = CONFIG.throwing.body.dummyRecoveryStunSeconds;
    }
    held.prevX = held.x;
    held.prevY = held.y;
    held.onGround = false;
    this.thrownEntities.set(held, {
      throwerId: p.id,
      hitIds: new Set<number>([held.id]),
      bounceCount: 0,
      body: isBody,
      throwerCleared: false,
    });
    this.startDebugFlightTrace(held);
    this.justReleasedPutdowns.add(held);
    p.held = null;
  }

  private putDown(p: PlayerState) {
    const e = p.held;
    if (!e) return;
    const isTossedPutdown =
      ('kind' in e && (e.kind === 'rock' || e.kind === 'dummy')) ||
      'charging' in e;
    const centered = p.x + p.w / 2 - e.w / 2;
    const front = p.facing > 0 ? p.x + p.w + CARRY_GAP_PX : p.x - CARRY_GAP_PX - e.w;
    const behind = p.facing > 0 ? p.x - CARRY_GAP_PX - e.w : p.x + p.w + CARRY_GAP_PX;
    const tossReleaseX = p.x + p.w / 2 + p.facing * CONFIG.putDownRock.releaseForwardTiles * TILE - e.w / 2;
    const spots = isTossedPutdown
      ? [
          { x: tossReleaseX, y: p.y },
          { x: e.x, y: e.y },
          { x: front, y: e.y },
          { x: behind, y: e.y },
          { x: centered, y: e.y },
        ]
      : [e.x, front, behind, centered].map(x => ({ x, y: e.y }));
    // Tossed items and bodies use the same release point; blocked placements
    // keep the same held/front/behind/centered wall fallbacks.
    for (const spot of spots) {
      if (this.rectHitsSolid({ x: spot.x, y: spot.y - e.h, w: e.w, h: e.h })) continue;
      e.x = spot.x;
      e.y = spot.y;
      e.prevX = e.x;
      e.prevY = e.y;
      e.vx = isTossedPutdown
        ? p.facing * CONFIG.putDownRock.releaseVxTilesPerUpdate * TILE / FIXED_DT
        : p.facing * 4.5 * TILE;
      e.vy = isTossedPutdown
        ? -CONFIG.putDownRock.releaseVyUpTilesPerUpdate * TILE / FIXED_DT
        : 0;
      e.onGround = false;
      if (isTossedPutdown) {
        this.tossedPutdowns.add(e);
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
    // Bodies (caveman, dummy) are carried in front at feet level; items (props)
    // are held at the hand at chest/chin height. Same anchor in every state, so
    // the held thing moves with the player while standing, walking and jumping,
    // and sits low relative to the player while crouching.
    const isBody = 'human' in held || 'charging' in held;
    const isRock = 'kind' in held && held.kind === 'rock';
    const fwd = isBody ? CARRY_BODY_FWD_PX : isRock ? CARRY_ROCK_FWD_PX : CARRY_ITEM_FWD_PX;
    const lift = isBody
      ? CARRY_BODY_LIFT_PX
      : isRock ? CARRY_ROCK_LIFT_PX : CARRY_ITEM_LIFT_PX;
    held.x = p.x + p.w / 2 + p.facing * fwd - held.w / 2;
    held.y = p.y - lift;

    // Push the held object back if its collision box overlaps a solid tile
    // on the side the player faces.
    this.adjustHeldPositionForWall(p, held);

    held.vx = 0;
    held.vy = 0;
    held.onGround = true;
    if ('facing' in held) held.facing = p.facing;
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

    // Snap into the hang: hands on ledge top, head ~0.4 tile above it.
    p.h = STAND_H;
    p.crouching = false;
    p.y = ledgeTopY + 0.6 * TILE;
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
