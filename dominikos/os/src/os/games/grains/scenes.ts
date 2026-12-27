// Four living starter scenes for GRAINS — immediately active from frame 1.
// ZERO DOM, ZERO React, ZERO browser globals.

import {
  GRID_W,
  GRID_H,
  MAT,
  type MaterialId,
  type GrainsState,
} from './materials';

export type SceneId = 'volcano' | 'alchemy' | 'garden' | 'fireice';

export interface SceneMeta {
  id: SceneId;
  name: string;
  tagline: string;
}

export const SCENES: readonly SceneMeta[] = [
  { id: 'volcano', name: 'Volcano Oasis', tagline: 'Magma meets waterfall to forge stone, steam, and sprouts' },
  { id: 'alchemy', name: "Alchemist's Bench", tagline: 'Acid eats timber, salt melts ice, and a lit fuse meets powder' },
  { id: 'garden', name: 'Hourglass Garden', tagline: 'Twin funnels pour sand, water, and seeds into terraced planters' },
  { id: 'fireice', name: 'Fire & Ice', tagline: 'Salted ice drips onto magma and oil while steam rains down' },
];

function nextRand(state: GrainsState, bound: number): number {
  if (bound <= 0) return 0;
  if (!state.seeded) return Math.floor(Math.random() * bound);
  state.rng = (state.rng * 1664525 + 1013904223) >>> 0;
  return (state.rng >>> 16) % bound;
}

function defaultAux(state: GrainsState, mat: MaterialId): number {
  if (mat === MAT.FIRE) return 24 + nextRand(state, 22);
  if (mat === MAT.STEAM) return 110 + nextRand(state, 70);
  return 0;
}

function putCell(state: GrainsState, x: number, y: number, mat: MaterialId, auxVal?: number): void {
  if (x < 0 || x >= GRID_W || y < 0 || y >= GRID_H) return;
  const idx = y * GRID_W + x;
  state.mat[idx] = mat;
  state.aux[idx] = auxVal !== undefined ? auxVal : defaultAux(state, mat);
  state.shade[idx] = mat === MAT.EMPTY ? 0 : nextRand(state, 4);
}

function fillRect(
  state: GrainsState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  mat: MaterialId,
  auxVal?: number,
): void {
  const minX = Math.max(0, Math.min(x0, x1));
  const maxX = Math.min(GRID_W - 1, Math.max(x0, x1));
  const minY = Math.max(0, Math.min(y0, y1));
  const maxY = Math.min(GRID_H - 1, Math.max(y0, y1));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      putCell(state, x, y, mat, auxVal);
    }
  }
}

function fillDisc(
  state: GrainsState,
  cx: number,
  cy: number,
  r: number,
  mat: MaterialId,
  auxVal?: number,
): void {
  const r2 = r * r;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy <= r2) {
        putCell(state, cx + dx, cy + dy, mat, auxVal);
      }
    }
  }
}

function drawThickLine(
  state: GrainsState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r: number,
  mat: MaterialId,
): void {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = Math.round(x0 + (x1 - x0) * t);
    const y = Math.round(y0 + (y1 - y0) * t);
    fillDisc(state, x, y, r, mat);
  }
}

function scatterRect(
  state: GrainsState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  mat: MaterialId,
  percent: number,
  auxVal?: number,
): void {
  const minX = Math.max(0, Math.min(x0, x1));
  const maxX = Math.min(GRID_W - 1, Math.max(x0, x1));
  const minY = Math.max(0, Math.min(y0, y1));
  const maxY = Math.min(GRID_H - 1, Math.max(y0, y1));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (nextRand(state, 100) < percent) {
        putCell(state, x, y, mat, auxVal);
      }
    }
  }
}

