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
    // Normal/red cells share the same crop bounds; keep one stable anchor as fuse speed changes.
    const cellIndex = flashing ? 1 : 0;
    const cell = CONFIG.bomb.itemCells[cellIndex];
    const cs = CONFIG.itemsCellPx;
    const cellScale = boxSize / cs;
    const drawX = px + (prop.w - boxSize) / 2;
    const drawY = top + CONFIG.bomb.itemBottomPadPx[cellIndex] * cellScale;
    const visualCenterX = itemsImg.naturalWidth > 0
      ? drawX + CONFIG.bomb.itemVisibleCenterPx[0] * cellScale
      : px + prop.w / 2;
    const visualCenterY = itemsImg.naturalWidth > 0
      ? drawY + CONFIG.bomb.itemVisibleCenterPx[1] * cellScale
      : py - boxSize * 0.4;
    ctx.save();
    ctx.translate(visualCenterX, visualCenterY);
    ctx.rotate(prop.rotation ?? 0);
    if (itemsImg.naturalWidth > 0) {
      ctx.drawImage(
        itemsImg,
        cell[0] * cs, cell[1] * cs, cs, cs,
        drawX - visualCenterX, drawY - visualCenterY,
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
    // Draw the full uncropped 128x128 cell scaled so the visible opaque height matches prop.h,
    // shifted down by its bottom transparent padding so the sprite stands flush on the floor.
    const scale = boxSize / item.opaqueH;
    const drawSize = cs * scale;
    const cx = px + prop.w / 2;
    const dx = cx - drawSize / 2;
    const dy = py - (cs - item.bottomPadPx) * scale;
    ctx.drawImage(
      itemsImg,
      item.cell[0] * cs, item.cell[1] * cs, cs, cs,
      dx, dy, drawSize, drawSize,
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
  const box = visualSizePx ?? TILE * CONFIG.cavemanBoxTiles;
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
      cx - box / 2, ey - box, box, box,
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
  const dx = cx - box / 2;
  const dy = py - box;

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
  for (const e of engine.enemies) {
    if (!heldSet.has(e)) drawEnemy(ctx, images.caveman, images.player, e, nowSec, a);
  }
  for (const p of engine.players) drawPlayer(ctx, images.player, p, nowSec, a);
  for (const p of engine.players) {
    const held = p.held;
    if (!held) continue;
    if ('human' in held) {
      const defaultSize = CONFIG.player.spriteBoxTiles * TILE;
      drawPlayer(ctx, images.player, held, nowSec, a, engine.getHeldItemToolVisualSize(p, held, defaultSize));
    } else if ('charging' in held) {
      const defaultSize = CONFIG.cavemanBoxTiles * TILE;
      drawEnemy(ctx, images.caveman, images.player, held, nowSec, a, engine.getHeldItemToolVisualSize(p, held, defaultSize));
    } else {
      const defaultSize = held.kind === 'rock'
        ? CONFIG.carry.rockHeldSizeOfSpriteHeight * CONFIG.player.spriteBoxTiles * TILE
        : held.h;
      drawProp(ctx, images.items, held, a, engine.getHeldItemToolVisualSize(p, held, defaultSize));
    }
  }
  drawDebris(ctx, images, engine, a);
  for (const explosion of engine.explosions) drawExplosion(ctx, images.fxExplosion, explosion);
  drawBlood(ctx, images.blood, engine.blood, a);
  engine.drawDebugFlightTrace(ctx);
  engine.drawDebugGrid(ctx);
  ctx.restore();
  engine.drawHeldItemToolOverlay(ctx);
  if (engine.impactDebug.enabled) {
    engine.impactDebug.draw(ctx, cw, ch, FIXED_DT, [...engine.players, ...engine.enemies, ...engine.props]);
  }
}
