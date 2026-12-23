import { CONFIG } from './config';

export const TILE = CONFIG.tile;
export const PLAYER_W = CONFIG.player.widthTiles * TILE;
export const PLAYER_H = CONFIG.player.heightTiles * TILE;

export type WhipPhase = 'none' | 'back' | 'forward';
export type ActorKind = 'player' | 'dummy' | 'npc';
export type PropKind = 'pot' | 'crate' | 'rock';
export type SoundEvent =
  | 'whip'
  | 'whipHit'
  | 'potBreak'
  | 'crateBreak'
  | 'rockPush'
  | 'enemyDie'
  | 'stunWake'
  | 'jump'
  | 'ledgeGrab';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// x, y = bottom-left corner of the player's feet (pixels).
export interface PlayerState {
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
  hangDir: 1 | -1; // direction of the wall being held
  noGrabT: number; // re-grab suppression after S+Space drop or whip-off ledge
  animT: number; // animation-cycle timer
  human: boolean; // false = dummy/npc, no input
  hp: number;
  maxHp: number;
  alive: boolean;
  stunT: number;
  whipT: number; // remaining time in current whip swing (0 = inactive)
  whipCd: number; // remaining cooldown after swing
  whipHits: Set<number>; // entity IDs already hit by the current swing
  flingVx: number; // horizontal velocity when whipped off a ledge
  flingT: number; // remaining ledge-fling impulse timer
  jumping: boolean; // airborne from a jump (enables the per-frame release cut)
  held: PropState | EnemyState | PlayerState | null; // carried entity (null = empty hands)
}

// x, y = bottom-left corner of feet (pixels).
export interface EnemyState {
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
  charging: boolean;
  animT: number;
}

// x, y = bottom-left corner (pixels).
export interface PropState {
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
