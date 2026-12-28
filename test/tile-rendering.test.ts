// Tests for tile rendering Bug 1 (bedrock borders overlapping dirt, two-pass draw order,
// floor borders before bedrock borders, updates on tile destruction) and Bug 2 (device-pixel
// edge snapping and inset/isolated atlas sampling across window sizes and DPR values).
// Run: npx rolldown test/tile-rendering.test.ts --platform node -o test/.build/tile-rendering.test.mjs && node test/.build/tile-rendering.test.mjs

import { Engine } from "../src/game/engine";
import { CONFIG } from "../src/game/config";
import { renderScene, type RenderImages } from "../src/game/render";
import { TILE } from "../src/game/types";

let failures = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

interface DrawCall {
  img: unknown;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  tx: number;
  ty: number;
  scaleX: number;
  scaleY: number;
  devX0: number;
  devX1: number;
  devY0: number;
  devY1: number;
  isBody: boolean;
  isBorderSheet: boolean;
  isFloorSheet: boolean;
  isTopHalf: boolean;
  isBottomHalf: boolean;
  cellX: number;
  cellY: number;
}

function makeImages(): RenderImages {
  return {
    player: { naturalWidth: 2048 } as HTMLImageElement,
    floor: { naturalWidth: 1536 } as HTMLImageElement,
    border: { naturalWidth: 1024 } as HTMLImageElement,
    caveman: { naturalWidth: 1024 } as HTMLImageElement,
    items: { naturalWidth: 2048 } as HTMLImageElement,
    blood: { naturalWidth: 1024 } as HTMLImageElement,
    bg: { naturalWidth: 512 } as HTMLImageElement,
  };
}

function recordRender(eng: Engine, cw: number, ch: number, dpr: number) {
  const images = makeImages();
  const draws: DrawCall[] = [];
  let tx = 0,
    ty = 0,
    sx = 1,
    sy = 1;
  const stack: Array<{ tx: number; ty: number; sx: number; sy: number }> = [];

  const ctx = {
    fillStyle: "",
    filter: "none",
    globalAlpha: 1,
    setTransform(
      a: number,
      _b: number,
      _c: number,
      d: number,
      e: number,
      f: number,
    ) {
      sx = a;
      sy = d;
      tx = e;
      ty = f;
    },
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    rect() {},
    clip() {},
    arc() {},
    stroke() {},
    save() {
      stack.push({ tx, ty, sx, sy });
    },
    restore() {
      const s = stack.pop();
      if (s) {
        tx = s.tx;
        ty = s.ty;
        sx = s.sx;
        sy = s.sy;
      }
    },
    translate(x: number, y: number) {
      tx += x * sx;
      ty += y * sy;
    },
    scale(x: number, y: number) {
      sx *= x;
      sy *= y;
    },
    drawImage(img: unknown, ...args: number[]) {
      if (args.length !== 8) return;
      const [srcX, srcY, srcW, srcH, dx, dy, dw, dh] = args;
      const isBorderSheet = img === images.border;
      const isFloorSheet = img === images.floor;
      if (!isBorderSheet && !isFloorSheet) return;
      const cellPx = isBorderSheet ? CONFIG.borderCellPx : CONFIG.floorCellPx;
      const cellX = Math.floor(srcX / cellPx);
      const cellY = Math.floor(srcY / cellPx);
      const inner = isBorderSheet
        ? CONFIG.borderInnerCell
        : CONFIG.tileInnerCell;
      const isBody = cellX === inner[0] && cellY === inner[1];
      const localY = srcY - cellY * cellPx;
      const isTopHalf =
        srcH <= cellPx / 2 &&
        localY < cellPx / 2 &&
        Math.abs(srcH - (cellPx / 2 - 0.5)) < 1e-3;
      const isBottomHalf =
        srcH <= cellPx / 2 &&
        localY === cellPx / 2 &&
        Math.abs(srcH - (cellPx / 2 - 0.5)) < 1e-3;
      const xA = tx + dx * sx;
      const xB = tx + (dx + dw) * sx;
      const yA = ty + dy * sy;
      const yB = ty + (dy + dh) * sy;
      draws.push({
        img,
        sx: srcX,
        sy: srcY,
        sw: srcW,
        sh: srcH,
        dx,
        dy,
        dw,
        dh,
        tx,
        ty,
        scaleX: sx,
        scaleY: sy,
        devX0: Math.min(xA, xB),
        devX1: Math.max(xA, xB),
        devY0: Math.min(yA, yB),
        devY1: Math.max(yA, yB),
        isBody,
        isBorderSheet,
        isFloorSheet,
        isTopHalf,
        isBottomHalf,
        cellX,
        cellY,
      });
    },
  } as unknown as CanvasRenderingContext2D;

  renderScene(ctx, eng, images, cw, ch, dpr);
  return draws;
}