function buildVolcano(state: GrainsState): void {
  // Bedrock floor
  fillRect(state, 0, 190, GRID_W - 1, GRID_H - 1, MAT.WALL);

  // Left volcanic mountain silhouette (STONE + WALL inner cradle)
  for (let y = 44; y <= 189; y++) {
    const t = (y - 44) / (189 - 44);
    const leftX = Math.round(52 - t * 44);
    const rightX = Math.round(92 + t * 52);
    fillRect(state, leftX, y, rightX, y, MAT.STONE);
  }
  // Reinforced inner caldera walls so lava stays channeled out the breach
  fillRect(state, 54, 42, 60, 96, MAT.WALL);
  fillRect(state, 54, 92, 96, 98, MAT.WALL);
  fillRect(state, 88, 56, 95, 96, MAT.WALL);

  // Carve crater cavity & breach channel on right rim
  fillRect(state, 61, 42, 87, 91, MAT.EMPTY);
  fillRect(state, 88, 44, 102, 55, MAT.EMPTY);

  // Stepped basalt slope leading lava toward the central oasis
  drawThickLine(state, 92, 58, 128, 104, 3, MAT.STONE);
  drawThickLine(state, 126, 104, 148, 148, 3, MAT.STONE);

  // Generous lava reservoir in crater + active pouring tongue reaching the oasis edge
  fillRect(state, 61, 46, 87, 91, MAT.LAVA);
  fillRect(state, 88, 48, 98, 55, MAT.LAVA);
  drawThickLine(state, 98, 52, 122, 92, 2, MAT.LAVA);
  drawThickLine(state, 122, 92, 146, 146, 2, MAT.LAVA);

  // Central basin rim (WALL core with STONE lip)
  fillRect(state, 136, 184, 240, 189, MAT.WALL);
  fillRect(state, 134, 152, 142, 189, MAT.STONE);
  fillRect(state, 234, 146, 242, 189, MAT.WALL);

  // Right-side cliff & high water reservoir
  fillRect(state, 226, 56, 315, 62, MAT.WALL);
  fillRect(state, 298, 16, 315, 62, MAT.WALL);
  fillRect(state, 226, 44, 231, 62, MAT.WALL);
  // Breach at top-left of cliff reservoir for continuous waterfall
  fillRect(state, 222, 42, 232, 48, MAT.EMPTY);
  fillRect(state, 232, 20, 297, 55, MAT.WATER);

  // Waterfall cascade steps down to central pool
  drawThickLine(state, 212, 68, 224, 68, 2, MAT.STONE);
  drawThickLine(state, 198, 98, 212, 98, 2, MAT.STONE);
  drawThickLine(state, 184, 128, 198, 128, 2, MAT.STONE);
  // Active falling water stream on tick 1
  fillRect(state, 221, 44, 228, 65, MAT.WATER);
  fillRect(state, 206, 66, 214, 95, MAT.WATER);
  fillRect(state, 190, 96, 199, 125, MAT.WATER);

  // Central oasis pool where lava and waterfall collide
  fillRect(state, 143, 152, 233, 183, MAT.WATER);

  // Right-side garden bank with sand, moisture, seeds, and starter sprouts
  fillRect(state, 243, 178, 312, 189, MAT.STONE);
  fillRect(state, 243, 152, 310, 177, MAT.SAND);
  fillRect(state, 243, 146, 272, 151, MAT.WATER);
  scatterRect(state, 246, 142, 304, 150, MAT.SEED, 18);
  // Young green shoots ready to drink mist & rain
  fillRect(state, 258, 144, 259, 151, MAT.PLANT, 10);
  fillRect(state, 282, 145, 283, 151, MAT.PLANT, 12);
}

