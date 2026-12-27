/**
 * Pure deterministic cluster-map defragmentation engine for Disk Tidy.
 * Zero DOM, zero React, zero WebAudio, zero Math.random.
 */

export const DESKTOP_COLS = 80;
export const DESKTOP_ROWS = 30;
export const PHONE_COLS = 30;
export const PHONE_ROWS = 20;

export const MOVES_PER_SEC_1X = 40;
export const MOVES_PER_SEC_4X = 160;
export const ANALYSE_DURATION_SEC = 2.4;
/** A 1x tidy is long enough to watch and short enough to see to the end. */
export const MIN_TIDY_SEC = 5;
export const MAX_TIDY_SEC = 20;
export const REDUCED_MOTION_JUMPS = 10;
export const MAX_DT = 0.05;

export const CLUSTER_KIND_FREE = 0;
export const CLUSTER_KIND_CONTIGUOUS = 1;
export const CLUSTER_KIND_FRAGMENTED = 2;
export const CLUSTER_KIND_UNMOVABLE = 3;

export type GridPreset = 'desktop' | 'phone';
export type DiskPhase = 'idle' | 'analysing' | 'tidying' | 'paused' | 'done';
export type SpeedMode = 1 | 4;
export type ClusterKind = 'free' | 'contiguous' | 'fragmented' | 'unmovable';

export interface FileEntry {
  readonly id: number;
  readonly path: string;
  readonly label: string;
  readonly blocks: number;
  readonly unmovable: boolean;
  readonly isCv: boolean;
}

export interface ClusterInspection {
  readonly index: number;
  readonly kind: ClusterKind;
  readonly file: FileEntry | null;
  readonly fragments: number;
  readonly isReading: boolean;
  readonly isWriting: boolean;
}

export interface VolumeReport {
  readonly volumeLabel: string;
  readonly totalClusters: number;
  readonly usedClusters: number;
  readonly freeClusters: number;
  readonly unmovableClusters: number;
  readonly fileCount: number;
  readonly unmovableFiles: readonly string[];
  readonly initialFragmentedPct: number;
  readonly finalFragmentedPct: number;
  readonly totalMoves: number;
  readonly filesDefragged: number;
  readonly largestFreeRun: number;
  readonly elapsedSec: number;
  readonly completedRuns: number;
}

export type DiskEvent =
  | { type: 'scan'; index: number }
  | { type: 'analysis_done'; fragmentedPct: number; fragmentedFiles: number }
  | { type: 'move'; from: number; to: number; seekDist: number; filePath: string }
  | { type: 'jump'; step: number; totalSteps: number }
  | { type: 'complete'; initialFragmentedPct: number; finalFragmentedPct: number; totalMoves: number };

export interface DiskState {
  preset: GridPreset;
  cols: number;
  rows: number;
  totalClusters: number;
  phase: DiskPhase;
  resumePhase: 'analysing' | 'tidying';
  speed: SpeedMode;
  files: FileEntry[];
  clusters: Int16Array;
  targetOwner: Int16Array;
  clusterKinds: Uint8Array;
  fileFragments: Uint16Array;
  readingIndex: number;
  writingIndex: number;
  scanIndex: number;
  headIndex: number;
  scanCursor: number;
  moveAccum: number;
  analyseElapsed: number;
  tidyElapsed: number;
  totalMoves: number;
  plannedMoves: number;
  initialFragmentedPct: number;
  initialFragmentedFiles: number;
  fragmentedPct: number;
  fragmentedFiles: number;
  progressPct: number;
  reducedJumpDone: number;
  reducedJumpAccum: number;
  currentOp: string;
  completedRuns: number;
  seed: number;
  rng: number;
  seeded: boolean;
  analysed: boolean;
}

export interface CreateDiskOptions {
  preset?: GridPreset;
  completedRuns?: number;
  seed?: number;
}

export interface StepDiskOptions {
  reducedMotion?: boolean;
}

interface CatalogSpec {
  readonly path: string;
  readonly label: string;
  readonly phoneBlocks: number;
  readonly unmovable: boolean;
  readonly isCv: boolean;
}

interface Segment {
  readonly start: number;
  readonly end: number;
}

interface ChunkItem {
  readonly fileId: number;
  readonly blocks: number;
}

const DEFAULT_SEED = 0x20041025;

const UNMOVABLE_CATALOG: readonly CatalogSpec[] = [
  {
    path: 'C:\\OS\\boot\\kernel.sys',
    label: 'kernel.sys',
    phoneBlocks: 7,
    unmovable: true,
    isCv: false,
  },
  {
    path: 'C:\\Documents\\CV.pdf (in use)',
    label: 'CV.pdf (in use)',
    phoneBlocks: 7,
    unmovable: true,
    isCv: true,
  },
  {
    path: 'C:\\OS\\swap\\pagefile.sys',
    label: 'pagefile.sys',
    phoneBlocks: 9,
    unmovable: true,
    isCv: false,
  },
];

