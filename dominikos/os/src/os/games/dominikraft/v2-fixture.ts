/**
 * Frozen output captured before engine changes: construct new Game(info, spawn)
 * without saved input; set bag, XP, chest, vitals, position, clock, and weather;
 * call snapshot(); encode one edited Chunk; pass both to saves.write using the
 * test MemoryDB. This module contains only literal output and small pure-data
 * helpers, so future Game changes cannot regenerate or alter the fixture.
 */
const empty = { id: 0, count: 0, wear: 0 }
const zeros = (n: number) => Array.from({ length: n }, () => ({ ...empty }))
const pack = zeros(36)
pack[0] = { id: 261, count: 5, wear: 0 }
pack[1] = { id: 270, count: 7, wear: 0 }

export const v2Fixture = {
  info: { id: 'v2-fixture', name: 'Evening ridge', seed: 31991, version: 2, building: false, updated: 1784707200000,
    wall: { x0: -17, z0: -17, x1: 15, z1: 15 } },
  state: {
    position: { x: 23.625, y: 74.125, z: -11.375 }, yaw: 1.125, pitch: -0.08, time: 18473,
    flying: false, selected: 0, slots: zeros(9).map(s => s.id), counts: zeros(9).map(s => s.count),
    weather: { active: true, timer: 2841, strength: 0.72, thunderTimer: 419, flash: 0.15 },
    survival: {
      bag: { pack, armour: zeros(4), cursor: { ...empty }, grid: zeros(4) },
      body: { health: 17, food: 14, saturation: 5, exhaustion: 0, breath: 300, fire: 0, safe: 0, heal: 0, hunger: 0, regen: 0, death: '', sleep: 0 },
      xp: { level: 8, points: 11 }, spawn: { x: 8.5, y: 80, z: 8.5 }, entities: [],
      chests: { '21,72,-9': [{ id: 260, count: 4, wear: 0 }, { id: 257, count: 17, wear: 0 }] }, kilns: {},
    },
    sneaking: false, fall: 0, velocityY: 0,
    milestones: { done: [], sawNight: false },
  },
  changedChunk: new Uint8Array([68,75,1,0,1,0,0,0,1,0,0,0,255,255,255,255,14,0,0,0,193,146,1,0,1,68,1,1,0,0,185,109]),
} as const
