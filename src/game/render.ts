import {
  FIXED_DT,
  getWhipBox,
  whipFrame,
  whipSwingGroup,
  type Engine,
} from "./engine";
import { CONFIG } from "./config";
import { explosionFrame } from "./explosionEffects";
import {
  drawShopBackdrop,
  drawShopDecorations,
  drawShopDialogue,
  drawShopkeepers,
  drawShopPriceTags,
  drawShopStock,
  drawShopStockItem,
  drawShopWoodTile,
} from "./shop/render";
import type { ShopItemId } from "./shop/types";
import {
  TILE,
  type BloodParticle,
  type EnemyState,
  type PlayerState,
  type PropState,
} from "./types";

export interface RenderImages {
  player: HTMLImageElement;
  floor: HTMLImageElement;
  border: HTMLImageElement;
  caveman: HTMLImageElement;
  items: HTMLImageElement;
  blood: HTMLImageElement;
  bg: HTMLImageElement;
  fxExplosion?: HTMLImageElement;
  fxBig?: HTMLImageElement;
  rubble?: HTMLImageElement;
  hud?: HTMLImageElement;
  corpse?: HTMLImageElement;
  floorWood?: HTMLImageElement;
  shopkeeper?: HTMLImageElement;
  hudText?: HTMLImageElement;
  dieRoll?: HTMLImageElement;
  usaFlag?: HTMLImageElement;
  shopEntities?: Partial<Record<ShopItemId, HTMLImageElement>>;
}

const WALK_FRAMES = 8; // frames 2-9
const STAND_FRAME = 0; // frame 1 (zero-based)