const MOVABLE_CATALOG: readonly CatalogSpec[] = [
  { path: 'C:\\Projects\\rubicall\\rubicall.webp', label: 'rubicall.webp', phoneBlocks: 16, unmovable: false, isCv: false },
  { path: 'C:\\Projects\\rubicall\\rubicall-en.md', label: 'rubicall-en.md', phoneBlocks: 6, unmovable: false, isCv: false },
  { path: 'C:\\Projects\\arsmedica\\arsmedica.webp', label: 'arsmedica.webp', phoneBlocks: 16, unmovable: false, isCv: false },
  { path: 'C:\\Projects\\arsmedica\\arsmedica-en.md', label: 'arsmedica-en.md', phoneBlocks: 6, unmovable: false, isCv: false },
  { path: 'C:\\Projects\\welcom-inn\\welcom-inn.webp', label: 'welcom-inn.webp', phoneBlocks: 16, unmovable: false, isCv: false },
  { path: 'C:\\Projects\\welcom-inn\\welcom-inn-en.md', label: 'welcom-inn-en.md', phoneBlocks: 6, unmovable: false, isCv: false },
  { path: 'C:\\Projects\\mern\\mern-en.md', label: 'mern-en.md', phoneBlocks: 8, unmovable: false, isCv: false },
  { path: 'C:\\OS\\paint\\canvas.ts', label: 'canvas.ts', phoneBlocks: 9, unmovable: false, isCv: false },
  { path: 'C:\\OS\\paint\\PaintApp.tsx', label: 'PaintApp.tsx', phoneBlocks: 11, unmovable: false, isCv: false },
  { path: 'C:\\OS\\browser\\sites.tsx', label: 'sites.tsx', phoneBlocks: 10, unmovable: false, isCv: false },
  { path: 'C:\\OS\\browser\\BrowserApp.tsx', label: 'BrowserApp.tsx', phoneBlocks: 11, unmovable: false, isCv: false },
  { path: 'C:\\OS\\skajp\\contacts.ts', label: 'contacts.ts', phoneBlocks: 7, unmovable: false, isCv: false },
  { path: 'C:\\OS\\ampdeck\\tracks.ts', label: 'tracks.ts', phoneBlocks: 9, unmovable: false, isCv: false },
  { path: 'C:\\OS\\ampdeck\\synth.ts', label: 'synth.ts', phoneBlocks: 10, unmovable: false, isCv: false },
  { path: 'C:\\OS\\shell\\OSShell.tsx', label: 'OSShell.tsx', phoneBlocks: 14, unmovable: false, isCv: false },
  { path: 'C:\\OS\\store\\osStore.ts', label: 'osStore.ts', phoneBlocks: 10, unmovable: false, isCv: false },
  { path: 'C:\\OS\\wallpaper\\hills.svg', label: 'hills.svg', phoneBlocks: 12, unmovable: false, isCv: false },
  { path: 'C:\\OS\\fonts\\DejaVuSans.woff2', label: 'DejaVuSans.woff2', phoneBlocks: 24, unmovable: false, isCv: false },
  { path: 'C:\\Games\\pinball\\physics.ts', label: 'physics.ts', phoneBlocks: 14, unmovable: false, isCv: false },
  { path: 'C:\\Games\\pinball\\PinballApp.tsx', label: 'PinballApp.tsx', phoneBlocks: 13, unmovable: false, isCv: false },
  { path: 'C:\\Games\\frostbyte\\room-plaza.png', label: 'room-plaza.png', phoneBlocks: 22, unmovable: false, isCv: false },
  { path: 'C:\\Games\\frostbyte\\gen-assets.js', label: 'gen-assets.js', phoneBlocks: 11, unmovable: false, isCv: false },
  { path: 'C:\\Games\\pasjans\\cards.ts', label: 'cards.ts', phoneBlocks: 9, unmovable: false, isCv: false },
  { path: 'C:\\Games\\mines\\engine.ts', label: 'engine.ts', phoneBlocks: 8, unmovable: false, isCv: false },
  { path: 'C:\\Games\\bubble\\engine.ts', label: 'engine.ts', phoneBlocks: 9, unmovable: false, isCv: false },
  { path: 'C:\\Games\\flappy\\engine.ts', label: 'engine.ts', phoneBlocks: 8, unmovable: false, isCv: false },
  { path: 'C:\\Documents\\about-en.md', label: 'about-en.md', phoneBlocks: 7, unmovable: false, isCv: false },
  { path: 'C:\\Documents\\skills-en.md', label: 'skills-en.md', phoneBlocks: 7, unmovable: false, isCv: false },
  { path: 'C:\\Documents\\experience.json', label: 'experience.json', phoneBlocks: 9, unmovable: false, isCv: false },
  { path: 'C:\\Documents\\testimonials-en.md', label: 'testimonials-en.md', phoneBlocks: 8, unmovable: false, isCv: false },
  { path: 'C:\\Documents\\readme.txt', label: 'readme.txt', phoneBlocks: 4, unmovable: false, isCv: false },
];

function nextRng(state: { rng: number }): number {
  state.rng = (Math.imul(state.rng, 1664525) + 1013904223) >>> 0;
  return state.rng;
}

function rngInt(state: { rng: number }, min: number, maxInclusive: number): number {
  if (maxInclusive <= min) return min;
  const span = maxInclusive - min + 1;
  return min + (nextRng(state) % span);
}

function shuffleInPlace<T>(arr: T[], state: { rng: number }): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = nextRng(state) % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
}

function buildFiles(preset: GridPreset): FileEntry[] {
  const scale = preset === 'desktop' ? 4 : 1;
  const files: FileEntry[] = [];
  let id = 0;
  for (const spec of UNMOVABLE_CATALOG) {
    files.push({
      id: id++,
      path: spec.path,
      label: spec.label,
      blocks: spec.phoneBlocks * scale,
      unmovable: spec.unmovable,
      isCv: spec.isCv,
    });
  }
  for (const spec of MOVABLE_CATALOG) {
    files.push({
      id: id++,
      path: spec.path,
      label: spec.label,
      blocks: spec.phoneBlocks * scale,
      unmovable: spec.unmovable,
      isCv: spec.isCv,
    });
  }
  return files;
}