// --- Bug 1: Two-pass order, floor before bedrock, bedrock borders against dirt & air ---
{
  console.log(
    "Test 1: Bug 1 - two-pass order and bedrock borders overlapping dirt",
  );
  const eng = new Engine();
  const draws = recordRender(eng, 1280, 720, 1);

  // Move both players into open air so Test 1 checks the pure main terrain pass.
  eng.players[0].x = 40 * TILE;
  eng.players[0].y = 20 * TILE;
  eng.players[1].x = 42 * TILE;
  eng.players[1].y = 20 * TILE;
  const cleanDraws = recordRender(eng, 1280, 720, 1);

  // Pass ordering in the main terrain draw (exclude post-player occlusion/top-lip pass by finding
  // all draws before the first topHalf lip).
  const firstTopLipIdx = cleanDraws.findIndex((d) => d.isTopHalf);
  const mainTerrain =
    firstTopLipIdx >= 0 ? cleanDraws.slice(0, firstTopLipIdx) : cleanDraws;

  let lastBody = -1;
  let firstFloorBorder = Infinity;
  let lastFloorBorder = -1;
  let firstBedrockBorder = Infinity;
  for (let i = 0; i < mainTerrain.length; i++) {
    const d = mainTerrain[i];
    if (d.isBody) lastBody = i;
    else if (d.isFloorSheet) {
      if (i < firstFloorBorder) firstFloorBorder = i;
      lastFloorBorder = i;
    } else if (d.isBorderSheet) {
      if (i < firstBedrockBorder) firstBedrockBorder = i;
    }
  }
  check(
    "all tile bodies draw before any border",
    lastBody >= 0 &&
      lastBody < firstFloorBorder &&
      lastBody < firstBedrockBorder,
    `lastBody=${lastBody} firstFloor=${firstFloorBorder} firstBedrock=${firstBedrockBorder}`,
  );
  check(
    "all floor borders draw before any bedrock border",
    lastFloorBorder < firstBedrockBorder,
    `lastFloor=${lastFloorBorder} firstBedrock=${firstBedrockBorder}`,
  );

  // Bedrock row 33 sits directly below dirt row 32 -> must draw borderTopCell sticking UP into row 32.
  const bTop = CONFIG.borderTopCell;
  const bedrockUnderDirt = cleanDraws.filter(
    (d) =>
      d.isBorderSheet &&
      d.cellX === bTop[0] &&
      d.cellY === bTop[1] &&
      !d.isTopHalf &&
      !d.isBottomHalf,
  );
  check(
    "bedrock under dirt draws full overlapping top border",
    bedrockUnderDirt.length >= eng.level.w - 2,
    `count=${bedrockUnderDirt.length}`,
  );

  // Verify the bedrock top border starts at most 1 device px above row 33 (black outline on edge, no grey sliver).
  // Pick an interior tile (index 5) since leftmost/rightmost tiles trim devX0/devX1 to meet the wall outline.
  const sample = bedrockUnderDirt[5];
  const row33Body = cleanDraws.find(
    (d) =>
      d.isBorderSheet &&
      d.isBody &&
      Math.abs(d.devX0 - sample.devX0) < 1e-6 &&
      d.devY0 > sample.devY0,
  );
  check(
    "bedrock top border overlaps dirt by 1 device px at most (no grey sliver)",
    !!sample && !!row33Body && row33Body.devY0 - sample.devY0 === 1,
    `borderTop=${sample?.devY0} bodyTop=${row33Body?.devY0}`,
  );
  // Verify left/right ends touching bedrock walls are trimmed to the wall's black outline (15px inset).
  const sortedBedrockTops = [...bedrockUnderDirt].sort((a, b) => a.devX0 - b.devX0);
  const leftmostTop = sortedBedrockTops[0];
  const rightmostTop = sortedBedrockTops[sortedBedrockTops.length - 1];
  const expectedInsetPx = CONFIG.borderSideOutlinePx;
  check(
    "bedrock top border trims left and right ends at adjacent wall black outline",
    !!leftmostTop &&
      !!rightmostTop &&
      leftmostTop.sx - leftmostTop.cellX * CONFIG.borderCellPx === expectedInsetPx &&
      rightmostTop.cellX * CONFIG.borderCellPx + CONFIG.borderCellPx - (rightmostTop.sx + rightmostTop.sw) === expectedInsetPx &&
      leftmostTop.dw < row33Body!.dw &&
      rightmostTop.dw < row33Body!.dw,
    `leftSx=${leftmostTop?.sx} leftDw=${leftmostTop?.dw} rightEnd=${rightmostTop ? rightmostTop.sx + rightmostTop.sw : -1} rightDw=${rightmostTop?.dw} bodyDw=${row33Body?.dw}`,
  );

  // Left bedrock wall (col 0) touching dirt at row 32 must draw its right border protruding into col 1.
  const bEdge = CONFIG.borderEdgeCell;
  const sideOnDirt = cleanDraws.filter(
    (d) => d.isBorderSheet && d.cellX === bEdge[0] && d.cellY === bEdge[1],
  );
  check(
    "bedrock left/right walls draw borders including against dirt",
    sideOnDirt.length > 0,
    `count=${sideOnDirt.length}`,
  );

  // Occluded redraw pass: when a player overlaps dirt (1, 32) beside bedrock wall (0, 32) and above bedrock (1, 33),
  // the redraw order must still be: occluded bodies -> occluded floor borders -> occluded bedrock borders.
  const occEng = new Engine();
  occEng.players[0].x = 1.0 * TILE;
  occEng.players[0].y = CONFIG.groundTopRow * TILE;
  occEng.players[1].x = 42 * TILE;
  occEng.players[1].y = 20 * TILE;
  const occDraws = recordRender(occEng, 1280, 720, 1);
  const firstTop = occDraws.findIndex((d) => d.isTopHalf);
  // Segment between end of main pass and firstTop is the occluded redraw pass.
  const mainLen = mainTerrain.length;
  const occSlice = occDraws.slice(mainLen, firstTop);
  let occLastBody = -1,
    occFirstFloor = Infinity,
    occLastFloor = -1,
    occFirstBedrock = Infinity;
  for (let i = 0; i < occSlice.length; i++) {
    const d = occSlice[i];
    if (d.isBody) occLastBody = i;
    else if (d.isFloorSheet) {
      if (i < occFirstFloor) occFirstFloor = i;
      occLastFloor = i;
    } else if (d.isBorderSheet) {
      if (i < occFirstBedrock) occFirstBedrock = i;
    }
  }
  check(
    "occluded pass redraws bodies before floor and bedrock borders",
    occLastBody >= 0 &&
      occLastBody < occFirstFloor &&
      occLastBody < occFirstBedrock,
    `lastBody=${occLastBody} firstFloor=${occFirstFloor} firstBedrock=${occFirstBedrock}`,
  );
  check(
    "occluded pass redraws floor borders before bedrock borders",
    occLastFloor < occFirstBedrock,
    `lastFloor=${occLastFloor} firstBedrock=${occFirstBedrock}`,
  );

  // Verify exact cell mapping per user specification (dark outline faces out of the tile).
  check(
    "config matches specified bedrock and floor border cells",
    CONFIG.borderTopCell[0] === 2 &&
      CONFIG.borderTopCell[1] === 1 &&
      CONFIG.borderBottomCell[0] === 2 &&
      CONFIG.borderBottomCell[1] === 2 &&
      CONFIG.borderEdgeCell[0] === 2 &&
      CONFIG.borderEdgeCell[1] === 0 &&
      CONFIG.tileSurfaceCell[0] === 5 &&
      CONFIG.tileSurfaceCell[1] === 6 &&
      CONFIG.tileBottomCell[0] === 5 &&
      CONFIG.tileBottomCell[1] === 7 &&
      CONFIG.tileEdgeCell[0] === 5 &&
      CONFIG.tileEdgeCell[1] === 5,
  );

  // Verify floor top lips draw strictly before bedrock wall/corner borders in the post-player pass.
  let lastFloorTopIdx = -1;
  let firstPostBedrockIdx = -1;
  let sawFloorTop = false;
  for (let i = mainLen; i < occDraws.length; i++) {
    const d = occDraws[i];
    if (d.isFloorSheet && d.isTopHalf) {
      lastFloorTopIdx = i;
      sawFloorTop = true;
    } else if (sawFloorTop && firstPostBedrockIdx === -1 && d.isBorderSheet && !d.isBody) {
      firstPostBedrockIdx = i;
    }
  }
  check(
    "bedrock borders redraw strictly after all floor top lips",
    lastFloorTopIdx >= 0 && firstPostBedrockIdx > lastFloorTopIdx,
    `lastFloorTop=${lastFloorTopIdx} firstPostBedrock=${firstPostBedrockIdx}`,
  );

  // Verify side orientation: right edge = unflipped (scaleX > 0), left edge = flipX (scaleX < 0).
  const midWorldX = (occEng.level.w * TILE) / 2;
  const edgeBorders = occDraws.filter(
    (d) => d.isBorderSheet && d.cellX === bEdge[0] && d.cellY === bEdge[1],
  );
  const leftWallBorders = edgeBorders.filter((d) => d.devX0 + occEng.camX < midWorldX);
  const rightWallBorders = edgeBorders.filter((d) => d.devX0 + occEng.camX > midWorldX);
  check(
    "left bedrock wall right-facing border uses (2,0) unflipped",
    leftWallBorders.length > 0 && leftWallBorders.every((d) => d.scaleX > 0),
    `count=${leftWallBorders.length}`,
  );
  check(
    "right bedrock wall left-facing border uses (2,0) flipX",
    rightWallBorders.length > 0 && rightWallBorders.every((d) => d.scaleX < 0),
    `count=${rightWallBorders.length}`,
  );
  const fEdge = CONFIG.tileEdgeCell;
  const floorEdgeBorders = occDraws.filter(
    (d) => d.isFloorSheet && d.cellX === fEdge[0] && d.cellY === fEdge[1],
  );
  check(
    "floor side borders include both flipX (left) and unflipped (right)",
    floorEdgeBorders.some((d) => d.scaleX < 0) && floorEdgeBorders.some((d) => d.scaleX > 0),
    `flipX=${floorEdgeBorders.filter((d) => d.scaleX < 0).length} unflipped=${floorEdgeBorders.filter((d) => d.scaleX > 0).length}`,
  );
  void draws;
}