function buildAlchemy(state: GrainsState): void {
  // Lab floor & side frames
  fillRect(state, 0, 190, GRID_W - 1, GRID_H - 1, MAT.WALL);

  // Top-left shelf: Glass (WALL) vat with a WOOD floor filled with ACID
  fillRect(state, 26, 18, 30, 66, MAT.WALL);
  fillRect(state, 84, 18, 88, 66, MAT.WALL);
  fillRect(state, 31, 61, 83, 65, MAT.WOOD);
  fillRect(state, 31, 26, 83, 60, MAT.ACID);

  // Below the acid vat: mound of SAND & STONE ready to be corroded
  for (let y = 148; y <= 189; y++) {
    const half = Math.round(((y - 148) / 41) * 34) + 6;
    fillRect(state, 57 - half, y, 57 + half, y, y > 172 ? MAT.STONE : MAT.SAND);
  }

  // Top-right shelf: ICE block resting on corner pegs, dusted with SALT
  fillRect(state, 204, 48, 212, 54, MAT.WALL);
  fillRect(state, 274, 48, 282, 54, MAT.WALL);
  fillRect(state, 210, 26, 276, 47, MAT.ICE);
  fillRect(state, 222, 20, 264, 25, MAT.SALT);

  // Bowl beneath the ice filled with crystalline SALT
  fillRect(state, 204, 114, 208, 150, MAT.WALL);
  fillRect(state, 278, 114, 282, 150, MAT.WALL);
  fillRect(state, 204, 146, 282, 150, MAT.WALL);
  fillRect(state, 209, 130, 277, 145, MAT.SALT);

  // Center-bottom bench: WOOD trough holding OIL + lit GUNPOWDER fuse + powder keg
  fillRect(state, 102, 134, 106, 166, MAT.WOOD);
  fillRect(state, 206, 134, 210, 166, MAT.WOOD);
  fillRect(state, 102, 161, 210, 166, MAT.WOOD);
  fillRect(state, 107, 145, 154, 160, MAT.OIL);
  // Powder keg on right side of trough
  fillRect(state, 184, 138, 205, 160, MAT.GUNPOWDER);
  // Fuse connecting oil to powder keg with live spark at the midpoint
  fillRect(state, 155, 156, 183, 160, MAT.GUNPOWDER);
  fillRect(state, 164, 150, 169, 156, MAT.FIRE);
}

function buildGarden(state: GrainsState): void {
  // Floor
  fillRect(state, 0, 190, GRID_W - 1, GRID_H - 1, MAT.WALL);

  // Left hourglass (WALL) pouring SAND + SEED
  drawThickLine(state, 40, 18, 78, 74, 2, MAT.WALL);
  drawThickLine(state, 126, 18, 88, 74, 2, MAT.WALL);
  fillRect(state, 40, 14, 126, 17, MAT.WALL);
  for (let y = 20; y <= 73; y++) {
    const t = (y - 20) / 53;
    const lx = Math.round(45 + t * 35);
    const rx = Math.round(121 - t * 35);
    if (lx <= rx) {
      fillRect(state, lx, y, rx, y, MAT.SAND);
    }
  }
  scatterRect(state, 56, 26, 110, 66, MAT.SEED, 12);
  // Active falling sand stream below neck
  fillRect(state, 81, 74, 85, 86, MAT.SAND);

  // Right hourglass (WALL) pouring WATER + SEED
  drawThickLine(state, 194, 18, 232, 74, 2, MAT.WALL);
  drawThickLine(state, 280, 18, 242, 74, 2, MAT.WALL);
  fillRect(state, 194, 14, 280, 17, MAT.WALL);
  for (let y = 22; y <= 73; y++) {
    const t = (y - 22) / 51;
    const lx = Math.round(199 + t * 35);
    const rx = Math.round(275 - t * 35);
    if (lx <= rx) {
      fillRect(state, lx, y, rx, y, MAT.WATER);
    }
  }
  scatterRect(state, 212, 34, 262, 68, MAT.SEED, 10);
  fillRect(state, 235, 74, 239, 86, MAT.WATER);

  // Middle wooden planter bridges catching sand & water
  fillRect(state, 54, 116, 114, 120, MAT.WOOD);
  fillRect(state, 54, 108, 57, 120, MAT.WOOD);
  fillRect(state, 111, 108, 114, 120, MAT.WOOD);
  fillRect(state, 60, 111, 108, 115, MAT.WATER);
  scatterRect(state, 68, 106, 100, 110, MAT.SEED, 25);

  fillRect(state, 206, 116, 266, 120, MAT.WOOD);
  fillRect(state, 206, 108, 209, 120, MAT.WOOD);
  fillRect(state, 263, 108, 266, 120, MAT.WOOD);
  fillRect(state, 212, 111, 260, 115, MAT.SAND);
  scatterRect(state, 220, 106, 252, 110, MAT.SEED, 25);

  // Lower garden basin across center
  fillRect(state, 26, 152, 30, 189, MAT.WALL);
  fillRect(state, 289, 152, 293, 189, MAT.WALL);
  fillRect(state, 31, 174, 288, 189, MAT.SAND);
  fillRect(state, 118, 166, 202, 173, MAT.WATER);
  scatterRect(state, 122, 161, 198, 166, MAT.SEED, 22);
  // Pre-sprouted climbing shoots
  fillRect(state, 134, 160, 135, 167, MAT.PLANT, 14);
  fillRect(state, 160, 158, 161, 167, MAT.PLANT, 16);
  fillRect(state, 186, 160, 187, 167, MAT.PLANT, 14);
}