function getUnmovableSpans(totalClusters: number, files: readonly FileEntry[]): Array<{ fileId: number; start: number; blocks: number }> {
  const kernel = files[0];
  const cv = files[1];
  const pagefile = files[2];
  const cvStart = Math.round(totalClusters * 0.22);
  const pageStart = Math.round(totalClusters * 0.58);
  return [
    { fileId: kernel.id, start: 0, blocks: kernel.blocks },
    { fileId: cv.id, start: cvStart, blocks: cv.blocks },
    { fileId: pagefile.id, start: pageStart, blocks: pagefile.blocks },
  ];
}

function getMovableSegments(
  totalClusters: number,
  unmovables: readonly { fileId: number; start: number; blocks: number }[],
): Segment[] {
  const segments: Segment[] = [];
  let cursor = 0;
  for (const u of unmovables) {
    if (u.start > cursor) {
      segments.push({ start: cursor, end: u.start });
    }
    cursor = u.start + u.blocks;
  }
  if (cursor < totalClusters) {
    segments.push({ start: cursor, end: totalClusters });
  }
  return segments;
}

/**
 * Computes the target contiguous layout: unmovables stay fixed, and every
 * movable file is packed into a single contiguous range using first-fit
 * across the segments between unmovable files.
 */
function buildTargetLayout(
  totalClusters: number,
  files: readonly FileEntry[],
  unmovables: readonly { fileId: number; start: number; blocks: number }[],
): { targetOwner: Int16Array; fileTargetStart: Int32Array } {
  const targetOwner = new Int16Array(totalClusters);
  targetOwner.fill(-1);
  const fileTargetStart = new Int32Array(files.length);
  fileTargetStart.fill(-1);

  for (const u of unmovables) {
    fileTargetStart[u.fileId] = u.start;
    for (let i = 0; i < u.blocks; i++) {
      targetOwner[u.start + i] = u.fileId;
    }
  }

  const segments = getMovableSegments(totalClusters, unmovables);
  const segCursors = segments.map((s) => s.start);

  for (const f of files) {
    if (f.unmovable) continue;
    let placed = false;
    for (let s = 0; s < segments.length; s++) {
      const avail = segments[s].end - segCursors[s];
      if (avail >= f.blocks) {
        const start = segCursors[s];
        fileTargetStart[f.id] = start;
        for (let i = 0; i < f.blocks; i++) {
          targetOwner[start + i] = f.id;
        }
        segCursors[s] += f.blocks;
        placed = true;
        break;
      }
    }
    if (!placed) {
      throw new Error(`Insufficient space for ${f.path}`);
    }
  }

  return { targetOwner, fileTargetStart };
}

function splitFileIntoChunks(
  file: FileEntry,
  preset: GridPreset,
  rngState: { rng: number },
): ChunkItem[] {
  const minPiece = preset === 'desktop' ? 3 : 1;
  const maxPieces = Math.min(preset === 'desktop' ? 5 : 4, Math.floor(file.blocks / minPiece));
  if (maxPieces < 2) {
    return [{ fileId: file.id, blocks: file.blocks }];
  }
  const desired = rngInt(rngState, 2, maxPieces);
  const pieces = new Array<number>(desired).fill(minPiece);
  let remaining = file.blocks - desired * minPiece;
  while (remaining > 0) {
    const idx = nextRng(rngState) % desired;
    pieces[idx]++;
    remaining--;
  }
  return pieces.map((blocks) => ({ fileId: file.id, blocks }));
}

function separateAdjacentSameFile(items: ChunkItem[]): void {
  for (let i = 0; i < items.length - 1; i++) {
    if (items[i].fileId !== items[i + 1].fileId) continue;
    let swapped = false;
    for (let j = i + 2; j < items.length; j++) {
      if (items[j].fileId !== items[i].fileId && items[j].fileId !== items[i + 1].fileId) {
        const tmp = items[i + 1];
        items[i + 1] = items[j];
        items[j] = tmp;
        swapped = true;
        break;
      }
    }
    if (!swapped && i > 0) {
      for (let k = 0; k < i; k++) {
        const leftDiff = k === 0 || items[k - 1].fileId !== items[i + 1].fileId;
        const rightDiff = items[k + 1].fileId !== items[i + 1].fileId;
        if (items[k].fileId !== items[i].fileId && leftDiff && rightDiff) {
          const tmp = items[i + 1];
          items[i + 1] = items[k];
          items[k] = tmp;
          break;
        }
      }
    }
  }
}

