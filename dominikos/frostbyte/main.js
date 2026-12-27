// main.js — Frostbyte KAPLAY boot, scene wiring, input capture, os-bridge glue (IMPURE).
// Pure logic lives in engine/*.js and is imported, never re-derived here (Engine & World
// Architecture §1). Boot config + camera conventions are forked from game1/main.js.
import kaplay from './vendor/kaplay.mjs';
import { ROOM_REGISTRY, BASE_AVATAR_SCALE, bodyFactor } from './content/rooms.js';
import { buildRoom, loadOccluders } from './world/build-room.js';
import { loadAvatarSprites, makeAvatarActor } from './world/build-avatar.js';
import { resolveMoveVector, resolveFacing, SPEED } from './engine/movement.js';
import { computeCamPos, fitCamScale, clampCamPos, roomMapSize } from './engine/camera.js';
import { syncFrame } from './engine/avatar-layers.js';
import { load, persist } from './engine/save.js';
import { storyOf, completeFinale, claimFinaleGreeting } from './engine/story.js';
import { nextBargeArrival } from './engine/barge-schedule.js';
import { resumeTarget, snapshotPos, movedEnough } from './engine/resume.js';
import { checkDailyLogin, earnCoins, spendCoins, greetNpc, collectPickup, unlockItem, equipItem } from './engine/economy.js';
import { createDressUp } from './ui/dress-up.js';
import { initRoomCrowd } from './world/npc-runtime.js';
import { ROOM_SPAWN } from './content/npc-spawn.js';
import { registerMinigameSnowdrift } from './world/minigame-snowdrift.js';
import { registerMinigameBell } from './world/minigame-bell.js';
import { registerMinigameBoxes } from './world/minigame-boxes.js';
import { registerMinigameCocoa } from './world/minigame-cocoa.js';
import { registerMinigameFloe } from './world/minigame-floe.js';
import { registerMinigameThaw } from './world/minigame-thaw.js';
import {
  AUTO_VENUE_R,
  AUTO_VENUE_RESET_R,
  INTERACT_R,
  advancePendingAction,
  clickDecision,
  cycleDevSpeed,
  findAutoEnterVenue,
  pendingAction,
  findNearestInteractable,
  mergeInteractables,
} from './engine/interaction.js';
import { minigameForHotspot, minigameActionForHotspot, grantMinigameResultNote } from './content/minigames-registry.js';
import { recordCoins, remainingToday } from './engine/minigame-daily.js';
import { newChat, addBubble, tick as tickChat, active as activeChat } from './engine/chat.js';
import { createChat } from './ui/chat.js';
import { createEmotes, emoteSymbol } from './ui/emotes.js';
import { createMap } from './ui/map.js';
import { createJournal } from './ui/journal.js';
import { createDialogue } from './ui/dialogue.js';
import { createPetPanel } from './ui/pet-panel.js';
import { followStep, sniff, PET_COATS, PET_SCARVES } from './engine/pet.js';
import { createNewspaper } from './ui/newspaper.js';
import { createTraderStall } from './ui/trader-stall.js';
import { createTelescope } from './ui/telescope.js';
import { nodeByRoom } from './content/map.js';
import { AUTO_DOOR_R, canTravel, arriveSpawnId, discoveredTravelNode, findAutoEnterDoor } from './engine/travel.js';
import { FURNITURE_CATALOG, furnitureById, MAX_PLACED } from './content/furniture-catalog.js';
import { addToInventory, place as placeFurn, move as moveFurn, flip as flipFurn, store as storeFurn, hitTest } from './engine/home-editor.js';
import { loadFurnitureSprites, initFurnitureLayer } from './world/furniture.js';
import { createEditMode } from './ui/edit-mode.js';
import { createCatalog } from './ui/catalog.js';
import { newVisitorScheduler, tick as tickVisitors } from './engine/visitors.js';
import { initVisitorLayer } from './world/visitor-runtime.js';
import { ROSTER, personaById } from './content/npc-roster.js';
import { LINE_POOLS } from './content/dialogue-lines.js';
import { addSnowfall, createWalkPuffs, fadeIn, fadeTo, showCoinSparkle, showMovePing } from './world/game-feel.js';
import { resolveRoomCollision } from './world/room-collision.js';
import { CURIO_REGISTRY } from './content/curios.js';
import { claimIsleCompletionReward, curioById, discoverCurio } from './engine/curios.js';
import { reactionBurst, spawnClickables } from './world/clickable.js';
import { ANCHOR_CHARACTERS, CHOWDER_CHARACTER, characterById } from './content/characters.js';
import { loadAnchorSprites, spawnRoomAnchors } from './world/anchor-runtime.js';
import { chooseDialogue, dailyLine, startDialogue } from './engine/dialogue-tree.js';
import { advanceFavor, currentFavorStep, favorState, offerFavor, startFavor } from './engine/favors.js';
import { EDDA_STORY_TIP_FAVORS, MAREN_SIGHTING_FAVORS, WEATHER_BELL_FAVOR, favorById } from './content/favors.js';
import { chirperIssueForDate } from './content/chirper-issues.js';
import { resolveDocksRoom, salkaStockForDate } from './content/docks.js';
import { lighthouseLogbookPages, telescopeVistaForDate } from './content/lighthouse.js';
import { addLighthouseSweep } from './world/lighthouse-lamp.js';
import { resolveWhisperpineRoom } from './content/whisperpine.js';
import { resolveCavernEntrances } from './content/caverns.js';
import { claimVesperHint, nextVesperHint } from './engine/vesper.js';
import { addDodgeWisps } from './world/will-o-wisps.js';
import { addEchoPresence } from './world/echo-runtime.js';
import { playBell } from './world/bell-tone.js';
import { addAuroraAmbient } from './world/aurora-ambient.js';
import { createFullscreenToggle } from './world/fullscreen-toggle.js';
import { handleEscape } from './ui/escape-key.js';

// KAPLAY keeps every Tab for itself, which locks a keyboard into the canvas. Neither game uses Tab, so it never gets there.
// The frame shows only when the canvas was reached that way: the engine also focuses it by itself.
const gameCanvas = document.getElementById('game');
for (const type of ['keydown', 'keyup']) window.addEventListener(type, (event) => {
  if (event.key !== 'Tab') return;
  event.stopPropagation();
  if (type === 'keyup' && event.target === gameCanvas) gameCanvas.classList.add('by-tab');
}, true);
for (const type of ['blur', 'pointerdown']) gameCanvas.addEventListener(type, () => gameCanvas.classList.remove('by-tab'));

// ?embedded=1 -> running inside a DominikOS window: the OS chrome provides close/back.
const embedded = new URLSearchParams(location.search).get('embedded') === '1';
if (embedded) {
  const backLink = document.getElementById('back-link');
  if (backLink) backLink.hidden = true;
}

/* ------------------------------------------------------------------ *
 * Save (loaded once; grant the daily-login bonus on boot)
 * ------------------------------------------------------------------ */
const save = load();
const todayISO = new Date().toISOString().slice(0, 10);
const reduceMotion = Boolean(save.prefs?.reducedMotion || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
checkDailyLogin(save, todayISO, []);
persist(save);

// Leaving or hiding the page saves the player's exact spot; the room scene sets snapshotNow.
let snapshotNow = null;
window.addEventListener('pagehide', () => snapshotNow?.());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') snapshotNow?.();
});

// Full screen takes the whole display (past the OS window when embedded); the room camera
// re-fits on the resize it causes, so the view stays inside the painted map.
createFullscreenToggle({
  doc: document,
  nav: navigator,
  root: document.documentElement,
  button: document.getElementById('fullscreen-btn'),
  frost: document.getElementById('frost-pane'),
  reducedMotion: reduceMotion,
});

/* ------------------------------------------------------------------ *
 * Engine
 * ------------------------------------------------------------------ */
const k = kaplay({
  global: false,
  touchToMouse: true,
  canvas: document.getElementById('game'),
  pixelDensity: Math.min(window.devicePixelRatio || 1, 2),
  crisp: true,
  background: [18, 30, 42],
  debug: false,
});

// DominikOS pause contract — KAPLAY's real pause, never a requestAnimationFrame monkey-patch.
window.__osBridge?.onReady({
  pause:  () => { k.getTreeRoot ? (k.getTreeRoot().paused = true)  : (k.debug.paused = true);  k.audioCtx?.suspend?.(); },
  resume: () => { k.getTreeRoot ? (k.getTreeRoot().paused = false) : (k.debug.paused = false); k.audioCtx?.resume?.(); },
  setMute: (b) => { k.setVolume?.(b ? 0 : 1); },
});

const PLAYER_RADIUS = 12;

