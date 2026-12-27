// Tin Birds — pure deterministic 3-layer parallax fairground shooting gallery simulation.
// ZERO DOM, ZERO React, ZERO WebAudio, ZERO Math.random when seeded (32-bit LCG).

// -------------------------------- constants -------------------------------

export const WORLD_W = 2400;
export const WORLD_H = 540;
export const VIEW_W = 960;
export const VIEW_H = 540;
export const CAM_MAX_X = WORLD_W - VIEW_W; // 1440
export const CAM_START_X = CAM_MAX_X / 2; // 720

export const PAN_SPEED = 500; // px/s
export const EDGE_PAN_ZONE = 0.14; // outer 14% of viewport width

export const PARALLAX_FAR = 0.45;
export const PARALLAX_MID = 0.72;
export const PARALLAX_NEAR = 1.0;

export const FAR_SPAN_W = VIEW_W + CAM_MAX_X * PARALLAX_FAR; // 1608
export const MID_SPAN_W = VIEW_W + CAM_MAX_X * PARALLAX_MID; // 1996.8
export const NEAR_SPAN_W = WORLD_W; // 2400

export const ROUND_DURATION = 90.0; // seconds
export const RAMP_TIME_SEC = 45.0; // spawn rate rises cleanly after 45s elapsed
export const MAX_AMMO = 8;
export const RELOAD_DURATION = 1.0; // seconds
export const DRAG_THRESHOLD_PX = 10; // touch movement > 10px is pan, NOT shot
export const MIN_HIT_CSS_PX = 22; // minimum CSS hit radius
export const MAX_DT = 0.05;
export const LEFT_BEHIND_PX = 160;
export const MIN_VIEW_W = 400; // narrowest slice of the field, for upright phones

export interface BirdTierSpec {
  readonly visualSize: number;
  readonly hitR: number;
  readonly speed: number;
  readonly points: number;
  readonly parallax: number;
  readonly yMin: number;
  readonly yMax: number;
}

export type BirdTier = 'far' | 'mid' | 'near' | 'popup' | 'dove';

export const BIRD_SPECS: Record<BirdTier, BirdTierSpec> = {
  far: { visualSize: 24, hitR: 26, speed: 180, points: 25, parallax: PARALLAX_FAR, yMin: 58, yMax: 175 },
  mid: { visualSize: 40, hitR: 30, speed: 130, points: 10, parallax: PARALLAX_MID, yMin: 135, yMax: 285 },
  near: { visualSize: 72, hitR: 44, speed: 90, points: 5, parallax: PARALLAX_NEAR, yMin: 215, yMax: 365 },
  popup: { visualSize: 46, hitR: 32, speed: 0, points: 15, parallax: PARALLAX_NEAR, yMin: 350, yMax: 395 },
  dove: { visualSize: 38, hitR: 26, speed: 105, points: -25, parallax: PARALLAX_MID, yMin: 95, yMax: 255 },
};

// Static targets cleanly inside each layer's span
export const WINDMILL_X = 410;
export const WINDMILL_Y = 248;
export const WINDMILL_BLADE_R = 56;
export const WINDMILL_BLADE_HIT_R = 24;
export const WINDMILL_BLADE_PTS = 5;
export const WINDMILL_ANGULAR_SPEED = 0.95; // rad/s

export const SCARECROW_X = 1090;
export const SCARECROW_HAT_Y = 282;
export const SCARECROW_HAT_HIT_R = 26;
export const SCARECROW_HAT_PTS = 15;

export const SIGN_X = 1520;
export const SIGN_Y = 192;
export const SIGN_HIT_W = 84;
export const SIGN_HIT_H = 38;
export const SIGN_PTS = 10;

export const VANE_X = 1235;
export const VANE_Y = 198;
export const VANE_HIT_R = 26;
export const VANE_TRIGGER_HITS = 3;
export const VANE_BONUS_PTS = 25;

export const ICON_BIRD_X = 835;
export const ICON_BIRD_Y = 236;
export const ICON_BIRD_HIT_R = 28;
export const ICON_BIRD_PTS = 50;

export interface PopupSpot {
  readonly x: number;
  readonly baseY: number;
}

export const POPUP_SPOTS: readonly PopupSpot[] = [
  { x: 460, baseY: 422 },
  { x: 1180, baseY: 426 },
  { x: 1920, baseY: 420 },
];

// Internal simulation constants
const RELOAD_CLICK_1_S = 0.22;
const RELOAD_CLICK_2_S = 0.52;
const RELOAD_CLICK_3_S = 0.82;
const POPUP_VISIBLE_THRESHOLD = 0.25;
const BIRD_FALL_GRAVITY = 640;
const BLADE_FALL_GRAVITY = 520;
const HAT_FALL_GRAVITY = 560;

// ---------------------------------- types ---------------------------------

export type GamePhase = 'ready' | 'play' | 'over';

export interface Bird {
  id: number;
  tier: BirdTier;
  x: number;
  y: number;
  baseY: number;
  vx: number;
  vy: number;
  dir: 1 | -1;
  bobAmp: number;
  bobFreq: number;
  bobPhase: number;
  wingPhase: number;
  keyAngle: number;
  alive: boolean;
  hitT: number;
  spinAngle: number;
  spinVel: number;
  popupSpot: number;
  popupLife: number;
  popupMaxLife: number;
}