function placeItemsIntoSubSegments(
  clusters: Int16Array,
  segments: readonly Segment[],
  items: readonly ChunkItem[],
  rngState: { rng: number },
  leadingGapRatio: number,
): void {
  const segCount = segments.length;
  const segCap = segments.map((s) => s.end - s.start);
  const totalCap = segCap.reduce((a, b) => a + b, 0);
  const totalUsed = items.reduce((a, b) => a + b.blocks, 0);
  const totalFree = totalCap - totalUsed;
  if (totalFree < 0) {
    throw new Error('Items exceed segment capacity');
  }

  // Reserve enough free space per segment so items are distributed across all segments
  // while leaving room for gaps between chunks of the same file.
  const segTargetMax = segCap.map((c) => {
    const ratio = totalCap > 0 ? (totalUsed / totalCap) + 0.14 : 1;
    return Math.min(c, Math.max(0, Math.ceil(c * Math.min(0.95, ratio))));
  });
  const segUsed = new Array<number>(segCount).fill(0);
  const segItems: ChunkItem[][] = Array.from({ length: segCount }, () => []);

  // Sort largest items first only when assigning bins so big files never get stranded.
  const order = items.map((item, idx) => ({ item, idx }));
  order.sort((a, b) => b.item.blocks - a.item.blocks);

  for (const entry of order) {
    const item = entry.item;
    const candidates: number[] = [];
    for (let s = 0; s < segCount; s++) {
      if (segUsed[s] + item.blocks <= segTargetMax[s]) {
        candidates.push(s);
      }
    }
    let chosen = -1;
    if (candidates.length > 0) {
      chosen = candidates[nextRng(rngState) % candidates.length];
    } else {
      let bestSlack = -1;
      for (let s = 0; s < segCount; s++) {
        const slack = segCap[s] - segUsed[s];
        if (slack >= item.blocks && slack > bestSlack) {
          bestSlack = slack;
          chosen = s;
        }
      }
    }
    if (chosen === -1) {
      throw new Error('Failed to assign chunk to segment');
    }
    segUsed[chosen] += item.blocks;
    segItems[chosen].push(item);
  }

  for (let s = 0; s < segCount; s++) {
    const list = segItems[s];
    if (list.length === 0) continue;
    shuffleInPlace(list, rngState);
    separateAdjacentSameFile(list);

    const freeInSeg = segCap[s] - segUsed[s];
    const gapCount = list.length + 1;
    const gaps = new Array<number>(gapCount).fill(0);
    let remFree = freeInSeg;

    // Leading gap ensures the start of the region has interleaved free space on run 0.
    if (s === 0 && remFree > 0 && leadingGapRatio > 0) {
      const lead = Math.min(remFree, Math.max(1, Math.round(remFree * leadingGapRatio)));
      gaps[0] += lead;
      remFree -= lead;
    }

    // Put at least 1 free cluster between adjacent items where they share a fileId.
    for (let i = 0; i < list.length - 1 && remFree > 0; i++) {
      if (list[i].fileId === list[i + 1].fileId) {
        gaps[i + 1] += 1;
        remFree -= 1;
      }
    }

    // Give interior gaps a baseline spread so fragmented pieces visibly sit among free clusters.
    for (let i = 1; i < list.length && remFree > 0; i++) {
      if ((nextRng(rngState) & 1) === 0) {
        gaps[i] += 1;
        remFree -= 1;
      }
    }

    // Distribute remaining free blocks across gaps with a bias toward trailing free space.
    while (remFree > 0) {
      const step = remFree > 12 ? rngInt(rngState, 1, Math.min(6, remFree)) : 1;
      const roll = nextRng(rngState) % 10;
      const gIdx = roll < 3 ? gapCount - 1 : nextRng(rngState) % gapCount;
      gaps[gIdx] += step;
      remFree -= step;
    }

    let cursor = segments[s].start + gaps[0];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      for (let b = 0; b < item.blocks; b++) {
        clusters[cursor++] = item.fileId;
      }
      cursor += gaps[i + 1];
    }
  }
}

function populateInitialClusters(
  clusters: Int16Array,
  targetOwner: Int16Array,
  files: readonly FileEntry[],
  unmovables: readonly { fileId: number; start: number; blocks: number }[],
  completedRuns: number,
  rngState: { rng: number },
  preset: GridPreset,
): void {
  const totalClusters = clusters.length;
  clusters.fill(-1);

  for (const u of unmovables) {
    for (let i = 0; i < u.blocks; i++) {
      clusters[u.start + i] = u.fileId;
    }
  }

  const movableFiles = files.filter((f) => !f.unmovable);
  const totalMovableBlocks = movableFiles.reduce((sum, f) => sum + f.blocks, 0);

  if (completedRuns <= 0) {
    // First run: ~30-36% of movable blocks fragmented across all 3 segments.
    const minFrag = Math.round(totalMovableBlocks * 0.31);
    const maxFrag = Math.round(totalMovableBlocks * 0.36);
    const shuffled = [...movableFiles];
    shuffleInPlace(shuffled, rngState);

    const fragIds = new Set<number>();
    let fragBlocks = 0;
    for (const f of shuffled) {
      if (fragBlocks >= minFrag) break;
      if (fragBlocks + f.blocks <= maxFrag) {
        fragIds.add(f.id);
        fragBlocks += f.blocks;
      }
    }

    const items: ChunkItem[] = [];
    for (const f of movableFiles) {
      if (fragIds.has(f.id)) {
        items.push(...splitFileIntoChunks(f, preset, rngState));
      } else {
        items.push({ fileId: f.id, blocks: f.blocks });
      }
    }

    const segments = getMovableSegments(totalClusters, unmovables);
    placeItemsIntoSubSegments(clusters, segments, items, rngState, 0.14);
    return;
  }

  // Subsequent runs: keep a clean packed prefix already matching targetOwner,
  // and fragment a smaller portion of the remaining files in the tail.
  const lockedRatio = completedRuns === 1 ? 0.61 : 0.80;
  const targetFragRatio = completedRuns === 1 ? 0.155 : 0.085;
  const minFragBlocks = Math.round(totalMovableBlocks * (targetFragRatio - 0.02));
  const maxFragBlocks = Math.round(totalMovableBlocks * (targetFragRatio + 0.02));

  // Find a slot cutoffIndex where targetOwner has locked ~lockedRatio of movable blocks,
  // ending cleanly on a file boundary.
  let lockedMovable = 0;
  let cutoffIndex = 0;
  const targetLocked = Math.round(totalMovableBlocks * lockedRatio);
  let i = 0;
  while (i < totalClusters && lockedMovable < targetLocked) {
    const owner = targetOwner[i];
    if (owner < 0 || files[owner].unmovable) {
      i++;
      continue;
    }
    let j = i;
    while (j < totalClusters && targetOwner[j] === owner) {
      j++;
    }
    lockedMovable += j - i;
    cutoffIndex = j;
    i = j;
  }

  const lockedIds = new Set<number>();
  for (let k = 0; k < cutoffIndex; k++) {
    clusters[k] = targetOwner[k];
    if (targetOwner[k] >= 0 && !files[targetOwner[k]].unmovable) {
      lockedIds.add(targetOwner[k]);
    }
  }

  const unlockedFiles = movableFiles.filter((f) => !lockedIds.has(f.id));
  const unlockedShuffled = [...unlockedFiles];
  shuffleInPlace(unlockedShuffled, rngState);

  const fragIds = new Set<number>();
  let fragBlocks = 0;
  for (const f of unlockedShuffled) {
    if (fragBlocks >= minFragBlocks) break;
    if (fragBlocks + f.blocks <= maxFragBlocks) {
      fragIds.add(f.id);
      fragBlocks += f.blocks;
    }
  }

  const items: ChunkItem[] = [];
  for (const f of unlockedFiles) {
    if (fragIds.has(f.id)) {
      items.push(...splitFileIntoChunks(f, preset, rngState));
    } else {
      items.push({ fileId: f.id, blocks: f.blocks });
    }
  }

  // Remaining open segments strictly after cutoffIndex, skipping any unmovables.
  const tailSegments: Segment[] = [];
  let segCursor = cutoffIndex;
  for (const u of unmovables) {
    if (u.start + u.blocks <= segCursor) continue;
    if (u.start > segCursor) {
      tailSegments.push({ start: segCursor, end: u.start });
    }
    segCursor = Math.max(segCursor, u.start + u.blocks);
  }
  if (segCursor < totalClusters) {
    tailSegments.push({ start: segCursor, end: totalClusters });
  }

  placeItemsIntoSubSegments(clusters, tailSegments, items, rngState, 0.08);
}

