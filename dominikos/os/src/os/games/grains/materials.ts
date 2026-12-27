// Pure material definitions, grid constants, and color palettes for GRAINS.
// ZERO DOM, ZERO React, ZERO browser globals.

export const GRID_W = 320;
export const GRID_H = 200;
export const CELL_COUNT = GRID_W * GRID_H; // 64,000

export const CHUNK = 16;
export const CHUNKS_X = GRID_W / CHUNK; // 20
export const CHUNKS_Y = Math.ceil(GRID_H / CHUNK); // 13
export const NUM_CHUNKS = CHUNKS_X * CHUNKS_Y; // 260

export const MAX_UNDO = 16;

export const MAT = {
  EMPTY: 0,
  SAND: 1,
  WATER: 2,
  WALL: 3,
  PLANT: 4,
  FIRE: 5,
  OIL: 6,
  SALT: 7,
  ICE: 8,
  LAVA: 9,
  STEAM: 10,
  WOOD: 11,
  GUNPOWDER: 12,
  ACID: 13,
  SEED: 14,
  STONE: 15,
} as const;

export type MaterialId = (typeof MAT)[keyof typeof MAT];
export const MAT_COUNT = 16;

export type MaterialCategory = 'empty' | 'powder' | 'liquid' | 'solid' | 'gas';

export interface MaterialMeta {
  id: MaterialId;
  name: string;
  category: MaterialCategory;
  density: number;
  swatch: string;
  hint: string;
}

export const MAT_INFO: readonly MaterialMeta[] = [
  { id: MAT.EMPTY, name: 'Erase', category: 'empty', density: 0, swatch: '#141821', hint: 'Clear cells to empty void' },
  { id: MAT.SAND, name: 'Sand', category: 'powder', density: 30, swatch: '#e6c36a', hint: 'Granular powder; sinks in water, oil, and acid' },
  { id: MAT.WATER, name: 'Water', category: 'liquid', density: 15, swatch: '#3b95ec', hint: 'Flows freely; cools lava, feeds plants, dissolves salt' },
  { id: MAT.WALL, name: 'Wall', category: 'solid', density: 100, swatch: '#525a6a', hint: 'Indestructible barrier; resists fire, blasts, and acid' },
  { id: MAT.PLANT, name: 'Plant', category: 'solid', density: 80, swatch: '#3eb54c', hint: 'Living foliage; drinks water to grow, flammable' },
  { id: MAT.FIRE, name: 'Fire', category: 'gas', density: 2, swatch: '#ff7a18', hint: 'Rises and flickers; ignites oil, wood, plants, powder' },
  { id: MAT.OIL, name: 'Oil', category: 'liquid', density: 10, swatch: '#593d4d', hint: 'Light fuel; floats on water and burns fiercely' },
  { id: MAT.SALT, name: 'Salt', category: 'powder', density: 28, swatch: '#eef2f7', hint: 'Dissolves in water; melts ice on contact' },
  { id: MAT.ICE, name: 'Ice', category: 'solid', density: 90, swatch: '#a8e6ff', hint: 'Melts near heat or salt; chills trapped water' },
  { id: MAT.LAVA, name: 'Lava', category: 'liquid', density: 25, swatch: '#ff5200', hint: 'Molten rock; hardens to stone in water with steam' },
  { id: MAT.STEAM, name: 'Steam', category: 'gas', density: 1, swatch: '#b8c9dc', hint: 'Rises and condenses back into water droplets' },
  { id: MAT.WOOD, name: 'Wood', category: 'solid', density: 85, swatch: '#8e5932', hint: 'Sturdy timber; burns slowly into embers, dissolved by acid' },
  { id: MAT.GUNPOWDER, name: 'Powder', category: 'powder', density: 26, swatch: '#3c3f45', hint: 'Volatile grains; detonates in chain blasts near fire' },
  { id: MAT.ACID, name: 'Acid', category: 'liquid', density: 16, swatch: '#7cff1c', hint: 'Corrosive liquid; dissolves stone, wood, sand, and plants' },
  { id: MAT.SEED, name: 'Seed', category: 'powder', density: 24, swatch: '#d69f48', hint: 'Sprouts into climbing plant shoots when watered' },
  { id: MAT.STONE, name: 'Stone', category: 'solid', density: 95, swatch: '#838a98', hint: 'Volcanic rock; fireproof, corroded by acid' },
];

