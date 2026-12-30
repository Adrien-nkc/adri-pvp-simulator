import { CONFIG, shopItemMotion } from './config';
import type { ShopStockItem } from './shop/types';

export const TILE = CONFIG.tile;
export const PLAYER_W = CONFIG.player.widthTiles * TILE;
export const PLAYER_H = CONFIG.player.heightTiles * TILE;

export type WhipPhase = 'none' | 'back' | 'forward';
export type ActorKind = 'player' | 'dummy' | 'npc';
export type PropKind = Exclude<keyof typeof CONFIG.itemMetrics, 'caveman'> | 'bomb';
export type CrateLootKind = 'bombBag' | 'ropePile' | 'bombBox';
export type SoundEvent =
  | 'whip'
  | 'whipHit'
  | 'potBreak'
  | 'eggplantBreak'
  | 'boneBreak'
  | 'crateBreak'
  | 'rockPush'
  | 'enemyDie'
  | 'stunWake'
  | 'jump'
  | 'ledgeGrab'
  | 'bombExplode'
  | 'damage'
  | 'pickupRock'
  | 'pickupPot'
  | 'pickupCrate'
  | 'pickupBomb'
  | 'pickupBody'
  | 'pickupShotgun'
  | 'pickupSkull'
  | 'pickupIdol'
  | 'pickupKey'
  | 'pickupChest'
  | 'pickupPresent'
  | 'pickupEggplant'
  | 'pickupDie'
  | 'pickupUshabti'
  | 'dieCollision'
  | 'shotgunFire'
  | 'shotgunRicochet'
  | 'shotgunSnap'
  | 'pickupSting'
  | 'dropItem'
  | 'ropeGrab'
  | 'ropeThrow'
  | 'ropeAttach'
  | 'bodyHit'
  | 'shopEnter'
  | 'shopExit'
  | 'shopBuy'
  | 'shopNope';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface MovementAttribution {
  ownerId: number | null; // transient, including while carried
  lastOwnerId?: number | null; // last credited movement, retained at rest
}

interface ActorMotion extends MovementAttribution {
  blastMotion?: 'playerStart' | 'flight'; // cleared on rest or another launch
  pelletIgnoreFrames?: number; // dead body ignores shotgun pellets during this window (pass through)
}

// Projectiles use the same bottom-left coordinates as props, but cannot
// be picked up or pushed. Deployed ropes are non-solid vertical spans.
export interface RopeProjectile extends Rect {
  kind: 'rope';
  id: number;
  ownerId: number;
  facing: 1 | -1;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  onGround: boolean;
  ageFrames: number;
}

export interface RopeState {
  id: number;
  x: number; // center X in pixels
  top: number;
  bottom: number;
  segments: number;
  ageFrames: number;
  complete: boolean;
}

// x, y = bottom-left corner of the player's feet (pixels).
export interface PlayerState extends ActorMotion {
  id: number;
  kind: ActorKind;
  x: number;
  y: number;
  prevX: number; // position at the start of the last physics step (render interpolation)
  prevY: number;
  vx: number; // px/sec
  vy: number; // px/sec
  w: number;
  h: number; // current collision height (standing or crouched)
  facing: 1 | -1;
  onGround: boolean;
  crouching: boolean;
  lookUp: boolean; // W-look anim active (standing still, not crouched)
  lookUpT: number; // seconds since look-up started (tilt once, then hold)
  hanging: boolean;
  crawlOff: { dir: 1 | -1; frame: number; tx: number; ty: number; yTarget: number } | null;
  ledgeFall?: boolean; // Passenger released by crawl-off, until first landing or interruption.
  onRope: number | null;
  ropeCount: number;
  bombCount: number; // lit-bomb inventory; K spends one per spawned bomb
  floorJumpFrames: number;
  ropeJumping: boolean; // Block all ropes until the first descending step.
  fallDistance: number; // pixels descended since the last support or grab
  hangDir: 1 | -1; // direction of the wall being held
  noGrabT: number; // re-grab suppression after S+Space drop or whip-off ledge
  animT: number; // animation-cycle timer
  movingAgainstWall: boolean; // keep the locomotion animation while physically blocked
  human: boolean; // false = dummy/npc, no input
  hp: number;
  maxHp: number;
  alive: boolean;
  stunT: number;
  impactInvincibilityFrames: number; // fixed steps, independent of stunT (seconds)
  whipT: number; // remaining time in current whip swing (0 = inactive)
  whipCd: number; // remaining cooldown after swing
  whipStrikeT: number; // delayed strike-sound timer (sec)
  whipHits: Set<number>; // entity IDs already hit by the current swing
  flingVx: number; // horizontal velocity when whipped off a ledge
  flingT: number; // remaining ledge-fling impulse timer
  jumping: boolean; // airborne from a jump (enables the per-frame release cut)
  airFrames: number; // airborne frames elapsed since leaving ground (0 while grounded)
  walkOff: boolean; // true while falling from walking off a ledge (enables hold + coyote)
  jumpBufferFrames: number; // remaining buffered frames for a held jump press
  shotgunCd?: number; // remaining cooldown frames before next shotgun shot
  shotgunReloadT?: number; // frames until the reload sound plays after a shot
  recoilLockFrames?: number; // frames during which held movement cannot cancel recoil
  recoilActive?: boolean; // grounded recoil slide using CONFIG.shotgun.recoilFriction
  recoilSkipMove?: boolean; // press-frame skip on grounded standing recoil so slide totals 1.24 tiles
  held: PropState | EnemyState | PlayerState | ShopStockItem | null; // carried entity (null = empty hands)
}

