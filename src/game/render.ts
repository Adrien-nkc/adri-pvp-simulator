import { FIXED_DT, getWhipBox, getWhipPhase, whipDuration, type Engine } from './engine';
import { CONFIG } from './config';
import { explosionFrame } from './explosionEffects';
import { TILE, type BloodParticle, type EnemyState, type PlayerState, type PropState } from './types';

export interface RenderImages {
  player: HTMLImageElement;
  floor: HTMLImageElement;
  border: HTMLImageElement;
  caveman: HTMLImageElement;
  items: HTMLImageElement;
  blood: HTMLImageElement;
  bg: HTMLImageElement;
  fxExplosion?: HTMLImageElement;
  rubble?: HTMLImageElement;
  hud?: HTMLImageElement;
}

const WALK_FRAMES = 8; // frames 2-9
const STAND_FRAME = 0; // frame 1 (zero-based)

function frameIndex(p: PlayerState): number {
  const fps = CONFIG.player.walkAnimFps;
  // Official ENT_TYPE_CHAR key 19: 6-frame hand/arm whip swing (row 4, cols 0-5).
  if (p.whipT > 0) {
    const prog = Math.max(0, Math.min(0.999, 1 - p.whipT / whipDuration(p)));
    const cells = CONFIG.playerWhipCells;
    const cell = cells[Math.floor(prog * cells.length)];
    return cell[1] * 16 + cell[0];
  }
  // Stunned dummy lies like a corpse: one still frame on the floor, one in the air.
  if (p.stunT > 0) {
    const cell = p.onGround ? CONFIG.dummyCorpseGroundCell : CONFIG.dummyCorpseAirCell;
    return cell[1] * 16 + cell[0];
  }
  if (p.onRope != null) {
    const rope = CONFIG.rope;
    const step = Math.floor(p.animT * rope.climbFps) % rope.climbFrames;
    const col = p.vy === 0 ? rope.restColumn : p.vy < 0 ? step : rope.climbFrames - 1 - step;
    return rope.climbRow * 16 + col;
  }
  if (p.hanging) {
    return 56 + Math.floor(p.animT * fps) % 4; // frames 57-60
  }
  if (!p.onGround) {
    if (p.vy < 0) return 144 + Math.floor(p.animT * fps) % 3; // frames 145-147
    return 148 + Math.floor(p.animT * fps) % 4; // frames 149-152
  }
  if (p.crouching) {
    if (p.movingAgainstWall || Math.abs(p.vx) > 0) {
      return 21 + Math.floor(p.animT * CONFIG.player.crawlAnimFps) % 7; // frames 22-28
    }
    return 18; // ducked frame 19
  }
  if (p.lookUp) {
    const f = Math.min(
      Math.floor(p.lookUpT * CONFIG.player.lookUpAnimFps),
      CONFIG.player.lookUpFrameCount - 1,
    );
    return CONFIG.player.lookUpStartFrame + f; // frames 129-132, holds 132
  }
  if (p.movingAgainstWall || Math.abs(p.vx) > 0) {
    return 1 + Math.floor(p.animT * fps) % WALK_FRAMES; // frames 2-9
  }
  // Official "Hold" pose while carrying and standing still. Walk, jump, fall
  // and crouch keep their normal frames — the sheet has no hold variants.
  if (p.held) {
    return CONFIG.player.holdFrame;
  }
  return STAND_FRAME;
}

// Render interpolation: alpha in [0,1) blends prev->current physics positions.
// Never write the result back — physics state stays untouched.
function ix(x: number, prevX: number, alpha: number): number {
  return prevX + (x - prevX) * alpha;
}

function drawWhip(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  p: PlayerState,
  alpha: number,
) {
  const phase = getWhipPhase(p);
  const box = getWhipBox(p, alpha);
  if (phase === 'none' || !box) return;

  ctx.save();
  const cx = box.x + box.w / 2;
  const flipX = phase === 'back' ? -p.facing : p.facing;
  if (flipX < 0) {
    ctx.translate(cx, 0);
    ctx.scale(-1, 1);
    ctx.translate(-cx, 0);
  }
  if (img.naturalWidth > 0) {
    const fs = img.naturalWidth / 16;
    const elapsed = whipDuration(p) - p.whipT;
    let col: number;
    if (phase === 'back') {
      const prog = Math.max(0, Math.min(0.999, elapsed / CONFIG.whip.backDuration));
      const cols = CONFIG.whipLashBackCols;
      col = cols[Math.floor(prog * cols.length)];
    } else {
      const fwdDur = whipDuration(p) - CONFIG.whip.backDuration;
      const prog = Math.max(0, Math.min(0.999, (elapsed - CONFIG.whip.backDuration) / fwdDur));
      const cols = CONFIG.whipLashFwdCols;
      col = cols[Math.floor(prog * cols.length)];
    }
    ctx.drawImage(
      img,
      col * fs, CONFIG.whipLashRow * fs, fs, fs,
      box.x, box.y, box.w, box.h,
    );
  } else {
    ctx.fillStyle = phase === 'back' ? 'rgba(255, 220, 120, 0.7)' : 'rgba(255, 240, 180, 0.85)';
    ctx.fillRect(box.x, box.y, box.w, box.h);
  }
  ctx.restore();
}