export interface WindmillBlade {
  index: number;
  intact: boolean;
  fallX: number;
  fallY: number;
  fallVx: number;
  fallVy: number;
  fallRot: number;
  fallT: number;
}

export interface ScarecrowState {
  hatIntact: boolean;
  hatX: number;
  hatY: number;
  hatVx: number;
  hatVy: number;
  hatRot: number;
  wobble: number;
}

export interface SignState {
  scored: boolean;
  angle: number;
  angVel: number;
}

export interface WeathervaneState {
  hits: number;
  spinAngle: number;
  spinVel: number;
  triggered: boolean;
}

export interface HillsIconBirdState {
  active: boolean;
  hit: boolean;
  tipTimer: number;
  flyX: number;
  flyY: number;
  flyVx: number;
  flyVy: number;
}

export type TinBirdsEvent =
  | { type: 'start' }
  | { type: 'shoot'; sx: number; sy: number; ammoLeft: number }
  | { type: 'dry_fire'; sx: number; sy: number }
  | { type: 'hit_bird'; tier: BirdTier; points: number; sx: number; sy: number; streak: number }
  | { type: 'hit_dove'; points: number; sx: number; sy: number }
  | { type: 'hit_static'; target: 'windmill' | 'hat' | 'sign' | 'vane' | 'icon_bird'; points: number; sx: number; sy: number }
  | { type: 'miss'; sx: number; sy: number }
  | { type: 'reload_start' }
  | { type: 'reload_click'; step: 1 | 2 | 3 }
  | { type: 'reload_done' }
  | { type: 'easter_egg'; sx: number; sy: number }
  | { type: 'tick'; secondsLeft: number }
  | { type: 'game_over'; score: number; best: number; accuracy: number };

export interface TinBirdsState {
  phase: GamePhase;
  timeLeft: number;
  elapsed: number;
  animTime: number;
  score: number;
  best: number;
  shotsFired: number;
  shotsHit: number;
  birdsHit: number;
  targetsHit: number;
  dovesHit: number;
  streak: number;
  bestStreak: number;
  ammo: number;
  reloading: boolean;
  reloadT: number;
  reloadClickStage: number;
  camX: number;
  viewW: number; // visible width of the field
  crosshairX: number;
  crosshairY: number;
  birds: Bird[];
  nextBirdId: number;
  spawnTimer: number;
  popupTimer: number;
  doveTimer: number;
  windmillAngle: number;
  windmillBoost: number;
  windmillBlades: WindmillBlade[];
  scarecrow: ScarecrowState;
  sign: SignState;
  vane: WeathervaneState;
  hillsEasterEgg: boolean;
  hillsBlend: number;
  iconBird: HillsIconBirdState;
  lastTickSecond: number;
  seed: number;
  rng: number;
  seeded: boolean;
}

// --------------------------------- helpers --------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Draw a uniform float in [0, 1) using 32-bit LCG when seeded, else Math.random. */
function rand01(state: TinBirdsState): number {
  if (!state.seeded) return Math.random();
  state.rng = (Math.imul(state.rng, 1664525) + 1013904223) >>> 0;
  return state.rng / 4294967296;
}

function randRange(state: TinBirdsState, min: number, max: number): number {
  return min + rand01(state) * (max - min);
}

function layerSpanW(parallax: number): number {
  return VIEW_W + CAM_MAX_X * parallax;
}

function createWindmillBlades(): WindmillBlade[] {
  return [0, 1, 2, 3].map((index) => ({
    index,
    intact: true,
    fallX: 0,
    fallY: 0,
    fallVx: 0,
    fallVy: 0,
    fallRot: 0,
    fallT: 0,
  }));
}

function circleHit(lx: number, ly: number, tx: number, ty: number, baseR: number, cssScale: number): boolean {
  const r = minLogicalHitRadius(baseR, cssScale);
  const dx = lx - tx;
  const dy = ly - ty;
  return dx * dx + dy * dy <= r * r;
}

function signRectHit(mx: number, sy: number, cssScale: number): boolean {
  const minR = cssScale > 0 && cssScale < 1 ? MIN_HIT_CSS_PX / cssScale : 0;
  const halfW = Math.max(SIGN_HIT_W * 0.5, minR);
  const halfH = Math.max(SIGN_HIT_H * 0.5, minR);
  return Math.abs(mx - SIGN_X) <= halfW && Math.abs(sy - SIGN_Y) <= halfH;
}

