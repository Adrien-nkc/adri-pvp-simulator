import { CONFIG } from './config';
import { TILE, type Rect } from './types';

const fx = CONFIG.itemDebris;
type Material = keyof typeof fx.materials;

// Same bottom-left terrain coordinates as a projectile, with no actor ID,
// owner, damage profile or entry in the world's item list.
export interface ItemFragment extends Rect {
  kind: 'fragment';
  material: Material;
  cell: readonly [number, number];
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  onGround: boolean;
  widthPx: number;
  heightPx: number;
  angle: number;
  spin: number;
  age: number;
  expires: number;
  rebound: boolean;
}

export class ItemDebris {
  readonly pieces: ItemFragment[] = [];
  private readonly random: () => number;
  private readonly unit: number;

  constructor(dt: number, random: () => number) {
    this.random = random;
    this.unit = TILE / dt;
  }

  burst(material: Material, cx: number, cy: number) {
    const { cells, size, box, count } = fx.materials[material];
    const w = box * TILE;
    const x = cx - w / 2, y = cy + w / 2;
    const dimension = () => (size[0] + this.random() * (size[1] - size[0])) * TILE;
    // Evict oldest first so simultaneous breaks still get complete bursts.
    const overflow = this.pieces.length + count - fx.maxActive;
    if (overflow > 0) this.pieces.splice(0, overflow);
    const first = Math.floor(this.random() * cells.length);
    for (let i = 0; i < count; i++) {
      this.pieces.push({
        kind: 'fragment', material, cell: cells[(first + i) % cells.length],
        x, y, prevX: x, prevY: y, w, h: w, onGround: false,
        vx: (2 * this.random() - 1) * fx.speedX * this.unit,
        vy: -(fx.up[0] + this.random() * (fx.up[1] - fx.up[0])) * this.unit,
        widthPx: dimension(), heightPx: dimension(),
        angle: this.random() * Math.PI * 2,
        spin: (2 * this.random() - 1) * fx.spin,
        age: 0, expires: fx.maxFrames, rebound: this.random() < fx.reboundChance,
      });
    }
  }

  // The engine resolves terrain. Only the cosmetic lifetime depends on the hit.
  land(piece: ItemFragment) {
    const visible = piece.rebound && !piece.onGround;
    piece.expires = Math.min(piece.expires, piece.age + (visible ? fx.reboundFrames : fx.shortFrames));
  }

  step(move: (piece: ItemFragment) => boolean) {
    let live = 0;
    for (const piece of this.pieces) {
      if (++piece.age >= piece.expires) continue;
      piece.prevX = piece.x;
      piece.prevY = piece.y;
      if (!piece.onGround) {
        piece.angle += piece.spin;
        const speed = Math.abs(piece.vx);
        if (move(piece) && speed <= fx.slowWallSpeed * this.unit) continue;
      }
      this.pieces[live++] = piece;
    }
    this.pieces.length = live;
  }
}
