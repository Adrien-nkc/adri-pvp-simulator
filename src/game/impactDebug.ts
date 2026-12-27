import { CONFIG } from './config';
import { TILE, atRest, isImpactBody, projectileProfile, type Movable as Body } from './types';

const layout = CONFIG.impactDebug;
const label = (body: Body) => `${body.kind}#${body.id}`;

// Physics logs use positive up, while the engine uses canvas coordinates.
function pair(x: number, y: number, dt: number) {
  return `(${(x * dt / TILE).toFixed(4)}, ${(-y * dt / TILE).toFixed(4)})`;
}

export class ImpactDebug {
  enabled = false;
  private frame = 0;
  private launch?: { id: number; base: string; release: string; first?: string };

  release(body: Body, dt: number, x: number, y: number, weight: number, inheritedX: number, inheritedY: number) {
    this.launch = {
      id: body.id,
      base: `${label(body)}  base ${pair(x, y, dt)}  weighted ${pair(x * weight, y * weight, dt)}` +
        `  inherited ${pair(inheritedX, inheritedY, dt)}`,
      release: `Release ${pair(body.vx, body.vy, dt)}`,
    };
  }

  afterGravity(body: Body, dt: number) {
    if (this.launch?.id === body.id && !this.launch.first) this.launch.first = pair(body.vx, body.vy, dt);
  }
  private readonly events: string[] = [];
  private readonly overlaps = new Set<string>();

  beginStep(toggle: boolean) {
    if (toggle) {
      this.enabled = !this.enabled;
      this.launch = undefined;
      this.events.length = 0;
      this.overlaps.clear();
      this.frame = 0;
    }
    if (this.enabled) this.frame++;
  }

  record(body: Body, message: string) {
    if (!this.enabled) return;
    this.events.unshift(`f${this.frame}  ${label(body)}  ${message}`);
    if (this.events.length > layout.eventLimit) this.events.pop();
  }

  // Keep diagnostic overlap tracking independent of the engine's hit rules.
  contact(body: Body, target: Body, touching: boolean, eligible: boolean, ownerBlocked: boolean) {
    if (!this.enabled) return;
    const key = `${body.id}/${target.id}`;
    if (!touching) this.overlaps.delete(key);
    else if (!this.overlaps.has(key)) {
      this.overlaps.add(key);
      if (ownerBlocked) this.record(body, `→ ${label(target)}  rejected (owner)`);
      else if (!eligible) this.record(body, `→ ${label(target)}  harmless`);
    }
  }

  draw(ctx: CanvasRenderingContext2D, width: number, height: number, dt: number, bodies: Body[]) {
    if (!this.enabled) return;
    const { padding, lineHeight, fontPx, panelWidth } = layout;
    const rows = [`V  f${this.frame}    velocity (tiles/frame, +Y up)    timers (frames)`,
      'Object           vx        vy     HP   Stun   Inv  Owner  Source  Guard  Ground  Rest   Weight  Friction  Elasticity'];
    const held = new Set(bodies.flatMap(b => 'held' in b && b.held ? [b.held] : []));
    const flag = (on: boolean) => on ? 'yes' : '-';
    const speed = (v: number) => (v * dt / TILE).toFixed(4).padStart(9);
    for (const b of bodies) {
      if (!b.alive && !('hp' in b)) continue;
      let row = label(b).padEnd(12) + speed(b.vx) + speed(-b.vy);
      if ('hp' in b) {
        row += String(b.hp).padStart(6) + String(Math.round(b.stunT / dt)).padStart(7)
          + String(b.impactInvincibilityFrames).padStart(6);
      }
      const source = b.kind === 'bomb' ? b.damageSourceId : null;
      row = row.padEnd(49) + String(b.ownerId ?? '-').padStart(7) + String(source ?? '-').padStart(8)
        + flag(isImpactBody(b) && b.ownerId != null).padStart(7) + flag(b.onGround).padStart(8)
        + flag(atRest(b) && !held.has(b)).padStart(6);
      const spec = projectileProfile(b);
      rows.push(row + spec.weight.toFixed(2).padStart(9) + spec.friction.toFixed(3).padStart(10)
        + spec.elasticity.toFixed(2).padStart(12));
    }
    if (this.launch) {
      rows.push(this.launch.base, this.launch.release + '  after first gravity ' + (this.launch.first ?? 'pending'));
    }
    rows.push('Recent collisions / damage', ...this.events);
    const h = padding * 2 + rows.length * lineHeight;
    const scale = Math.min(1, width / panelWidth, height / h);
    ctx.save();
    ctx.translate(width - panelWidth * scale, 0);
    ctx.scale(scale, scale);
    ctx.fillStyle = 'rgba(8, 15, 23, 0.91)';
    ctx.fillRect(0, 0, panelWidth, h);
    ctx.font = `${fontPx}px monospace`;
    ctx.textBaseline = 'top';
    rows.forEach((line, i) => {
      ctx.fillStyle = i < 2 ? '#86e7ff' : line.startsWith('f') ? '#ffcf88' : '#f2f6fa';
      ctx.fillText(line, padding, padding + i * lineHeight, panelWidth - padding * 2);
    });
    ctx.restore();
  }
}