/**
 * Recomputes per-file fragment counts, cluster kind codes, and fragmentation
 * percentage in-place with zero heap allocations.
 */
function recomputeKinds(state: DiskState): void {
  const { clusters, clusterKinds, fileFragments, files, totalClusters } = state;
  fileFragments.fill(0);

  for (let i = 0; i < totalClusters; i++) {
    const owner = clusters[i];
    if (owner >= 0 && (i === 0 || clusters[i - 1] !== owner)) {
      fileFragments[owner]++;
    }
  }

  let fragFiles = 0;
  let fragBlocks = 0;
  let movableBlocks = 0;
  for (let fId = 0; fId < files.length; fId++) {
    const f = files[fId];
    if (!f.unmovable) {
      movableBlocks += f.blocks;
      if (fileFragments[fId] > 1) {
        fragFiles++;
        fragBlocks += f.blocks;
      }
    }
  }

  for (let i = 0; i < totalClusters; i++) {
    const owner = clusters[i];
    if (owner < 0) {
      clusterKinds[i] = CLUSTER_KIND_FREE;
    } else if (files[owner].unmovable) {
      clusterKinds[i] = CLUSTER_KIND_UNMOVABLE;
    } else if (fileFragments[owner] > 1) {
      clusterKinds[i] = CLUSTER_KIND_FRAGMENTED;
    } else {
      clusterKinds[i] = CLUSTER_KIND_CONTIGUOUS;
    }
  }

  state.fragmentedFiles = fragFiles;
  state.fragmentedPct = movableBlocks > 0 ? Math.round((fragBlocks / movableBlocks) * 1000) / 10 : 0;
}

function findLastFreeAfter(
  clusters: Int16Array,
  targetOwner: Int16Array,
  afterIdx: number,
): number {
  const n = clusters.length;
  // Evacuate blocking clusters to free tail scratch space (authentic defrag visual flow).
  for (let i = n - 1; i > afterIdx; i--) {
    if (clusters[i] === -1 && targetOwner[i] === -1) {
      return i;
    }
  }
  // Fallback to any free cell strictly after afterIdx.
  for (let i = n - 1; i > afterIdx; i--) {
    if (clusters[i] === -1) {
      return i;
    }
  }
  return -1;
}

function findSourceForWant(clusters: Int16Array, targetOwner: Int16Array, afterIdx: number, wantId: number): number {
  const n = clusters.length;
  for (let i = afterIdx + 1; i < n; i++) {
    if (clusters[i] === wantId && targetOwner[i] !== wantId) {
      return i;
    }
  }
  for (let i = afterIdx + 1; i < n; i++) {
    if (clusters[i] === wantId) {
      return i;
    }
  }
  return -1;
}