function createBird(
  state: TinBirdsState,
  tier: BirdTier,
  inView: boolean,
): Bird {
  const spec = BIRD_SPECS[tier];
  const id = state.nextBirdId++;
  const spanW = layerSpanW(spec.parallax);
  const dir: 1 | -1 = rand01(state) < 0.5 ? 1 : -1;
  const baseY = randRange(state, spec.yMin, spec.yMax);

  let x: number;
  if (tier === 'popup') {
    x = POPUP_SPOTS[0].x;
  } else if (inView) {
    const viewLeft = state.camX * spec.parallax + 90;
    const viewRight = state.camX * spec.parallax + state.viewW - 90;
    x = randRange(state, viewLeft, viewRight);
  } else {
    // Just outside the picture, so a new bird is seen within a second
    const left = state.camX * spec.parallax;
    x = dir === 1
      ? Math.max(-spec.visualSize, left - spec.visualSize)
      : Math.min(spanW + spec.visualSize, left + state.viewW + spec.visualSize);
  }

  const bobAmp = tier === 'far' ? randRange(state, 4, 8)
    : tier === 'mid' ? randRange(state, 7, 12)
    : tier === 'near' ? randRange(state, 9, 15)
    : tier === 'dove' ? randRange(state, 6, 11)
    : 0;

  return {
    id,
    tier,
    x,
    y: baseY,
    baseY,
    vx: spec.speed * dir,
    vy: 0,
    dir,
    bobAmp,
    bobFreq: randRange(state, 2.2, 3.6),
    bobPhase: randRange(state, 0, Math.PI * 2),
    wingPhase: randRange(state, 0, Math.PI * 2),
    keyAngle: randRange(state, 0, Math.PI * 2),
    alive: true,
    hitT: 0,
    spinAngle: 0,
    spinVel: 0,
    popupSpot: 0,
    popupLife: 0,
    popupMaxLife: 0,
  };
}

function pickFlyingTier(state: TinBirdsState, ramped: boolean): 'far' | 'mid' | 'near' {
  const r = rand01(state);
  if (ramped) {
    if (r < 0.46) return 'far';
    if (r < 0.82) return 'mid';
    return 'near';
  }
  if (r < 0.36) return 'far';
  if (r < 0.76) return 'mid';
  return 'near';
}

function spawnFlyingBird(state: TinBirdsState, ramped: boolean, inView = false): void {
  const tier = pickFlyingTier(state, ramped);
  state.birds.push(createBird(state, tier, inView));
}

function spawnPopupBird(state: TinBirdsState): void {
  // Find free popup spots so two pop-ups never share the same bale/crate
  let freeCount = 0;
  const freeIndices = [0, 0, 0];
  for (let sIdx = 0; sIdx < POPUP_SPOTS.length; sIdx++) {
    let busy = false;
    for (let i = 0; i < state.birds.length; i++) {
      const b = state.birds[i];
      if (b.alive && b.tier === 'popup' && b.popupSpot === sIdx) {
        busy = true;
        break;
      }
    }
    if (!busy) {
      freeIndices[freeCount++] = sIdx;
    }
  }
  if (freeCount === 0) return;
  // Prefer a hiding place the player can see
  let seen = 0;
  for (let i = 0; i < freeCount; i++) {
    const sx = POPUP_SPOTS[freeIndices[i]].x - state.camX;
    if (sx > 40 && sx < state.viewW - 40) freeIndices[seen++] = freeIndices[i];
  }
  if (seen > 0) freeCount = seen;
  const chosenSlot = freeIndices[Math.floor(rand01(state) * freeCount) % freeCount];
  const spot = POPUP_SPOTS[chosenSlot];
  const bird = createBird(state, 'popup', false);
  bird.popupSpot = chosenSlot;
  bird.x = spot.x;
  bird.baseY = randRange(state, BIRD_SPECS.popup.yMin, BIRD_SPECS.popup.yMax);
  bird.y = spot.baseY;
  bird.vx = 0;
  bird.popupLife = 0;
  bird.popupMaxLife = randRange(state, 3.0, 3.8);
  state.birds.push(bird);
}

function spawnDoveBird(state: TinBirdsState): void {
  for (let i = 0; i < state.birds.length; i++) {
    if (state.birds[i].alive && state.birds[i].tier === 'dove') return;
  }
  state.birds.push(createBird(state, 'dove', false));
}

/** Flying birds that are on screen or on their way there; birds that have left do not count. */
function countAliveFlyingBirds(state: TinBirdsState): number {
  let count = 0;
  for (let i = 0; i < state.birds.length; i++) {
    const b = state.birds[i];
    if (b.alive && (b.tier === 'far' || b.tier === 'mid' || b.tier === 'near')) {
      const spec = BIRD_SPECS[b.tier];
      const sx = b.x - state.camX * spec.parallax;
      if (b.dir === 1 ? sx > state.viewW + spec.visualSize : sx < -spec.visualSize) continue;
      count++;
    }
  }
  return count;
}

function resetStaticProps(state: TinBirdsState): void {
  state.windmillAngle = 0;
  state.windmillBoost = 0;
  state.windmillBlades = createWindmillBlades();
  state.scarecrow = {
    hatIntact: true,
    hatX: SCARECROW_X,
    hatY: SCARECROW_HAT_Y,
    hatVx: 0,
    hatVy: 0,
    hatRot: 0,
    wobble: 0,
  };
  state.sign = { scored: false, angle: 0, angVel: 0 };
  state.vane = { hits: 0, spinAngle: 0, spinVel: 0, triggered: false };
  state.hillsEasterEgg = false;
  state.hillsBlend = 0;
  state.iconBird = {
    active: false,
    hit: false,
    tipTimer: 0,
    flyX: ICON_BIRD_X,
    flyY: ICON_BIRD_Y,
    flyVx: 0,
    flyVy: 0,
  };
}

