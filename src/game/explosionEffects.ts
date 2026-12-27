import { CONFIG } from './config';
import type { Engine } from './engine';
import { TILE } from './types';

const fx = CONFIG.explosionEffects;
const bomb = CONFIG.bomb;
const duration = bomb.explosionFirstFrameUpdates +
  (bomb.explosionFrameCount - 1) * bomb.explosionFrameIntervalUpdates;

export function explosionFrame(ageFrames: number) {
  const afterFirst = ageFrames - bomb.explosionFirstFrameUpdates;
  return afterFirst < 0 ? 0 : 1 + Math.floor(afterFirst / bomb.explosionFrameIntervalUpdates);
}

export type TerrainMaterial = keyof typeof CONFIG.terrainMaterials;
export interface ExplosionState { x: number; y: number; ageFrames: number }

interface Particle extends ExplosionState {
  prevX: number; prevY: number;
  vx: number; vy: number; // pixels/second, positive Y down
  lifeFrames: number;
}

interface Debris extends Particle {
  material: TerrainMaterial;
  primary: boolean;
  w: number; h: number;
  angle: number; spin: number;
  landed: boolean;
}

interface Smoke extends Particle {
  profile: typeof fx.smoke.ordinary | typeof fx.smoke.white;
  size: number;
  opacity: number;
}

// Iterate backwards so a swapped particle has already stepped this frame.
function remove<T>(list: T[], i: number) {
  const last = list.pop()!;
  if (i < list.length) list[i] = last;
}

export class ExplosionEffects {
  readonly explosions: ExplosionState[] = [];
  readonly debris: Debris[] = [];
  readonly smoke: Smoke[] = [];
  private readonly dt: number;
  private readonly speedUnit: number;
  private readonly random: () => number;

  constructor(dt: number, random: () => number) {
    this.dt = dt;
    this.speedUnit = TILE / dt;
    this.random = random;
  }

  private sample([min, max]: readonly [number, number]) {
    return min + this.random() * (max - min);
  }

  private signed(limit: number) {
    return (2 * this.random() - 1) * limit;
  }

  private lifetime([min, max]: readonly [number, number]) {
    return min + Math.floor(this.random() * (max - min + 1));
  }

  detonate(x: number, y: number) {
    this.explosions.push({ x, y, ageFrames: 0 });
    this.clouds(x, y, fx.smoke.ordinary);
    this.clouds(x, y, fx.smoke.white);
  }

  private clouds(cx: number, cy: number, profile: Smoke['profile']) {
    for (let i = 0; i < profile.count; i++) {
      const angle = this.random() * Math.PI * 2;
      const radius = Math.sqrt(this.random()) * profile.spread * TILE;
      const x = cx + radius * Math.cos(angle);
      const y = cy + radius * Math.sin(angle);
      this.smoke.push({
        x, y, prevX: x, prevY: y, profile, ageFrames: 0,
        vx: this.signed(fx.smoke.lateralDrift) * this.speedUnit,
        vy: -this.sample(fx.smoke.rise) * this.speedUnit,
        size: this.sample(profile.size) * TILE, opacity: profile.opacity,
        lifeFrames: this.lifetime(profile.lifeFrames),
      });
    }
  }

  breakTile(tx: number, ty: number, material: TerrainMaterial) {
    for (let i = 0; i < fx.primary.count; i++) {
      const x = (tx + 0.5 + this.signed(fx.primary.spread)) * TILE;
      const y = (ty + 0.5 + this.signed(fx.primary.spread)) * TILE;
      this.fragment(x, y, material, true);
    }
  }

  private fragment(x: number, y: number, material: TerrainMaterial, primary: boolean) {
    const spec = primary ? fx.primary : fx.secondary;
    this.debris.push({
      x, y, prevX: x, prevY: y, primary, material, landed: false, ageFrames: 0,
      vx: this.signed(spec.speedX) * this.speedUnit,
      vy: -this.sample(spec.up) * this.speedUnit,
      w: this.sample(spec.size) * TILE, h: this.sample(spec.size) * TILE,
      spin: this.signed(spec.spin), angle: this.random() * Math.PI * 2,
      lifeFrames: primary ? fx.primary.maxFrames : this.lifetime(fx.secondary.lifeFrames),
    });
  }

  step(level: Engine['level']) {
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      if (++this.explosions[i].ageFrames >= duration) remove(this.explosions, i);
    }
    // Compact in draw order so white and dark clouds don't swap layers as they fade.
    let live = 0;
    for (let i = 0; i < this.smoke.length; i++) {
      const cloud = this.smoke[i];
      if (++cloud.ageFrames >= cloud.lifeFrames) continue;
      this.smoke[live++] = cloud;
      cloud.prevX = cloud.x;
      cloud.prevY = cloud.y;
      cloud.x += cloud.vx * this.dt;
      cloud.y += cloud.vy * this.dt;
      cloud.size += cloud.profile.growth * TILE;
      const fade = cloud.ageFrames <= duration ? 1 : (cloud.lifeFrames - cloud.ageFrames) / (cloud.lifeFrames - duration);
      cloud.opacity = cloud.profile.opacity * fade;
    }
    this.smoke.length = live;
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const piece = this.debris[i];
      if (++piece.ageFrames >= piece.lifeFrames) {
        remove(this.debris, i);
        continue;
      }
      piece.prevX = piece.x;
      piece.prevY = piece.y;
      if (piece.landed) continue;
      piece.vy += fx.gravity * this.speedUnit;
      piece.x += piece.vx * this.dt;
      piece.y += piece.vy * this.dt;
      piece.angle += piece.spin;
      if (piece.y <= piece.prevY) continue;

      // Sweep the bottom midpoint down through solid tile tops only. This
      // never enters actor collision handling or writes to terrain.
      const bottom = piece.prevY + piece.h / 2;
      const end = piece.y + piece.h / 2;
      for (let row = Math.max(0, Math.ceil(bottom / TILE)); row < level.h && row * TILE <= end; row++) {
        const y = row * TILE;
        const x = piece.prevX + (piece.x - piece.prevX) * ((y - bottom) / (end - bottom));
        const col = Math.floor(x / TILE);
        if (col < 0 || col >= level.w || !level.solid[col + row * level.w]) continue;
        if (piece.primary) {
          remove(this.debris, i);
          for (let j = 0; j < fx.secondary.count; j++) this.fragment(x, y, piece.material, false);
        } else {
          piece.x = x;
          piece.y = y - piece.h / 2;
          piece.vx = piece.vy = piece.spin = 0;
          piece.landed = true;
        }
        break;
      }
    }
  }
}