// --- Bug 1b: Destroying a tile updates neighboring floor and bedrock borders ---
{
  console.log(
    "Test 2: Bug 1b - destroying dirt tile updates neighboring borders",
  );
  const eng = new Engine();
  eng.players[0].x = 40 * TILE;
  eng.players[0].y = 20 * TILE;
  const w = eng.level.w;
  const targetX = 3;
  const targetY = CONFIG.groundTopRow; // row 32 (directly above bedrock row 33)

  const before = recordRender(eng, 1280, 720, 1);
  const fEdge = CONFIG.tileEdgeCell;
  const beforeSideBorders = before.filter(
    (d) => d.isFloorSheet && d.cellX === fEdge[0] && d.cellY === fEdge[1],
  ).length;
  const bTop = CONFIG.borderTopCell;
  const beforeAirTopBedrock = before.filter(
    (d) =>
      d.isBorderSheet &&
      d.cellX === bTop[0] &&
      d.cellY === bTop[1] &&
      d.isTopHalf,
  ).length;

  // Destroy dirt tile (3, 32).
  eng.level.solid[targetX + targetY * w] = 0;
  const after = recordRender(eng, 1280, 720, 1);
  const afterSideBorders = after.filter(
    (d) => d.isFloorSheet && d.cellX === fEdge[0] && d.cellY === fEdge[1],
  ).length;
  const afterAirTopBedrock = after.filter(
    (d) =>
      d.isBorderSheet &&
      d.cellX === bTop[0] &&
      d.cellY === bTop[1] &&
      d.isTopHalf,
  ).length;

  check(
    "left & right dirt neighbors gain side borders after destruction",
    afterSideBorders === beforeSideBorders + 2,
    `before=${beforeSideBorders} after=${afterSideBorders}`,
  );
  check(
    "bedrock tile below transitions to air-facing foreground top lip",
    afterAirTopBedrock === beforeAirTopBedrock + 1,
    `before=${beforeAirTopBedrock} after=${afterAirTopBedrock}`,
  );
}