function stored(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function remember(key, value) {
  try { localStorage.setItem(key, String(value)); } catch { /* Storage can be unavailable in embeds. */ }
}
let parentDev = false;
try { parentDev = window.parent !== window && new URL(window.parent.location.href).searchParams.has('dev'); }
catch { /* A cross-origin parent cannot expose its URL. */ }
const savedDevMode = stored('frostbyte.dev');
let devMode = savedDevMode == null
  ? new URLSearchParams(location.search).has('dev') ||
    parentDev || ['localhost', '127.0.0.1'].includes(location.hostname)
  : savedDevMode === 'true';
let devSpeed = [1, 2, 3].includes(Number(stored('frostbyte.devSpeed')))
  ? Number(stored('frostbyte.devSpeed')) : 1;
const devSpeedBtn = document.getElementById('dev-speed-btn');
function refreshDevSpeed() {
  if (!devSpeedBtn) return;
  devSpeedBtn.hidden = !devMode || inMinigame;
  devSpeedBtn.textContent = `${devSpeed}×`;
  devSpeedBtn.setAttribute('aria-label', `Walk speed (dev): ${devSpeed}×`);
}
if (devSpeedBtn) devSpeedBtn.onclick = () => {
  devSpeed = cycleDevSpeed(devSpeed);
  remember('frostbyte.devSpeed', devSpeed);
  refreshDevSpeed();
};
document.addEventListener('keydown', (event) => {
  if (event.code !== 'Backquote' || event.repeat) return;
  devMode = !devMode;
  remember('frostbyte.dev', devMode);
  refreshDevSpeed();
});

/* ------------------------------------------------------------------ *
 * Asset loading
 * ------------------------------------------------------------------ */
k.loadSprite('room-plaza', './assets/room-plaza.jpg');
k.loadSprite('room-den', './assets/room-den.jpg');
k.loadSprite('room-trail', './assets/room-trail.jpg');
k.loadSprite('room-court', './assets/room-court.jpg');
k.loadSprite('room-workshop', './assets/room-workshop.jpg');
k.loadSprite('room-bluehour', './assets/room-bluehour.jpg');
k.loadSprite('room-ladle', './assets/room-ladle.jpg');
k.loadSprite('room-petshop', './assets/room-petshop.jpg');
for (const layer of ['body', 'detail', 'scarf']) {
  k.loadSprite(`snowtail-${layer}`, `./assets/snowtail-${layer}.png`, { sliceX: 6 });
}
k.loadSprite('room-docks-port', './assets/room-docks-port.jpg');
k.loadSprite('room-docks-away', './assets/room-docks-away.jpg');
k.loadSprite('room-lighthouse-rest', './assets/room-lighthouse-rest.jpg');
k.loadSprite('room-lighthouse-gallery', './assets/room-lighthouse-gallery.jpg');
k.loadSprite('room-whisperpine', './assets/room-whisperpine.jpg');
k.loadSprite('room-moonwell', './assets/room-moonwell.jpg');
k.loadSprite('room-caverns', './assets/room-caverns.jpg');
loadOccluders(k);
k.loadSprite('pickup-glint', './assets/pickup-glint.png');
loadAvatarSprites(k);
loadAnchorSprites(k, ANCHOR_CHARACTERS, ROOM_REGISTRY);
loadFurnitureSprites(k);
k.loadSprite('den-sign-open', './assets/den-sign-open.png');
k.loadSprite('den-sign-closed', './assets/den-sign-closed.png');
k.loadSprite('snowpal', './assets/minigame/snowpal.png');
k.loadSprite('snowball', './assets/minigame/snowball.png');
k.loadSprite('toss-bg', './assets/minigame/toss-bg.png');

// Register the Snowdrift Toss scene (a sibling scene entered/exited via the room ↔ minigame contract).
registerMinigameSnowdrift(k, { reducedMotion: reduceMotion });
registerMinigameBell(k, { reducedMotion: reduceMotion, isMuted: () => Boolean(save.prefs?.muted || k.getVolume?.() === 0) });
registerMinigameBoxes(k, { reducedMotion: reduceMotion });
registerMinigameCocoa(k, { reducedMotion: reduceMotion });
registerMinigameFloe(k, { reducedMotion: reduceMotion, isMuted: () => Boolean(save.prefs?.muted || k.getVolume?.() === 0) });
registerMinigameThaw(k, { reducedMotion: reduceMotion, isMuted: () => Boolean(save.prefs?.muted || k.getVolume?.() === 0) });

/* ------------------------------------------------------------------ *
 * Coin HUD
 * ------------------------------------------------------------------ */
const coinEl = document.getElementById('coin-counter');
function refreshCoins(pulse = false) {
  coinEl.hidden = false;
  coinEl.textContent = `${save.coins} coins`;
  if (pulse && !reduceMotion) {
    coinEl.classList.remove('bump');
    void coinEl.offsetWidth;
    coinEl.classList.add('bump');
  }
}

const coinToastEl = document.getElementById('coin-toast');
let coinToastTimer = null;
function showCoinToast(msg) {
  coinToastEl.textContent = msg;
  coinToastEl.classList.remove('show');
  void coinToastEl.offsetWidth;
  coinToastEl.classList.add('show');
  clearTimeout(coinToastTimer);
  coinToastTimer = setTimeout(() => coinToastEl.classList.remove('show'), 2600);
}

/* ------------------------------------------------------------------ *
 * Dialogue overlay — the index.html #dialogue-overlay, wired minimally
 * (H1: locked-door copy; NPC dialogue can reuse it in later phases).
 * ------------------------------------------------------------------ */
const dialogueUI = createDialogue();
function showDialogue(title, body) {
  dialogueUI.open({ title, name: title, pages: [body ?? ''] });
}

/* ------------------------------------------------------------------ *
 * HUD visibility — the social/map buttons are persistent DOM, so they'd
 * float over (and act on, via stale scene closures) the minigame scene.
 * Hidden on minigame entry, restored on every room entry (H1 review fix).
 * ------------------------------------------------------------------ */
const HUD_BTN_IDS = ['map-btn', 'journal-btn', 'say-btn', 'dressup-btn', 'emote-bar'];
let inMinigame = false;
let escapeLayers = [];
document.addEventListener('keydown', (event) => {
  handleEscape(event, { layers: escapeLayers, inMinigame, doc: document });
});
function setHudVisible(v) {
  for (const id of HUD_BTN_IDS) { const el = document.getElementById(id); if (el) el.hidden = !v; }
  if (devSpeedBtn) devSpeedBtn.hidden = !v || !devMode;
}

/* ------------------------------------------------------------------ *
 * Room scene — parameterized by room id (Engine & World Architecture §3).
 * ------------------------------------------------------------------ */
k.scene('room', (roomId, opts = {}) => {
  const baseRoom = ROOM_REGISTRY[roomId];
  const datedRoom = roomId === 'docks' ? resolveDocksRoom(baseRoom, todayISO)
    : roomId === 'whisperpine' ? resolveWhisperpineRoom(baseRoom, todayISO, save)
      : baseRoom;
  const room = resolveCavernEntrances(datedRoom, save);
  const bf = bodyFactor(room);
  const avatarScale = BASE_AVATAR_SCALE * bf;
  const playerR = PLAYER_RADIUS * bf;
  const pad = playerR - PLAYER_RADIUS;
  buildRoom(k, room);
  const map = roomMapSize(room);
  let camScale = 1;
  const auroraLayer = addAuroraAmbient(k, room, () => save.secrets?.auroraIntensified === true, reduceMotion);
  const isMuted = () => Boolean(save.prefs?.muted || k.getVolume?.() === 0);
  const echoCharacter = characterById('the-echo');
  const echoLayer = addEchoPresence(k, room, echoCharacter?.linePools?.song, reduceMotion);
  if (roomId === 'caverns' && !storyOf(save).echoGreeted) {
    echoLayer?.singNext(echoCharacter?.linePools?.greeting?.[0]);
    storyOf(save).echoGreeted = true;
    persist(save);
  }
  addLighthouseSweep(k, room, reduceMotion);
  addDodgeWisps(k, room, reduceMotion);
  addSnowfall(k, room, reduceMotion);
  fadeIn(k, reduceMotion);

  // Remember where the player is — the map's "You are here" pin reads this (H1).
  save.prefs.lastRoom = roomId;
  if (!save.visitedRooms.includes(roomId)) save.visitedRooms.push(roomId);

  // Back in a room: restore the HUD the minigame hid, and let travel guards relax.
  setHudVisible(true);
  inMinigame = false;
  refreshDevSpeed();

  // In-world markers so the actionable hotspots (shop, minigame) are findable — a small floating
  // pill label, game1's technique. Non-actionable hotspots stay unmarked until they get real props.
  for (const h of room.hotspots ?? []) {
    if (!['minigame', 'shop', 'venue', 'trader', 'telescope', 'logbook'].includes(h.kind)) continue;
    const lw = Math.max(64, (h.label?.length ?? 4) * 9 + 18);
    k.add([k.rect(lw, 22, { radius: 6 }), k.pos(h.x, h.y - 46), k.anchor('center'),
      k.color(k.Color.fromHex('#0d1c2b')), k.opacity(0.82), k.z(100000)]);
    k.add([k.text(h.label ?? '', { size: 12 }), k.pos(h.x, h.y - 46), k.anchor('center'),
      k.color(k.Color.fromHex('#f4f8fc')), k.z(100001)]);
  }

  const catalogById = Object.fromEntries(FURNITURE_CATALOG.map((it) => [it.id, it]));
  const collidePlayer = (pos) => resolveRoomCollision(room, pos, playerR, save.home.placed, catalogById);
  let spawn = room.spawnPoints[opts.spawn] ?? room.spawnPoints.default;
  if (opts.resumePos) {
    const resolved = collidePlayer(opts.resumePos);
    spawn = Math.hypot(resolved.x - opts.resumePos.x, resolved.y - opts.resumePos.y) < 0.5
      ? opts.resumePos : room.spawnPoints.default;
  }
  if (spawn !== opts.resumePos) spawn = { ...spawn, ...collidePlayer(spawn) };
  const avatar = makeAvatarActor(k, save.avatar, spawn, avatarScale);
  const player = avatar.root;
  const petScale = avatarScale / 3;
  const trail = [{ x: spawn.x - 45, y: spawn.y + 16 }, { x: spawn.x, y: spawn.y }];
  const sniffedIds = new Set();
  let petActor = null, penActors = [], petParts = [], petFacing = false;
  let petFrame = -1, perkTime = 0, petAnim = 0, sniffTime = 0;
  const roomCurios = (room.clickables ?? []).filter((prop) => prop.curioId);
  const makePet = (pos, coat, scarf, frame = 0) => {
    const root = k.add([k.pos(pos.x, pos.y), k.z(pos.y), 'snowtail']);
    const parts = [
      root.add([k.sprite('snowtail-body'), k.anchor('bot'), k.scale(petScale), k.color(k.Color.fromHex(PET_COATS[coat])), k.z(0)]),
      root.add([k.sprite('snowtail-scarf'), k.anchor('bot'), k.scale(petScale), k.color(k.Color.fromHex(PET_SCARVES[scarf])), k.z(1)]),
      root.add([k.sprite('snowtail-detail'), k.anchor('bot'), k.scale(petScale), k.z(2)]),
    ];
    syncFrame(parts, frame, false);
    return { root, parts };
  };
  const syncPet = () => {
    if (petActor) { k.destroy(petActor); petActor = null; }
    if (!save.pet) return;
    const actor = makePet(trail[0], save.pet.coat, save.pet.scarf);
    petActor = actor.root;
    petParts = actor.parts;
    petFrame = 0;
  };
  const syncPen = () => {
    for (const actor of penActors) k.destroy(actor.root);
    penActors = [];
    if (roomId !== 'petshop') return;
    Object.keys(PET_COATS).forEach((coat, index) => {
      if (save.pet?.coat === coat) return;
      const pos = { x: 110 + index * 91, y: 698 + (index % 2) * 32 };
      const actor = makePet(pos, coat, ['moss', 'sky', 'berry', 'mustard'][index]);
      penActors.push(actor);
    });
  };
  syncPet();
  syncPen();

  // Story notes are one-time rewards, independent of the daily coin cap.
  const learned = grantMinigameResultNote(save, opts.result);
  if (learned) persist(save);

  // Returning from the minigame: credit the earned coins (re-clamped to today's remaining cap).
  if (opts.coinsEarned > 0) {
    const credited = Math.min(opts.coinsEarned, remainingToday(save, todayISO));
    if (credited > 0) {
      earnCoins(save, credited, 'minigame', []);
      recordCoins(save, todayISO, credited);
      persist(save);
      refreshCoins(true);
      showCoinSparkle(k, player.pos, reduceMotion, bf);
      showCoinToast(`+${credited} coins!`);
    } else {
      showCoinToast('Daily coin cap reached');
    }
  }

  if (learned) showCoinToast(`You learned the ${learned.note[0].toUpperCase() + learned.note.slice(1)} note (${learned.count}/3)`);

  let facing = spawn === opts.resumePos && ['left', 'right', 'up', 'down'].includes(spawn.facing)
    ? spawn.facing : spawn.facing === 'left' ? 'left' : 'down';
  save.prefs.lastPos = snapshotPos(roomId, spawn, facing);
  persist(save);
  snapshotNow = () => {
    save.prefs.lastPos = snapshotPos(roomId, player.pos, facing);
    persist(save);
  };
  let savePosElapsed = 0;
  let moveTarget = null;
  let pending = null;
  let animT = 0;
  let transitioning = false;
  const walkPuffs = createWalkPuffs(k, reduceMotion, bf);
  const changeScene = (go) => {
    if (transitioning) return;
    pending = pendingAction(pending, { type: 'cancel' });
    transitioning = true;
    fadeTo(k, reduceMotion, go);
  };

  const dirGroup = (f) => (f === 'left' || f === 'right' ? 'side' : f);
  const ROW_BASE = { down: 0, side: 4, up: 8 };

  // Dress-up overlay: re-composite the avatar + refresh the coin HUD after any change.
  const dressUp = createDressUp({
    save,
    persist,
    onChange: (s) => { avatar.apply(s.avatar); refreshCoins(); },
  });
  const petPanel = createPetPanel({ save, persist, onChange: () => { syncPet(); syncPen(); } });
  const dressBtn = document.getElementById('dressup-btn');
  if (dressBtn) dressBtn.onclick = () => (dressUp.isOpen() ? dressUp.close() : dressUp.open());
  refreshCoins();

  // NPC crowd — the "it only pretends" fake-multiplayer layer. Ticks and pauses for free, since
  // it's driven from this same k.onUpdate, which KAPLAY simply never calls while paused.
  const spawnConfig = ROOM_SPAWN[roomId];
  const crowd = spawnConfig ? initRoomCrowd(k, roomId, spawnConfig, avatarScale) : null;
  const anchorLayer = spawnRoomAnchors(k, room, ANCHOR_CHARACTERS, reduceMotion);

  // Interaction: nearest hotspot/door/NPC scan → interact prompt → launch. Minigames, shops,
  // venues, newspapers, NPCs, anchors, signs and doors are actionable.
  const hotspotInteractables = (room.hotspots ?? []).map((h) => ({
    id: h.id, pos: { x: h.x, y: h.y }, kind: h.kind, label: h.label,
    prompt: h.prompt, copy: h.copy, lore: h.lore, entryDirection: h.entryDirection,
    interactionRadius: h.kind === 'landmark' ? 300 : undefined,
  }));
  const doorInteractables = (room.doors ?? [])
    .filter((door) => !door.hidden)
    .map((d) => ({
      id: d.id, pos: { x: d.x, y: d.y }, kind: 'door', label: d.label, door: d,
      interactionRadius: d.promptRadius == null ? undefined : d.promptRadius + pad,
    }));
  const interactPrompt = document.getElementById('interact-prompt');
  let nearest = null;
  let autoVenueLatch = null;

  const actionFor = (hit) => {
    if (!hit) return null;
    const gameAction = minigameActionForHotspot(hit.id, save, hit.kind === 'minigame' ? null : hit.kind);
    if (gameAction === 'minigame' || gameAction === 'locked') return gameAction;
    if (hit.kind === 'shop') return 'shop';
    if (hit.kind === 'pet') return 'pet';
    if (hit.kind === 'venue') return 'venue';
    if (hit.kind === 'newspaper' || hit.kind === 'noticeboard') return 'newspaper';
    if (hit.kind === 'landmark') return 'landmark';
    if (hit.kind === 'trader') return 'trader';
    if (hit.kind === 'telescope') return 'telescope';
    if (hit.kind === 'logbook') return 'logbook';
    if (hit.kind === 'echo') return 'echo';
    if (hit.kind === 'character') return 'character';
    if (hit.kind === 'npc') return 'npc';
    if (hit.kind === 'door') return 'door';
    if (hit.kind === 'sign') return 'sign';
    return null;
  };
  function enterVenue(venue) {
    if (!venue) return false;
    autoVenueLatch = venue.id;
    pending = pendingAction(pending, { type: 'cancel' });
    moveTarget = null;
    // A shop walked into through its door opens the shop itself, same as its prompt does.
    if (venue.kind === 'shop') dressUp.open();
    else showDialogue(venue.label, venue.copy ?? 'Warm lights glow behind the frosted windows.');
    return true;
  }
  function enterDoor(door) {
    if (!door || door.locked) return false;
    pending = pendingAction(pending, { type: 'cancel' });
    moveTarget = null;
    if (interactPrompt) interactPrompt.classList.remove('show');
    changeScene(() => k.go('room', door.targetRoom, { spawn: door.targetSpawn ?? arriveSpawnId(roomId) }));
    return true;
  }

  function revealRoomDoor(doorId) {
    const door = (room.doors ?? []).find((entry) => entry.id === doorId);
    if (!door || (!door.hidden && !door.locked)) return door ?? null;
    door.hidden = false;
    door.locked = false;
    const existing = doorInteractables.find((entry) => entry.id === door.id);
    if (existing) existing.door = door;
    else doorInteractables.push({
      id: door.id, pos: { x: door.x, y: door.y }, kind: 'door', label: door.label, door,
      interactionRadius: door.promptRadius == null ? undefined : door.promptRadius + pad,
    });
    showMovePing(k, { x: door.x, y: door.y + 34 }, reduceMotion);
    return door;
  }

  function applyDialogueEffects(effects) {
    const events = [];
    for (const effect of effects) {
      const definition = favorById(effect.favorId);
      if (!definition) continue;
      if (effect.type === 'favor-offer') offerFavor(save, definition, events);
      else if (effect.type === 'favor-start') startFavor(save, definition, events);
    }
    if (events.length) persist(save);
    return events;
  }

  function advanceTrackedFavor(definition, stepId) {
    const events = [];
    if (!definition || !advanceFavor(save, definition, stepId, events)) return null;
    if (events.some((event) => event.type === 'favor-done')) {
      save.favors[definition.id].reportOrder = 1 + Math.max(0,
        ...Object.values(save.favors).map((state) => state.reportOrder ?? 0));
    }
    persist(save);
    return events;
  }

  function showFavorReward(events, copy) {
    const reward = events?.find((event) => event.type === 'coins-earned');
    if (!reward) return false;
    refreshCoins(true);
    showCoinSparkle(k, player.pos, reduceMotion, bf);
    showCoinToast(`+${reward.amount} coins — ${copy}`);
    return true;
  }

  // Walking into an occupied berth is Edda's evidence. The date-resolved room prevents this from
  // advancing on an away day or from seeing the undiscovered map pin.
  if (roomId === 'docks' && !room.docksState?.inPort) {
    const days = nextBargeArrival(todayISO)?.days;
    if (days) showCoinToast(`The berth is empty. The Gull is due ${days === 1 ? 'tomorrow' : `in ${days} days`}.`);
  }
  if (roomId === 'plaza' && resolveDocksRoom(ROOM_REGISTRY.docks, todayISO).docksState?.inPort &&
      favorState(save, WEATHER_BELL_FAVOR.id)?.status === 'done' && storyOf(save).bellChimedOn !== todayISO) {
    storyOf(save).bellChimedOn = todayISO;
    persist(save);
    for (const lane of [0, 1, 2]) k.wait(lane * 0.23, () => playBell(lane, isMuted));
  }
  if (roomId === 'docks' && room.docksState?.inPort) {
    const bargeTip = favorById('edda-tip-barge-arrival');
    if (currentFavorStep(save, bargeTip)?.id === 'witness-barge-in-port') {
      const events = advanceTrackedFavor(bargeTip, 'witness-barge-in-port');
      if (events) showCoinToast('Gull sighted — report the arrival to Edda');
    }
  }

  function openCharacterDialogue(character, startNode) {
    const tree = character?.dialogueTree;
    if (!tree) {
      showDialogue(character?.name, character?.linePools?.greeting?.[0] ?? 'The isle is listening.');
      return;
    }
    const context = () => ({ todayKey: todayISO, favors: save.favors });
    const first = startDialogue(tree, context(), startNode);
    if (!first) return;

    const render = (session) => {
      dialogueUI.open({
        name: character.name,
        subtitle: character.subtitle,
        portraitSrc: character.portraitAsset,
        portraitAlt: `Portrait of ${character.name}`,
        pages: session.pages,
        choices: session.choices.map((choice) => ({ id: choice.id, label: choice.label })),
        onChoice: (choice) => {
          const atFinalPage = { ...session, pageIndex: Math.max(0, session.pages.length - 1) };
          const result = chooseDialogue(tree, atFinalPage, choice.id, context());
          if (!result) return false;
          applyDialogueEffects(result.effects);
          if (result.session.complete) {
            dialogueUI.close();
            return false;
          }
          render(result.session);
          return false;
        },
      });
    };
    render(first);
  }

  function talkToCharacter(character) {
    if (character.id === 'wren') {
      showDialogue(character.name, save.pet
        ? `How’s ${save.pet.name} settling in? Snowtails have a nose for lost things.`
        : character.linePools.greeting[0]);
      return;
    }
    if (character.linePools?.finale?.length && claimFinaleGreeting(save, character.id)) {
      persist(save);
      showDialogue(character.name, character.linePools.finale[0]);
      return;
    }
    if (character.id === 'captain-salka' &&
        currentFavorStep(save, WEATHER_BELL_FAVOR)?.id === 'recover-docks-clapper') {
      openCharacterDialogue(character, 'clapper');
      return;
    }
    if (character.id === 'pat-hocket') {
      const step = currentFavorStep(save, WEATHER_BELL_FAVOR);
      if (step?.id === 'return-to-pat') {
        const events = advanceTrackedFavor(WEATHER_BELL_FAVOR, 'return-to-pat');
        showFavorReward(events, 'Weather Bell assembled!');
        openCharacterDialogue(character, 'completed');
        return;
      }
      const status = favorState(save, WEATHER_BELL_FAVOR.id)?.status;
      const startNode = status === 'offered' ? 'greeting-offered'
        : status === 'done' ? 'completed'
          : step?.id === 'recover-court-coil' ? 'reminder-court'
            : step?.id === 'recover-trail-vane' ? 'reminder-trail'
              : step?.id === 'recover-docks-clapper' ? 'waiting-docks'
                : 'greeting';
      openCharacterDialogue(character, startNode);
      return;
    }
    if (character.id === 'old-maren') {
      const reportable = MAREN_SIGHTING_FAVORS.find((definition) =>
        currentFavorStep(save, definition)?.id === 'report-to-maren');
      if (reportable) {
        const events = advanceTrackedFavor(reportable, 'report-to-maren');
        showFavorReward(events, 'sighting entered in the keeper’s log');
        const reportedNode = reportable.id === 'maren-sighting-vista' ? 'reported-vista'
          : reportable.id === 'maren-sighting-trail' ? 'reported-trail' : 'reported-gull';
        openCharacterDialogue(character, reportedNode);
        return;
      }
      const [vista, trail, gull] = MAREN_SIGHTING_FAVORS;
      const vistaState = favorState(save, vista.id);
      const trailState = favorState(save, trail.id);
      const gullState = favorState(save, gull.id);
      const startNode = !vistaState ? 'offer-vista'
        : vistaState.status === 'offered' ? 'greeting-vista-offered'
          : vistaState.status === 'in-progress' ? 'reminder-vista'
            : !trailState ? 'offer-trail'
              : trailState.status === 'offered' ? 'greeting-trail-offered'
                : trailState.status === 'in-progress' ? 'reminder-trail'
                  : !gullState ? 'offer-gull'
                    : gullState.status === 'offered' ? 'greeting-gull-offered'
                      : gullState.status === 'in-progress' ? 'reminder-gull' : 'completed';
      openCharacterDialogue(character, startNode);
      return;
    }
    if (character.id === 'vesper') {
      const trade = nextVesperHint(save, CURIO_REGISTRY);
      const events = [];
      const hint = claimVesperHint(save, CURIO_REGISTRY, events);
      const greeting = dailyLine(character.linePools.greeting, todayISO, 'vesper-greeting');
      const pages = [greeting];
      if (hint) {
        pages.push(`You show Vesper ${trade.found} stitched Curios. The fox studies every mark before offering one secret.`);
        pages.push(hint.text);
        if (hint.unlocks === 'moonwell') {
          revealRoomDoor('door-moonwell');
          pages.push('Moonlight threads the north pines. The gap is a door now.');
          showCoinToast('Moonwell revealed — the north-pine gap is now a door');
        }
        if (hint.unlocks === 'caverns') {
          revealRoomDoor('door-cavern-crack');
          pages.push("The roots draw back. Far away, Pat's dumbwaiter answers with the same clear note. Both ways below are open.");
          showCoinToast('Hollowfrost opened — root-crack and dumbwaiter unlocked');
        }
        persist(save);
      } else if (trade.complete) {
        pages.push('You have heard every secret Vesper will trade for a stitched page. For now.');
      } else {
        pages.push(`Your Curio Log carries ${trade.found} stitches. Bring ${trade.hint.requiredCurios} and Vesper will trade the next hint.`);
        pages.push(`${trade.remaining} more ${trade.remaining === 1 ? 'Curio' : 'Curios'} should persuade the fox.`);
      }
      dialogueUI.open({
        name: character.name,
        subtitle: character.subtitle,
        portraitSrc: character.portraitAsset,
        portraitAlt: `Portrait of ${character.name}`,
        pages,
      });
      return;
    }
    if (character.id !== 'edda-quill') {
      openCharacterDialogue(character, character.dialogueTree?.start);
      return;
    }
    if (!storyOf(save).eddaHired) {
      storyOf(save).eddaHired = true;
      persist(save);
      openCharacterDialogue(character, 'first-meeting');
      return;
    }
    if (Object.values(save.curios.found).filter(Boolean).length >= 4 &&
        !save.secrets.vesperHints?.length && !storyOf(save).vesperPointerSeen) {
      storyOf(save).vesperPointerSeen = true;
      persist(save);
      openCharacterDialogue(character, 'vesper-pointer');
      return;
    }

    const reportable = EDDA_STORY_TIP_FAVORS.find((definition) =>
      currentFavorStep(save, definition)?.id === 'report-to-edda');
    if (reportable) {
      const events = advanceTrackedFavor(reportable, 'report-to-edda');
      showFavorReward(events, 'story tip filed!');
      openCharacterDialogue(character,
        reportable.id === 'edda-tip-workshop-test' ? 'reported-workshop'
          : reportable.id === 'edda-tip-barge-arrival' ? 'reported-barge' : 'reported');
      return;
    }

    const trailTip = favorById('edda-tip-trail-glint');
    const workshopTip = favorById('edda-tip-workshop-test');
    const bargeTip = favorById('edda-tip-barge-arrival');
    const trailStatus = favorState(save, trailTip.id)?.status;
    const workshopStatus = favorState(save, workshopTip.id)?.status;
    const bargeStatus = favorState(save, bargeTip.id)?.status;
    const startNode = trailStatus === 'offered' ? 'greeting-offered'
      : trailStatus === 'in-progress' ? 'greeting-progress'
        : trailStatus !== 'done' ? 'greeting'
          : workshopStatus === 'offered' ? 'greeting-workshop-offered'
            : workshopStatus === 'in-progress' ? 'greeting-workshop-progress'
              : workshopStatus !== 'done' ? 'greeting-next-tip'
                : bargeStatus === 'offered' ? 'greeting-barge-offered'
                  : bargeStatus === 'in-progress' ? 'greeting-barge-progress'
                    : bargeStatus === 'done' ? 'greeting-done' : 'greeting-barge-lead';
    openCharacterDialogue(character, startNode);
  }

  function doInteract(target = nearest) {
    if (anyOverlayOpen()) return; // 'e' typed into the chat box (or any open modal) must not interact
    const action = actionFor(target);
    if (action === 'minigame') {
      if (interactPrompt) interactPrompt.classList.remove('show'); // hide before leaving the scene
      setHudVisible(false); // persistent DOM buttons must not float over (or act on) the minigame
      inMinigame = true;
      changeScene(() => k.go(minigameForHotspot(target.id).sceneId, { from: roomId }));
    } else if (action === 'shop') {
      dressUp.open();
    } else if (action === 'pet') {
      petPanel.open();
    } else if (action === 'venue') {
      enterVenue(target);
    } else if (action === 'newspaper') {
      newspaperUI.open();
    } else if (action === 'landmark') {
      reactionBurst(k, { x: target.pos.x, y: target.pos.y, line: target.lore }, reduceMotion);
    } else if (action === 'locked') {
      const line = minigameForHotspot(target.id)?.lockedLine;
      if (line) showCoinToast(line);
    } else if (action === 'trader') {
      traderUI.open();
    } else if (action === 'telescope') {
      telescopeUI.open();
    } else if (action === 'logbook') {
      dialogueUI.open({
        name: 'Keeper’s Logbook', subtitle: 'Palefire sighting record',
        pages: lighthouseLogbookPages(save),
      });
    } else if (action === 'echo') {
      if (completeFinale(save)) {
        for (const lane of [0, 1, 2]) k.wait(lane * 0.23, () => playBell(lane, isMuted));
        echoLayer?.singNext(echoCharacter?.linePools?.finale?.[0]);
        persist(save);
        auroraLayer?.refresh();
        showCoinToast('The aurora is loose over Chillmere');
      } else echoLayer?.singNext();
    } else if (action === 'character') {
      talkToCharacter(target.character);
    } else if (action === 'npc') {
      const personaId = target.personaId ??
        crowd?.getRoom().npcs.find((npc) => npc.id === target.id)?.personaId;
      const persona = personaById(personaId);
      showDialogue(persona?.name ?? 'Penguin', LINE_POOLS.AMBIENT[0]?.text ?? '');
    } else if (action === 'door') {
      const d = target.door;
      if (d.locked) { showDialogue(d.label, d.lockedCopy ?? 'Snowed in for now.'); return; }
      enterDoor(d);
    } else if (action === 'sign') {
      save.home.open = !save.home.open;
      persist(save);
      if (signSprite) signSprite.sprite = save.home.open ? 'den-sign-open' : 'den-sign-closed';
      showCoinToast(save.home.open ? 'Den open — visitors welcome!' : 'Den closed.');
    }
  }
  k.onKeyPress('e', () => doInteract());
  if (interactPrompt) interactPrompt.onclick = () => doInteract();

  /* ------------------------------------------------------------------ *
   * Chat & emotes — strictly LOCAL. Player text renders only as their own
   * in-canvas bubble and an sr-only aria-live mirror; it is never sent
   * anywhere (no fetch/postMessage/etc.). Bubbles age on KAPLAY dt, so they
   * freeze with the world under the pause contract.
   * ------------------------------------------------------------------ */
  const playerChat = newChat();
  const chatLive = document.getElementById('chat-live');
  function announce(msg) { if (chatLive) chatLive.textContent = msg; }

  const chatUI = createChat({
    onSay: (text) => {
      if (!text) return;
      addBubble(playerChat, { speaker: 'you', text });
      announce(`You: ${text}`);
    },
  });
  const sayBtn = document.getElementById('say-btn');
  if (sayBtn) sayBtn.onclick = () => (chatUI.isOpen() ? chatUI.close() : chatUI.open());

  // Floating emote symbol above the player + a11y announce (no body-frame animation — Avatar §3).
  function playEmote(id) {
    const sym = k.add([
      k.text(emoteSymbol(id), { size: 14 }), k.pos(player.pos.x, player.pos.y - 84 * bf),
      k.anchor('center'), k.z(100002), k.opacity(1), k.scale(reduceMotion ? 1 : 0.45),
    ]);
    let life = 0;
    sym.onUpdate(() => {
      life += k.dt();
      sym.pos.x = player.pos.x;
      sym.pos.y = player.pos.y - 84 * bf - (reduceMotion ? 0 : life * 30 * bf);
      if (!reduceMotion) {
        const u = Math.min(1, life / 0.24), v = u - 1;
        const s = 0.45 + 0.55 * (1 + 2.70158 * v ** 3 + 1.70158 * v ** 2);
        sym.scale.x = s; sym.scale.y = s;
      }
      sym.opacity = Math.max(0, 1 - life);
      if (life >= 1) k.destroy(sym);
    });
    announce(`You ${id}`);
  }
  const emotes = createEmotes({ onEmote: playEmote });
  // digits typed into the chat box (or with any modal open) must not fire emotes
  emotes.ids.forEach((id, i) => {
    if (i < 9) k.onKeyPress(String(i + 1), () => { if (!anyOverlayOpen()) playEmote(id); });
  });

  /* ---------------------------------------------------------------- *
   * Den decorating (H2) — pure rules in engine/home-editor.js; sprites
   * mirrored by world/furniture.js; tray/catalogue are ui singletons.
   * Canvas owns pick-to-place, click-select and drag-move below.
   * ---------------------------------------------------------------- */
  const isHome = roomId === 'den';
  const furnLayer = isHome ? initFurnitureLayer(k, save.home, avatarScale) : null;
  let pickId = null;   // tray item armed for placement
  let selIdx = -1;     // selected placed-furniture index
  let dragging = false;

  const invList = () =>
    Object.entries(save.furniture)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => ({ id, label: furnitureById(id)?.label ?? id, count: n }));

  function syncEditUI() {
    furnLayer?.sync();
    editMode.refresh();
    if (catalogUI.isOpen()) catalogUI.refresh();
    refreshCoins();
    persist(save);
  }
  const selectPlaced = (idx) => {
    selIdx = idx;
    editMode.setSelected(idx >= 0 ? { label: furnitureById(save.home.placed[idx].id)?.label ?? '' } : null);
  };

  const exitEditMode = () => { editMode.close(); pickId = null; dragging = false; editMode.clearPick(); selectPlaced(-1); };
  const editMode = createEditMode({
    getInventory: invList,
    getPlacedCount: () => save.home.placed.length,
    maxPlaced: MAX_PLACED,
    onSelectItem: (id) => { pickId = id; selectPlaced(-1); },
    onStoreSelected: () => {
      if (selIdx < 0) return;
      if (storeFurn(save.home, save.furniture, selIdx, []).ok) { selectPlaced(-1); syncEditUI(); }
    },
    onFlipSelected: () => { if (selIdx >= 0 && flipFurn(save.home, selIdx, []).ok) syncEditUI(); },
    onOpenCatalog: () => catalogUI.open(),
    onExit: exitEditMode,
  });
  const catalogUI = createCatalog({
    getCoins: () => save.coins,
    getOwnedCount: (id) => save.furniture[id] ?? 0,
    onBuy: (id) => {
      const item = furnitureById(id);
      if (!item || item.rewardOnly || !spendCoins(save, item.price)) return;
      addToInventory(save.furniture, id, []);
      syncEditUI();
    },
  });

  // Canvas press while editing: armed item -> place; otherwise select (and start dragging) a hit.
  function editPress(w) {
    if (pickId) {
      const item = furnitureById(pickId);
      const r = placeFurn(save.home, save.furniture, item, w.x, w.y, room.bounds, MAX_PLACED, [], avatarScale);
      if (r.ok) {
        if ((save.furniture[pickId] ?? 0) <= 0) { pickId = null; editMode.clearPick(); }
        selectPlaced(r.index);
        syncEditUI();
      }
      return;
    }
    const hit = hitTest(save.home, catalogById, w.x, w.y, avatarScale);
    selectPlaced(hit);
    dragging = hit >= 0;
  }
  k.onMouseRelease(() => { if (dragging) { dragging = false; persist(save); } });

  // Keyboard editing path (a11y): arrows nudge one snap step, R flips, Delete stores.
  const nudge = (dx, dy) => {
    if (!editMode.isOpen() || chatUI.isOpen() || selIdx < 0) return;
    const p = save.home.placed[selIdx];
    const item = p && furnitureById(p.id);
    if (item && moveFurn(save.home, selIdx, p.x + dx, p.y + dy, item, room.bounds, [], avatarScale).ok) syncEditUI();
  };
  k.onKeyPress('left', () => nudge(-4 * avatarScale, 0));
  k.onKeyPress('right', () => nudge(4 * avatarScale, 0));
  k.onKeyPress('up', () => nudge(0, -4 * avatarScale));
  k.onKeyPress('down', () => nudge(0, 4 * avatarScale));
  k.onKeyPress('r', () => {
    if (editMode.isOpen() && !chatUI.isOpen() && selIdx >= 0 && flipFurn(save.home, selIdx, []).ok) syncEditUI();
  });
  const storeSelectedKey = () => {
    if (!editMode.isOpen() || chatUI.isOpen() || selIdx < 0) return;
    if (storeFurn(save.home, save.furniture, selIdx, []).ok) { selectPlaced(-1); syncEditUI(); }
  };
  k.onKeyPress('delete', storeSelectedKey);
  k.onKeyPress('backspace', storeSelectedKey);

  /* ---------------------------------------------------------------- *
   * Open House visitors (H3) — the pure scheduler decides WHEN a
   * visit happens (engine/visitors.js); the world layer renders HOW
   * (world/visitor-runtime.js). Tips pay through economy.greetNpc,
   * which already daily-gates +2 per persona.
   * ---------------------------------------------------------------- */
  const signHotspot = isHome ? room.hotspots.find((h) => h.kind === 'sign') : null;
  const signSprite = signHotspot ? k.add([
    k.sprite(save.home.open ? 'den-sign-open' : 'den-sign-closed'),
    k.pos(signHotspot.x, signHotspot.y), k.anchor('center'), k.scale(room.scale), k.z(signHotspot.y),
  ]) : null;
  const visitorSched = isHome ? newVisitorScheduler((Date.now() % 2147483647) | 0) : null;
  const visitorLayer = isHome
    ? initVisitorLayer(k, { scale: avatarScale, doorPos: { x: 720, y: 800 }, getPlaced: () => save.home.placed })
    : null;
  const visitorPersonaIds = ROSTER.map((p) => p.id);
  k.onSceneLeave(() => {
    snapshotNow = null;
    visitorLayer?.clear();
  });

  // Trail pickups (H4) — walk-over coin glints, +1 each, daily-gated per id via
  // economy.collectPickup (the last of the S2 economy fns to go live). Already-collected
  // glints simply don't spawn today.
  const pickupObjs = [];
  for (const p of room.pickups ?? []) {
    if (save.pickupsCollectedOn[p.id] === todayISO) continue;
    const obj = k.add([k.sprite('pickup-glint'), k.pos(p.x, p.y), k.anchor('center'),
      k.scale(room.scale), k.z(p.y), 'pickup']);
    pickupObjs.push({ id: p.id, obj });
  }
  const trailTip = favorById('edda-tip-trail-glint');
  if (roomId === 'trail' && pickupObjs.length === 0 && room.pickups?.length &&
      currentFavorStep(save, trailTip)?.id === 'witness-trail-glint') {
    const spot = room.pickups[0];
    const obj = k.add([k.sprite('pickup-glint'), k.pos(spot.x, spot.y), k.anchor('center'),
      k.scale(room.scale), k.z(spot.y), 'pickup']);
    pickupObjs.push({ id: 'story-trail-glint', obj, story: true });
  }

  // Island-map travel (H1) — the ui singleton renders pins from content/map.js; the pure
  // engine/travel.js guard decides legality so the rules stay testable headless.
  const mapUI = createMap({
    getCurrent: () => roomId,
    isDiscovered: (target) => save.visitedRooms.includes(target),
    onTravel: (target) => {
      // frozen:false is correct (the map closed itself before calling back); inMinigame is the
      // real module-level flag so a stale scene closure can never travel out of a running game.
      const node = nodeByRoom(target);
      const discoveredNode = discoveredTravelNode(node, save.visitedRooms);
      const res = canTravel({ frozen: false, inMinigame, currentRoomId: roomId }, discoveredNode);
      if (!res.ok) return;
      if (interactPrompt) interactPrompt.classList.remove('show');
      changeScene(() => k.go('room', target, { spawn: 'fromMap' }));
    },
  });
  const journalUI = createJournal({
    registry: CURIO_REGISTRY,
    getState: () => save.curios,
    getRoomLabel: (id) => ROOM_REGISTRY[id]?.title ?? id,
    getSave: () => save,
  });
  const newspaperUI = createNewspaper({
    getIssue: () => chirperIssueForDate(todayISO),
    getSave: () => save,
  });
  const traderUI = createTraderStall({
    getStock: () => room.docksState?.inPort ? salkaStockForDate(todayISO) : [],
    getCoins: () => save.coins,
    isOwned: (itemId) => save.ownedItems.includes(itemId),
    onBuy: (item) => {
      const events = [];
      if (!unlockItem(save, item.id, item.price, events)) {
        return { ok: false, message: `You need ${item.price - save.coins} more coins.` };
      }
      equipItem(save, item.slot, item.id, events);
      persist(save);
      avatar.apply(save.avatar);
      refreshCoins(true);
      return { ok: true, message: `${item.label} added and equipped.` };
    },
  });
  const telescopeUI = createTelescope({
    getVista: () => telescopeVistaForDate(todayISO),
    onView: (vista) => {
      const vistaFavor = favorById('maren-sighting-vista');
      if (currentFavorStep(save, vistaFavor)?.id === 'view-telescope-vista') {
        const events = advanceTrackedFavor(vistaFavor, 'view-telescope-vista');
        if (events) showCoinToast('Vista recorded — report what stayed with you to Old Maren');
      }
      const gullFavor = favorById('maren-sighting-gull');
      if (vista.id === 'salka-at-sea' && currentFavorStep(save, gullFavor)?.id === 'spot-salka-at-sea') {
        const events = advanceTrackedFavor(gullFavor, 'spot-salka-at-sea');
        if (events) showCoinToast('The Gull sighted — report Salka’s course to Old Maren');
      }
    },
  });
  const anyOverlayOpen = () =>
    transitioning || dressUp.isOpen() || chatUI.isOpen() || mapUI.isOpen() || journalUI.isOpen() ||
    newspaperUI.isOpen() || dialogueUI.isOpen() || traderUI.isOpen() || telescopeUI.isOpen() || petPanel.isOpen() ||
    editMode.isOpen() || catalogUI.isOpen();
  escapeLayers = [catalogUI, dialogueUI, chatUI, dressUp, petPanel, traderUI, telescopeUI, newspaperUI, journalUI, mapUI,
    { isOpen: editMode.isOpen, close: exitEditMode }];
  if (!storyOf(save).introSeen) journalUI.openIntro(() => {
    storyOf(save).introSeen = true;
    persist(save);
  });
  const mapBtn = document.getElementById('map-btn');
  if (mapBtn) mapBtn.onclick = () => { if (mapUI.isOpen()) mapUI.close(); else if (!anyOverlayOpen()) mapUI.open(); };
  k.onKeyPress('m', () => { if (!anyOverlayOpen()) mapUI.open(); });
  const journalBtn = document.getElementById('journal-btn');
  if (journalBtn) journalBtn.onclick = () => {
    if (journalUI.isOpen()) journalUI.close();
    else if (!anyOverlayOpen()) journalUI.open();
  };
  k.onKeyPress('j', () => { if (!anyOverlayOpen()) journalUI.open(); });

  // Props share the scene's single mouse path with characters and hotspots.
  // touchToMouse synthesizes that path for taps.
  const clickableLayer = spawnClickables(k, {
    props: (room.clickables ?? []).map((prop) => prop.id === 'weather-bell-test'
      ? { ...prop, get line() {
        return favorState(save, WEATHER_BELL_FAVOR.id)?.status === 'done' ? prop.repairedLine : prop.line;
      } } : prop),
    anyOverlayOpen,
    reducedMotion: reduceMotion,
    listen: false,
    isEnabled: (prop) => {
      if (prop.id === 'weather-bell-test' && minigameActionForHotspot('weather-bell', save) === 'minigame') return false;
      if (!prop.onlyWhenFavorStep) return true;
      const link = prop.favorStep;
      const definition = favorById(link?.favorId);
      return Boolean(definition && currentFavorStep(save, definition)?.id === link.stepId);
    },
    onReaction: (prop) => {
      if (roomId === 'caverns' && prop.reaction === 'chime') echoLayer?.singNext();
      const link = prop.favorStep;
      if (!link) return;
      const definition = favorById(link.favorId);
      const events = advanceTrackedFavor(definition, link.stepId);
      if (!events) return;
      if (!showFavorReward(events, definition.title)) {
        showCoinToast(link.successText ?? `${definition.title}: ${link.stepId}`);
      }
    },
    onCurio: (curioId) => {
      const events = [];
      if (!discoverCurio(save, CURIO_REGISTRY, curioId, events)) return;
      const isleComplete = claimIsleCompletionReward(save, CURIO_REGISTRY, events);
      persist(save);
      journalUI.refresh();
      const coinEvent = events.find((event) => event.type === 'coins-earned');
      if (coinEvent) refreshCoins(true);
      const curio = curioById(CURIO_REGISTRY, curioId);
      if (isleComplete) {
        dressUp.render();
        syncEditUI();
        showCoinToast('Isle complete — Echoglass Lantern and den trophy earned');
        return;
      }
      showCoinToast(coinEvent
        ? `${curio?.label ?? 'Curio'} found — room complete! +${coinEvent.amount} coins`
        : `Curio found: ${curio?.label ?? 'new discovery'}`);
    },
  });

  // Decorate button — den-only (kept out of HUD_BTN_IDS so setHudVisible can't unhide it elsewhere).
  const editBtn = document.getElementById('edit-btn');
  if (editBtn) {
    editBtn.hidden = !isHome;
    editBtn.onclick = () => { if (isHome && !anyOverlayOpen()) { selectPlaced(-1); editMode.open(); } };
  }

  // Player speech bubble — recreated only when the visible bubble changes, opacity tracks its fade.
  let curBubbleId = null;
  let bubbleObjs = null;
  let bubblePopT = 0;
  function clearPlayerBubble() {
    if (bubbleObjs) { for (const obj of Object.values(bubbleObjs)) k.destroy(obj); bubbleObjs = null; }
    curBubbleId = null;
  }
  function renderPlayerBubble() {
    const list = activeChat(playerChat);
    const top = list.length ? list[list.length - 1] : null;
    if (!top) { clearPlayerBubble(); return; }
    if (top.id !== curBubbleId) {
      clearPlayerBubble();
      const w = Math.min(180, Math.max(48, top.text.length * 6 + 16));
      const rim = player.add([k.rect(w + 4, 26, { radius: 9 }), k.pos(0, -78 * bf), k.anchor('center'),
        k.color(k.Color.fromHex('#3b8fb8')), k.opacity(0.82), k.scale(reduceMotion ? 1 : 0.82), k.z(99997)]);
      const bg = player.add([k.rect(w, 22, { radius: 7 }), k.pos(0, -78 * bf), k.anchor('center'),
        k.color(k.Color.fromHex('#eaf7ff')), k.opacity(0.96), k.scale(reduceMotion ? 1 : 0.82), k.z(99998)]);
      const tail = player.add([k.text('▼', { size: 11 }), k.pos(0, -64 * bf), k.anchor('center'),
        k.color(k.Color.fromHex('#eaf7ff')), k.scale(reduceMotion ? 1 : 0.82), k.z(99998)]);
      const txt = player.add([k.text(top.text, { size: 9, width: w - 10 }), k.pos(0, -78 * bf), k.anchor('center'),
        k.color(k.Color.fromHex('#122a42')), k.scale(reduceMotion ? 1 : 0.82), k.z(99999)]);
      bubbleObjs = { rim, bg, tail, txt }; curBubbleId = top.id; bubblePopT = 0;
    }
    bubblePopT += Math.min(k.dt(), 0.05);
    const s = reduceMotion ? 1 : Math.min(1, 0.82 + bubblePopT * 1.35);
    bubbleObjs.rim.scale.x = bubbleObjs.rim.scale.y = s;
    bubbleObjs.bg.scale.x = bubbleObjs.bg.scale.y = s;
    bubbleObjs.tail.scale.x = bubbleObjs.tail.scale.y = s;
    bubbleObjs.txt.scale.x = bubbleObjs.txt.scale.y = s;
    bubbleObjs.rim.opacity = 0.82 * top.alpha;
    bubbleObjs.bg.opacity = 0.95 * top.alpha;
    bubbleObjs.tail.opacity = top.alpha;
    bubbleObjs.txt.opacity = top.alpha;
  }

  // Movement input is ignored while ANY overlay is open. Edit mode instead routes
  // canvas presses to the furniture editor (the tray is non-modal by design).
  const cancelPending = () => { pending = pendingAction(pending, { type: 'cancel' }); };
  document.addEventListener('pointerdown', cancelPending, true);
  k.onSceneLeave(() => document.removeEventListener('pointerdown', cancelPending, true));
  k.onMousePress(() => {
    pending = pendingAction(pending, { type: 'cancel' });
    const point = k.toWorld(k.mousePos());
    if (editMode.isOpen() && !catalogUI.isOpen()) { editPress(point); return; }
    if (anyOverlayOpen()) return;

    const prop = clickableLayer.hit(point);
    const anchor = !prop && anchorLayer.hitAt(point);
    const npc = !prop && !anchor && crowd?.hitAt(point);
    const npcTarget = npc?.personaId === 'chowder' && storyOf(save).finaleSeen
      ? { id: 'chowder-talk', pos: npc.pos, kind: 'character', label: 'Chowder',
        character: CHOWDER_CHARACTER, npcId: npc.id }
      : npc ? { id: npc.id, pos: npc.pos, kind: 'npc', personaId: npc.personaId, npcId: npc.id } : null;
    const worldTarget = !prop && (anchor || npcTarget ||
      [...doorInteractables, ...hotspotInteractables].reverse().find((candidate) => {
        if (!actionFor(candidate)) return false;
        if (candidate.id === 'weather-bell' &&
          minigameActionForHotspot(candidate.id, save) === 'minigame') {
          return Math.abs(point.x - candidate.pos.x) <= 105 &&
            Math.abs(point.y - candidate.pos.y) <= 105;
        }
        return Math.abs(point.x - candidate.pos.x) <= 24 &&
          Math.abs(point.y - candidate.pos.y) <= 24;
      }));
    const target = prop
      ? { kind: 'prop', pos: { x: prop.x, y: prop.y }, clickPoint: point }
      : worldTarget ? { kind: 'interaction', pos: worldTarget.pos, hit: worldTarget } : null;
    if (!target) {
      moveTarget = collidePlayer(point);
      showMovePing(k, moveTarget, reduceMotion);
      return;
    }
    const range = prop ? 120 + pad : Math.min(INTERACT_R + pad,
      worldTarget.interactionRadius ?? INTERACT_R + pad);
    const dist = Math.hypot(player.pos.x - target.pos.x, player.pos.y - target.pos.y);
    if (clickDecision({ dist, range }) === 'act') {
      moveTarget = null;
      if (prop) clickableLayer.trigger(target.clickPoint);
      else doInteract(worldTarget);
      return;
    }
    pending = pendingAction(pending, { type: 'set', target: { ...target, range } });
    moveTarget = target.pos;
    showMovePing(k, moveTarget, reduceMotion);
  });

  k.onUpdate(() => {
    const dt = Math.min(k.dt(), 0.05); // defensive clamp against tab-switch spikes
    const frozen = anyOverlayOpen();
    if (frozen) pending = pendingAction(pending, { type: 'cancel' });

    // Drag-move a selected furniture piece while the mouse stays down (edit mode only).
    if (dragging && editMode.isOpen() && selIdx >= 0 && k.isMouseDown()) {
      const w = k.toWorld(k.mousePos());
      const p = save.home.placed[selIdx];
      const item = p && furnitureById(p.id);
      if (item && moveFurn(save.home, selIdx, w.x, w.y, item, room.bounds, [], avatarScale).ok) furnLayer?.sync();
    }
    const keys = frozen ? {} : {
      left: k.isKeyDown('left') || k.isKeyDown('a'),
      right: k.isKeyDown('right') || k.isKeyDown('d'),
      up: k.isKeyDown('up') || k.isKeyDown('w'),
      down: k.isKeyDown('down') || k.isKeyDown('s'),
    };
    const { dxPx, dyPx, moving, arrived, keysCancelTarget } =
      resolveMoveVector({ keys, moveTarget: frozen ? null : moveTarget, pos: player.pos, dt,
        speed: SPEED * Math.sqrt(bf) * devSpeed });

    if (keysCancelTarget) {
      moveTarget = null;
      pending = pendingAction(pending, { type: 'cancel' });
    }
    if (arrived) moveTarget = null;

    let next = { x: player.pos.x + dxPx, y: player.pos.y + dyPx };
    next = collidePlayer(next);
    player.pos.x = next.x;
    player.pos.y = next.y;

    if (pending) {
      if (pending.hit?.npcId) {
        const live = crowd?.getRoom().npcs.find((npc) => npc.id === pending.hit.npcId);
        if (live) {
          pending.hit.pos = live.pos;
          pending.pos = live.pos;
          moveTarget = live.pos;
        } else pending = pendingAction(pending, { type: 'cancel' });
      }
      if (pending) {
        const dist = Math.hypot(player.pos.x - pending.pos.x, player.pos.y - pending.pos.y);
        const result = advancePendingAction(pending, dist, pending.range);
        pending = result.pending;
        if (result.action) {
          moveTarget = null;
          if (result.action.kind === 'prop') clickableLayer.trigger(result.action.clickPoint);
          else doInteract(result.action.hit);
          if (anyOverlayOpen()) return;
        }
      }
    }

    const autoDoor = findAutoEnterDoor(
      next,
      { x: dxPx, y: dyPx },
      room.doors ?? [],
      room.bounds,
      AUTO_DOOR_R,
      pad,
    );
    if (autoDoor) { enterDoor(autoDoor); return; }

    const latchedVenue = autoVenueLatch
      ? hotspotInteractables.find(h => h.id === autoVenueLatch)
      : null;
    if (latchedVenue && Math.hypot(latchedVenue.pos.x - next.x, latchedVenue.pos.y - next.y) > AUTO_VENUE_RESET_R + pad) {
      autoVenueLatch = null;
    }
    const autoVenue = findAutoEnterVenue(
      next,
      { x: dxPx, y: dyPx },
      hotspotInteractables,
      AUTO_VENUE_R + pad,
    );
    if (autoVenue && autoVenue.id !== autoVenueLatch) { enterVenue(autoVenue); return; }

    facing = resolveFacing(dxPx, dyPx, facing);
    savePosElapsed += dt;
    if (savePosElapsed >= 2) {
      savePosElapsed = 0;
      if (movedEnough(player.pos, save.prefs.lastPos)) {
        save.prefs.lastPos = snapshotPos(roomId, player.pos, facing);
        persist(save);
      }
    }
    animT += dt;
    const walkFrame = moving ? Math.floor(animT * 8) % 4 : 0;
    syncFrame(avatar.parts, ROW_BASE[dirGroup(facing)] + walkFrame, facing === 'left');

    player.z = player.pos.y; // y-sort, same as game1
    petAnim += dt;
    if (petActor) {
      const last = trail[trail.length - 1];
      if (Math.hypot(player.pos.x - last.x, player.pos.y - last.y) > 0.5)
        trail.push({ x: player.pos.x, y: player.pos.y });
      let trailLength = 0;
      for (let i = trail.length - 1; i > 0; i--) {
        trailLength += Math.hypot(trail[i].x - trail[i - 1].x, trail[i].y - trail[i - 1].y);
        if (trailLength > 180) { trail.splice(0, i - 1); break; }
      }
      perkTime = Math.max(0, perkTime - dt);
      sniffTime += dt;
      if (!perkTime) {
        const target = followStep(trail, 55);
        const stepX = target.x - petActor.pos.x;
        petFacing = Math.abs(stepX) > 0.5 ? stepX < 0 : petFacing;
        petActor.pos.x = target.x;
        petActor.pos.y = target.y;
        if (sniffTime >= 0.3) {
          sniffTime = 0;
          const id = sniff(petActor.pos, roomCurios, save.curios.found, sniffedIds, 110 * bf);
          if (id) {
            sniffedIds.add(id);
            const curio = roomCurios.find((prop) => prop.curioId === id);
            petFacing = curio.x < petActor.pos.x;
            perkTime = 1.2;
            if (!reduceMotion) for (let i = 0; i < 4; i++) {
              const side = petFacing ? -1 : 1;
              const puff = k.add([k.rect(3, 3), k.pos(petActor.pos.x + side * (18 + i * 9),
                petActor.pos.y - 25 - (i % 2) * 9), k.color(k.Color.fromHex('#f4f8fb')),
                k.opacity(0.9), k.z(petActor.pos.y + 1)]);
              k.wait(0.7, () => k.destroy(puff));
            }
          }
        }
      }
      const frame = perkTime ? 3 : moving && !frozen ? 1 + Math.floor(petAnim * 6) % 2 : 0;
      syncFrame(petParts, frame, petFacing);
      petFrame = frame;
      petActor.z = petActor.pos.y;
    }
    if (roomId === 'petshop' && !reduceMotion) for (const [index, actor] of penActors.entries()) {
      syncFrame(actor.parts, Math.floor((petAnim + index * 0.7) / 1.6) % 2 ? 5 : 0, false);
    }
    walkPuffs.tick(dt, moving && !frozen, player.pos);

    // Walk-over pickup collection (H4) — squared-distance check, ~one glint radius.
    for (let i = pickupObjs.length - 1; i >= 0; i--) {
      const p = pickupObjs[i];
      const pdx = player.pos.x - p.obj.pos.x;
      const pdy = player.pos.y - p.obj.pos.y;
      if (pdx * pdx + pdy * pdy < (40 + pad) ** 2) {
        if (p.story) {
          if (advanceTrackedFavor(trailTip, 'witness-trail-glint'))
            showCoinToast('Story tip witnessed — report to Edda');
          k.destroy(p.obj);
          pickupObjs.splice(i, 1);
          continue;
        }
        if (collectPickup(save, p.id, todayISO, [])) {
          const trailTip = favorById('edda-tip-trail-glint');
          const witnessed = currentFavorStep(save, trailTip)?.id === 'witness-trail-glint'
            && advanceFavor(save, trailTip, 'witness-trail-glint', []);
          refreshCoins(true);
          persist(save);
          showCoinSparkle(k, p.obj.pos, reduceMotion);
          showCoinToast(witnessed ? 'Story tip witnessed — report to Edda!' : '+1 coin!');
        }
        k.destroy(p.obj);
        pickupObjs.splice(i, 1);
      }
    }

    // Clamped to the painted map, so no window or fullscreen size ever shows past its edge.
    const cam = clampCamPos(computeCamPos(player.pos), k.width(), k.height(), camScale, map.w, map.h);
    k.setCamPos(cam.x, cam.y);

    // Age + render the player's local speech bubbles.
    tickChat(playerChat, dt * 1000);
    renderPlayerBubble();

    // Open House visitors (H3) — dt-gated, so the OS pause contract holds for free.
    if (visitorSched) {
      const vev = [];
      tickVisitors(visitorSched, dt * 1000, {
        eligible: save.home.open && !anyOverlayOpen(),
        personaIds: visitorPersonaIds,
        placedCount: save.home.placed.length,
      }, vev);
      for (const e of vev) {
        if (e.type === 'visit-tip') { // economy-only event — never forwarded to the render layer
          if (greetNpc(save, e.personaId, todayISO, [])) {
            refreshCoins(true);
            persist(save);
            showCoinSparkle(k, player.pos, reduceMotion, bf);
            showCoinToast('+2 coins — visitor tip!');
          }
          continue;
        }
        // a cut visit walks out like a normal departure — the layer only knows 'visit-leaving'
        visitorLayer.handle(e.type === 'visit-cut' ? { ...e, type: 'visit-leaving' } : e);
      }
      visitorLayer.tick(dt);
    }

    // Nearest actionable hotspot, door, or character for the E-key prompt.
    const liveNpcs = crowd ? crowd.getRoom().npcs : [];
    const chowder = liveNpcs.find((npc) => npc.personaId === 'chowder');
    const chowderInteractables = chowder && storyOf(save).finaleSeen
      ? [{ id: 'chowder-talk', pos: chowder.pos, kind: 'character', label: 'Chowder',
        character: CHOWDER_CHARACTER }] : [];
    nearest = findNearestInteractable(
      player.pos,
      mergeInteractables(hotspotInteractables.concat(doorInteractables, anchorLayer.interactables,
        chowderInteractables), liveNpcs),
      INTERACT_R + pad,
      { isActionable: (c) => actionFor(c) !== null },
    );
    const action = actionFor(nearest);
    if (interactPrompt) {
      if (action && !frozen) {
        interactPrompt.textContent =
          action === 'minigame' ? `▶ Play ${nearest.label ?? 'game'}` :
          action === 'locked' ? `${nearest.label} (sealed)` :
          action === 'shop' ? '👕 Dress Up' :
          action === 'venue' ? `🏪 ${nearest.prompt ?? `Visit ${nearest.label}`}` :
          action === 'newspaper' ? `📰 ${nearest.prompt ?? `Read ${nearest.label}`}` :
          action === 'landmark' ? `Look at ${nearest.label}` :
          action === 'telescope' ? `🔭 ${nearest.prompt ?? 'Look through the telescope'}` :
          action === 'logbook' ? `📖 ${nearest.prompt ?? 'Read the logbook'}` :
          action === 'echo' ? `♪ ${nearest.prompt ?? 'Listen for The Echo'}` :
          action === 'character' ? `💬 Talk to ${nearest.label}` :
          action === 'npc' ? `💬 Talk to ${personaById(liveNpcs.find((npc) => npc.id === nearest.id)?.personaId)?.name ?? 'Penguin'}` :
          action === 'sign' ? (save.home.open ? '🪧 Close your den' : '🪧 Open your den') :
          nearest.door?.locked ? `🔒 ${nearest.label}` : `🚪 ${nearest.label}`;
        interactPrompt.classList.add('show');
      } else {
        interactPrompt.classList.remove('show');
      }
    }
  });

  function fitCam() {
    camScale = fitCamScale(k.width(), k.height(), map.w, map.h);
    k.setCamScale(k.vec2(camScale));
  }
  fitCam();
  k.onResize(fitCam);
});

const resume = resumeTarget(save, ROOM_REGISTRY);
k.go('room', resume.roomId, { resumePos: resume.pos });
