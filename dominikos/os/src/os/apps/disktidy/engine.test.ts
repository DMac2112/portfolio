import { describe, expect, it } from 'vitest';
import {
  ANALYSE_DURATION_SEC,
  CLUSTER_KIND_UNMOVABLE,
  DESKTOP_COLS,
  DESKTOP_ROWS,
  MAX_DT,
  MOVES_PER_SEC_1X,
  PHONE_COLS,
  PHONE_ROWS,
  REDUCED_MOTION_JUMPS,
  buildVolumeReport,
  countFileBlocks,
  createDiskState,
  findCvClusterIndex,
  inspectCluster,
  scatterDisk,
  setSpeed,
  startAnalyse,
  startTidy,
  stepDisk,
  stopDisk,
  togglePause,
  type DiskEvent,
  type DiskState,
  MIN_TIDY_SEC,
  MAX_TIDY_SEC,
} from './engine';

function snapshotUnmovables(state: DiskState): number[] {
  const indices: number[] = [];
  for (let i = 0; i < state.totalClusters; i++) {
    const id = state.clusters[i];
    if (id >= 0 && state.files[id].unmovable) {
      indices.push(i, id);
    }
  }
  return indices;
}

function assertExactBlockCounts(state: DiskState, expected: Int32Array): void {
  const counts = countFileBlocks(state);
  expect(counts.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) {
    expect(counts[i]).toBe(expected[i]);
  }
}

function assertEveryFileContiguous(state: DiskState): void {
  const seen = new Set<number>();
  let prev = -1;
  for (let i = 0; i < state.totalClusters; i++) {
    const owner = state.clusters[i];
    if (owner >= 0 && owner !== prev) {
      expect(seen.has(owner)).toBe(false);
      seen.add(owner);
    }
    prev = owner;
  }
  expect(seen.size).toBe(state.files.length);
}

function assertNoNaN(state: DiskState): void {
  const numbers = [
    state.cols,
    state.rows,
    state.totalClusters,
    state.readingIndex,
    state.writingIndex,
    state.scanIndex,
    state.headIndex,
    state.scanCursor,
    state.moveAccum,
    state.analyseElapsed,
    state.tidyElapsed,
    state.totalMoves,
    state.plannedMoves,
    state.initialFragmentedPct,
    state.fragmentedPct,
    state.fragmentedFiles,
    state.progressPct,
    state.reducedJumpDone,
    state.reducedJumpAccum,
    state.completedRuns,
  ];
  for (const n of numbers) {
    expect(Number.isNaN(n)).toBe(false);
    expect(Number.isFinite(n)).toBe(true);
  }
}