// x, y = bottom-left corner of feet (pixels).
export interface EnemyState extends ActorMotion {
  id: number;
  kind: 'caveman';
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  facing: 1 | -1;
  onGround: boolean;
  hp: number;
  maxHp: number;
  alive: boolean;
  stunT: number;
  impactInvincibilityFrames: number;
  charging: boolean;
  animT: number;
}

// x, y = bottom-left corner (pixels).
export interface PropState extends MovementAttribution {
  damageSourceId: number | null; // persistent planter for a lit bomb
  id: number;
  kind: PropKind;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  onGround: boolean;
  alive: boolean;
  fuseT?: number; // remaining lit-bomb fuse time in seconds
  rotation?: number; // visual bomb rotation in canvas radians
  facing?: 1 | -1; // shotgun facing direction
  crateContents?: CrateLootKind; // shared container loot, rolled once at spawn
  crateHp?: number; // hp is the actor discriminator. Zero marks the final visible frame.
  dieFace?: number; // resolved die face 1-6; meaningful only for kind 'die'
  dieRolling?: boolean; // die is tumbling; face hidden until it settles
  dieSpin?: number; // fixed-step counter driving the roll animation frame
}

export interface ShotgunPellet {
  id: number;
  shotId: number;
  ownerId: number;
  facing: 1 | -1;
  x: number; // bottom-left of pellet hitbox (px)
  y: number;
  prevX: number;
  prevY: number;
  vx: number; // px/sec
  vy: number; // px/sec
  w: number;
  h: number;
  ageFrames: number;
  alive: boolean;
}

export interface PendingShotgunShot {
  shotId: number;
  ownerId: number;
  facing: 1 | -1;
  delayFrames: number;
}

export interface ShotgunFlash {
  x: number; // center X (px)
  y: number; // center Y (px)
  facing: 1 | -1;
  ageFrames: number;
}

export interface ShotgunSmoke {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  ageFrames: number;
  maxLifeFrames: number;
}

export interface CratePickup {
  id: number;
  kind: CrateLootKind;
  x: number; // bottom-left corner (px)
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  onGround: boolean;
  alive: boolean;
  collectDelayFrames: number;
}

export interface PendingCrateSpawn {
  kind: CrateLootKind;
  cx: number;
  cy: number;
  delayFrames: number;
}

export interface PickupPopup {
  kind: CrateLootKind;
  collector: PlayerState;
  prevX: number;
  prevY: number;
  x: number; // center X (px)
  y: number; // center Y (px)
  life: number;
  maxLife: number;
}

export type Movable = PlayerState | EnemyState | PropState | ShopStockItem;

export function itemProfile(kind: PropKind) {
  return kind === 'bomb' ? CONFIG.bomb : CONFIG.objectPhysics[kind];
}

// The co-op dummy and player share the same material and impact profile.
export function projectileProfile(body: Movable) {
  if (body.kind === 'shopItem') return shopItemMotion(body.itemId);
  if (body.kind === 'caveman' && !body.alive && !body.blastMotion) return CONFIG.objectPhysics.corpse;
  const kind = body.kind === 'npc' || body.kind === 'player' ? 'dummy' : body.kind;
  return kind === 'dummy' || kind === 'caveman' ? CONFIG.objectPhysics[kind] : itemProfile(kind);
}

export function isImpactBody(entity: Movable): entity is PlayerState | EnemyState {
  return 'hp' in entity && entity.kind !== 'npc' && (!entity.alive || entity.stunT > 0);
}

export function atRest(entity: Movable) {
  return entity.onGround && entity.vx === 0 && entity.vy === 0;
}

// x, y = center of the blood droplet (pixels).
export interface BloodParticle {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  landed: boolean;
}