function frameIndex(p: PlayerState, heldByCarrier = false): number {
  const fps = CONFIG.player.walkAnimFps;
  // A carried player/dummy: the dedicated carried pose while stunned, the
  // still "hands up" frame otherwise. Dead is handled by the caller before
  // frameIndex runs; recovery just falls back to heldStillFrame here.
  if (heldByCarrier) {
    return p.stunT > 0
      ? CONFIG.player.carriedStunFrame
      : CONFIG.player.heldStillFrame;
  }
  // Official ENT_TYPE_CHAR key 19: whip arm cells ride the same 19-frame
  // swing counter as the lash (flat sheet indices 64-69). Frame 0 is the
  // press frame — the whip has not appeared yet, show the normal pose.
  if (p.whipT > 0) {
    const frame = whipFrame(p);
    if (frame > 0) return whipSwingGroup(frame).player;
  }
  // Stunned dummy lies like a corpse: one still frame on the floor, one in the air.
  if (p.stunT > 0) {
    const cell = p.onGround
      ? CONFIG.dummyCorpseGroundCell
      : CONFIG.dummyCorpseAirCell;
    return cell[1] * 16 + cell[0];
  }
  if (p.onRope != null) {
    const rope = CONFIG.rope;
    const step = Math.floor(p.animT * rope.climbFps) % rope.climbFrames;
    const col =
      p.vy === 0
        ? rope.restColumn
        : p.vy < 0
          ? step
          : rope.climbFrames - 1 - step;
    return rope.climbRow * 16 + col;
  }
  if (p.crawlOff) {
    const { cells, frames } = CONFIG.player.crawlOff;
    return cells[Math.floor((p.crawlOff.frame * cells.length) / frames)];
  }
  if (p.hanging) {
    return 59; // still ledge-hang pose (row 3, col 11)
  }
  if (!p.onGround) {
    if (p.vy < 0) return 144 + (Math.floor(p.animT * fps) % 3); // frames 145-147
    return 148 + (Math.floor(p.animT * fps) % 4); // frames 149-152
  }
  if (p.crouching) {
    if (p.movingAgainstWall || Math.abs(p.vx) > 0) {
      return 21 + (Math.floor(p.animT * CONFIG.player.crawlAnimFps) % 7); // frames 22-28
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
    return 1 + (Math.floor(p.animT * fps) % WALK_FRAMES); // frames 2-9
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
  const frame = whipFrame(p);
  if (frame <= 0) return;
  const group = whipSwingGroup(frame);
  // Lash cell drawn at the same scale as the player cell, centred on the
  // measured offset from the player centre; forward is mirrored by facing.
  const px = ix(p.x, p.prevX, alpha);
  const py = ix(p.y, p.prevY, alpha);
  const cx = px + p.w / 2;
  const cy = py - CONFIG.actorCenterAboveFeetTiles * TILE;
  const sx = cx + p.facing * group.spriteFwd * TILE;
  const sy = cy - group.spriteUp * TILE;
  const size = TILE * CONFIG.player.spriteBoxTiles;

  ctx.save();
  ctx.translate(sx, sy);
  if (p.facing < 0) ctx.scale(-1, 1);
  if (img.naturalWidth > 0) {
    const fs = img.naturalWidth / 16;
    const cell = group.whip;
    ctx.drawImage(
      img,
      (cell % 16) * fs,
      Math.floor(cell / 16) * fs,
      fs,
      fs,
      -size / 2,
      -size / 2,
      size,
      size,
    );
  } else {
    ctx.fillStyle = "rgba(255, 240, 180, 0.85)";
    ctx.fillRect(-size / 2, -size / 2, size, size);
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
    col * fs,
    CONFIG.stunBirdsRow * fs,
    fs,
    fs,
    cx - bw / 2,
    topY - bw * CONFIG.stunBirdsHeightFactor,
    bw,
    bw,
  );
}

function drawProp(
  ctx: CanvasRenderingContext2D,
  itemsImg: HTMLImageElement,
  prop: PropState,
  alpha: number,
  visualSizePx?: number,
  correctionX = 0,
  dieRollImg?: HTMLImageElement,
) {
  if (!prop.alive) return;
  const px = ix(prop.x, prop.prevX, alpha) + correctionX;
  const py = ix(prop.y, prop.prevY, alpha);
  const boxSize =
    visualSizePx ??
    (prop.kind === "bomb" ? CONFIG.bomb.spriteSizeTiles * TILE : prop.h);
  const top = py - boxSize;
  if (prop.kind === "bomb") {
    const elapsed = Math.max(
      0,
      CONFIG.bomb.fuseSeconds - (prop.fuseT ?? CONFIG.bomb.fuseSeconds),
    );
    const interval =
      (prop.fuseT ?? CONFIG.bomb.fuseSeconds) <=
      CONFIG.bomb.flashFastLastSeconds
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
        cell[0] * cs,
        cell[1] * cs,
        cs,
        cs,
        -boxSize / 2,
        -boxSize / 2,
        boxSize,
        boxSize,
      );
    } else {
      ctx.fillStyle = "#24252a";
      ctx.beginPath();
      ctx.arc(0, 0, boxSize * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#d79b42";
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
    const metric = CONFIG.itemMetrics[prop.kind];
    const drawSize = visualSizePx ?? metric.spriteTiles * TILE;
    const itemCx = px + prop.w / 2;
    const itemCy = py - prop.h / 2 + metric.centerOffsetY * TILE;
    if (prop.kind === "die") {
      const d = CONFIG.die;
      const useRoll =
        !!prop.dieRolling && !!dieRollImg && dieRollImg.naturalWidth > 0;
      const img = useRoll ? dieRollImg! : itemsImg;
      const cellPx = useRoll ? d.rollCellPx : cs;
      const col = useRoll
        ? Math.floor((prop.dieSpin ?? 0) / d.rollIntervalTicks) % d.rollFrames
        : d.faceFirstCol +
          Math.min(6, Math.max(1, Math.round(prop.dieFace ?? 6))) -
          1;
      const row = useRoll ? 0 : d.faceRow;
      ctx.drawImage(
        img,
        col * cellPx,
        row * cellPx,
        cellPx,
        cellPx,
        itemCx - drawSize / 2,
        itemCy - drawSize / 2,
        drawSize,
        drawSize,
      );
    } else if (prop.kind === "shotgun" && prop.facing === -1) {
      ctx.save();
      ctx.translate(itemCx, itemCy);
      ctx.scale(-1, 1);
      ctx.drawImage(
        itemsImg,
        metric.cell[0] * cs,
        metric.cell[1] * cs,
        cs,
        cs,
        -drawSize / 2,
        -drawSize / 2,
        drawSize,
        drawSize,
      );
      ctx.restore();
    } else {
      ctx.drawImage(
        itemsImg,
        metric.cell[0] * cs,
        metric.cell[1] * cs,
        cs,
        cs,
        itemCx - drawSize / 2,
        itemCy - drawSize / 2,
        drawSize,
        drawSize,
      );
    }
  } else {
    ctx.fillStyle =
      prop.kind === "pot"
        ? "#c96f3b"
        : prop.kind === "crate"
          ? "#a6753d"
          : "#8e949e";
    ctx.fillRect(px + (prop.w - boxSize) / 2, top, boxSize, boxSize);
    ctx.strokeStyle = "#1b1b1b";
    ctx.lineWidth = 2;
    ctx.strokeRect(px + (prop.w - boxSize) / 2, top, boxSize, boxSize);
  }
}

function drawRopes(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  engine: Engine,
  alpha: number,
) {
  if (!image.naturalWidth) return;
  const spec = CONFIG.rope;
  const cell = image.naturalWidth / 16;
  const height = spec.segmentHeight * TILE;
  for (const rope of engine.ropes) {
    for (let i = 0; i < rope.segments; i++) {
      const last = i === rope.segments - 1;
      const sprite =
        i === 0
          ? last
            ? spec.singleCell
            : spec.anchorCell
          : !last
            ? spec.middleCell
            : rope.complete
              ? spec.endCell
              : spec.unrollingCell;
      ctx.drawImage(
        image,
        sprite[0] * cell,
        sprite[1] * cell,
        cell,
        cell,
        rope.x - TILE / 2,
        rope.top + i * height,
        TILE,
        height,
      );
    }
  }
  for (const shot of engine.ropeProjectiles) {
    const cx = shot.x + shot.w / 2;
    const cy = ix(shot.y, shot.prevY, alpha) - shot.h / 2;
    ctx.drawImage(
      image,
      spec.shotCell[0] * cell,
      spec.shotCell[1] * cell,
      cell,
      cell,
      cx - TILE / 2,
      cy - TILE / 2,
      TILE,
      TILE,
    );
  }
}

function drawExplosion(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | undefined,
  explosion: Engine["explosions"][number],
) {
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

function drawSmoke(
  ctx: CanvasRenderingContext2D,
  sheet: HTMLImageElement,
  engine: Engine,
  a: number,
) {
  const clouds = engine.explosionEffects.smoke;
  if (!clouds.length || !sheet.naturalWidth) return;
  const cs = CONFIG.blood.cellPx; // shared fx_small atlas
  ctx.save();
  for (const cloud of clouds) {
    const [col, row] = cloud.profile.cell;
    const x = ix(cloud.x, cloud.prevX, a);
    const y = ix(cloud.y, cloud.prevY, a);
    ctx.globalAlpha = cloud.opacity;
    ctx.drawImage(
      sheet,
      col * cs,
      row * cs,
      cs,
      cs,
      x - cloud.size / 2,
      y - cloud.size / 2,
      cloud.size,
      cloud.size,
    );
  }
  ctx.restore();
}

function drawDebris(
  ctx: CanvasRenderingContext2D,
  images: RenderImages,
  engine: Engine,
  a: number,
) {
  if (!images.rubble?.naturalWidth) return;
  const { rubbleCellPx: cs, flame, secondary } = CONFIG.explosionEffects;
  for (const piece of engine.itemDebris.pieces) {
    const [col, row] = piece.cell;
    ctx.save();
    ctx.translate(
      ix(piece.x, piece.prevX, a) + piece.w / 2,
      ix(piece.y, piece.prevY, a) - piece.h / 2,
    );
    ctx.rotate(
      piece.angle - (piece.age && !piece.onGround ? (1 - a) * piece.spin : 0),
    );
    ctx.drawImage(
      images.rubble,
      col * cs,
      row * cs,
      cs,
      cs,
      -piece.widthPx / 2,
      -piece.heightPx / 2,
      piece.widthPx,
      piece.heightPx,
    );
    ctx.restore();
  }
  const small = CONFIG.blood.cellPx;
  for (const piece of engine.explosionEffects.debris) {
    const [col, row] = CONFIG.terrainMaterials[piece.material].rubbleCell;
    const x = ix(piece.x, piece.prevX, a);
    const y = ix(piece.y, piece.prevY, a);
    ctx.save();
    ctx.translate(x, y);
    if (
      piece.primary &&
      piece.ageFrames < flame.fadeFrames &&
      images.blood.naturalWidth
    ) {
      // The hot edge trails the velocity, independently of rubble rotation.
      ctx.save();
      ctx.rotate(Math.atan2(piece.vy, piece.vx));
      ctx.globalAlpha =
        flame.opacity * (1 - piece.ageFrames / flame.fadeFrames);
      const w = piece.w * flame.length;
      const h = piece.h * flame.width;
      ctx.drawImage(
        images.blood,
        flame.cell[0] * small,
        flame.cell[1] * small,
        small,
        small,
        piece.w / 2 - w,
        -h / 2,
        w,
        h,
      );
      ctx.restore();
    }
    if (!piece.primary)
      ctx.globalAlpha = Math.min(
        1,
        (piece.lifeFrames - piece.ageFrames) / secondary.fadeFrames,
      );
    ctx.rotate(piece.angle - (piece.ageFrames ? (1 - a) * piece.spin : 0));
    ctx.drawImage(
      images.rubble,
      col * cs,
      row * cs,
      cs,
      cs,
      -piece.w / 2,
      -piece.h / 2,
      piece.w,
      piece.h,
    );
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
        cell =
          frames[Math.floor(e.animT * CONFIG.cavemanTumbleFps) % frames.length];
      } else {
        cell = CONFIG.cavemanCorpseCell;
      }
    } else if (e.charging) {
      const frames = CONFIG.cavemanChargeCells;
      cell =
        frames[Math.floor(e.animT * CONFIG.cavemanChargeFps) % frames.length];
    } else if (Math.abs(e.vx) > 0) {
      const frames = CONFIG.cavemanWalkCells;
      cell =
        frames[Math.floor(e.animT * CONFIG.cavemanWalkFps) % frames.length];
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
      cell[0] * cs,
      cell[1] * cs,
      cs,
      cs,
      cx - box / 2,
      itemCy - box / 2,
      box,
      box,
    );
    ctx.restore();
  } else {
    ctx.fillStyle = !e.alive ? "#5c2a24" : e.stunT > 0 ? "#e8c547" : "#b84a39";
    const drawX = visualSizePx === undefined ? ex : cx - box / 2;
    const drawY = visualSizePx === undefined ? top : ey - box;
    const drawW = visualSizePx === undefined ? e.w : box;
    const drawH = visualSizePx === undefined ? e.h : box;
    ctx.fillRect(drawX, drawY, drawW, drawH);
    ctx.strokeStyle = "#1b1b1b";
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
        cell[0] * cs,
        cell[1] * cs,
        cs,
        cs,
        bx - b.size / 2,
        by - b.size / 2,
        b.size,
        b.size,
      );
    } else {
      ctx.fillStyle = "#c81d25";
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
  heldByCarrier = false,
  corpseImg?: HTMLImageElement,
  thrownFlight = false,
) {
  const px = ix(p.x, p.prevX, alpha);
  const py = ix(p.y, p.prevY, alpha);
  const box = visualSizePx ?? TILE * CONFIG.player.spriteBoxTiles;
  const cx = px + p.w / 2;
  // Center the 1.25 x 1.25 sprite on the player center (0.55 above feet), not the hitbox.
  const cy = py - CONFIG.actorCenterAboveFeetTiles * TILE;
  const dx = cx - box / 2;
  const dy = cy - box / 2;

  // The whip lash always draws behind the player sprite.
  if (p.alive) drawWhip(ctx, img, p, alpha);

  ctx.save();
  if (p.facing < 0) {
    ctx.translate(cx, 0);
    ctx.scale(-1, 1);
    ctx.translate(-cx, 0);
  }
  // A corpse in thrown flight keeps the living throw animation: the same
  // air/ground still frames from the character sheet (the diagonal cell is
  // the tumble pose), same facing flip, and no stun birds (birds only draw
  // for living stunned entities). At rest it falls back to the corpse image.
  // A carried dead player/dummy uses the same carried pose as a carried
  // stunned one — frame-for-frame, no birds (birds only draw for the living).
  if (!p.alive && heldByCarrier && img.naturalWidth > 0) {
    const fs = img.naturalWidth / 16;
    const idx = CONFIG.player.carriedStunFrame;
    ctx.drawImage(
      img,
      (idx % 16) * fs,
      Math.floor(idx / 16) * fs,
      fs,
      fs,
      dx,
      dy,
      box,
      box,
    );
  } else if (
    !p.alive &&
    !thrownFlight &&
    corpseImg &&
    corpseImg.naturalWidth > 0
  ) {
    ctx.drawImage(
      corpseImg,
      0,
      0,
      corpseImg.naturalWidth,
      corpseImg.naturalHeight,
      dx,
      dy,
      box,
      box,
    );
  } else if (img.naturalWidth > 0) {
    const fs = img.naturalWidth / 16;
    let col: number;
    let row: number;
    if (!p.alive) {
      // One still frame while lying on the floor, one still frame while airborne.
      const deadCell = p.onGround
        ? CONFIG.dummyCorpseGroundCell
        : CONFIG.dummyCorpseAirCell;
      col = deadCell[0];
      row = deadCell[1];
    } else {
      const idx = frameIndex(p, heldByCarrier);
      col = idx % 16;
      row = Math.floor(idx / 16);
    }
    ctx.drawImage(img, col * fs, row * fs, fs, fs, dx, dy, box, box);
  } else {
    ctx.fillStyle = p.alive ? "#e84545" : "#6e2323";
    ctx.fillRect(dx, dy, box, box);
  }
  ctx.restore();
  if (p.alive && p.stunT > 0) {
    drawStunBirds(ctx, img, cx, py - p.h, nowSec);
  }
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
const tileCellCache = new WeakMap<
  HTMLImageElement,
  Map<string, HTMLCanvasElement>
>();

// Pre-cut an atlas cell into its own offscreen canvas so bilinear filtering
// clamps strictly to that tile and never bleeds from neighboring atlas cells.
function getTileCell(
  img: HTMLImageElement,
  cell: readonly [number, number],
  cellPx: number,
): HTMLCanvasElement | null {
  if (typeof document === "undefined" || !img.complete || img.naturalWidth <= 0)
    return null;
  let map = tileCellCache.get(img);
  if (!map) {
    map = new Map();
    tileCellCache.set(img, map);
  }
  const key = `${cell[0]},${cell[1]},${cellPx}`;
  const hit = map.get(key);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = cellPx;
  canvas.height = cellPx;
  const cctx = canvas.getContext("2d");
  if (!cctx) return null;
  cctx.imageSmoothingEnabled = false;
  cctx.drawImage(
    img,
    cell[0] * cellPx,
    cell[1] * cellPx,
    cellPx,
    cellPx,
    0,
    0,
    cellPx,
    cellPx,
  );
  map.set(key, canvas);
  return canvas;
}

// Draws a tile atlas cell (or vertical half of a straddling border strip).
// Uses the pre-cut cell canvas in the browser; falls back to a 0.5 px inset on
// outer cell edges when offscreen canvases are unavailable (e.g., Node tests).
export function drawTileCell(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  cell: readonly [number, number],
  cellPx: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  slice: "full" | "topHalf" | "bottomHalf" = "full",
) {
  const cached = getTileCell(img, cell, cellPx);
  const halfPx = cellPx / 2;
  if (cached) {
    const sy = slice === "bottomHalf" ? halfPx : 0;
    const sh = slice === "full" ? cellPx : halfPx;
    ctx.drawImage(cached, 0, sy, cellPx, sh, dx, dy, dw, dh);
    return;
  }
  const inset = 0.5;
  const sx = cell[0] * cellPx + inset;
  const sw = cellPx - inset * 2;
  if (slice === "topHalf") {
    ctx.drawImage(
      img,
      sx,
      cell[1] * cellPx + inset,
      sw,
      halfPx - inset,
      dx,
      dy,
      dw,
      dh,
    );
  } else if (slice === "bottomHalf") {
    ctx.drawImage(
      img,
      sx,
      cell[1] * cellPx + halfPx,
      sw,
      halfPx - inset,
      dx,
      dy,
      dw,
      dh,
    );
  } else {
    ctx.drawImage(
      img,
      sx,
      cell[1] * cellPx + inset,
      sw,
      cellPx - inset * 2,
      dx,
      dy,
      dw,
      dh,
    );
  }
}

function hudCellOrigin(cell: HudCell): [number, number, number, number] {
  return [cell[0], cell[1], cell[2] - cell[0], cell[3] - cell[1]];
}

function hudAlphaBounds(
  img: HTMLImageElement,
  cell: HudCell,
): AlphaBounds | null {
  const key = `${img.src}|${cell.join(",")}`;
  const cached = hudBoundsCache.get(key);
  if (cached !== undefined) return cached;
  if (typeof document === "undefined") return null;
  const [sx, sy, sw, sh] = hudCellOrigin(cell);
  const c = document.createElement("canvas");
  c.width = sw;
  c.height = sh;
  const x = c.getContext("2d");
  if (!x) return null;
  x.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  const data = x.getImageData(0, 0, sw, sh).data;
  let minX = sw,
    minY = sh,
    maxX = -1,
    maxY = -1;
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
function hudSprite(
  img: HTMLImageElement,
  cell: HudCell,
  tint?: string,
): HudSprite | null {
  const bounds = hudAlphaBounds(img, cell);
  const [sx, sy, sw, sh] = hudCellOrigin(cell);
  if (!bounds) {
    return { image: img, sx, sy, sw, sh };
  }
  if (!tint || typeof document === "undefined") {
    return {
      image: img,
      sx: sx + bounds.x,
      sy: sy + bounds.y,
      sw: bounds.w,
      sh: bounds.h,
    };
  }
  const key = `${img.src}|${cell.join(",")}|${tint}`;
  const cached = hudTintedCache.get(key);
  if (cached) {
    return { image: cached, sx: 0, sy: 0, sw: bounds.w, sh: bounds.h };
  }
  const c = document.createElement("canvas");
  c.width = bounds.w;
  c.height = bounds.h;
  const x = c.getContext("2d");
  if (!x) return null;
  const srcX = sx + bounds.x;
  const srcY = sy + bounds.y;
  x.drawImage(img, srcX, srcY, bounds.w, bounds.h, 0, 0, bounds.w, bounds.h);
  // Per-pixel tint: scale the tint colour by each pixel's luminance so the
  // sprite's shading survives; alpha is copied through untouched.
  const tintRgb = [1, 3, 5].map(
    (i) => parseInt(tint.slice(i, i + 2), 16) / 255,
  );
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
function hudDownscaled(
  sprite: HudSprite,
  destW: number,
  key: string,
): HudSprite {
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
    const c = document.createElement("canvas");
    c.width = nw;
    c.height = nh;
    const x = c.getContext("2d");
    if (!x) break;
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = "high";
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
  ctx.drawImage(
    sprite.image,
    sprite.sx,
    sprite.sy,
    sprite.sw,
    sprite.sh,
    dx,
    dy,
    r(dw),
    r(dh),
  );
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
  const vis =
    (m.actualBoundingBoxAscent || fs * 0.75) +
    (m.actualBoundingBoxDescent || fs * 0.25);
  fs *= digitH / vis;
  ctx.font = `900 ${fs}px sans-serif`;
  m = ctx.measureText(text);
  const ascent = m.actualBoundingBoxAscent ?? fs * 0.8;
  const baseline = top + ascent;
  const r = (v: number) => Math.round(v * dpr) / dpr;
  ctx.lineJoin = "round";
  ctx.lineWidth = hud.outlinePx;
  ctx.strokeStyle = hud.outlineColor;
  ctx.strokeText(text, r(left), r(baseline));
  ctx.fillStyle = hud.textColor;
  ctx.fillText(text, r(left), r(baseline));
}

function drawHud(
  ctx: CanvasRenderingContext2D,
  images: RenderImages,
  engine: Engine,
  dpr: number,
  cw: number,
) {
  const p1 = engine.players[0];
  const img = images.hud;
  // complete + naturalWidth: pixels must be decoded, not just headers parsed —
  // otherwise alpha-bounds/tint caches can lock in a transparent readback.
  if (!p1 || !img || !img.complete || img.naturalWidth === 0) return;
  const hud = CONFIG.hud;
  const s = hud.scale;
  const ox = hud.originX;
  const oy = hud.originY;
  const box = (b: HudBox): HudBox => [
    ox + b[0] * s,
    oy + b[1] * s,
    b[2] * s,
    b[3] * s,
  ];

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.globalAlpha = hud.iconAlpha;

  // Icons first; the numbers overlap their lower-right on purpose.
  const heart = hudSprite(img, hud.heartCell, hud.tint);
  const bomb = hudSprite(img, hud.bombCell);
  const rope = hudSprite(img, hud.ropeCell);
  const hudIcon = (sprite: HudSprite | null, b: HudBox, key: string) => {
    if (!sprite) return;
    // Intended on-screen width before any downscale, for the >2x shrink rule.
    const destW = Math.min(b[2], sprite.sw * (b[3] / sprite.sh));
    drawHudSprite(
      ctx,
      hudDownscaled(sprite, destW, key),
      b[0],
      b[1],
      b[2],
      b[3],
      dpr,
    );
  };
  if (heart) hudIcon(heart, box(hud.heartBox), "heart");
  if (bomb) hudIcon(bomb, box(hud.bombBox), "bomb");
  if (rope) hudIcon(rope, box(hud.ropeBox), "rope");
  ctx.globalAlpha = 1;

  const hp = hud.healthText;
  drawHudText(ctx, String(p1.hp), ox + hp.x * s, oy + hp.y * s, hp.h * s, dpr);
  const bt = hud.bombText;
  drawHudText(
    ctx,
    String(p1.bombCount),
    ox + bt.x * s,
    oy + bt.y * s,
    bt.h * s,
    dpr,
  );
  const rt = hud.ropeText;
  drawHudText(
    ctx,
    String(p1.ropeCount),
    ox + rt.x * s,
    oy + rt.y * s,
    rt.h * s,
    dpr,
  );
  // Top-right per-player money counter (gold $ icon + amount).
  const moneyStr = String(engine.shop.getPlayerState(p1.id).money);
  const mc = hud.money;
  const digitH = mc.textH * s;
  let fs = digitH * 1.5;
  ctx.font = `900 ${fs}px sans-serif`;
  const visMeasure = ctx.measureText(moneyStr);
  const visH =
    (visMeasure.actualBoundingBoxAscent || fs * 0.75) +
    (visMeasure.actualBoundingBoxDescent || fs * 0.25);
  fs *= digitH / visH;
  ctx.font = `900 ${fs}px sans-serif`;
  const textWidth = ctx.measureText(moneyStr).width;
  const textLeft = cw - ox * s - textWidth;
  const textTop = oy + (mc.iconSize * s - digitH) / 2;
  const dollar = hudSprite(img, hud.dollarCell);
  if (dollar) {
    ctx.globalAlpha = hud.iconAlpha;
    hudIcon(
      dollar,
      [
        textLeft - mc.gap * s - mc.iconSize * s,
        oy,
        mc.iconSize * s,
        mc.iconSize * s,
      ],
      "dollar",
    );
    ctx.globalAlpha = 1;
  }
  drawHudText(ctx, moneyStr, textLeft, textTop, digitH, dpr);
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
  const camX = ix(engine.camX, engine.prevCamX, a) + engine.shakeX;
  const camY = ix(engine.camY, engine.prevCamY, a) + engine.shakeY;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#000";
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

  // Snap tile edges to whole device pixels so neighboring tiles share the exact
  // same integer boundary (width = nextEdge - thisEdge) with no sub-pixel seams.
  const snapX = (tx: number) =>
    Math.round((ox + (tx * TILE - camX) * scale) * dpr);
  const snapY = (ty: number) =>
    Math.round((oy + (ty * TILE - camY) * scale) * dpr);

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
  drawShopBackdrop(ctx, engine.shop, images, snapX, snapY, drawTileCell);

  // Held entities have one draw pass, selected by the carrier's climbing state.
  const heldSet = new Set(
    engine.players
      .map((p) => p.held)
      .filter((h): h is NonNullable<typeof h> => h !== null),
  );

  // World bombs draw before terrain so solid tiles occlude them like the
  // foreground surface lip does for other entities.
  for (const prop of engine.props) {
    if (prop.kind === "bomb" && prop.alive && !heldSet.has(prop)) {
      drawProp(ctx, images.items, prop, a, undefined, 0, images.dieRoll);
    }
  }

  // Defer only the portion of exposed surface art above the floor line.
  const foregroundFloorTops: number[] = [];
  const foregroundBedrockTops: number[] = [];
  const { w, h, solid, material } = engine.level;
  const inBounds = (tx: number, ty: number) =>
    tx >= 0 && ty >= 0 && tx < w && ty < h;
  const isSolid = (tx: number, ty: number) =>
    inBounds(tx, ty) && solid[tx + ty * w] === 1;
  const isBorderTile = (tx: number, ty: number) =>
    tx === 0 || ty === 0 || tx === w - 1 || ty === h - 1;
  const hasBorder = images.border.naturalWidth > 0;
  const isBedrock = (tx: number, ty: number) =>
    hasBorder && isSolid(tx, ty) && isBorderTile(tx, ty);
  const hasShopWood = !!(images.floorWood && images.floorWood.naturalWidth > 0);
  const isShopWood = (tx: number, ty: number) =>
    hasShopWood && engine.shop.isShopFloor(tx, ty);

  const drawTileBody = (tx: number, ty: number) => {
    const x0 = snapX(tx);
    const y0 = snapY(ty);
    const dw = snapX(tx + 1) - x0;
    const dh = snapY(ty + 1) - y0;
    if (isBedrock(tx, ty)) {
      drawTileCell(
        ctx,
        images.border,
        CONFIG.borderInnerCell,
        CONFIG.borderCellPx,
        x0,
        y0,
        dw,
        dh,
      );
      return;
    }
    if (isShopWood(tx, ty)) {
      drawShopWoodTile(
        ctx,
        engine.shop,
        images.floorWood!,
        tx,
        ty,
        x0,
        y0,
        dw,
        dh,
        drawTileCell,
      );
      return;
    }
    const filter = CONFIG.terrainMaterials[material[tx + ty * w]].filter;
    if (filter !== "none") ctx.filter = filter;
    drawTileCell(
      ctx,
      images.floor,
      CONFIG.tileInnerCell,
      CONFIG.floorCellPx,
      x0,
      y0,
      dw,
      dh,
    );
    if (filter !== "none") ctx.filter = "none";
  };

  const drawTileBorders = (
    tx: number,
    ty: number,
    bedrock: boolean,
    queueTop = false,
  ) => {
    const sheet = bedrock ? images.border : images.floor;
    const sc = bedrock ? CONFIG.borderCellPx : CONFIG.floorCellPx;
    const tCell = bedrock ? CONFIG.borderTopCell : CONFIG.tileSurfaceCell;
    const bCell = bedrock ? CONFIG.borderBottomCell : CONFIG.tileBottomCell;
    const sCell = bedrock ? CONFIG.borderEdgeCell : CONFIG.tileEdgeCell;
    const filter = bedrock
      ? "none"
      : CONFIG.terrainMaterials[material[tx + ty * w]].filter;
    const exposed = (nx: number, ny: number) =>
      bedrock ? inBounds(nx, ny) && !isBedrock(nx, ny) : !isSolid(nx, ny);

    const x0 = snapX(tx);
    const x1 = snapX(tx + 1);
    const y0 = snapY(ty);
    const y1 = snapY(ty + 1);
    const xLeft = snapX(tx - 0.5);
    const xMid = snapX(tx + 0.5);
    const xRight = snapX(tx + 1.5);
    const yMid = snapY(ty + 0.5);
    const yBot = snapY(ty + 1.5);
    const dw = x1 - x0;
    const dh = y1 - y0;

    if (filter !== "none") ctx.filter = filter;
    if (exposed(tx, ty - 1)) {
      if (!isSolid(tx, ty - 1)) {
        if (queueTop)
          (bedrock ? foregroundBedrockTops : foregroundFloorTops).push(
            tx + ty * w,
          );
        drawTileCell(
          ctx,
          sheet,
          tCell,
          sc,
          x0,
          y0,
          dw,
          yMid - y0,
          "bottomHalf",
        );
      } else {
        // Bedrock directly beneath floor dirt: shift (2,1) up so its first fully solid
        // row (y=68) aligns with the tile edge y0 (no grey sliver), allow at most 1 device
        // px of black outline above y0 (no clip() call), and trim left/right ends cleanly
        // at an adjacent bedrock wall's solid black outline (x=79, inset 15px from center).
        const shiftPx = CONFIG.borderTopShiftPx; // 4
        const outlineRow = sc / 2 + shiftPx; // 68
        const insetPx = CONFIG.borderSideOutlinePx; // 15
        const dyTopPx = Math.max(
          1,
          Math.min(outlineRow - 0.5, dh / Math.max(1, sc) > 0 ? sc / dh : 1),
        );
        const destY0 = y0 - 1;
        const destY1 = snapY(ty + 0.5 - shiftPx / sc);
        const srcY0 = Math.max(0.5, outlineRow - dyTopPx);
        const srcY1 = sc - 0.5;
        const trimL = isBedrock(tx - 1, ty - 1);
        const trimR = isBedrock(tx + 1, ty - 1);
        const destX0 = trimL ? snapX(tx + insetPx / sc) : x0;
        const destX1 = trimR ? snapX(tx + 1 - insetPx / sc) : x1;
        const srcX0 = trimL ? insetPx : 0.5;
        const srcX1 = trimR ? sc - insetPx : sc - 0.5;
        const cached = getTileCell(sheet, tCell, sc);
        if (cached) {
          ctx.drawImage(
            cached,
            srcX0,
            srcY0,
            srcX1 - srcX0,
            srcY1 - srcY0,
            destX0,
            destY0,
            destX1 - destX0,
            destY1 - destY0,
          );
        } else {
          ctx.drawImage(
            sheet,
            tCell[0] * sc + srcX0,
            tCell[1] * sc + srcY0,
            srcX1 - srcX0,
            srcY1 - srcY0,
            destX0,
            destY0,
            destX1 - destX0,
            destY1 - destY0,
          );
        }
      }
    }
    if (exposed(tx, ty + 1)) {
      drawTileCell(ctx, sheet, bCell, sc, x0, yMid, dw, yBot - yMid, "full");
    }
    if (exposed(tx + 1, ty)) {
      drawTileCell(ctx, sheet, sCell, sc, xMid, y0, xRight - xMid, dh, "full");
    }
    if (exposed(tx - 1, ty)) {
      ctx.save();
      ctx.translate(xMid, y0);
      ctx.scale(-1, 1);
      drawTileCell(ctx, sheet, sCell, sc, 0, 0, xMid - xLeft, dh, "full");
      ctx.restore();
    }
    if (filter !== "none") ctx.filter = "none";
  };

  const drawTopLip = (index: number, bedrock: boolean) => {
    const tx = index % w;
    const ty = Math.floor(index / w);
    const sheet = bedrock ? images.border : images.floor;
    const sc = bedrock ? CONFIG.borderCellPx : CONFIG.floorCellPx;
    const cell = bedrock ? CONFIG.borderTopCell : CONFIG.tileSurfaceCell;
    const filter = bedrock
      ? "none"
      : CONFIG.terrainMaterials[material[index]].filter;
    const x0 = snapX(tx);
    const x1 = snapX(tx + 1);
    const yTop = snapY(ty - 0.5);
    const y0 = snapY(ty);
    if (filter !== "none") ctx.filter = filter;
    drawTileCell(ctx, sheet, cell, sc, x0, yTop, x1 - x0, y0 - yTop, "topHalf");
    if (filter !== "none") ctx.filter = "none";
  };

  if (images.floor.naturalWidth > 0) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Pass 1: ALL tile bodies (dirt + bedrock).
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        if (!solid[tx + ty * w]) continue;
        drawTileBody(tx, ty);
      }
    }
    // Pass 2a: ALL floor (dirt) decorative borders (skip shop wood tiles).
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        if (!solid[tx + ty * w] || isBedrock(tx, ty) || isShopWood(tx, ty))
          continue;
        drawTileBorders(tx, ty, false, true);
      }
    }
    // Pass 2b: ALL bedrock decorative borders (in front of floor borders).
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        if (!isBedrock(tx, ty)) continue;
        drawTileBorders(tx, ty, true, true);
      }
    }
    ctx.restore();
  } else {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#4a5160";
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        if (solid[tx + ty * w]) {
          const x0 = snapX(tx);
          const y0 = snapY(ty);
          ctx.fillRect(x0, y0, snapX(tx + 1) - x0, snapY(ty + 1) - y0);
        }
      }
    }
    ctx.restore();
  }
  drawShopDecorations(ctx, engine.shop, images, snapX, snapY, drawTileCell);
  drawShopkeepers(ctx, engine.shop, images);

  drawRopes(ctx, images.player, engine, a);
  drawSmoke(ctx, images.blood, engine, a);
  for (const prop of engine.props) {
    if (prop.kind !== "bomb" && !heldSet.has(prop))
      drawProp(ctx, images.items, prop, a, undefined, 0, images.dieRoll);
  }
  drawShopStock(ctx, engine.shop, images, heldSet, a);
  if (images.items.naturalWidth > 0) {
    const cs = CONFIG.itemsCellPx;
    for (const item of engine.cratePickups) {
      if (!item.alive) continue;
      const entry = CONFIG.crate.loot.find((l) => l.kind === item.kind);
      if (!entry) continue;
      const drawSize = entry.spriteTiles * TILE;
      const scale = drawSize / cs;
      const cx = ix(item.x, item.prevX, a) + item.w / 2;
      const fy = ix(item.y, item.prevY, a);
      const dy = fy - (cs - entry.bottomPadPx) * scale;
      ctx.drawImage(
        images.items,
        entry.cell[0] * cs,
        entry.cell[1] * cs,
        cs,
        cs,
        cx - drawSize / 2,
        dy,
        drawSize,
        drawSize,
      );
    }
  }
  for (const e of engine.enemies) {
    if (!heldSet.has(e))
      drawEnemy(ctx, images.caveman, images.player, e, nowSec, a);
  }
  function drawHeld(p: PlayerState) {
    const held = p.held;
    if (!held) return;
    if ("human" in held) {
      const defaultSize = CONFIG.player.spriteBoxTiles * TILE;
      drawPlayer(
        ctx,
        images.player,
        held,
        nowSec,
        a,
        engine.getHeldItemToolVisualSize(p, held, defaultSize),
        true,
        images.corpse,
        engine.isThrown(held),
      );
    } else if ("charging" in held) {
      const defaultSize = CONFIG.itemMetrics.caveman.spriteTiles * TILE;
      drawEnemy(
        ctx,
        images.caveman,
        images.player,
        held,
        nowSec,
        a,
        engine.isHeldItemToolEnabled
          ? engine.getHeldItemToolVisualSize(p, held, defaultSize)
          : defaultSize,
      );
    } else if (held.kind === "shopItem") {
      const spec = CONFIG.shop.itemSpecs[held.itemId];
      const defaultSize = spec.spriteTiles * TILE;
      drawShopStockItem(
        ctx,
        images,
        held,
        a,
        true,
        engine.isHeldItemToolEnabled
          ? engine.getHeldItemToolVisualSize(p, held, defaultSize)
          : defaultSize,
      );
    } else if (held.kind === "bomb") {
      const defaultSize = held.h;
      drawProp(
        ctx,
        images.items,
        held,
        a,
        engine.getHeldItemToolVisualSize(p, held, defaultSize),
      );
    } else {
      const defaultSize = CONFIG.itemMetrics[held.kind].spriteTiles * TILE;
      drawProp(
        ctx,
        images.items,
        held,
        a,
        engine.isHeldItemToolEnabled
          ? engine.getHeldItemToolVisualSize(p, held, defaultSize)
          : defaultSize,
        engine.getHeldSpriteCorrectionX(p, held),
        images.dieRoll,
      );
    }
  }
  for (const p of engine.players) {
    if (p.onRope != null) drawHeld(p);
    if (!heldSet.has(p))
      drawPlayer(
        ctx,
        images.player,
        p,
        nowSec,
        a,
        undefined,
        false,
        images.corpse,
        engine.isThrown(p),
      );
  }
  for (const p of engine.players) {
    if (p.onRope == null) drawHeld(p);
  }
  // Solid tiles and their decorative edges fully occlude player sprites:
  // any tile overlapped by a player's sprite box (or whip box) redraws on top.
  if (images.floor.naturalWidth > 0) {
    const occluded = new Set<number>();
    const addOccludedTiles = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
    ) => {
      const tx0 = Math.max(0, Math.floor(x0 / TILE));
      const tx1 = Math.min(w - 1, Math.floor((x1 - 1e-4) / TILE));
      const ty0 = Math.max(0, Math.floor(y0 / TILE));
      const ty1 = Math.min(h - 1, Math.floor((y1 - 1e-4) / TILE));
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          if (solid[tx + ty * w]) occluded.add(tx + ty * w);
        }
      }
    };
    for (const p of engine.players) {
      const px = ix(p.x, p.prevX, a) + p.w / 2;
      const py = ix(p.y, p.prevY, a);
      const boxSize = TILE * CONFIG.player.spriteBoxTiles;
      let x0 = px - boxSize / 2;
      let x1 = px + boxSize / 2;
      let y0 = py - CONFIG.actorCenterAboveFeetTiles * TILE - boxSize / 2;
      let y1 = y0 + boxSize;
      const whip = getWhipBox(p, a);
      if (whip) {
        x0 = Math.min(x0, whip.x);
        x1 = Math.max(x1, whip.x + whip.w);
        y0 = Math.min(y0, whip.y);
        y1 = Math.max(y1, whip.y + whip.h);
      }
      addOccludedTiles(x0, y0, x1, y1);
    }
    // Shotguns always render behind terrain: occlude tiles under each
    // shotgun sprite box, whether lying in the world or held by a player.
    const shotgunMetric = CONFIG.itemMetrics.shotgun;
    const shotgunDefaultSize = shotgunMetric.spriteTiles * TILE;
    for (const prop of engine.props) {
      if (prop.kind !== "shotgun" || !prop.alive) continue;
      const carrier = engine.players.find((pl) => pl.held === prop);
      const drawSize = carrier
        ? engine.isHeldItemToolEnabled
          ? engine.getHeldItemToolVisualSize(carrier, prop, shotgunDefaultSize)
          : shotgunDefaultSize
        : shotgunDefaultSize;
      const px = ix(prop.x, prop.prevX, a);
      const py = ix(prop.y, prop.prevY, a);
      const cx = px + prop.w / 2;
      const cy = py - prop.h / 2 + shotgunMetric.centerOffsetY * TILE;
      addOccludedTiles(
        cx - drawSize / 2,
        cy - drawSize / 2,
        cx + drawSize / 2,
        cy + drawSize / 2,
      );
    }
    const occludedBedrockBorders = new Set<number>();
    for (const index of occluded) {
      const tx = index % w;
      const ty = Math.floor(index / w);
      if (isBedrock(tx, ty)) occludedBedrockBorders.add(index);
      // Include neighboring bedrock whose protruding border overlaps this tile.
      for (const [nx, ny] of [
        [tx - 1, ty],
        [tx + 1, ty],
        [tx, ty - 1],
        [tx, ty + 1],
      ]) {
        if (isBedrock(nx, ny)) occludedBedrockBorders.add(nx + ny * w);
      }
    }
    // Redraw bedrock wall/corner borders touching any dirt top lip after floor lips
    // so the draw order stays strictly: 1) bodies, 2) floor borders, 3) bedrock borders.
    for (const index of foregroundFloorTops) {
      const tx = index % w;
      const ty = Math.floor(index / w);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (isBedrock(tx + dx, ty + dy))
            occludedBedrockBorders.add(tx + dx + (ty + dy) * w);
        }
      }
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // 1) occluded bodies, 2) occluded floor borders & floor top lips, 3) bedrock borders & lips.
    for (const index of occluded) {
      drawTileBody(index % w, Math.floor(index / w));
    }
    for (const index of occluded) {
      const tx = index % w;
      const ty = Math.floor(index / w);
      if (!isBedrock(tx, ty) && !isShopWood(tx, ty))
        drawTileBorders(tx, ty, false, false);
    }
    for (const index of foregroundFloorTops) drawTopLip(index, false);
    for (const index of occludedBedrockBorders) {
      drawTileBorders(index % w, Math.floor(index / w), true, false);
    }
    for (const index of foregroundBedrockTops) drawTopLip(index, true);
    ctx.restore();
  }
  drawDebris(ctx, images, engine, a);
  if (images.items.naturalWidth > 0 && engine.shotgunPellets.length > 0) {
    const cs = CONFIG.itemsCellPx;
    const cell = CONFIG.shotgun.pelletSpriteCell;
    const drawSize = CONFIG.shotgun.pelletSpriteTiles * TILE;
    for (const pellet of engine.shotgunPellets) {
      if (!pellet.alive) continue;
      const px = ix(pellet.x, pellet.prevX, a) + pellet.w / 2;
      const py = ix(pellet.y, pellet.prevY, a) - pellet.h / 2;
      ctx.drawImage(
        images.items,
        cell[0] * cs,
        cell[1] * cs,
        cs,
        cs,
        px - drawSize / 2,
        py - drawSize / 2,
        drawSize,
        drawSize,
      );
    }
  }
  if (
    images.fxBig &&
    images.fxBig.naturalWidth > 0 &&
    engine.shotgunFlashes.length > 0
  ) {
    const mf = CONFIG.shotgun.muzzleFlash;
    const size = mf.sizeTiles * TILE;
    for (const flash of engine.shotgunFlashes) {
      const idx = Math.min(
        mf.cells.length - 1,
        Math.floor(flash.ageFrames / mf.intervalFrames),
      );
      const cell = mf.cells[idx];
      ctx.save();
      ctx.translate(flash.x, flash.y);
      if (flash.facing < 0) ctx.scale(-1, 1);
      ctx.drawImage(
        images.fxBig,
        cell[0] * mf.cellPx,
        cell[1] * mf.cellPx,
        mf.cellPx,
        mf.cellPx,
        -size / 2,
        -size / 2,
        size,
        size,
      );
      ctx.restore();
    }
  }
  if (images.blood.naturalWidth > 0 && engine.shotgunSmoke.length > 0) {
    const sm = CONFIG.shotgun.muzzleSmoke;
    const cs = CONFIG.blood.cellPx;
    ctx.save();
    for (const puff of engine.shotgunSmoke) {
      const t = puff.ageFrames / puff.maxLifeFrames;
      const size =
        (sm.sizeStartTiles + (sm.sizeEndTiles - sm.sizeStartTiles) * t) * TILE;
      ctx.globalAlpha = sm.opacity * Math.max(0, 1 - t);
      ctx.drawImage(
        images.blood,
        sm.cell[0] * cs,
        sm.cell[1] * cs,
        cs,
        cs,
        ix(puff.x, puff.prevX, a) - size / 2,
        ix(puff.y, puff.prevY, a) - size / 2,
        size,
        size,
      );
    }
    ctx.restore();
  }
  for (const explosion of engine.explosions)
    drawExplosion(ctx, images.fxExplosion, explosion);
  drawBlood(ctx, images.blood, engine.blood, a);
  if (images.items.naturalWidth > 0 && engine.pickupPopups.length > 0) {
    const cs = CONFIG.itemsCellPx;
    const drawSize = CONFIG.crate.pickupPopup.sizeTiles * TILE;
    for (const pop of engine.pickupPopups) {
      const entry = CONFIG.crate.loot.find((l) => l.kind === pop.kind);
      if (!entry) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, pop.life / pop.maxLife));
      ctx.drawImage(
        images.items,
        entry.cell[0] * cs,
        entry.cell[1] * cs,
        cs,
        cs,
        ix(pop.x, pop.prevX, a) - drawSize / 2,
        ix(pop.y, pop.prevY, a) - drawSize / 2,
        drawSize,
        drawSize,
      );
      ctx.restore();
    }
  }
  engine.drawDebugFlightTrace(ctx);
  engine.drawDebugGrid(ctx);
  drawShopPriceTags(
    ctx,
    engine.shop,
    heldSet,
    a,
    camX,
    camY,
    engine.viewW,
    engine.viewH,
  );
  drawShopDialogue(
    ctx,
    engine.shop,
    images,
    ox,
    oy,
    viewScreenW,
    viewScreenH,
    camX,
    camY,
    scale,
    dpr,
  );
  ctx.restore();
  engine.drawHeldItemToolOverlay(ctx);
  if (engine.impactDebug.enabled) {
    engine.impactDebug.draw(ctx, cw, ch, FIXED_DT, [
      ...engine.players,
      ...engine.enemies,
      ...engine.props,
    ]);
  }
  drawHud(ctx, images, engine, dpr, cw);
}