function registerBirdHit(
  state: TinBirdsState,
  bird: Bird,
  sx: number,
  sy: number,
  events: TinBirdsEvent[],
): void {
  const spec = BIRD_SPECS[bird.tier];
  bird.alive = false;
  bird.hitT = 0;
  bird.vy = -120;
  bird.spinVel = bird.dir * 8.5;

  state.shotsHit++;
  state.score += spec.points;

  if (bird.tier === 'dove') {
    state.dovesHit++;
    state.streak = 0;
    events.push({ type: 'hit_dove', points: spec.points, sx, sy });
  } else {
    state.birdsHit++;
    state.streak++;
    if (state.streak > state.bestStreak) state.bestStreak = state.streak;
    events.push({
      type: 'hit_bird',
      tier: bird.tier,
      points: spec.points,
      sx,
      sy,
      streak: state.streak,
    });
  }
}

// --------------------------- coordinate & math API ------------------------

/** Convert a layer-space X coordinate to viewport screen X. */
export function layerToScreenX(wx: number, camX: number, parallax: number): number {
  return wx - camX * parallax;
}

/** Convert a viewport screen X coordinate to layer-space X. */
export function screenToLayerX(sx: number, camX: number, parallax: number): number {
  return sx + camX * parallax;
}

/** Guarantee hit radius is always >= MIN_HIT_CSS_PX in CSS pixels, even on small portrait screens. */
export function minLogicalHitRadius(baseHitR: number, cssScale: number): number {
  return Math.max(baseHitR, cssScale > 0 ? MIN_HIT_CSS_PX / cssScale : baseHitR);
}

/** Touch release triggers a shot only if pointer travel stayed within DRAG_THRESHOLD_PX. */
export function shouldTouchReleaseShoot(maxTravelCssPx: number): boolean {
  return maxTravelCssPx <= DRAG_THRESHOLD_PX;
}

/** Smoothly ramped edge-pan velocity in [-PAN_SPEED, +PAN_SPEED] within outer EDGE_PAN_ZONE, 0 in middle. */
export function edgePanVelocity(normX: number): number {
  if (!Number.isFinite(normX)) return 0;
  if (normX < EDGE_PAN_ZONE) {
    const t = clamp((EDGE_PAN_ZONE - normX) / EDGE_PAN_ZONE, 0, 1);
    return -PAN_SPEED * t;
  }
  if (normX > 1 - EDGE_PAN_ZONE) {
    const t = clamp((normX - (1 - EDGE_PAN_ZONE)) / EDGE_PAN_ZONE, 0, 1);
    return PAN_SPEED * t;
  }
  return 0;
}

/** World position of windmill blade `bladeIndex` (0..3) in far-layer coordinates. */
export function windmillBladePos(state: TinBirdsState, bladeIndex: number): { wx: number; wy: number } {
  const angle = state.windmillAngle + bladeIndex * (Math.PI * 0.5);
  return {
    wx: WINDMILL_X + Math.cos(angle) * WINDMILL_BLADE_R,
    wy: WINDMILL_Y + Math.sin(angle) * WINDMILL_BLADE_R,
  };
}

/** Normalized [0..1] pop-up height factor (0 = hidden behind prop, 1 = fully visible). */
export function popupVisibility(bird: Bird): number {
  if (bird.tier !== 'popup' || bird.popupMaxLife <= 0) return 1;
  const p = clamp(bird.popupLife / bird.popupMaxLife, 0, 1);
  if (p < 0.2) return p / 0.2;
  if (p <= 0.8) return 1;
  return (1 - p) / 0.2;
}

/** Shot accuracy percentage rounded to nearest integer [0..100]. */
export function accuracyPct(state: TinBirdsState): number {
  return state.shotsFired > 0 ? Math.round((state.shotsHit / state.shotsFired) * 100) : 0;
}

// --------------------------- lifecycle & control API ----------------------

const STARTER_TIERS: readonly ('far' | 'mid' | 'near')[] = ['far', 'mid', 'mid', 'near'];

/** Create a fresh Tin Birds state in 'ready' phase with 4 ambient tin birds already flying. */
export function createGame(seed?: number, best = 0): TinBirdsState {
  const state: TinBirdsState = {
    phase: 'ready',
    timeLeft: ROUND_DURATION,
    elapsed: 0,
    animTime: 0,
    score: 0,
    best,
    shotsFired: 0,
    shotsHit: 0,
    birdsHit: 0,
    targetsHit: 0,
    dovesHit: 0,
    streak: 0,
    bestStreak: 0,
    ammo: MAX_AMMO,
    reloading: false,
    reloadT: 0,
    reloadClickStage: 0,
    camX: CAM_START_X,
    viewW: VIEW_W,
    crosshairX: VIEW_W / 2,
    crosshairY: VIEW_H / 2,
    birds: [],
    nextBirdId: 1,
    spawnTimer: 1.0,
    popupTimer: 5.5,
    doveTimer: 11.0,
    windmillAngle: 0,
    windmillBoost: 0,
    windmillBlades: createWindmillBlades(),
    scarecrow: {
      hatIntact: true,
      hatX: SCARECROW_X,
      hatY: SCARECROW_HAT_Y,
      hatVx: 0,
      hatVy: 0,
      hatRot: 0,
      wobble: 0,
    },
    sign: { scored: false, angle: 0, angVel: 0 },
    vane: { hits: 0, spinAngle: 0, spinVel: 0, triggered: false },
    hillsEasterEgg: false,
    hillsBlend: 0,
    iconBird: {
      active: false,
      hit: false,
      tipTimer: 0,
      flyX: ICON_BIRD_X,
      flyY: ICON_BIRD_Y,
      flyVx: 0,
      flyVy: 0,
    },
    lastTickSecond: -1,
    seed: seed !== undefined ? seed >>> 0 : 0,
    rng: seed !== undefined ? seed >>> 0 : 0,
    seeded: seed !== undefined,
  };

  // Seed 4 lively ambient tin birds across the visible gallery on frame 1
  for (const tier of STARTER_TIERS) state.birds.push(createBird(state, tier, true));

  return state;
}