function stepSingleMoveRaw(
  clusters: Int16Array,
  targetOwner: Int16Array,
  scanCursor: number,
): { nextCursor: number; from: number; to: number; movedId: number; done: boolean } {
  const n = clusters.length;
  let dst = scanCursor;
  while (dst < n && clusters[dst] === targetOwner[dst]) {
    dst++;
  }
  if (dst >= n) {
    return { nextCursor: n, from: -1, to: -1, movedId: -1, done: true };
  }

  const wantId = targetOwner[dst];
  const curId = clusters[dst];

  if (wantId === -1 && curId >= 0) {
    const freeIdx = findLastFreeAfter(clusters, targetOwner, dst);
    if (freeIdx < 0) {
      throw new Error(`No free destination found while evacuating slot ${dst}`);
    }
    clusters[freeIdx] = curId;
    clusters[dst] = -1;
    return { nextCursor: dst + 1, from: dst, to: freeIdx, movedId: curId, done: false };
  }

  if (curId === -1 && wantId >= 0) {
    const src = findSourceForWant(clusters, targetOwner, dst, wantId);
    if (src < 0) {
      throw new Error(`No source block found for file ${wantId}`);
    }
    clusters[dst] = wantId;
    clusters[src] = -1;
    return { nextCursor: dst + 1, from: src, to: dst, movedId: wantId, done: false };
  }

  // curId >= 0 && wantId >= 0 && curId !== wantId: evacuate curId out of dst first.
  const freeIdx = findLastFreeAfter(clusters, targetOwner, dst);
  if (freeIdx < 0) {
    throw new Error(`No free evacuation slot found at ${dst}`);
  }
  clusters[freeIdx] = curId;
  clusters[dst] = -1;
  return { nextCursor: dst, from: dst, to: freeIdx, movedId: curId, done: false };
}

function countRemainingMovesDryRun(state: DiskState): number {
  const scratch = new Int16Array(state.clusters);
  let cursor = state.scanCursor;
  let moves = 0;
  const maxGuard = state.totalClusters * 3;
  while (moves < maxGuard) {
    const res = stepSingleMoveRaw(scratch, state.targetOwner, cursor);
    if (res.done) break;
    cursor = res.nextCursor;
    moves++;
  }
  return moves;
}

function finishTidying(state: DiskState, events: DiskEvent[], emitComplete: boolean): void {
  recomputeKinds(state);
  state.phase = 'done';
  state.readingIndex = -1;
  state.writingIndex = -1;
  state.scanIndex = -1;
  state.progressPct = 100;
  state.completedRuns += 1;
  state.currentOp = 'Drive C: tidying complete';
  if (emitComplete) {
    events.push({
      type: 'complete',
      initialFragmentedPct: state.initialFragmentedPct,
      finalFragmentedPct: state.fragmentedPct,
      totalMoves: state.totalMoves,
    });
  }
}

function executeOneMove(
  state: DiskState,
  events: DiskEvent[],
  emitMoveEvent: boolean,
  updateKinds: boolean,
): boolean {
  const res = stepSingleMoveRaw(state.clusters, state.targetOwner, state.scanCursor);
  state.scanCursor = res.nextCursor;

  if (res.done) {
    finishTidying(state, events, true);
    return false;
  }

  state.totalMoves += 1;
  state.readingIndex = res.from;
  state.writingIndex = res.to;
  state.headIndex = res.to;

  const file = state.files[res.movedId];
  state.currentOp = `Moving ${file.path}`;

  if (emitMoveEvent) {
    const seekDist = Math.abs(res.to - res.from);
    events.push({
      type: 'move',
      from: res.from,
      to: res.to,
      seekDist,
      filePath: file.path,
    });
  }

  if (updateKinds) {
    recomputeKinds(state);
  }

  // Advance scanCursor over trailing settled slots so progress & completion feel immediate.
  while (state.scanCursor < state.totalClusters && state.clusters[state.scanCursor] === state.targetOwner[state.scanCursor]) {
    state.scanCursor++;
  }

  if (state.scanCursor >= state.totalClusters) {
    finishTidying(state, events, true);
    return false;
  }

  const ratio = state.plannedMoves > 0 ? state.totalMoves / state.plannedMoves : 0;
  const pct = Math.min(99, Math.floor(ratio * 100));
  if (pct > state.progressPct) {
    state.progressPct = pct;
  }
  return true;
}

function kindCodeToLabel(code: number): ClusterKind {
  switch (code) {
    case CLUSTER_KIND_CONTIGUOUS:
      return 'contiguous';
    case CLUSTER_KIND_FRAGMENTED:
      return 'fragmented';
    case CLUSTER_KIND_UNMOVABLE:
      return 'unmovable';
    default:
      return 'free';
  }
}

export function createDiskState(opts?: CreateDiskOptions): DiskState {
  const preset: GridPreset = opts?.preset ?? 'desktop';
  const completedRuns = Math.max(0, Math.floor(opts?.completedRuns ?? 0));
  const seeded = opts?.seed !== undefined;
  const seed = ((opts?.seed ?? DEFAULT_SEED) >>> 0) || 1;
  const cols = preset === 'desktop' ? DESKTOP_COLS : PHONE_COLS;
  const rows = preset === 'desktop' ? DESKTOP_ROWS : PHONE_ROWS;
  const totalClusters = cols * rows;

  const files = buildFiles(preset);
  const unmovables = getUnmovableSpans(totalClusters, files);
  const { targetOwner } = buildTargetLayout(totalClusters, files, unmovables);

  const clusters = new Int16Array(totalClusters);
  const clusterKinds = new Uint8Array(totalClusters);
  const fileFragments = new Uint16Array(files.length);
  const rngState = { rng: seed };

  populateInitialClusters(clusters, targetOwner, files, unmovables, completedRuns, rngState, preset);

  const state: DiskState = {
    preset,
    cols,
    rows,
    totalClusters,
    phase: 'idle',
    resumePhase: 'tidying',
    speed: 1,
    files,
    clusters,
    targetOwner,
    clusterKinds,
    fileFragments,
    readingIndex: -1,
    writingIndex: -1,
    scanIndex: -1,
    headIndex: 0,
    scanCursor: 0,
    moveAccum: 0,
    analyseElapsed: 0,
    tidyElapsed: 0,
    totalMoves: 0,
    plannedMoves: 0,
    initialFragmentedPct: 0,
    initialFragmentedFiles: 0,
    fragmentedPct: 0,
    fragmentedFiles: 0,
    progressPct: 0,
    reducedJumpDone: 0,
    reducedJumpAccum: 0,
    currentOp: 'Ready to analyse or tidy Drive C:',
    completedRuns,
    seed,
    rng: rngState.rng,
    seeded,
    analysed: false,
  };

  recomputeKinds(state);
  state.initialFragmentedPct = state.fragmentedPct;
  state.initialFragmentedFiles = state.fragmentedFiles;
  state.plannedMoves = countRemainingMovesDryRun(state);
  return state;
}