function buildFireIce(state: GrainsState): void {
  // Outer vault frame
  fillRect(state, 0, 0, GRID_W - 1, 7, MAT.WALL);
  fillRect(state, 0, 190, GRID_W - 1, GRID_H - 1, MAT.WALL);
  fillRect(state, 0, 8, 7, 189, MAT.WALL);
  fillRect(state, GRID_W - 8, 8, GRID_W - 1, 189, MAT.WALL);

  // Ice vault ceiling + hanging stalactites
  fillRect(state, 16, 8, 303, 24, MAT.ICE);
  const tips = [36, 72, 112, 148, 184, 220, 256, 288];
  for (let i = 0; i < tips.length; i++) {
    const cx = tips[i];
    const len = 18 + (i % 3) * 8;
    for (let dy = 0; dy < len; dy++) {
      const w = Math.max(1, Math.round(((len - dy) / len) * 9));
      fillRect(state, cx - w, 25 + dy, cx + w, 25 + dy, MAT.ICE);
    }
  }

  // Salt pockets embedded on top of the ice arch so brine drips immediately
  fillRect(state, 96, 12, 124, 20, MAT.SALT);
  fillRect(state, 194, 12, 222, 20, MAT.SALT);
  // Active initial water droplets falling toward the lava
  fillRect(state, 110, 48, 112, 54, MAT.WATER);
  fillRect(state, 148, 56, 150, 62, MAT.WATER);
  fillRect(state, 206, 46, 208, 52, MAT.WATER);
  fillRect(state, 92, 142, 95, 148, MAT.WATER);
  fillRect(state, 134, 144, 137, 150, MAT.WATER);

  // Lower cavern banks
  fillRect(state, 8, 148, 22, 189, MAT.STONE);
  fillRect(state, 297, 148, 311, 189, MAT.STONE);

  // Left magma lake
  fillRect(state, 23, 158, 153, 189, MAT.LAVA);

  // Thin timber dam between lava and oil/water basin (ignites quickly)
  fillRect(state, 154, 146, 162, 189, MAT.WOOD);

  // Right water + floating oil basin
  fillRect(state, 163, 172, 296, 189, MAT.WATER);
  fillRect(state, 163, 156, 296, 171, MAT.OIL);
}

/** Load one of the 4 starter scenes into `state` and wake all populated chunks. */
export function loadScene(state: GrainsState, sceneId: SceneId): void {
  state.mat.fill(0);
  state.aux.fill(0);
  state.shade.fill(0);
  state.stamp.fill(0);
  state.awakeCurr.fill(0);
  state.awakeNext.fill(0);
  state.awakeCount = 0;

  switch (sceneId) {
    case 'volcano':
      buildVolcano(state);
      break;
    case 'alchemy':
      buildAlchemy(state);
      break;
    case 'garden':
      buildGarden(state);
      break;
    case 'fireice':
      buildFireIce(state);
      break;
  }

  // Wake every chunk that contains non-empty material (plus border neighbors via awakeNext)
  state.awakeNext.fill(1);
}