describe('Disk Tidy engine', () => {
  it('initializes desktop preset as 80x30 (2400 clusters) with valid occupancy', () => {
    const state = createDiskState({ preset: 'desktop', seed: 101 });
    expect(state.cols).toBe(DESKTOP_COLS);
    expect(state.rows).toBe(DESKTOP_ROWS);
    expect(state.totalClusters).toBe(2400);
    expect(state.phase).toBe('idle');
    expect(state.files.length).toBeGreaterThanOrEqual(30);
    assertNoNaN(state);

    const counts = countFileBlocks(state);
    let totalUsed = 0;
    for (let i = 0; i < state.files.length; i++) {
      expect(counts[i]).toBe(state.files[i].blocks);
      totalUsed += counts[i];
    }
    expect(totalUsed).toBeGreaterThan(1300);
    expect(totalUsed).toBeLessThan(1600);
  });

  it('initializes phone preset as 30x20 (600 clusters) with proportional occupancy', () => {
    const state = createDiskState({ preset: 'phone', seed: 101 });
    expect(state.cols).toBe(PHONE_COLS);
    expect(state.rows).toBe(PHONE_ROWS);
    expect(state.totalClusters).toBe(600);
    assertNoNaN(state);

    const counts = countFileBlocks(state);
    let totalUsed = 0;
    for (let i = 0; i < state.files.length; i++) {
      expect(counts[i]).toBe(state.files[i].blocks);
      totalUsed += counts[i];
    }
    expect(totalUsed).toBeGreaterThan(320);
    expect(totalUsed).toBeLessThan(400);
  });

  it('places unmovable C:\\Documents\\CV.pdf (in use) around 22% into the disk', () => {
    for (const preset of ['desktop', 'phone'] as const) {
      const state = createDiskState({ preset, seed: 42 });
      const cvFile = state.files.find((f) => f.isCv);
      expect(cvFile).toBeDefined();
      expect(cvFile?.path).toBe('C:\\Documents\\CV.pdf (in use)');
      expect(cvFile?.label).toBe('CV.pdf (in use)');
      expect(cvFile?.unmovable).toBe(true);

      const cvIdx = findCvClusterIndex(state);
      expect(cvIdx).toBe(Math.round(state.totalClusters * 0.22));
      expect(state.clusterKinds[cvIdx]).toBe(CLUSTER_KIND_UNMOVABLE);
    }
  });

  it('contains zero banned terms in file catalog, operations, or volume report', () => {
    const banned = new RegExp(
      ['recr' + 'uiter', 'win' + 'dows', 'micro' + 'soft', 'disk defrag' + 'menter', 'bli' + 'ss', 'lu' + 'na'].join('|'),
      'i',
    );
    const state = createDiskState({ preset: 'desktop', seed: 7 });
    for (const f of state.files) {
      expect(banned.test(f.path)).toBe(false);
      expect(banned.test(f.label)).toBe(false);
    }
    expect(banned.test(state.currentOp)).toBe(false);
    const report = buildVolumeReport(state);
    expect(banned.test(report.volumeLabel)).toBe(false);
    for (const u of report.unmovableFiles) {
      expect(banned.test(u)).toBe(false);
    }
  });

  it('uses authentic C:\\ portfolio and OS file paths across every entry', () => {
    const state = createDiskState({ preset: 'desktop', seed: 12 });
    const paths = new Set(state.files.map((f) => f.path));
    expect(paths.has('C:\\OS\\boot\\kernel.sys')).toBe(true);
    expect(paths.has('C:\\Documents\\CV.pdf (in use)')).toBe(true);
    expect(paths.has('C:\\OS\\swap\\pagefile.sys')).toBe(true);
    expect(paths.has('C:\\Projects\\rubicall\\rubicall.webp')).toBe(true);
    expect(paths.has('C:\\Games\\frostbyte\\room-plaza.png')).toBe(true);
    for (const f of state.files) {
      expect(f.path.startsWith('C:\\')).toBe(true);
      expect(f.label.length).toBeGreaterThan(0);
      expect(f.blocks).toBeGreaterThan(0);
    }
  });

  it('hits expected initial fragmentation ranges for runs 0, 1, and 2+', () => {
    const r0 = createDiskState({ preset: 'desktop', completedRuns: 0, seed: 55 });
    const r1 = createDiskState({ preset: 'desktop', completedRuns: 1, seed: 55 });
    const r2 = createDiskState({ preset: 'desktop', completedRuns: 2, seed: 55 });

    expect(r0.initialFragmentedPct).toBeGreaterThanOrEqual(28);
    expect(r0.initialFragmentedPct).toBeLessThanOrEqual(38);
    expect(r1.initialFragmentedPct).toBeGreaterThanOrEqual(12);
    expect(r1.initialFragmentedPct).toBeLessThanOrEqual(20);
    expect(r2.initialFragmentedPct).toBeGreaterThanOrEqual(5);
    expect(r2.initialFragmentedPct).toBeLessThanOrEqual(11);
  });

  it('plans realistic move volume on fresh desktop run 0 (~1700-2700 moves)', () => {
    const state = createDiskState({ preset: 'desktop', completedRuns: 0, seed: 99 });
    expect(state.plannedMoves).toBeGreaterThanOrEqual(1700);
    expect(state.plannedMoves).toBeLessThanOrEqual(2700);
  });

  it('conserves every file block count on every single move of a full desktop tidy', () => {
    const state = createDiskState({ preset: 'desktop', completedRuns: 0, seed: 314 });
    const expected = countFileBlocks(state);
    startTidy(state);
    const events: DiskEvent[] = [];

    let steps = 0;
    while (state.phase === 'tidying' && steps < 5000) {
      stepDisk(state, 1 / MOVES_PER_SEC_1X, events);
      assertExactBlockCounts(state, expected);
      steps++;
    }
    expect(state.phase).toBe('done');
  });

  it('conserves every file block count on every single move of a full phone tidy', () => {
    const state = createDiskState({ preset: 'phone', completedRuns: 0, seed: 271 });
    const expected = countFileBlocks(state);
    startTidy(state);
    const events: DiskEvent[] = [];

    let steps = 0;
    while (state.phase === 'tidying' && steps < 3000) {
      stepDisk(state, 1 / MOVES_PER_SEC_1X, events);
      assertExactBlockCounts(state, expected);
      steps++;
    }
    expect(state.phase).toBe('done');
  });

  it('never moves any unmovable cluster at any step or upon completion', () => {
    const state = createDiskState({ preset: 'desktop', completedRuns: 0, seed: 888 });
    const unmovableSnapshot = snapshotUnmovables(state);
    startTidy(state);
    const events: DiskEvent[] = [];

    while (state.phase === 'tidying') {
      stepDisk(state, MAX_DT, events);
      expect(snapshotUnmovables(state)).toEqual(unmovableSnapshot);
    }
    expect(state.phase).toBe('done');
    expect(snapshotUnmovables(state)).toEqual(unmovableSnapshot);
  });

  it('finishes tidying with 0% fragmentation and every file in 1 contiguous run', () => {
    const state = createDiskState({ preset: 'desktop', completedRuns: 0, seed: 2026 });
    startTidy(state);
    const events: DiskEvent[] = [];

    while (state.phase === 'tidying') {
      stepDisk(state, MAX_DT, events);
    }
    expect(state.phase).toBe('done');
    expect(state.fragmentedPct).toBe(0);
    expect(state.fragmentedFiles).toBe(0);
    expect(state.progressPct).toBe(100);
    expect(state.completedRuns).toBe(1);
    assertEveryFileContiguous(state);

    const completeEvt = events.find((e) => e.type === 'complete');
    expect(completeEvt).toBeDefined();
    if (completeEvt && completeEvt.type === 'complete') {
      expect(completeEvt.finalFragmentedPct).toBe(0);
      expect(completeEvt.totalMoves).toBe(state.totalMoves);
    }
  });

  it('second run (completedRuns=1) has lower fragmentation and fewer moves than first run', () => {
    const s0 = createDiskState({ preset: 'desktop', completedRuns: 0, seed: 77 });
    const s1 = createDiskState({ preset: 'desktop', completedRuns: 1, seed: 77 });

    expect(s1.initialFragmentedPct).toBeLessThan(s0.initialFragmentedPct);

    const e0: DiskEvent[] = [];
    const e1: DiskEvent[] = [];
    startTidy(s0);
    startTidy(s1);
    while (s0.phase === 'tidying') stepDisk(s0, MAX_DT, e0);
    while (s1.phase === 'tidying') stepDisk(s1, MAX_DT, e1);

    expect(s1.totalMoves).toBeLessThan(s0.totalMoves);
  });

  it('third run (completedRuns=2) has lower fragmentation and fewer moves than second run', () => {
    const s1 = createDiskState({ preset: 'desktop', completedRuns: 1, seed: 77 });
    const s2 = createDiskState({ preset: 'desktop', completedRuns: 2, seed: 77 });

    expect(s2.initialFragmentedPct).toBeLessThan(s1.initialFragmentedPct);

    const e1: DiskEvent[] = [];
    const e2: DiskEvent[] = [];
    startTidy(s1);
    startTidy(s2);
    while (s1.phase === 'tidying') stepDisk(s1, MAX_DT, e1);
    while (s2.phase === 'tidying') stepDisk(s2, MAX_DT, e2);

    expect(s2.totalMoves).toBeLessThan(s1.totalMoves);
  });

  it('replays deterministically for identical seed, preset, and dt stream', () => {
    const a = createDiskState({ preset: 'phone', completedRuns: 0, seed: 9001 });
    const b = createDiskState({ preset: 'phone', completedRuns: 0, seed: 9001 });
    expect(Array.from(a.clusters)).toEqual(Array.from(b.clusters));

    const ea: DiskEvent[] = [];
    const eb: DiskEvent[] = [];
    startTidy(a);
    startTidy(b);
    while (a.phase === 'tidying') {
      stepDisk(a, 0.016, ea);
      stepDisk(b, 0.016, eb);
    }
    expect(b.phase).toBe('done');
    expect(Array.from(a.clusters)).toEqual(Array.from(b.clusters));
    expect(a.totalMoves).toBe(b.totalMoves);
    expect(ea).toEqual(eb);
  });

  it('generates distinct initial maps for different seeds', () => {
    const a = createDiskState({ preset: 'desktop', seed: 1 });
    const b = createDiskState({ preset: 'desktop', seed: 2 });
    let diffs = 0;
    for (let i = 0; i < a.totalClusters; i++) {
      if (a.clusters[i] !== b.clusters[i]) diffs++;
    }
    expect(diffs).toBeGreaterThan(100);
  });

  it('analyse phase sweeps scanIndex across entire disk and emits analysis_done', () => {
    const state = createDiskState({ preset: 'desktop', seed: 19 });
    startAnalyse(state);
    expect(state.phase).toBe('analysing');
    expect(state.analysed).toBe(false);

    const events: DiskEvent[] = [];
    let maxScan = -1;
    let t = 0;
    while (state.phase === 'analysing' && t < 5) {
      stepDisk(state, 0.04, events);
      t += 0.04;
      if (state.scanIndex > maxScan) maxScan = state.scanIndex;
    }

    expect(t).toBeGreaterThanOrEqual(ANALYSE_DURATION_SEC);
    expect(t).toBeLessThan(ANALYSE_DURATION_SEC + 0.1);
    expect(state.phase).toBe('idle');
    expect(state.analysed).toBe(true);
    expect(maxScan).toBe(state.totalClusters - 1);

    const doneEvent = events.find((e) => e.type === 'analysis_done');
    expect(doneEvent).toBeDefined();
    if (doneEvent && doneEvent.type === 'analysis_done') {
      expect(doneEvent.fragmentedPct).toBe(state.fragmentedPct);
      expect(doneEvent.fragmentedFiles).toBe(state.fragmentedFiles);
    }
  });

  it('pause during tidying freezes elapsed time, moves, and progressPct', () => {
    const state = createDiskState({ preset: 'phone', seed: 33 });
    startTidy(state);
    const events: DiskEvent[] = [];
    for (let i = 0; i < 20; i++) stepDisk(state, 0.04, events);

    togglePause(state);
    expect(state.phase).toBe('paused');
    expect(state.resumePhase).toBe('tidying');
    expect(state.readingIndex).toBe(-1);
    expect(state.writingIndex).toBe(-1);

    const snapElapsed = state.tidyElapsed;
    const snapMoves = state.totalMoves;
    const snapPct = state.progressPct;
    const snapClusters = Int16Array.from(state.clusters);

    const pausedEvents: DiskEvent[] = [];
    for (let i = 0; i < 50; i++) stepDisk(state, 0.05, pausedEvents);

    expect(pausedEvents.length).toBe(0);
    expect(state.tidyElapsed).toBe(snapElapsed);
    expect(state.totalMoves).toBe(snapMoves);
    expect(state.progressPct).toBe(snapPct);
    expect(Array.from(state.clusters)).toEqual(Array.from(snapClusters));
  });

  it('resume after tidying pause finishes cleanly at 0% fragmentation', () => {
    const state = createDiskState({ preset: 'phone', seed: 34 });
    startTidy(state);
    const events: DiskEvent[] = [];
    for (let i = 0; i < 25; i++) stepDisk(state, 0.04, events);

    togglePause(state);
    expect(state.phase).toBe('paused');
    togglePause(state);
    expect(state.phase).toBe('tidying');

    while (state.phase === 'tidying') stepDisk(state, MAX_DT, events);
    expect(state.phase).toBe('done');
    expect(state.fragmentedPct).toBe(0);
    assertEveryFileContiguous(state);
  });

  it('pause and resume during analysing preserves resumePhase and completes analysis', () => {
    const state = createDiskState({ preset: 'phone', seed: 35 });
    startAnalyse(state);
    const events: DiskEvent[] = [];
    for (let i = 0; i < 20; i++) stepDisk(state, 0.04, events);

    togglePause(state);
    expect(state.phase).toBe('paused');
    expect(state.resumePhase).toBe('analysing');

    const scanBefore = state.scanIndex;
    stepDisk(state, 0.05, events);
    expect(state.scanIndex).toBe(scanBefore);

    togglePause(state);
    expect(state.phase).toBe('analysing');
    while (state.phase === 'analysing') stepDisk(state, 0.04, events);
    expect(state.phase).toBe('idle');
    expect(state.analysed).toBe(true);
  });

  it('stopDisk clears highlights, returns to idle, and conserves all blocks', () => {
    const state = createDiskState({ preset: 'desktop', seed: 44 });
    const expected = countFileBlocks(state);
    startTidy(state);
    const events: DiskEvent[] = [];
    for (let i = 0; i < 30; i++) stepDisk(state, 0.05, events);

    stopDisk(state);
    expect(state.phase).toBe('idle');
    expect(state.readingIndex).toBe(-1);
    expect(state.writingIndex).toBe(-1);
    expect(state.scanIndex).toBe(-1);
    assertExactBlockCounts(state, expected);
  });

  it('restarting startTidy after a mid-run stopDisk converges to 0% fragmentation', () => {
    const state = createDiskState({ preset: 'desktop', seed: 45 });
    const expected = countFileBlocks(state);
    startTidy(state);
    const events: DiskEvent[] = [];
    for (let i = 0; i < 40; i++) stepDisk(state, 0.05, events);

    stopDisk(state);
    startTidy(state);
    while (state.phase === 'tidying') stepDisk(state, MAX_DT, events);

    expect(state.phase).toBe('done');
    expect(state.fragmentedPct).toBe(0);
    assertExactBlockCounts(state, expected);
    assertEveryFileContiguous(state);
  });

  it('4x speed executes 4x as many moves per second as 1x speed', () => {
    const s1 = createDiskState({ preset: 'desktop', seed: 61 });
    const s4 = createDiskState({ preset: 'desktop', seed: 61 });
    setSpeed(s1, 1);
    setSpeed(s4, 4);
    startTidy(s1);
    startTidy(s4);

    const e1: DiskEvent[] = [];
    const e4: DiskEvent[] = [];
    for (let i = 0; i < 40; i++) {
      stepDisk(s1, 0.05, e1);
      stepDisk(s4, 0.05, e4);
    }

    // A full desktop disk is spread over MAX_TIDY_SEC, so 2.0 seconds is a tenth of it.
    const perSec = s1.plannedMoves / MAX_TIDY_SEC;
    expect(Math.abs(s1.totalMoves - perSec * 2)).toBeLessThanOrEqual(2);
    expect(Math.abs(s4.totalMoves - s1.totalMoves * 4)).toBeLessThanOrEqual(8);
  });

  it('reducedMotion mode finishes in <= 10 jumps with zero reading/writing flashes', () => {
    const state = createDiskState({ preset: 'desktop', seed: 71 });
    const expected = countFileBlocks(state);
    startTidy(state);
    const events: DiskEvent[] = [];

    let steps = 0;
    while (state.phase === 'tidying' && steps < 500) {
      stepDisk(state, 0.05, events, { reducedMotion: true });
      expect(state.readingIndex).toBe(-1);
      expect(state.writingIndex).toBe(-1);
      steps++;
    }

    expect(state.phase).toBe('done');
    expect(state.fragmentedPct).toBe(0);
    expect(state.reducedJumpDone).toBeLessThanOrEqual(REDUCED_MOTION_JUMPS);
    assertExactBlockCounts(state, expected);
    assertEveryFileContiguous(state);

    const jumpEvents = events.filter((e) => e.type === 'jump');
    const moveEvents = events.filter((e) => e.type === 'move');
    expect(jumpEvents.length).toBeGreaterThanOrEqual(1);
    expect(jumpEvents.length).toBeLessThanOrEqual(REDUCED_MOTION_JUMPS);
    expect(moveEvents.length).toBe(0);
  });

  it('reducedMotion mode respects 4x speed multiplier while staying <= 10 jumps', () => {
    const s1 = createDiskState({ preset: 'phone', seed: 72 });
    const s4 = createDiskState({ preset: 'phone', seed: 72 });
    setSpeed(s1, 1);
    setSpeed(s4, 4);
    startTidy(s1);
    startTidy(s4);

    const e1: DiskEvent[] = [];
    const e4: DiskEvent[] = [];
    while (s1.phase === 'tidying') stepDisk(s1, 0.05, e1, { reducedMotion: true });
    while (s4.phase === 'tidying') stepDisk(s4, 0.05, e4, { reducedMotion: true });

    expect(s4.tidyElapsed).toBeLessThan(s1.tidyElapsed);
    expect(s4.reducedJumpDone).toBeLessThanOrEqual(REDUCED_MOTION_JUMPS);
  });

  it('clamps huge dt spikes to MAX_DT so tab switching never jumps ahead', () => {
    const a = createDiskState({ preset: 'desktop', seed: 81 });
    const b = createDiskState({ preset: 'desktop', seed: 81 });
    startTidy(a);
    startTidy(b);

    const ea: DiskEvent[] = [];
    const eb: DiskEvent[] = [];
    stepDisk(a, 10.0, ea);
    stepDisk(b, MAX_DT, eb);

    expect(a.tidyElapsed).toBeCloseTo(MAX_DT, 6);
    expect(a.totalMoves).toBe(b.totalMoves);
    expect(a.totalMoves).toBe(Math.floor((a.plannedMoves / MAX_TIDY_SEC) * MAX_DT));
  });

  it('stepDisk is a safe no-op in idle, paused, and done phases', () => {
    const state = createDiskState({ preset: 'phone', seed: 82 });
    const events: DiskEvent[] = [];
    stepDisk(state, 0.05, events);
    expect(events.length).toBe(0);
    expect(state.totalMoves).toBe(0);

    startTidy(state);
    while (state.phase === 'tidying') stepDisk(state, MAX_DT, events);
    const doneMoves = state.totalMoves;
    const beforeLen = events.length;
    stepDisk(state, 0.05, events);
    expect(events.length).toBe(beforeLen);
    expect(state.totalMoves).toBe(doneMoves);
  });

  it('progressPct is monotonically non-decreasing throughout tidying and reaches 100', () => {
    const state = createDiskState({ preset: 'desktop', seed: 91 });
    startTidy(state);
    const events: DiskEvent[] = [];
    let lastPct = state.progressPct;
    expect(lastPct).toBe(0);

    while (state.phase === 'tidying') {
      stepDisk(state, 0.025, events);
      expect(state.progressPct).toBeGreaterThanOrEqual(lastPct);
      expect(state.progressPct).toBeLessThanOrEqual(100);
      lastPct = state.progressPct;
    }
    expect(state.progressPct).toBe(100);
  });

  it('inspectCluster returns accurate info for all cluster kinds and null out-of-bounds', () => {
    const state = createDiskState({ preset: 'desktop', seed: 105 });
    expect(inspectCluster(state, -1)).toBeNull();
    expect(inspectCluster(state, state.totalClusters)).toBeNull();
    expect(inspectCluster(state, 1.5)).toBeNull();

    const cvIdx = findCvClusterIndex(state);
    const cvInfo = inspectCluster(state, cvIdx);
    expect(cvInfo).not.toBeNull();
    expect(cvInfo?.kind).toBe('unmovable');
    expect(cvInfo?.file?.isCv).toBe(true);
    expect(cvInfo?.file?.path).toBe('C:\\Documents\\CV.pdf (in use)');
    expect(cvInfo?.fragments).toBe(1);

    const freeIdx = state.clusters.indexOf(-1);
    const freeInfo = inspectCluster(state, freeIdx);
    expect(freeInfo?.kind).toBe('free');
    expect(freeInfo?.file).toBeNull();
    expect(freeInfo?.fragments).toBe(0);

    const fragIdx = state.clusterKinds.indexOf(2);
    expect(fragIdx).toBeGreaterThanOrEqual(0);
    const fragInfo = inspectCluster(state, fragIdx);
    expect(fragInfo?.kind).toBe('fragmented');
    expect(fragInfo?.fragments).toBeGreaterThan(1);

    const contigIdx = state.clusterKinds.findIndex((k, idx) => k === 1 && state.clusters[idx] >= 3);
    expect(contigIdx).toBeGreaterThanOrEqual(0);
    const contigInfo = inspectCluster(state, contigIdx);
    expect(contigInfo?.kind).toBe('contiguous');
    expect(contigInfo?.fragments).toBe(1);
  });

  it('buildVolumeReport reports exact totals, largest free run, and defragged files', () => {
    const state = createDiskState({ preset: 'desktop', seed: 120 });
    const initialReport = buildVolumeReport(state);
    expect(initialReport.usedClusters + initialReport.freeClusters).toBe(state.totalClusters);
    expect(initialReport.unmovableFiles).toEqual([
      'C:\\OS\\boot\\kernel.sys',
      'C:\\Documents\\CV.pdf (in use)',
      'C:\\OS\\swap\\pagefile.sys',
    ]);
    expect(initialReport.filesDefragged).toBe(0);

    startTidy(state);
    const events: DiskEvent[] = [];
    while (state.phase === 'tidying') stepDisk(state, MAX_DT, events);

    const finalReport = buildVolumeReport(state);
    expect(finalReport.usedClusters + finalReport.freeClusters).toBe(state.totalClusters);
    expect(finalReport.finalFragmentedPct).toBe(0);
    expect(finalReport.totalMoves).toBe(state.totalMoves);
    expect(finalReport.filesDefragged).toBeGreaterThan(0);
    expect(finalReport.largestFreeRun).toBeGreaterThan(900);
    expect(finalReport.completedRuns).toBe(1);
  });

  it('scatterDisk resets layout cleanly while preserving completedRuns count', () => {
    const state = createDiskState({ preset: 'phone', completedRuns: 0, seed: 200 });
    startTidy(state);
    const events: DiskEvent[] = [];
    while (state.phase === 'tidying') stepDisk(state, MAX_DT, events);
    expect(state.completedRuns).toBe(1);

    scatterDisk(state, 201);
    expect(state.phase).toBe('idle');
    expect(state.completedRuns).toBe(1);
    expect(state.totalMoves).toBe(0);
    expect(state.progressPct).toBe(0);
    expect(state.fragmentedPct).toBeGreaterThanOrEqual(12);
    expect(state.fragmentedPct).toBeLessThanOrEqual(20);
  });

  it('200-round seeded simulation bot proves convergence, conservation, pacing, and zero NaN', () => {
    let desktop1xRun0Count = 0;
    let desktop1xRun0DurationSum = 0;

    for (let round = 0; round < 200; round++) {
      const preset = round % 2 === 0 ? 'desktop' : 'phone';
      const completedRuns = round % 3;
      const speed = round % 4 === 0 ? 4 : 1;
      const reducedMotion = round % 7 === 0;
      const seed = 1000 + round * 37;

      const state = createDiskState({ preset, completedRuns, seed });
      setSpeed(state, speed);
      const expectedBlocks = countFileBlocks(state);
      const unmovablesBefore = snapshotUnmovables(state);

      if (round % 5 === 0) {
        startAnalyse(state);
        const analyseEvents: DiskEvent[] = [];
        while (state.phase === 'analysing') {
          stepDisk(state, 0.04, analyseEvents, { reducedMotion });
        }
        expect(state.analysed).toBe(true);
      }

      startTidy(state);
      const events: DiskEvent[] = [];
      let ticks = 0;
      let didPause = false;

      while (state.phase === 'tidying' && ticks < 5000) {
        stepDisk(state, 0.04, events, { reducedMotion });
        assertNoNaN(state);

        // Mid-run pause & resume test on every 6th round
        if (!didPause && ticks === 12 && state.phase === 'tidying') {
          didPause = true;
          togglePause(state);
          expect(state.phase).toBe('paused');
          stepDisk(state, 0.05, events, { reducedMotion });
          togglePause(state);
          expect(state.phase).toBe('tidying');
        }

        // Authentic pacing check: fresh 1x desktop run 0 never finishes in <= 2 seconds
        if (preset === 'desktop' && completedRuns === 0 && speed === 1 && !reducedMotion && state.tidyElapsed <= 2.0) {
          expect(state.phase).toBe('tidying');
        }

        ticks++;
      }

      expect(state.phase).toBe('done');
      expect(state.fragmentedPct).toBe(0);
      expect(state.fragmentedFiles).toBe(0);
      expect(state.progressPct).toBe(100);
      assertExactBlockCounts(state, expectedBlocks);
      expect(snapshotUnmovables(state)).toEqual(unmovablesBefore);
      assertEveryFileContiguous(state);
      assertNoNaN(state);

      if (reducedMotion) {
        expect(state.reducedJumpDone).toBeLessThanOrEqual(REDUCED_MOTION_JUMPS);
      }

      if (preset === 'desktop' && completedRuns === 0 && speed === 1 && !reducedMotion) {
        desktop1xRun0Count++;
        desktop1xRun0DurationSum += state.tidyElapsed;
        expect(state.tidyElapsed).toBeGreaterThanOrEqual(MAX_TIDY_SEC - 0.5);
      }
    }

    expect(desktop1xRun0Count).toBeGreaterThan(10);
    const avgDuration = desktop1xRun0DurationSum / desktop1xRun0Count;
    expect(avgDuration).toBeLessThanOrEqual(MAX_TIDY_SEC + 0.5);
  });
});

describe('Disk Tidy run length', () => {
  it('a 1x tidy lasts between 5 and 20 seconds on every visit', () => {
    for (const preset of ['desktop', 'phone'] as const) {
      for (const completedRuns of [0, 1, 2]) {
        const state = createDiskState({ preset, completedRuns });
        startTidy(state);
        let seconds = 0;
        while (state.phase === 'tidying' && seconds < 120) {
          stepDisk(state, 1 / 60, []);
          seconds += 1 / 60;
        }
        expect(seconds).toBeGreaterThan(MIN_TIDY_SEC - 0.2);
        expect(seconds).toBeLessThan(MAX_TIDY_SEC + 0.2);
      }
    }
  });
});