export function startAnalyse(state: DiskState): void {
  state.phase = 'analysing';
  state.resumePhase = 'analysing';
  state.analyseElapsed = 0;
  state.scanIndex = 0;
  state.headIndex = 0;
  state.readingIndex = -1;
  state.writingIndex = -1;
  state.currentOp = 'Analysing Drive C:...';
}

export function startTidy(state: DiskState): void {
  if (state.phase === 'done') return;

  state.readingIndex = -1;
  state.writingIndex = -1;
  state.scanIndex = -1;
  state.moveAccum = 0;
  state.reducedJumpAccum = 0;

  while (state.scanCursor < state.totalClusters && state.clusters[state.scanCursor] === state.targetOwner[state.scanCursor]) {
    state.scanCursor++;
  }

  if (state.scanCursor >= state.totalClusters) {
    recomputeKinds(state);
    state.phase = 'done';
    state.progressPct = 100;
    state.currentOp = 'Drive C: is already tidy';
    return;
  }

  state.plannedMoves = state.totalMoves + countRemainingMovesDryRun(state);
  state.phase = 'tidying';
  state.resumePhase = 'tidying';
  state.currentOp = 'Tidying Drive C:...';
}

export function togglePause(state: DiskState): void {
  if (state.phase === 'analysing' || state.phase === 'tidying') {
    state.resumePhase = state.phase;
    state.phase = 'paused';
    state.readingIndex = -1;
    state.writingIndex = -1;
    state.currentOp = state.resumePhase === 'analysing' ? 'Analysis paused' : 'Tidying paused';
  } else if (state.phase === 'paused') {
    state.phase = state.resumePhase;
    state.currentOp = state.phase === 'analysing' ? 'Analysing Drive C:...' : 'Tidying Drive C:...';
  }
}

export function stopDisk(state: DiskState): void {
  if (state.phase === 'analysing' || state.phase === 'tidying' || state.phase === 'paused') {
    state.phase = 'idle';
    state.readingIndex = -1;
    state.writingIndex = -1;
    state.scanIndex = -1;
    state.moveAccum = 0;
    state.reducedJumpAccum = 0;
    state.currentOp = 'Stopped by user';
  }
}

export function setSpeed(state: DiskState, speed: SpeedMode): void {
  state.speed = speed;
}

export function scatterDisk(state: DiskState, seed?: number): void {
  if (seed !== undefined) {
    state.seed = (seed >>> 0) || 1;
    state.rng = state.seed;
    state.seeded = true;
  } else {
    nextRng(state);
  }

  const unmovables = getUnmovableSpans(state.totalClusters, state.files);
  const rngState = { rng: state.rng };
  populateInitialClusters(
    state.clusters,
    state.targetOwner,
    state.files,
    unmovables,
    state.completedRuns,
    rngState,
    state.preset,
  );
  state.rng = rngState.rng;

  state.phase = 'idle';
  state.resumePhase = 'tidying';
  state.readingIndex = -1;
  state.writingIndex = -1;
  state.scanIndex = -1;
  state.headIndex = 0;
  state.scanCursor = 0;
  state.moveAccum = 0;
  state.analyseElapsed = 0;
  state.tidyElapsed = 0;
  state.totalMoves = 0;
  state.progressPct = 0;
  state.reducedJumpDone = 0;
  state.reducedJumpAccum = 0;
  state.analysed = false;
  state.currentOp = 'Ready to analyse or tidy Drive C:';

  recomputeKinds(state);
  state.initialFragmentedPct = state.fragmentedPct;
  state.initialFragmentedFiles = state.fragmentedFiles;
  state.plannedMoves = countRemainingMovesDryRun(state);
}