function drawStunBirds(
  ctx: CanvasRenderingContext2D,
  charImg: HTMLImageElement,
  cx: number,
  topY: number,
  nowSec: number,
) {
  if (charImg.naturalWidth <= 0) return;
  const fs = charImg.naturalWidth / 16;
  const col = Math.floor(nowSec * CONFIG.stunBirdsFps) % CONFIG.stunBirdsFrames;
  const bw = TILE * 0.9;
  ctx.drawImage(
    charImg,
    col * fs, CONFIG.stunBirdsRow * fs, fs, fs,
    cx - bw / 2, topY - bw * 0.75, bw, bw,
  );
}

function drawProp(ctx: CanvasRenderingContext2D, itemsImg: HTMLImageElement, prop: PropState, alpha: number, visualSizePx?: number) {
  if (!prop.alive) return;
  const px = ix(prop.x, prop.prevX, alpha);
  const py = ix(prop.y, prop.prevY, alpha);
  const boxSize = visualSizePx ?? (prop.kind === 'bomb' ? CONFIG.bomb.spriteSizeTiles * TILE : prop.h);
  const top = py - boxSize;
  if (prop.kind === 'bomb') {
    const elapsed = Math.max(0, CONFIG.bomb.fuseSeconds - (prop.fuseT ?? CONFIG.bomb.fuseSeconds));
    const interval = (prop.fuseT ?? CONFIG.bomb.fuseSeconds) <= CONFIG.bomb.flashFastLastSeconds
      ? CONFIG.bomb.flashFastIntervalSeconds
      : CONFIG.bomb.flashSlowIntervalSeconds;
    const flashing = Math.floor(elapsed / interval) % 2 === 1;
    const cellIndex = flashing ? 1 : 0;
    const cell = CONFIG.bomb.itemCells[cellIndex];
    const cs = CONFIG.itemsCellPx;
    // Center the 1.25 x 1.25 sprite on the bomb center (0.20 tiles above floor at rest).
    const itemCx = px + prop.w / 2;
    const itemCy = py - prop.h / 2;
    ctx.save();
    ctx.translate(itemCx, itemCy);
    ctx.rotate(prop.rotation ?? 0);
    if (itemsImg.naturalWidth > 0) {
      ctx.drawImage(
        itemsImg,
        cell[0] * cs, cell[1] * cs, cs, cs,
        -boxSize / 2, -boxSize / 2,
        boxSize, boxSize,
      );
    } else {
      ctx.fillStyle = '#24252a';
      ctx.beginPath();
      ctx.arc(0, 0, boxSize * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d79b42';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -boxSize * 0.4);
      ctx.lineTo(boxSize * 0.2, -boxSize * 0.6);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }
  if (itemsImg.naturalWidth > 0) {
    const cs = CONFIG.itemsCellPx;
    const item =
      prop.kind === 'pot' ? CONFIG.potItem :
      prop.kind === 'crate' ? CONFIG.crateItem :
      CONFIG.rockItem;
    const metric =
      prop.kind === 'pot' ? CONFIG.itemMetrics.pot :
      prop.kind === 'crate' ? CONFIG.itemMetrics.crate :
      CONFIG.itemMetrics.rock;
    // Sprite is centered on the item center (1.25 x 1.25 tiles); hitbox offset does not move it.
    const drawSize = visualSizePx ?? metric.spriteTiles * TILE;
    const itemCx = px + prop.w / 2;
    const itemCy = py - prop.h / 2 + metric.centerOffsetY * TILE;
    ctx.drawImage(
      itemsImg,
      item.cell[0] * cs, item.cell[1] * cs, cs, cs,
      itemCx - drawSize / 2, itemCy - drawSize / 2, drawSize, drawSize,
    );
  } else {
    ctx.fillStyle =
      prop.kind === 'pot' ? '#c96f3b' :
      prop.kind === 'crate' ? '#a6753d' :
      '#8e949e';
    ctx.fillRect(px + (prop.w - boxSize) / 2, top, boxSize, boxSize);
    ctx.strokeStyle = '#1b1b1b';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + (prop.w - boxSize) / 2, top, boxSize, boxSize);
  }
}

function drawRopes(ctx: CanvasRenderingContext2D, image: HTMLImageElement, engine: Engine, alpha: number) {
  if (!image.naturalWidth) return;
  const spec = CONFIG.rope;
  const cell = image.naturalWidth / 16;
  const height = spec.segmentHeight * TILE;
  for (const rope of engine.ropes) {
    for (let i = 0; i < rope.segments; i++) {
      const last = i === rope.segments - 1;
      const sprite = i === 0 ? (last ? spec.singleCell : spec.anchorCell)
        : !last ? spec.middleCell : rope.complete ? spec.endCell : spec.unrollingCell;
      ctx.drawImage(image, sprite[0] * cell, sprite[1] * cell, cell, cell,
        rope.x - TILE / 2, rope.top + i * height, TILE, height);
    }
  }
  for (const shot of engine.ropeProjectiles) {
    const cx = shot.x + shot.w / 2;
    const cy = ix(shot.y, shot.prevY, alpha) - shot.h / 2;
    ctx.drawImage(image, spec.shotCell[0] * cell, spec.shotCell[1] * cell, cell, cell,
      cx - TILE / 2, cy - TILE / 2, TILE, TILE);
  }
}

function drawExplosion(ctx: CanvasRenderingContext2D, image: HTMLImageElement | undefined, explosion: Engine['explosions'][number]) {
  if (!image || image.naturalWidth === 0) return;
  const frame = explosionFrame(explosion.ageFrames);
  const cols = image.naturalWidth / CONFIG.bomb.explosionCellPx;
  const cellX = frame % cols;
  const cellY = Math.floor(frame / cols);
  const size = CONFIG.bomb.explosionSizeTiles * TILE;
  ctx.drawImage(
    image,
    cellX * CONFIG.bomb.explosionCellPx,
    cellY * CONFIG.bomb.explosionCellPx,
    CONFIG.bomb.explosionCellPx,
    CONFIG.bomb.explosionCellPx,
    explosion.x - size / 2,
    explosion.y - size / 2,
    size,
    size,
  );
}

function drawSmoke(ctx: CanvasRenderingContext2D, sheet: HTMLImageElement, engine: Engine, a: number) {
  const clouds = engine.explosionEffects.smoke;
  if (!clouds.length || !sheet.naturalWidth) return;
  const cs = CONFIG.blood.cellPx; // shared fx_small atlas
  ctx.save();
  for (const cloud of clouds) {
    const [col, row] = cloud.profile.cell;
    const x = ix(cloud.x, cloud.prevX, a);
    const y = ix(cloud.y, cloud.prevY, a);
    ctx.globalAlpha = cloud.opacity;
    ctx.drawImage(sheet, col * cs, row * cs, cs, cs,
      x - cloud.size / 2, y - cloud.size / 2, cloud.size, cloud.size);
  }
  ctx.restore();
}

function drawDebris(ctx: CanvasRenderingContext2D, images: RenderImages, engine: Engine, a: number) {
  if (!images.rubble?.naturalWidth) return;
  const { rubbleCellPx: cs, flame, secondary } = CONFIG.explosionEffects;
  const small = CONFIG.blood.cellPx;
  for (const piece of engine.explosionEffects.debris) {
    const [col, row] = CONFIG.terrainMaterials[piece.material].rubbleCell;
    const x = ix(piece.x, piece.prevX, a);
    const y = ix(piece.y, piece.prevY, a);
    ctx.save();
    ctx.translate(x, y);
    if (piece.primary && piece.ageFrames < flame.fadeFrames && images.blood.naturalWidth) {
      // The hot edge trails the velocity, independently of rubble rotation.
      ctx.save();
      ctx.rotate(Math.atan2(piece.vy, piece.vx));
      ctx.globalAlpha = flame.opacity * (1 - piece.ageFrames / flame.fadeFrames);
      const w = piece.w * flame.length;
      const h = piece.h * flame.width;
      ctx.drawImage(images.blood, flame.cell[0] * small, flame.cell[1] * small, small, small,
        piece.w / 2 - w, -h / 2, w, h);
      ctx.restore();
    }
    if (!piece.primary) ctx.globalAlpha = Math.min(1, (piece.lifeFrames - piece.ageFrames) / secondary.fadeFrames);
    ctx.rotate(piece.angle - (piece.ageFrames ? (1 - a) * piece.spin : 0));
    ctx.drawImage(images.rubble, col * cs, row * cs, cs, cs, -piece.w / 2, -piece.h / 2, piece.w, piece.h);
    ctx.restore();
  }
}

function drawEnemy(
  ctx: CanvasRenderingContext2D,
  cavemanImg: HTMLImageElement,
  charImg: HTMLImageElement,
  e: EnemyState,
  nowSec: number,
  alpha: number,
  visualSizePx?: number,
) {
  const ex = ix(e.x, e.prevX, alpha);
  const ey = ix(e.y, e.prevY, alpha);
  const top = ey - e.h;
  const cx = ex + e.w / 2;
  const metric = CONFIG.itemMetrics.caveman;
  const itemCy = ey - e.h / 2 + metric.centerOffsetY * TILE;
  const box = visualSizePx ?? metric.spriteTiles * TILE;
  if (cavemanImg.naturalWidth > 0) {
    const cs = CONFIG.cavemanCellPx;
    let cell: readonly [number, number];
    if (!e.alive || e.stunT > 0) {
      // Stunned caveman looks exactly like the corpse: same frame, same position.
      if (!e.onGround) {
        const frames = CONFIG.cavemanTumbleCells;
        cell = frames[Math.floor(e.animT * CONFIG.cavemanTumbleFps) % frames.length];
      } else {
        cell = CONFIG.cavemanCorpseCell;
      }
    } else if (e.charging) {
      const frames = CONFIG.cavemanChargeCells;
      cell = frames[Math.floor(e.animT * CONFIG.cavemanChargeFps) % frames.length];
    } else if (Math.abs(e.vx) > 0) {
      const frames = CONFIG.cavemanWalkCells;
      cell = frames[Math.floor(e.animT * CONFIG.cavemanWalkFps) % frames.length];
    } else {
      cell = CONFIG.cavemanIdleCell;
    }
    ctx.save();
    if (e.facing < 0) {
      ctx.translate(cx, 0);
      ctx.scale(-1, 1);
      ctx.translate(-cx, 0);
    }
    ctx.drawImage(
      cavemanImg,
      cell[0] * cs, cell[1] * cs, cs, cs,
      cx - box / 2, itemCy - box / 2, box, box,
    );
    ctx.restore();
  } else {
    ctx.fillStyle = !e.alive ? '#5c2a24' : e.stunT > 0 ? '#e8c547' : '#b84a39';
    const drawX = visualSizePx === undefined ? ex : cx - box / 2;
    const drawY = visualSizePx === undefined ? top : ey - box;
    const drawW = visualSizePx === undefined ? e.w : box;
    const drawH = visualSizePx === undefined ? e.h : box;
    ctx.fillRect(drawX, drawY, drawW, drawH);
    ctx.strokeStyle = '#1b1b1b';
    ctx.lineWidth = 2;
    ctx.strokeRect(drawX, drawY, drawW, drawH);
  }
  if (e.alive && e.stunT > 0) {
    drawStunBirds(ctx, charImg, cx, top, nowSec);
  }
}

function drawBlood(
  ctx: CanvasRenderingContext2D,
  bloodImg: HTMLImageElement,
  particles: readonly BloodParticle[],
  alpha: number,
) {
  if (particles.length === 0) return;
  const cs = CONFIG.blood.cellPx;
  const cell = CONFIG.blood.cell;
  for (const b of particles) {
    const alphaFade = Math.max(0, Math.min(1, b.life / CONFIG.blood.fadeTime));
    const bx = ix(b.x, b.prevX, alpha);
    const by = ix(b.y, b.prevY, alpha);
    ctx.save();
    ctx.globalAlpha = alphaFade;
    if (bloodImg.naturalWidth > 0) {
      ctx.drawImage(
        bloodImg,
        cell[0] * cs, cell[1] * cs, cs, cs,
        bx - b.size / 2, by - b.size / 2, b.size, b.size,
      );
    } else {
      ctx.fillStyle = '#c81d25';
      ctx.fillRect(bx - b.size / 2, by - b.size / 2, b.size, b.size);
    }
    ctx.restore();
  }
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  p: PlayerState,
  nowSec: number,
  alpha: number,
  visualSizePx?: number,
) {
  const px = ix(p.x, p.prevX, alpha);
  const py = ix(p.y, p.prevY, alpha);
  const box = visualSizePx ?? TILE * CONFIG.player.spriteBoxTiles;
  const cx = px + p.w / 2;
  // Center the 1.25 x 1.25 sprite on the player center (0.55 above feet), not the hitbox.
  const cy = py - CONFIG.actorCenterAboveFeetTiles * TILE;
  const dx = cx - box / 2;
  const dy = cy - box / 2;

  ctx.save();
  if (p.facing < 0) {
    ctx.translate(cx, 0);
    ctx.scale(-1, 1);
    ctx.translate(-cx, 0);
  }
  if (img.naturalWidth > 0) {
    const fs = img.naturalWidth / 16;
    let col: number;
    let row: number;
    if (!p.alive) {
      // One still frame while lying on the floor, one still frame while airborne.
      const deadCell = p.onGround ? CONFIG.dummyCorpseGroundCell : CONFIG.dummyCorpseAirCell;
      col = deadCell[0];
      row = deadCell[1];
    } else {
      const idx = frameIndex(p);
      col = idx % 16;
      row = Math.floor(idx / 16);
    }
    ctx.drawImage(img, col * fs, row * fs, fs, fs, dx, dy, box, box);
  } else {
    ctx.fillStyle = p.alive ? '#e84545' : '#6e2323';
    ctx.fillRect(dx, dy, box, box);
  }
  ctx.restore();
  if (p.alive && p.stunT > 0) {
    drawStunBirds(ctx, img, cx, py - p.h, nowSec);
  }
  if (p.alive) drawWhip(ctx, img, p, alpha);
}

// --- Player-1 HUD (screen space, CSS px) ---

type HudCell = readonly [number, number, number, number];
type HudBox = readonly [number, number, number, number];

interface AlphaBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface HudSprite {
  image: CanvasImageSource;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

const hudBoundsCache = new Map<string, AlphaBounds | null>();
const hudTintedCache = new Map<string, HTMLCanvasElement | null>();
const hudScaledCache = new Map<string, HTMLCanvasElement>();

function hudCellOrigin(cell: HudCell): [number, number, number, number] {
  return [cell[0], cell[1], cell[2] - cell[0], cell[3] - cell[1]];
}

function hudAlphaBounds(img: HTMLImageElement, cell: HudCell): AlphaBounds | null {
  const key = `${img.src}|${cell.join(',')}`;
  const cached = hudBoundsCache.get(key);
  if (cached !== undefined) return cached;
  if (typeof document === 'undefined') return null;
  const [sx, sy, sw, sh] = hudCellOrigin(cell);
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const x = c.getContext('2d');
  if (!x) return null;
  x.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  const data = x.getImageData(0, 0, sw, sh).data;
  let minX = sw, minY = sh, maxX = -1, maxY = -1;
  for (let py = 0; py < sh; py++) {
    for (let px = 0; px < sw; px++) {
      if (data[(py * sw + px) * 4 + 3] > 10) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
  }
  if (maxX < 0) return null; // transparent readback — image still decoding; do NOT cache
  const bounds = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  hudBoundsCache.set(key, bounds);
  return bounds;
}

// Alpha-cropped sprite region. `tint` produces an offscreen canvas holding only
// the visible pixels, coloured by multiplying the tint under the sprite's own
// shading (destination-in silhouette, then multiply by the original).
function hudSprite(img: HTMLImageElement, cell: HudCell, tint?: string): HudSprite | null {
  const bounds = hudAlphaBounds(img, cell);
  const [sx, sy, sw, sh] = hudCellOrigin(cell);
  if (!bounds) {
    return { image: img, sx, sy, sw, sh };
  }
  if (!tint || typeof document === 'undefined') {
    return { image: img, sx: sx + bounds.x, sy: sy + bounds.y, sw: bounds.w, sh: bounds.h };
  }
  const key = `${img.src}|${cell.join(',')}|${tint}`;
  const cached = hudTintedCache.get(key);
  if (cached) {
    return { image: cached, sx: 0, sy: 0, sw: bounds.w, sh: bounds.h };
  }
  const c = document.createElement('canvas');
  c.width = bounds.w;
  c.height = bounds.h;
  const x = c.getContext('2d');
  if (!x) return null;
  const srcX = sx + bounds.x;
  const srcY = sy + bounds.y;
  x.drawImage(img, srcX, srcY, bounds.w, bounds.h, 0, 0, bounds.w, bounds.h);
  // Per-pixel tint: scale the tint colour by each pixel's luminance so the
  // sprite's shading survives; alpha is copied through untouched.
  const tintRgb = [1, 3, 5].map(i => parseInt(tint.slice(i, i + 2), 16) / 255);
  const data = x.getImageData(0, 0, bounds.w, bounds.h);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    const lum = (px[i] + px[i + 1] + px[i + 2]) / (3 * 255);
    px[i] = Math.round(tintRgb[0] * 255 * lum);
    px[i + 1] = Math.round(tintRgb[1] * 255 * lum);
    px[i + 2] = Math.round(tintRgb[2] * 255 * lum);
  }
  x.putImageData(data, 0, 0);
  hudTintedCache.set(key, c);
  return { image: c, sx: 0, sy: 0, sw: bounds.w, sh: bounds.h };
}

// Halving-step downscale cache for sprites drawn much smaller than their source.
function hudDownscaled(sprite: HudSprite, destW: number, key: string): HudSprite {
  if (sprite.sw / destW <= 2) return sprite;
  const cacheKey = `${key}|${Math.round(destW)}`;
  const hit = hudScaledCache.get(cacheKey);
  if (hit) return { image: hit, sx: 0, sy: 0, sw: hit.width, sh: hit.height };
  let w = sprite.sw;
  let h = sprite.sh;
  let src: CanvasImageSource = sprite.image;
  let sx = sprite.sx;
  let sy = sprite.sy;
  // Halve until the remaining shrink is <= 2x.
  while (w / destW > 2 && w > 1 && h > 1) {
    const nw = Math.max(1, Math.floor(w / 2));
    const nh = Math.max(1, Math.floor(h / 2));
    const c = document.createElement('canvas');
    c.width = nw;
    c.height = nh;
    const x = c.getContext('2d');
    if (!x) break;
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = 'high';
    x.drawImage(src, sx, sy, w, h, 0, 0, nw, nh);
    src = c;
    sx = 0;
    sy = 0;
    w = nw;
    h = nh;
  }
  if (src instanceof HTMLCanvasElement) hudScaledCache.set(cacheKey, src);
  return { image: src, sx, sy, sw: w, sh: h };
}

// Fits the sprite inside box [bx,by,bw,bh], aspect kept, centred horizontally,
// bottom-aligned. Positions rounded to whole device pixels.
function drawHudSprite(
  ctx: CanvasRenderingContext2D,
  sprite: HudSprite,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  dpr: number,
) {
  const fit = Math.min(bw / sprite.sw, bh / sprite.sh);
  const dw = sprite.sw * fit;
  const dh = sprite.sh * fit;
  const r = (v: number) => Math.round(v * dpr) / dpr;
  const dx = r(bx + (bw - dw) / 2);
  const dy = r(by + bh - dh);
  ctx.drawImage(sprite.image, sprite.sx, sprite.sy, sprite.sw, sprite.sh,
    dx, dy, r(dw), r(dh));
}

// Draws text whose VISIBLE digit height equals digitH (measureText
// ascent+descent). `top` is the top of the visible digits; `left` the left edge.
function drawHudText(
  ctx: CanvasRenderingContext2D,
  text: string,
  left: number,
  top: number,
  digitH: number,
  dpr: number,
) {
  const hud = CONFIG.hud;
  let fs = digitH * 1.5;
  ctx.font = `900 ${fs}px sans-serif`;
  let m = ctx.measureText(text);
  const vis = (m.actualBoundingBoxAscent || fs * 0.75) + (m.actualBoundingBoxDescent || fs * 0.25);
  fs *= digitH / vis;
  ctx.font = `900 ${fs}px sans-serif`;
  m = ctx.measureText(text);
  const ascent = m.actualBoundingBoxAscent ?? fs * 0.8;
  const baseline = top + ascent;
  const r = (v: number) => Math.round(v * dpr) / dpr;
  ctx.lineJoin = 'round';
  ctx.lineWidth = hud.outlinePx;
  ctx.strokeStyle = hud.outlineColor;
  ctx.strokeText(text, r(left), r(baseline));
  ctx.fillStyle = hud.textColor;
  ctx.fillText(text, r(left), r(baseline));
}

function drawHud(ctx: CanvasRenderingContext2D, images: RenderImages, engine: Engine, dpr: number) {
  const p1 = engine.players[0];
  const img = images.hud;
  // complete + naturalWidth: pixels must be decoded, not just headers parsed —
  // otherwise alpha-bounds/tint caches can lock in a transparent readback.
  if (!p1 || !img || !img.complete || img.naturalWidth === 0) return;
  const hud = CONFIG.hud;
  const s = hud.scale;
  const ox = hud.originX;
  const oy = hud.originY;
  const box = (b: HudBox): HudBox => [ox + b[0] * s, oy + b[1] * s, b[2] * s, b[3] * s];

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.globalAlpha = hud.iconAlpha;

  // Icons first; the numbers overlap their lower-right on purpose.
  const heart = hudSprite(img, hud.heartCell, hud.tint);
  const bomb = hudSprite(img, hud.bombCell);
  const rope = hudSprite(img, hud.ropeCell);
  const hudIcon = (sprite: HudSprite | null, b: HudBox, key: string) => {
    if (!sprite) return;
    // Intended on-screen width before any downscale, for the >2x shrink rule.
    const destW = Math.min(b[2], sprite.sw * (b[3] / sprite.sh));
    drawHudSprite(ctx, hudDownscaled(sprite, destW, key), b[0], b[1], b[2], b[3], dpr);
  };
  if (heart) hudIcon(heart, box(hud.heartBox), 'heart');
  if (bomb) hudIcon(bomb, box(hud.bombBox), 'bomb');
  if (rope) hudIcon(rope, box(hud.ropeBox), 'rope');
  ctx.globalAlpha = 1;

  const hp = hud.healthText;
  drawHudText(ctx, String(p1.hp), ox + hp.x * s, oy + hp.y * s, hp.h * s, dpr);
  const bt = hud.bombText;
  drawHudText(ctx, String(p1.bombCount), ox + bt.x * s, oy + bt.y * s, bt.h * s, dpr);
  const rt = hud.ropeText;
  drawHudText(ctx, String(p1.ropeCount), ox + rt.x * s, oy + rt.y * s, rt.h * s, dpr);
  ctx.restore();
}

export function renderScene(
  ctx: CanvasRenderingContext2D,
  engine: Engine,
  images: RenderImages,
  cw: number,
  ch: number,
  dpr: number,
  nowSec = 0,
  alpha = 1, // render-interpolation factor; 1 = latest physics state
) {
  const a = Math.max(0, Math.min(1, alpha));
  const camX = ix(engine.camX, engine.prevCamX, a);
  const camY = ix(engine.camY, engine.prevCamY, a);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, cw, ch);

  const scale = Math.min(cw / engine.viewW, ch / engine.viewH);
  const viewScreenW = engine.viewW * scale;
  const viewScreenH = engine.viewH * scale;
  const ox = (cw - viewScreenW) / 2;
  const oy = (ch - viewScreenH) / 2;

  // Clip strictly to the 16:9 viewport so background/overlays never bleed into letterbox/pillarbox bars.
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, viewScreenW, viewScreenH);
  ctx.clip();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  ctx.translate(-camX, -camY);

  // background: bg_cave tiled
  if (images.bg.naturalWidth > 0) {
    const bg = CONFIG.bgTilePx;
    const x0 = Math.floor(camX / bg) * bg;
    const y0 = Math.floor(camY / bg) * bg;
    for (let y = y0; y < camY + engine.viewH; y += bg) {
      for (let x = x0; x < camX + engine.viewW; x += bg) {
        ctx.drawImage(images.bg, x, y, bg, bg);
      }
    }
  }

  // tiles: pass 1 = inner fill (border_main for perimeter walls, floor_cave for interior),
  //        pass 2 = edge trim overlays centered on exposed boundaries.
  const { w, h, solid, material } = engine.level;
  const isSolid = (tx: number, ty: number) =>
    tx >= 0 && ty >= 0 && tx < w && ty < h && solid[tx + ty * w] === 1;
  const isBorderTile = (tx: number, ty: number) =>
    tx === 0 || ty === 0 || tx === w - 1 || ty === h - 1;
  const hasBorder = images.border.naturalWidth > 0;
  if (images.floor.naturalWidth > 0) {
    const cs = CONFIG.floorCellPx;
    const bcs = CONFIG.borderCellPx;
    const half = TILE / 2;
    const inner = CONFIG.tileInnerCell;
    const top = CONFIG.tileSurfaceCell;
    const bottom = CONFIG.tileBottomCell;
    const side = CONFIG.tileEdgeCell;

    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        if (!solid[tx + ty * w]) continue;
        if (hasBorder && isBorderTile(tx, ty)) {
          const b = CONFIG.borderInnerCell;
          ctx.drawImage(
            images.border,
            b[0] * bcs, b[1] * bcs, bcs, bcs,
            tx * TILE, ty * TILE, TILE, TILE,
          );
        } else {
          const filter = CONFIG.terrainMaterials[material[tx + ty * w]].filter;
          if (filter !== 'none') ctx.filter = filter;
          ctx.drawImage(
            images.floor,
            inner[0] * cs, inner[1] * cs, cs, cs,
            tx * TILE, ty * TILE, TILE, TILE,
          );
          if (filter !== 'none') ctx.filter = 'none';
        }
      }
    }

    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        if (!solid[tx + ty * w]) continue;
        const px = tx * TILE;
        const py = ty * TILE;
        const useBorder = hasBorder && isBorderTile(tx, ty);
        const sheet = useBorder ? images.border : images.floor;
        const sc = useBorder ? bcs : cs;
        const tCell = useBorder ? CONFIG.borderTopCell : top;
        const bCell = useBorder ? CONFIG.borderBottomCell : bottom;
        const sCell = useBorder ? CONFIG.borderEdgeCell : side;
        const filter = useBorder ? 'none' : CONFIG.terrainMaterials[material[tx + ty * w]].filter;
        if (filter !== 'none') ctx.filter = filter;

        if (!isSolid(tx, ty - 1)) {
          ctx.drawImage(
            sheet,
            tCell[0] * sc, tCell[1] * sc, sc, sc,
            px, py - half, TILE, TILE,
          );
        }
        if (!isSolid(tx, ty + 1)) {
          ctx.drawImage(
            sheet,
            bCell[0] * sc, bCell[1] * sc, sc, sc,
            px, py + half, TILE, TILE,
          );
        }
        if (!isSolid(tx + 1, ty)) {
          ctx.drawImage(
            sheet,
            sCell[0] * sc, sCell[1] * sc, sc, sc,
            px + half, py, TILE, TILE,
          );
        }
        if (!isSolid(tx - 1, ty)) {
          ctx.save();
          ctx.translate(px, py);
          ctx.scale(-1, 1);
          ctx.drawImage(
            sheet,
            sCell[0] * sc, sCell[1] * sc, sc, sc,
            -half, 0, TILE, TILE,
          );
          ctx.restore();
        }
        if (filter !== 'none') ctx.filter = 'none';
      }
    }
  } else {
    ctx.fillStyle = '#4a5160';
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        if (solid[tx + ty * w]) {
          ctx.fillRect(tx * TILE, ty * TILE, TILE, TILE);
        }
      }
    }
  }

  drawRopes(ctx, images.player, engine, a);
  drawSmoke(ctx, images.blood, engine, a);
  // Held entities are skipped here and drawn on top of their carrier below.
  const heldSet = new Set(
    engine.players.map(p => p.held).filter((h): h is NonNullable<typeof h> => h !== null),
  );
  for (const prop of engine.props) {
    if (!heldSet.has(prop)) drawProp(ctx, images.items, prop, a);
  }
  if (images.items.naturalWidth > 0) {
    const cs = CONFIG.itemsCellPx;
    for (const item of engine.cratePickups) {
      if (!item.alive) continue;
      const entry = CONFIG.crate.loot.find(l => l.kind === item.kind);
      if (!entry) continue;
      const drawSize = entry.spriteTiles * TILE;
      const scale = drawSize / cs;
      const cx = ix(item.x, item.prevX, a) + item.w / 2;
      const fy = ix(item.y, item.prevY, a);
      const dy = fy - (cs - entry.bottomPadPx) * scale;
      ctx.drawImage(
        images.items,
        entry.cell[0] * cs, entry.cell[1] * cs, cs, cs,
        cx - drawSize / 2, dy, drawSize, drawSize,
      );
    }
  }
  for (const e of engine.enemies) {
    if (!heldSet.has(e)) drawEnemy(ctx, images.caveman, images.player, e, nowSec, a);
  }
  for (const p of engine.players) {
    // A dummy carried while climbing renders behind the carrier's sprite.
    const held = p.held;
    if (p.onRope != null && held && 'human' in held && held.kind === 'dummy') {
      const defaultSize = CONFIG.player.spriteBoxTiles * TILE;
      drawPlayer(ctx, images.player, held, nowSec, a, engine.getHeldItemToolVisualSize(p, held, defaultSize));
    }
    drawPlayer(ctx, images.player, p, nowSec, a);
  }
  for (const p of engine.players) {
    const held = p.held;
    if (!held) continue;
    if (p.onRope != null && 'human' in held && held.kind === 'dummy') continue;
    if ('human' in held) {
      const defaultSize = CONFIG.player.spriteBoxTiles * TILE;
      drawPlayer(ctx, images.player, held, nowSec, a, engine.getHeldItemToolVisualSize(p, held, defaultSize));
    } else if ('charging' in held) {
      const defaultSize = CONFIG.itemMetrics.caveman.spriteTiles * TILE;
      drawEnemy(ctx, images.caveman, images.player, held, nowSec, a,
        engine.isHeldItemToolEnabled ? engine.getHeldItemToolVisualSize(p, held, defaultSize) : defaultSize);
    } else if (held.kind === 'bomb') {
      const defaultSize = held.h;
      drawProp(ctx, images.items, held, a, engine.getHeldItemToolVisualSize(p, held, defaultSize));
    } else {
      const defaultSize = CONFIG.itemMetrics[held.kind].spriteTiles * TILE;
      drawProp(ctx, images.items, held, a,
        engine.isHeldItemToolEnabled ? engine.getHeldItemToolVisualSize(p, held, defaultSize) : defaultSize);
    }
  }
  drawDebris(ctx, images, engine, a);
  for (const explosion of engine.explosions) drawExplosion(ctx, images.fxExplosion, explosion);
  drawBlood(ctx, images.blood, engine.blood, a);
  if (images.items.naturalWidth > 0 && engine.pickupPopups.length > 0) {
    const cs = CONFIG.itemsCellPx;
    const drawSize = CONFIG.crate.pickupPopup.sizeTiles * TILE;
    for (const pop of engine.pickupPopups) {
      const entry = CONFIG.crate.loot.find(l => l.kind === pop.kind);
      if (!entry) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, pop.life / pop.maxLife));
      ctx.drawImage(
        images.items,
        entry.cell[0] * cs, entry.cell[1] * cs, cs, cs,
        pop.x - drawSize / 2, pop.y - drawSize / 2, drawSize, drawSize,
      );
      ctx.restore();
    }
  }
  engine.drawDebugFlightTrace(ctx);
  engine.drawDebugGrid(ctx);
  ctx.restore();
  engine.drawHeldItemToolOverlay(ctx);
  if (engine.impactDebug.enabled) {
    engine.impactDebug.draw(ctx, cw, ch, FIXED_DT, [...engine.players, ...engine.enemies, ...engine.props]);
  }
  drawHud(ctx, images, engine, dpr);
}