/** Pack RGBA bytes into little-endian 0xAABBGGRR for direct ImageData Uint32Array blit. */
export function packRgba(r: number, g: number, b: number, a = 255): number {
  return (((a & 0xff) << 24) | ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff)) >>> 0;
}

/** 4 color variants per material (16 * 4 = 64 packed Uint32 entries). */
export const PALETTE: Uint32Array = new Uint32Array([
  // 0 EMPTY — dark lab slate
  packRgba(14, 17, 24), packRgba(15, 18, 25), packRgba(13, 16, 22), packRgba(16, 19, 26),
  // 1 SAND — warm granular gold
  packRgba(230, 195, 106), packRgba(217, 178, 85), packRgba(240, 207, 123), packRgba(201, 160, 68),
  // 2 WATER — shimmering cerulean
  packRgba(46, 134, 222), packRgba(59, 149, 236), packRgba(37, 118, 199), packRgba(74, 163, 245),
  // 3 WALL — dark graphite masonry
  packRgba(73, 80, 94), packRgba(82, 90, 106), packRgba(63, 69, 82), packRgba(91, 100, 117),
  // 4 PLANT — lush botanical greens
  packRgba(56, 168, 70), packRgba(68, 189, 82), packRgba(45, 143, 58), packRgba(92, 209, 101),
  // 5 FIRE — glowing orange-gold
  packRgba(255, 72, 20), packRgba(255, 122, 24), packRgba(255, 184, 28), packRgba(255, 232, 102),
  // 6 OIL — dark amber-violet sheen
  packRgba(59, 40, 56), packRgba(74, 50, 66), packRgba(46, 31, 44), packRgba(89, 61, 77),
  // 7 SALT — crisp crystalline white
  packRgba(242, 245, 249), packRgba(225, 231, 239), packRgba(255, 255, 255), packRgba(212, 220, 230),
  // 8 ICE — glacial cyan-white
  packRgba(168, 230, 255), packRgba(199, 240, 255), packRgba(138, 216, 248), packRgba(226, 247, 255),
  // 9 LAVA — incandescent magma
  packRgba(255, 59, 0), packRgba(255, 98, 0), packRgba(255, 145, 0), packRgba(217, 35, 0),
  // 10 STEAM — pale mist
  packRgba(159, 178, 199), packRgba(184, 201, 220), packRgba(135, 155, 176), packRgba(205, 219, 233),
  // 11 WOOD — warm timber grain
  packRgba(124, 77, 43), packRgba(142, 89, 50), packRgba(107, 64, 34), packRgba(156, 100, 59),
  // 12 GUNPOWDER — charcoal powder
  packRgba(47, 49, 54), packRgba(60, 63, 69), packRgba(36, 38, 42), packRgba(72, 75, 82),
  // 13 ACID — bright corrosive lime
  packRgba(124, 255, 28), packRgba(94, 224, 13), packRgba(155, 255, 66), packRgba(75, 194, 0),
  // 14 SEED — warm ochre pod
  packRgba(196, 142, 59), packRgba(214, 159, 72), packRgba(173, 122, 46), packRgba(227, 177, 89),
  // 15 STONE — basalt grey
  packRgba(115, 122, 135), packRgba(131, 138, 152), packRgba(99, 105, 117), packRgba(145, 152, 166),
]);

/** Glowing ember palette for burning wood (4 shades). */
export const BURN_PALETTE: Uint32Array = new Uint32Array([
  packRgba(180, 62, 18), packRgba(225, 88, 22), packRgba(140, 44, 16), packRgba(255, 130, 32),
]);

export interface UndoSnapshot {
  mat: Uint8Array;
  aux: Uint8Array;
  shade: Uint8Array;
}

export type GrainsEventType = 'sizzle' | 'explode' | 'fizz' | 'ignite' | 'sprout' | 'dissolve';

export interface GrainsEvent {
  type: GrainsEventType;
  count: number;
  x: number;
  y: number;
}

export interface GrainsState {
  mat: Uint8Array;
  aux: Uint8Array;
  shade: Uint8Array;
  stamp: Uint8Array;
  awakeCurr: Uint8Array;
  awakeNext: Uint8Array;
  pixels: Uint32Array;
  undoStack: UndoSnapshot[];
  tick: number;
  awakeCount: number;
  reactions: number;
  seed: number;
  rng: number;
  seeded: boolean;
}