export function stepDisk(
  state: DiskState,
  dt: number,
  events: DiskEvent[],
  opts?: StepDiskOptions,
): void {
  if (state.phase === 'idle' || state.phase === 'paused' || state.phase === 'done') {
    return;
  }

  const clampedDt = dt > 0 ? (dt > MAX_DT ? MAX_DT : dt) : 0;
  if (clampedDt <= 0) return;

  if (state.phase === 'analysing') {
    state.analyseElapsed += clampedDt;
    const frac = Math.min(1, state.analyseElapsed / ANALYSE_DURATION_SEC);
    const nextScan = Math.min(state.totalClusters - 1, Math.floor(frac * state.totalClusters));
    if (nextScan !== state.scanIndex) {
      state.scanIndex = nextScan;
      state.headIndex = nextScan;
      events.push({ type: 'scan', index: nextScan });
    }
    if (state.analyseElapsed >= ANALYSE_DURATION_SEC) {
      state.scanIndex = state.totalClusters - 1;
      state.headIndex = state.scanIndex;
      state.analysed = true;
      state.phase = 'idle';
      state.currentOp =
        state.fragmentedFiles > 0
          ? `Analysis complete: ${state.fragmentedPct.toFixed(1)}% fragmented (${state.fragmentedFiles} files)`
          : 'Analysis complete: Drive C: is tidy';
      events.push({
        type: 'analysis_done',
        fragmentedPct: state.fragmentedPct,
        fragmentedFiles: state.fragmentedFiles,
      });
    }
    return;
  }

  // tidying phase
  state.tidyElapsed += clampedDt;

  if (opts?.reducedMotion) {
    state.readingIndex = -1;
    state.writingIndex = -1;
    state.reducedJumpAccum += clampedDt * (state.speed === 4 ? 2.5 : 1);

    if (state.reducedJumpAccum < 0.55) {
      return;
    }
    state.reducedJumpAccum -= 0.55;

    const jumpsLeft = Math.max(1, REDUCED_MOTION_JUMPS - state.reducedJumpDone);
    const movesRemaining = Math.max(0, state.plannedMoves - state.totalMoves);
    const batchTarget =
      jumpsLeft === 1
        ? state.totalClusters * 3
        : Math.max(1, Math.ceil(movesRemaining / jumpsLeft));

    let moved = 0;
    while (moved < batchTarget && state.phase === 'tidying') {
      const keepGoing = executeOneMove(state, events, false, false);
      moved++;
      if (!keepGoing) break;
    }

    if (state.phase === 'tidying') {
      recomputeKinds(state);
    }

    state.readingIndex = -1;
    state.writingIndex = -1;
    state.reducedJumpDone += 1;

    if (state.phase === 'tidying') {
      const jumpPct = Math.min(99, Math.round((state.reducedJumpDone / REDUCED_MOTION_JUMPS) * 100));
      if (jumpPct > state.progressPct) {
        state.progressPct = jumpPct;
      }
      events.push({
        type: 'jump',
        step: state.reducedJumpDone,
        totalSteps: REDUCED_MOTION_JUMPS,
      });
    } else if (state.phase === 'done') {
      // Emit jump step right before complete was already pushed; reorder so jump precedes complete.
      const last = events[events.length - 1];
      if (last && last.type === 'complete') {
        events.pop();
        events.push({
          type: 'jump',
          step: state.reducedJumpDone,
          totalSteps: REDUCED_MOTION_JUMPS,
        });
        events.push(last);
      }
    }
    return;
  }

  const seconds = Math.min(MAX_TIDY_SEC, Math.max(MIN_TIDY_SEC, state.plannedMoves / MOVES_PER_SEC_1X));
  const rate = (state.plannedMoves / seconds) * (state.speed === 4 ? MOVES_PER_SEC_4X / MOVES_PER_SEC_1X : 1);
  state.moveAccum += clampedDt * rate;
  const movesToRun = Math.floor(state.moveAccum);
  state.moveAccum -= movesToRun;

  for (let m = 0; m < movesToRun; m++) {
    if (state.phase !== 'tidying') break;
    executeOneMove(state, events, true, true);
  }
}

export function inspectCluster(state: DiskState, index: number): ClusterInspection | null {
  if (!Number.isInteger(index) || index < 0 || index >= state.totalClusters) {
    return null;
  }
  const fileId = state.clusters[index];
  const file = fileId >= 0 ? state.files[fileId] : null;
  const fragments = fileId >= 0 ? state.fileFragments[fileId] : 0;
  return {
    index,
    kind: kindCodeToLabel(state.clusterKinds[index]),
    file,
    fragments,
    isReading: index === state.readingIndex,
    isWriting: index === state.writingIndex,
  };
}

export function findCvClusterIndex(state: DiskState): number {
  const cvFile = state.files.find((f) => f.isCv);
  if (!cvFile) return -1;
  for (let i = 0; i < state.totalClusters; i++) {
    if (state.clusters[i] === cvFile.id) return i;
  }
  return -1;
}

/**
 * Counts clusters occupied by each file ID (`0 .. files.length - 1`).
 */
export function countFileBlocks(state: DiskState): Int32Array {
  const counts = new Int32Array(state.files.length);
  for (let i = 0; i < state.totalClusters; i++) {
    const owner = state.clusters[i];
    if (owner >= 0) {
      counts[owner]++;
    }
  }
  return counts;
}

export function buildVolumeReport(state: DiskState): VolumeReport {
  let usedClusters = 0;
  let freeClusters = 0;
  let currentFreeRun = 0;
  let largestFreeRun = 0;

  for (let i = 0; i < state.totalClusters; i++) {
    if (state.clusters[i] >= 0) {
      usedClusters++;
      if (currentFreeRun > largestFreeRun) {
        largestFreeRun = currentFreeRun;
      }
      currentFreeRun = 0;
    } else {
      freeClusters++;
      currentFreeRun++;
    }
  }
  if (currentFreeRun > largestFreeRun) {
    largestFreeRun = currentFreeRun;
  }

  let unmovableClusters = 0;
  const unmovableFiles: string[] = [];
  for (const f of state.files) {
    if (f.unmovable) {
      unmovableClusters += f.blocks;
      unmovableFiles.push(f.path);
    }
  }

  const filesDefragged = Math.max(0, state.initialFragmentedFiles - state.fragmentedFiles);

  return {
    volumeLabel: 'Local Disk (C:)',
    totalClusters: state.totalClusters,
    usedClusters,
    freeClusters,
    unmovableClusters,
    fileCount: state.files.length,
    unmovableFiles,
    initialFragmentedPct: state.initialFragmentedPct,
    finalFragmentedPct: state.fragmentedPct,
    totalMoves: state.totalMoves,
    filesDefragged,
    largestFreeRun,
    elapsedSec: state.tidyElapsed,
    completedRuns: state.completedRuns,
  };
}