/** Transition 'ready' -> 'play', resetting round stats cleanly while keeping gallery birds lively. */
export function startRound(state: TinBirdsState, events: TinBirdsEvent[]): void {
  if (state.phase !== 'ready') return;
  state.phase = 'play';
  state.timeLeft = ROUND_DURATION;
  state.elapsed = 0;
  state.score = 0;
  state.shotsFired = 0;
  state.shotsHit = 0;
  state.birdsHit = 0;
  state.targetsHit = 0;
  state.dovesHit = 0;
  state.streak = 0;
  state.bestStreak = 0;
  state.ammo = MAX_AMMO;
  state.reloading = false;
  state.reloadT = 0;
  state.reloadClickStage = 0;
  state.lastTickSecond = -1;
  state.spawnTimer = 0.8;
  state.popupTimer = 5.0;
  state.doveTimer = 10.5;
  resetStaticProps(state);

  while (countAliveFlyingBirds(state) < 4) {
    spawnFlyingBird(state, false, true);
  }
  ensureEasyTarget(state);

  events.push({ type: 'start' });
}

/** A first round starts with one big slow bird well inside the picture. */
function ensureEasyTarget(state: TinBirdsState): void {
  const lo = state.camX + state.viewW * 0.15;
  const hi = state.camX + state.viewW * 0.7;
  for (const b of state.birds) {
    if (b.alive && b.tier === 'near' && b.x >= lo && b.x <= hi) return;
  }
  const bird = createBird(state, 'near', true);
  bird.dir = 1;
  bird.vx = BIRD_SPECS.near.speed;
  bird.x = state.camX + state.viewW * 0.3;
  bird.baseY = 270;
  bird.y = 270;
  bird.bobPhase = 0;
  state.birds.push(bird);
}

/** Show a narrower or wider slice of the field, keeping the middle of the picture where it was. */
export function setViewWidth(state: TinBirdsState, width: number): void {
  if (!Number.isFinite(width)) return;
  const viewW = clamp(width, MIN_VIEW_W, VIEW_W);
  if (viewW === state.viewW) return;
  const centre = state.camX + state.viewW / 2;
  state.crosshairX = (state.crosshairX / state.viewW) * viewW;
  state.viewW = viewW;
  state.camX = clamp(centre - viewW / 2, 0, WORLD_W - viewW);
  // Before the round the gallery is filled again so the new slice is not empty
  if (state.phase === 'ready') {
    state.birds = [];
    for (const tier of STARTER_TIERS) state.birds.push(createBird(state, tier, true));
  }
}

/** Instant restart directly into 'play' preserving best score. */
export function restartRound(state: TinBirdsState, events: TinBirdsEvent[], seed?: number): void {
  const best = state.best;
  const useSeed = seed !== undefined ? seed : state.seeded ? state.seed : undefined;
  const viewW = state.viewW;
  Object.assign(state, createGame(useSeed, best));
  setViewWidth(state, viewW);
  startRound(state, events);
}

/** Pan the camera by dx, clamped cleanly to [0, CAM_MAX_X]. */
export function panCamera(state: TinBirdsState, dx: number): void {
  if (!Number.isFinite(dx)) return;
  state.camX = clamp(state.camX + dx, 0, WORLD_W - state.viewW);
}

/** Set crosshair position, clamped to viewport [0, VIEW_W] x [0, VIEW_H]. */
export function setCrosshair(state: TinBirdsState, sx: number, sy: number): void {
  if (Number.isFinite(sx)) state.crosshairX = clamp(sx, 0, state.viewW);
  if (Number.isFinite(sy)) state.crosshairY = clamp(sy, 0, VIEW_H);
}

/** Begin a 1.0s magazine reload if playing, not already reloading, and ammo < MAX_AMMO. */
export function startReload(state: TinBirdsState, events: TinBirdsEvent[]): boolean {
  if (state.phase !== 'play' || state.reloading || state.ammo >= MAX_AMMO) return false;
  state.reloading = true;
  state.reloadT = 0;
  state.reloadClickStage = 0;
  events.push({ type: 'reload_start' });
  return true;
}