// --- Bug 2: Device-pixel edge snapping and source inset across sizes and DPRs ---
{
  console.log(
    "Test 3: Bug 2 - integer snapped shared edges and inset atlas sampling",
  );
  const configs: Array<[string, number, number, number]> = [
    ["1280x720 dpr=1", 1280, 720, 1],
    ["1366x768 dpr=1", 1366, 768, 1],
    ["1280x800 dpr=1.25", 1280, 800, 1.25],
    ["1024x768 dpr=1.5", 1024, 768, 1.5],
    ["1440x900 dpr=2", 1440, 900, 2],
  ];
  for (const [label, cw, ch, dpr] of configs) {
    const eng = new Engine();
    // Fractional camera position to force sub-pixel transforms if unsnapped.
    eng.camX += 13.37;
    eng.prevCamX = eng.camX;
    eng.camY += 7.63;
    eng.prevCamY = eng.camY;
    const draws = recordRender(eng, cw, ch, dpr);
    const bodies = draws.filter((d) => d.isBody);
    const allInteger = bodies.every(
      (d) =>
        Number.isInteger(d.devX0) &&
        Number.isInteger(d.devX1) &&
        Number.isInteger(d.devY0) &&
        Number.isInteger(d.devY1),
    );
    check(
      `${label}: all tile body edges snapped to whole device pixels`,
      allInteger,
      `sample=${JSON.stringify(bodies[0])}`,
    );

    // Verify adjacent bodies on row 33 share the exact same boundary with zero gap or overlap.
    const maxY = Math.max(...bodies.map((d) => d.devY0));
    const row33 = bodies
      .filter((d) => d.devY0 === maxY)
      .sort((a, b) => a.devX0 - b.devX0);
    let seamless = row33.length > 2;
    for (let i = 1; i < row33.length; i++) {
      if (row33[i].devX0 !== row33[i - 1].devX1) seamless = false;
    }
    check(
      `${label}: adjacent bedrock tiles share exact device-pixel edge`,
      seamless,
      `count=${row33.length}`,
    );

    // Verify source rectangles stay strictly inside their atlas cell bounds (fallback inset path).
    const allInset = draws.every((d) => {
      const cs = d.isBorderSheet ? CONFIG.borderCellPx : CONFIG.floorCellPx;
      const cellLeft = d.cellX * cs;
      const cellTop = d.cellY * cs;
      return (
        d.sx >= cellLeft + 0.5 &&
        d.sx + d.sw <= cellLeft + cs - 0.5 &&
        d.sy >= cellTop + 0.5 &&
        d.sy + d.sh <= cellTop + cs - 0.5
      );
    });
    check(
      `${label}: all atlas source rects stay inset within cell bounds`,
      allInset,
    );
  }
}

console.log(failures === 0 ? "\nALL TESTS PASSED" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
