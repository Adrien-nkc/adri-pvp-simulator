import { itemProfile, type Movable, type PropState, type RopeProjectile } from './types';

type Sweep = Movable | RopeProjectile;

// Overlap interval of two translating boxes, using terrain-clipped endpoints.
// Both axes must overlap at the same time. Coordinates are left edge and feet.
function contactTime(a: Sweep, b: Movable): number | null {
  let enter = 0, exit = 1;
  function axis(start: number, end: number, min: number, max: number) {
    const delta = end - start;
    if (delta === 0) return start > min && start < max;
    const first = (min - start) / delta, last = (max - start) / delta;
    enter = Math.max(enter, Math.min(first, last));
    exit = Math.min(exit, Math.max(first, last));
    return enter < exit;
  }
  return axis(a.prevX - b.prevX, a.x - b.x, -a.w, b.w) &&
    axis(a.prevY - b.prevY, a.y - b.y, -b.h, a.h) ? enter : null;
}

export function crossesDuringStep(a: Sweep, b: Movable) {
  return contactTime(a, b) !== null;
}

// Compare each signed component separately. Body-to-container hits also use
// this test, without the directional filter (overlap behind a body is valid).
export function qualifiesAxis(v: number, other: number, min: number, relative: number) {
  return Math.abs(v) > min && Math.abs(v - other) > relative;
}

interface Motion {
  item: PropState;
  left: number;
  right: number;
  vx: number;
  vy: number;
  thrown: boolean;
}

function approaching(a: Motion, b: Motion, unit: number) {
  const source = a.item, target = b.item;
  const profile = itemProfile(source.kind).world;
  const limits = a.thrown ? profile.thrown : profile.loose;
  const dx = target.prevX - source.prevX + (target.w - source.w) / 2;
  const dy = target.prevY - source.prevY + (source.h - target.h) / 2;
  // When a new pair enters through one face, tangential speed alone cannot
  // trigger a hit. For existing overlap, either closing axis may qualify.
  const separatedX = Math.abs(dx) >= (source.w + target.w) / 2;
  const separatedY = Math.abs(dy) >= (source.h + target.h) / 2;
  const towardX = dx * a.vx > 0 && dx * (a.vx - b.vx) > 0;
  const towardY = dy * a.vy > 0 && dy * (a.vy - b.vy) > 0;
  return ((!separatedY || separatedX) && towardX &&
    qualifiesAxis(a.vx, b.vx, limits.minX * unit, limits.relativeX * unit)) ||
    ((!separatedX || separatedY) && towardY &&
    qualifiesAxis(a.vy, b.vy, limits.minY * unit, limits.relativeY * unit));
}

interface Pair {
  a: Motion;
  b: Motion;
  time: number;
  ab: boolean;
  ba: boolean;
}

function compareMotion(a: Motion, b: Motion) {
  const x = a.item, y = b.item;
  return a.left - b.left || x.prevX - y.prevX || x.prevY - y.prevY || a.vx - b.vx || a.vy - b.vy ||
    (x.kind < y.kind ? -1 : x.kind > y.kind ? 1 : x.id - y.id);
}

// Snapshot incoming velocities before terrain restitution. Decide both sides
// of a contact before applying either response. A replacement velocity starts
// a new path next step, never a second trip along the old path.
export class WorldContacts {
  private readonly samples: Motion[] = [];
  private readonly pairs: Pair[] = [];
  private readonly latched = new Set<string>();
  private readonly retained = new Set<string>();
  private readonly launched = new Set<PropState>();

  record(item: PropState, vx: number, vy: number, thrown: boolean) {
    const left = Math.min(item.prevX, item.x);
    const right = Math.max(item.prevX, item.x) + item.w;
    this.samples.push({ item, left, right, vx, vy, thrown });
  }

  resolve(unit: number, apply: (a: Motion, b: Motion, ab: boolean, ba: boolean) => void) {
    const samples = this.samples.sort(compareMotion);
    const active = (m: Motion) => m.item.alive && m.item.crateHp !== 0;
    for (let i = 0; i < samples.length; i++) {
      const a = samples[i];
      if (!active(a)) continue;
      for (let j = i + 1; j < samples.length; j++) {
        const b = samples[j];
        // Samples are sorted by the leftmost point reached during the step.
        if (b.left >= a.right) break;
        if (!active(b)) continue;
        const time = contactTime(a.item, b.item);
        if (time === null) continue;
        const id = pairKey(a.item, b.item);
        if (this.latched.has(id)) {
          if (touching(a.item, b.item)) this.retained.add(id);
          continue;
        }
        const ab = approaching(a, b, unit);
        const ba = approaching(b, a, unit);
        if (ab || ba) this.pairs.push({ a, b, time, ab, ba });
      }
    }
    this.pairs.sort((x, y) => x.time - y.time || compareMotion(x.a, y.a) || compareMotion(x.b, y.b));
    for (const { a, b, ab, ba } of this.pairs) {
      if (!active(a) || !active(b) || this.launched.has(a.item) || this.launched.has(b.item)) continue;
      if (touching(a.item, b.item)) this.retained.add(pairKey(a.item, b.item));
      if (ab) this.launched.add(b.item);
      if (ba) this.launched.add(a.item);
      apply(a, b, ab, ba);
    }
    this.latched.clear();
    for (const key of this.retained) this.latched.add(key);
    this.retained.clear();
    this.launched.clear();
    this.pairs.length = this.samples.length = 0;
  }
}

function pairKey(a: PropState, b: PropState) {
  return a.id < b.id ? a.id + ':' + b.id : b.id + ':' + a.id;
}

function touching(a: PropState, b: PropState) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y > b.y - b.h && a.y - a.h < b.y;
}