/** Fire a shot at viewport coordinates (sx, sy). Hit-tests front-to-back across all 3 parallax layers. */
export function shoot(
  state: TinBirdsState,
  sx: number,
  sy: number,
  events: TinBirdsEvent[],
  cssScale = 1,
): boolean {
  if (state.phase !== 'play' || state.reloading) return false;

  if (state.ammo <= 0) {
    events.push({ type: 'dry_fire', sx, sy });
    return false;
  }

  state.ammo--;
  state.shotsFired++;
  events.push({ type: 'shoot', sx, sy, ammoLeft: state.ammo });

  const nearX = screenToLayerX(sx, state.camX, PARALLAX_NEAR);
  const midX = screenToLayerX(sx, state.camX, PARALLAX_MID);
  const farX = screenToLayerX(sx, state.camX, PARALLAX_FAR);

  let hitResolved = false;

  // 1. Alive 'near' & 'popup' birds (visible pop-up height > 0.25)
  for (let i = 0; i < state.birds.length; i++) {
    const b = state.birds[i];
    if (!b.alive) continue;
    if (b.tier === 'near') {
      if (circleHit(nearX, sy, b.x, b.y, BIRD_SPECS.near.hitR, cssScale)) {
        registerBirdHit(state, b, sx, sy, events);
        hitResolved = true;
        break;
      }
    } else if (b.tier === 'popup' && popupVisibility(b) > POPUP_VISIBLE_THRESHOLD) {
      if (circleHit(nearX, sy, b.x, b.y, BIRD_SPECS.popup.hitR, cssScale)) {
        registerBirdHit(state, b, sx, sy, events);
        hitResolved = true;
        break;
      }
    }
  }

  // 2. Alive 'mid' birds & 'dove'
  if (!hitResolved) {
    for (let i = 0; i < state.birds.length; i++) {
      const b = state.birds[i];
      if (!b.alive || (b.tier !== 'mid' && b.tier !== 'dove')) continue;
      if (circleHit(midX, sy, b.x, b.y, BIRD_SPECS[b.tier].hitR, cssScale)) {
        registerBirdHit(state, b, sx, sy, events);
        hitResolved = true;
        break;
      }
    }
  }

  // 3. Mid static targets (scarecrow hat if intact, hanging sign)
  if (!hitResolved) {
    if (
      state.scarecrow.hatIntact &&
      circleHit(midX, sy, SCARECROW_X, SCARECROW_HAT_Y, SCARECROW_HAT_HIT_R, cssScale)
    ) {
      state.scarecrow.hatIntact = false;
      state.scarecrow.hatX = SCARECROW_X;
      state.scarecrow.hatY = SCARECROW_HAT_Y;
      state.scarecrow.hatVx = 65;
      state.scarecrow.hatVy = -220;
      state.scarecrow.wobble = 1.0;
      state.score += SCARECROW_HAT_PTS;
      state.shotsHit++;
      state.targetsHit++;
      events.push({ type: 'hit_static', target: 'hat', points: SCARECROW_HAT_PTS, sx, sy });
      hitResolved = true;
    } else if (signRectHit(midX, sy, cssScale)) {
      const pts = state.sign.scored ? 0 : SIGN_PTS;
      if (!state.sign.scored) {
        state.sign.scored = true;
        state.score += SIGN_PTS;
      }
      state.sign.angVel += (midX >= SIGN_X ? 1 : -1) * 4.5 + 2.5;
      state.shotsHit++;
      state.targetsHit++;
      events.push({ type: 'hit_static', target: 'sign', points: pts, sx, sy });
      hitResolved = true;
    }
  }

  // 4. Alive 'far' birds
  if (!hitResolved) {
    for (let i = 0; i < state.birds.length; i++) {
      const b = state.birds[i];
      if (!b.alive || b.tier !== 'far') continue;
      if (circleHit(farX, sy, b.x, b.y, BIRD_SPECS.far.hitR, cssScale)) {
        registerBirdHit(state, b, sx, sy, events);
        hitResolved = true;
        break;
      }
    }
  }

  // 5. Far static targets (perched hills icon bird, intact windmill blades, weathervane)
  if (!hitResolved) {
    if (
      state.iconBird.active &&
      !state.iconBird.hit &&
      circleHit(farX, sy, ICON_BIRD_X, ICON_BIRD_Y, ICON_BIRD_HIT_R, cssScale)
    ) {
      state.iconBird.hit = true;
      state.iconBird.tipTimer = 1.5;
      state.iconBird.flyX = ICON_BIRD_X;
      state.iconBird.flyY = ICON_BIRD_Y;
      state.iconBird.flyVx = 140;
      state.iconBird.flyVy = -190;
      state.score += ICON_BIRD_PTS;
      state.shotsHit++;
      state.targetsHit++;
      events.push({ type: 'hit_static', target: 'icon_bird', points: ICON_BIRD_PTS, sx, sy });
      hitResolved = true;
    }
  }

  if (!hitResolved) {
    for (let i = 0; i < state.windmillBlades.length; i++) {
      const blade = state.windmillBlades[i];
      if (!blade.intact) continue;
      const pos = windmillBladePos(state, i);
      if (circleHit(farX, sy, pos.wx, pos.wy, WINDMILL_BLADE_HIT_R, cssScale)) {
        blade.intact = false;
        blade.fallX = pos.wx;
        blade.fallY = pos.wy;
        blade.fallVx = (pos.wx - WINDMILL_X) * 1.2;
        blade.fallVy = -90;
        blade.fallRot = state.windmillAngle + i * (Math.PI * 0.5);
        blade.fallT = 0;
        state.windmillBoost += 1.6;
        state.score += WINDMILL_BLADE_PTS;
        state.shotsHit++;
        state.targetsHit++;
        events.push({ type: 'hit_static', target: 'windmill', points: WINDMILL_BLADE_PTS, sx, sy });
        hitResolved = true;
        break;
      }
    }
  }

  if (!hitResolved) {
    if (circleHit(farX, sy, VANE_X, VANE_Y, VANE_HIT_R, cssScale)) {
      state.vane.hits++;
      state.vane.spinVel += 12.0;
      state.shotsHit++;
      state.targetsHit++;
      if (!state.vane.triggered && state.vane.hits >= VANE_TRIGGER_HITS) {
        state.vane.triggered = true;
        state.hillsEasterEgg = true;
        state.iconBird.active = true;
        state.score += VANE_BONUS_PTS;
        events.push({ type: 'hit_static', target: 'vane', points: VANE_BONUS_PTS, sx, sy });
        events.push({ type: 'easter_egg', sx, sy });
      } else {
        events.push({ type: 'hit_static', target: 'vane', points: 0, sx, sy });
      }
      hitResolved = true;
    }
  }

  // Fallback: miss
  if (!hitResolved) {
    state.streak = 0;
    events.push({ type: 'miss', sx, sy });
  }

  if (state.score > state.best) {
    state.best = state.score;
  }

  return true;
}

/** Advance simulation by dt seconds (clamped to [0, MAX_DT]). */
export function step(
  state: TinBirdsState,
  dt: number,
  events: TinBirdsEvent[],
  panDir = 0,
): void {
  const clampedDt = Number.isFinite(dt) ? clamp(dt, 0, MAX_DT) : 0;
  if (clampedDt <= 0) return;

  state.animTime += clampedDt;

  // Ambient & physical prop motion runs in all phases
  state.windmillAngle += (WINDMILL_ANGULAR_SPEED + state.windmillBoost) * clampedDt;
  if (state.windmillBoost > 0) {
    state.windmillBoost = Math.max(0, state.windmillBoost - 1.4 * clampedDt);
  }

  for (let i = 0; i < state.windmillBlades.length; i++) {
    const blade = state.windmillBlades[i];
    if (!blade.intact && blade.fallY < WORLD_H + 120) {
      blade.fallT += clampedDt;
      blade.fallVy += BLADE_FALL_GRAVITY * clampedDt;
      blade.fallX += blade.fallVx * clampedDt;
      blade.fallY += blade.fallVy * clampedDt;
      blade.fallRot += 4.2 * clampedDt;
    }
  }

  if (state.scarecrow.wobble > 0) {
    state.scarecrow.wobble = Math.max(0, state.scarecrow.wobble - 2.2 * clampedDt);
  }
  if (!state.scarecrow.hatIntact && state.scarecrow.hatY < WORLD_H + 120) {
    state.scarecrow.hatVy += HAT_FALL_GRAVITY * clampedDt;
    state.scarecrow.hatX += state.scarecrow.hatVx * clampedDt;
    state.scarecrow.hatY += state.scarecrow.hatVy * clampedDt;
    state.scarecrow.hatRot += 5.5 * clampedDt;
  }

  // Damped hanging sign pendulum
  if (state.sign.angle !== 0 || state.sign.angVel !== 0) {
    const acc = -22.0 * state.sign.angle - 2.8 * state.sign.angVel;
    state.sign.angVel += acc * clampedDt;
    state.sign.angle += state.sign.angVel * clampedDt;
  }

  // Weathervane spin
  if (state.vane.spinVel > 0.001) {
    state.vane.spinAngle += state.vane.spinVel * clampedDt;
    state.vane.spinVel *= Math.exp(-2.5 * clampedDt);
  } else {
    state.vane.spinVel = 0;
  }

  // Hills Easter egg blend & perched icon bird animation
  if (state.hillsEasterEgg && state.hillsBlend < 1) {
    state.hillsBlend = Math.min(1, state.hillsBlend + clampedDt * 1.2);
  }
  if (state.iconBird.active) {
    if (!state.iconBird.hit) {
      state.iconBird.tipTimer += clampedDt;
    } else if (state.iconBird.flyY > -140) {
      state.iconBird.flyX += state.iconBird.flyVx * clampedDt;
      state.iconBird.flyY += state.iconBird.flyVy * clampedDt;
      state.iconBird.flyVy += 260 * clampedDt;
      state.iconBird.tipTimer = Math.max(0, state.iconBird.tipTimer - clampedDt);
    }
  }

  // Update birds & compact in-place (zero per-frame heap allocations)
  const birds = state.birds;
  let write = 0;
  for (let i = 0; i < birds.length; i++) {
    const b = birds[i];
    let keep = true;

    if (!b.alive) {
      b.hitT += clampedDt;
      b.vy += BIRD_FALL_GRAVITY * clampedDt;
      b.x += b.vx * 0.35 * clampedDt;
      b.y += b.vy * clampedDt;
      b.spinAngle += b.spinVel * clampedDt;
      if (b.y > WORLD_H + 80) keep = false;
    } else if (b.tier === 'popup') {
      b.popupLife += clampedDt;
      b.wingPhase += 10 * clampedDt;
      b.keyAngle += 4.5 * clampedDt;
      if (b.popupLife >= b.popupMaxLife) {
        keep = false;
      } else {
        const spot = POPUP_SPOTS[b.popupSpot];
        const rise = popupVisibility(b);
        b.y = spot.baseY - (spot.baseY - b.baseY) * rise;
      }
    } else {
      b.x += b.vx * clampedDt;
      b.bobPhase += b.bobFreq * clampedDt;
      b.y = b.baseY + Math.sin(b.bobPhase) * b.bobAmp;
      b.wingPhase += (b.tier === 'far' ? 14 : b.tier === 'mid' ? 11 : 9) * clampedDt;
      b.keyAngle += 5.5 * clampedDt;
      const parallax = BIRD_SPECS[b.tier].parallax;
      const spanW = layerSpanW(parallax);
      // Gone past the end of the field, or so far past the picture that nobody will follow it
      const sx = b.x - state.camX * parallax;
      if (
        (b.dir === 1 && (b.x > spanW + 90 || sx > state.viewW + LEFT_BEHIND_PX)) ||
        (b.dir === -1 && (b.x < -90 || sx < -LEFT_BEHIND_PX))
      ) {
        keep = false;
      }
    }

    if (keep) {
      if (write !== i) birds[write] = b;
      write++;
    }
  }
  birds.length = write;

  // Before and after a round: keep the gallery lively, never touch score or timer
  if (state.phase !== 'play') {
    while (countAliveFlyingBirds(state) < 4) {
      spawnFlyingBird(state, false, false);
    }
    return;
  }

  // ---------- phase === 'play' ----------

  // Camera pan
  if (panDir !== 0 && Number.isFinite(panDir)) {
    panCamera(state, panDir * PAN_SPEED * clampedDt);
  }

  // Reload progression
  if (state.reloading) {
    state.reloadT += clampedDt;
    if (state.reloadClickStage === 0 && state.reloadT >= RELOAD_CLICK_1_S) {
      state.reloadClickStage = 1;
      events.push({ type: 'reload_click', step: 1 });
    }
    if (state.reloadClickStage === 1 && state.reloadT >= RELOAD_CLICK_2_S) {
      state.reloadClickStage = 2;
      events.push({ type: 'reload_click', step: 2 });
    }
    if (state.reloadClickStage === 2 && state.reloadT >= RELOAD_CLICK_3_S) {
      state.reloadClickStage = 3;
      events.push({ type: 'reload_click', step: 3 });
    }
    if (state.reloadT >= RELOAD_DURATION) {
      state.ammo = MAX_AMMO;
      state.reloading = false;
      state.reloadT = 0;
      state.reloadClickStage = 0;
      events.push({ type: 'reload_done' });
    }
  }

  // Round clock & countdown ticks
  state.timeLeft = Math.max(0, state.timeLeft - clampedDt);
  if (state.timeLeft < 1e-6) state.timeLeft = 0; // float leftovers must not keep a round open
  state.elapsed += clampedDt;

  if (state.timeLeft <= 10 && state.timeLeft > 0) {
    const sec = Math.ceil(state.timeLeft);
    if (sec !== state.lastTickSecond && sec >= 1 && sec <= 10) {
      state.lastTickSecond = sec;
      events.push({ type: 'tick', secondsLeft: sec });
    }
  }

  // Deterministic spawning (ramped cleanly after RAMP_TIME_SEC = 45s)
  const ramped = state.elapsed >= RAMP_TIME_SEC;
  const targetFlying = ramped ? 7 : 4;
  const spawnInterval = ramped ? 0.85 : 1.35;

  let aliveFlying = countAliveFlyingBirds(state);
  while (aliveFlying < 2) {
    spawnFlyingBird(state, ramped, false);
    aliveFlying++;
  }

  state.spawnTimer -= clampedDt;
  if (state.spawnTimer <= 0) {
    if (aliveFlying < targetFlying) {
      spawnFlyingBird(state, ramped, false);
      state.spawnTimer = spawnInterval;
    } else {
      // Check again shortly once a slot opens
      state.spawnTimer = 0.25;
    }
  }

  // Pop-up tin chick cadence
  state.popupTimer -= clampedDt;
  if (state.popupTimer <= 0) {
    spawnPopupBird(state);
    state.popupTimer = randRange(state, ramped ? 6.0 : 7.5, ramped ? 8.5 : 10.0);
  }

  // Paper dove cadence (max 1 alive at a time)
  state.doveTimer -= clampedDt;
  if (state.doveTimer <= 0) {
    spawnDoveBird(state);
    state.doveTimer = randRange(state, 12.0, 16.0);
  }

  // End of round
  if (state.timeLeft <= 0) {
    state.phase = 'over';
    state.reloading = false;
    if (state.score > state.best) state.best = state.score;
    events.push({
      type: 'game_over',
      score: state.score,
      best: state.best,
      accuracy: accuracyPct(state),
    });
  }
}
