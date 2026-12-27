// Rusty Trail — countryside farm-moped trials inside DominikOS.
// Physics in engine.ts, painted canvas in scene.ts.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useOSStore } from '../../store/osStore';
import { useSystem } from '../../context/SystemContext';
import { useGameLoop } from '../../hooks/useGameLoop';
import { ownsShortcut, useProgramVisible } from '../../hooks/useProgramVisible';
import { canvasDpr } from '../../hooks/canvasDpr';
import { ac, noise, sweep, tone } from '../../sound';
import {
  BELL_COUNT,
  TRACKS,
  createRide,
  formatRideTime,
  restartRide,
  stepRide,
  type BikeEvent,
  type BikeState,
  type RideInput,
  type RidePhase,
} from './engine';
import {
  createTrailFx,
  drawRustyTrailScene,
  resetTrailFx,
  spawnTrailEvents,
  stepTrailFx,
  type TrailFxState,
} from './scene';
import './rustytrail.css';

const STORAGE_KEY = 'dmos.v1.rustytrail';
const BELL_CHIME_NOTES = [587.33, 659.25, 783.99, 880.0, 1046.5] as const;

type TouchZone = 'leanLeft' | 'leanRight' | 'turn' | 'brake' | 'gas';

interface SavedStore {
  bestTimes: Record<string, number>;
}

function loadSavedTimes(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<SavedStore> | null;
    if (!raw || typeof raw !== 'object' || !raw.bestTimes || typeof raw.bestTimes !== 'object') {
      return {};
    }
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw.bestTimes)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveBestTimes(bestTimes: Record<string, number>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ bestTimes }));
  } catch {
    /* private mode or full storage */
  }
}

interface ScheduledCancel {
  cancel: () => void;
  until: number;
}

function pushSoundCancel(
  cancels: ScheduledCancel[],
  cancel: () => void,
  atSec: number,
  durSec: number,
  nowMs: number,
): void {
  cancels.push({ cancel, until: nowMs + (atSec + durSec + 0.12) * 1000 });
}

function playTrailEventSound(ev: BikeEvent, cancels: ScheduledCancel[]): void {
  const nowMs = performance.now();
  let write = 0;
  for (let i = 0; i < cancels.length; i++) {
    if (cancels[i].until > nowMs) {
      cancels[write++] = cancels[i];
    }
  }
  cancels.length = write;

  switch (ev.type) {
    case 'start':
      pushSoundCancel(cancels, sweep(0, 95, 195, 0.1, 0.036, 'sawtooth'), 0, 0.1, nowMs);
      break;
    case 'bell': {
      const f = BELL_CHIME_NOTES[Math.min(BELL_CHIME_NOTES.length - 1, Math.max(0, ev.collected - 1))];
      pushSoundCancel(cancels, tone(0, f, 0.28, 0.065, 'triangle'), 0, 0.28, nowMs);
      pushSoundCancel(cancels, tone(0.01, f * 2.4, 0.18, 0.024, 'sine'), 0.01, 0.18, nowMs);
      break;
    }
    case 'gate_open':
      pushSoundCancel(cancels, tone(0, 523.25, 0.16, 0.055, 'triangle'), 0, 0.16, nowMs);
      pushSoundCancel(cancels, tone(0.08, 659.25, 0.18, 0.055, 'triangle'), 0.08, 0.18, nowMs);
      pushSoundCancel(cancels, tone(0.16, 783.99, 0.28, 0.06, 'triangle'), 0.16, 0.28, nowMs);
      pushSoundCancel(cancels, noise(0, 0.04, 0.035, 1300, 'bandpass', 2.2), 0, 0.04, nowMs);
      break;
    case 'land':
      pushSoundCancel(cancels, sweep(0, 128, 46, 0.09, 0.035 + ev.intensity * 0.04, 'triangle'), 0, 0.09, nowMs);
      pushSoundCancel(cancels, noise(0, 0.05, 0.024 * ev.intensity, 420, 'lowpass', 1.1), 0, 0.05, nowMs);
      break;
    case 'turn':
      pushSoundCancel(cancels, tone(0, 680, 0.045, 0.032, 'square'), 0, 0.045, nowMs);
      pushSoundCancel(cancels, noise(0, 0.025, 0.028, 1800, 'bandpass', 3.0), 0, 0.025, nowMs);
      break;
    case 'crash':
      pushSoundCancel(cancels, sweep(0, 185, 58, 0.18, 0.075, 'triangle'), 0, 0.18, nowMs);
      pushSoundCancel(cancels, noise(0, 0.09, 0.05, 500, 'lowpass', 1.2), 0, 0.09, nowMs);
      break;
    case 'finish':
      pushSoundCancel(cancels, tone(0, 523.25, 0.16, 0.055, 'triangle'), 0, 0.16, nowMs);
      pushSoundCancel(cancels, tone(0.1, 659.25, 0.16, 0.055, 'triangle'), 0.1, 0.16, nowMs);
      pushSoundCancel(cancels, tone(0.2, 783.99, 0.18, 0.06, 'triangle'), 0.2, 0.18, nowMs);
      pushSoundCancel(cancels, tone(0.3, 1046.5, 0.36, 0.07, 'triangle'), 0.3, 0.36, nowMs);
      break;
    default:
      break;
  }
}

interface MopedEngineVoice {
  update: (rpm: number, audible: boolean) => void;
  dispose: () => void;
}

function createMopedVoice(): MopedEngineVoice | null {
  const a = ac();
  if (!a) return null;

  const osc = a.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.value = 46;

  const filter = a.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 260;
  filter.Q.value = 1.6;

  const sputterGain = a.createGain();
  sputterGain.gain.value = 0.78;

  const lfo = a.createOscillator();
  lfo.type = 'triangle';
  lfo.frequency.value = 11;

  const lfoDepth = a.createGain();
  lfoDepth.gain.value = 0.22;

  const master = a.createGain();
  master.gain.value = 0;

  lfo.connect(lfoDepth).connect(sputterGain.gain);
  osc.connect(filter).connect(sputterGain).connect(master).connect(a.destination);

  osc.start();
  lfo.start();

  let disposed = false;

  return {
    update(rpm: number, audible: boolean) {
      if (disposed) return;
      const now = a.currentTime;
      if (!audible) {
        master.gain.setTargetAtTime(0, now, 0.03);
        return;
      }
      const r = Math.max(0.1, Math.min(1, rpm));
      osc.frequency.setTargetAtTime(36 + r * 68, now, 0.04);
      filter.frequency.setTargetAtTime(200 + r * 620, now, 0.04);
      lfo.frequency.setTargetAtTime(8 + r * 22, now, 0.04);
      master.gain.setTargetAtTime(Math.min(0.045, 0.015 + r * 0.028), now, 0.045);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      try {
        master.gain.cancelScheduledValues(0);
        master.gain.value = 0;
        osc.stop();
        lfo.stop();
        osc.disconnect();
        lfo.disconnect();
        lfoDepth.disconnect();
        filter.disconnect();
        sputterGain.disconnect();
        master.disconnect();
      } catch {
        /* already stopped */
      }
    },
  };
}

interface HudState {
  trackIndex: number;
  phase: RidePhase;
  bellsCollected: number;
  gateOpen: boolean;
  timeSec: number;
  /** Bells still missing while the rider is at the gate or past it, else 0. */
  gateShort: number;
}

function hudOf(s: BikeState): HudState {
  return {
    trackIndex: s.trackIndex,
    phase: s.phase,
    bellsCollected: s.bellsCollected,
    gateOpen: s.gateOpen,
    timeSec: s.timeSec,
    gateShort: !s.gateOpen && s.frame.x > s.track.gate.x - 8 ? BELL_COUNT - s.bellsCollected : 0,
  };
}

function BellIcon({ lit }: { lit: boolean }) {
  return (
    <svg
      className="rt-bell-svg"
      viewBox="0 0 20 20"
      width="16"
      height="16"
      aria-hidden="true"
      data-lit={lit || undefined}
    >
      <circle cx="10" cy="3.2" r="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M6.4 7.2C6.4 5.2 8 4.2 10 4.2C12 4.2 13.6 5.2 13.6 7.2C13.9 10.2 15.1 12.1 16.5 13.8H3.5C4.9 12.1 6.1 10.2 6.4 7.2Z"
        fill={lit ? '#e5aa32' : 'rgba(130, 102, 70, 0.22)'}
        stroke="#261d17"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="10" cy="15.5" r="1.6" fill={lit ? '#9b6918' : '#7b6854'} stroke="#261d17" strokeWidth="1.1" />
    </svg>
  );
}

export default function RustyTrailApp({ windowId }: { windowId: string }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const againBtnRef = useRef<HTMLButtonElement>(null);

  const rideRef = useRef<BikeState>();
  if (!rideRef.current) rideRef.current = createRide(0);
  const fxRef = useRef<TrailFxState>();
  if (!fxRef.current) {
    fxRef.current = createTrailFx();
    resetTrailFx(fxRef.current, rideRef.current);
  }

  const eventsRef = useRef<BikeEvent[]>([]);
  const keysRef = useRef({ gas: false, brake: false, leanLeft: false, leanRight: false });
  const turnQueuedRef = useRef(false);
  const touchPointersRef = useRef(new Map<number, TouchZone>());
  const rideInputScratchRef = useRef<RideInput>({
    gas: false,
    brake: false,
    leanLeft: false,
    leanRight: false,
    turn: false,
  });

  const audioUnlockedRef = useRef(false);
  const voiceRef = useRef<MopedEngineVoice | null>(null);
  const soundCancelsRef = useRef<ScheduledCancel[]>([]);
  const animClockRef = useRef(0);
  const crashedAtRef = useRef(-10);

  const visible = useProgramVisible();
  const win = useOSStore((st) => st.windows[windowId]);
  const focusedId = useOSStore((st) => st.focusedId);
  const { prefs, input } = useSystem();
  const touch = input === 'touch';
  const active = visible && win?.state !== 'minimized' && focusedId === windowId;
  const activeRef = useRef(active);
  activeRef.current = active;

  const [hud, setHud] = useState<HudState>(() => hudOf(rideRef.current!));
  const [bestTimes, setBestTimes] = useState<Record<string, number>>(() => loadSavedTimes());
  const [newBestTrackId, setNewBestTrackId] = useState<string | null>(null);
  const [liveMsg, setLiveMsg] = useState('');
  const [touchLit, setTouchLit] = useState<Record<TouchZone, boolean>>({
    leanLeft: false,
    leanRight: false,
    turn: false,
    brake: false,
    gas: false,
  });

  const bestTimesRef = useRef(bestTimes);
  bestTimesRef.current = bestTimes;

  const ensureAudio = useCallback(() => {
    if (prefs.muted) return;
    audioUnlockedRef.current = true;
  }, [prefs.muted]);

  const cancelScheduledSounds = useCallback(() => {
    const list = soundCancelsRef.current;
    for (let i = 0; i < list.length; i++) {
      list[i].cancel();
    }
    list.length = 0;
  }, []);

  const syncTouchLit = useCallback(() => {
    const map = touchPointersRef.current;
    let leanLeft = false;
    let leanRight = false;
    let turn = false;
    let brake = false;
    let gas = false;
    for (const z of map.values()) {
      if (z === 'leanLeft') leanLeft = true;
      else if (z === 'leanRight') leanRight = true;
      else if (z === 'turn') turn = true;
      else if (z === 'brake') brake = true;
      else if (z === 'gas') gas = true;
    }
    setTouchLit((prev) =>
      prev.leanLeft === leanLeft &&
      prev.leanRight === leanRight &&
      prev.turn === turn &&
      prev.brake === brake &&
      prev.gas === gas
        ? prev
        : { leanLeft, leanRight, turn, brake, gas },
    );
  }, []);

  const clearInputs = useCallback(() => {
    keysRef.current.gas = false;
    keysRef.current.brake = false;
    keysRef.current.leanLeft = false;
    keysRef.current.leanRight = false;
    turnQueuedRef.current = false;
    if (touchPointersRef.current.size > 0) {
      touchPointersRef.current.clear();
      syncTouchLit();
    }
  }, [syncTouchLit]);

  const syncHud = useCallback(() => {
    const next = hudOf(rideRef.current!);
    setHud((prev) =>
      prev.trackIndex === next.trackIndex &&
      prev.phase === next.phase &&
      prev.bellsCollected === next.bellsCollected &&
      prev.gateOpen === next.gateOpen &&
      prev.gateShort === next.gateShort &&
      Math.floor(prev.timeSec * 100) === Math.floor(next.timeSec * 100)
        ? prev
        : next,
    );
  }, []);

  const draw = useCallback(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!stage || !canvas || !ctx) return;
    const w = Math.max(120, Math.floor(stage.clientWidth));
    const h = Math.max(120, Math.floor(stage.clientHeight));
    const dpr = canvasDpr(canvas);
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawRustyTrailScene(
      ctx,
      w,
      h,
      rideRef.current!,
      fxRef.current!,
      animClockRef.current,
      prefs.reducedMotion,
      touch,
    );
  }, [prefs.reducedMotion, touch]);

  const selectOrRestartTrack = useCallback(
    (trackIndex: number) => {
      const s = rideRef.current!;
      const clampedIdx = ((trackIndex % TRACKS.length) + TRACKS.length) % TRACKS.length;
      eventsRef.current.length = 0;
      clearInputs();
      setNewBestTrackId(null);
      restartRide(s, clampedIdx);
      resetTrailFx(fxRef.current!, s);
      voiceRef.current?.update(s.rpm, false);
      syncHud();
      draw();
      setLiveMsg(`${TRACKS[clampedIdx].name} ready`);
      canvasRef.current?.focus({ preventScroll: true });
    },
    [clearInputs, draw, syncHud],
  );

  // Initial mount paint + non-active resize redraw (canvas backing size updates inside draw())
  useLayoutEffect(() => {
    draw();
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      if (activeRef.current) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    });
    ro.observe(stage);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [draw]);

  // Main 60Hz loop -> 240Hz fixed physics + FX + sound
  useGameLoop((dt) => {
    animClockRef.current += dt;
    const s = rideRef.current!;
    const fx = fxRef.current!;
    const k = keysRef.current;

    let tGas = false;
    let tBrake = false;
    let tLeft = false;
    let tRight = false;
    let tTurn = false;
    for (const z of touchPointersRef.current.values()) {
      if (z === 'gas') tGas = true;
      else if (z === 'brake') tBrake = true;
      else if (z === 'leanLeft') tLeft = true;
      else if (z === 'leanRight') tRight = true;
      else if (z === 'turn') tTurn = true;
    }

    const inp = rideInputScratchRef.current;
    inp.gas = k.gas || tGas;
    inp.brake = k.brake || tBrake;
    inp.leanLeft = k.leanLeft || tLeft;
    inp.leanRight = k.leanRight || tRight;
    inp.turn = turnQueuedRef.current || tTurn;
    turnQueuedRef.current = false;

    const events = eventsRef.current;
    stepRide(s, dt, inp, events);

    if (events.length > 0) {
      spawnTrailEvents(fx, s, events, prefs.reducedMotion);
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (!prefs.muted && audioUnlockedRef.current) {
          playTrailEventSound(ev, soundCancelsRef.current);
        }
        if (ev.type === 'bell') {
          setLiveMsg(`${ev.collected} of ${BELL_COUNT} bells`);
        } else if (ev.type === 'gate_open') {
          setLiveMsg('Gate open');
        } else if (ev.type === 'crash') {
          crashedAtRef.current = animClockRef.current;
          clearInputs();
          setLiveMsg('Head bumped');
        } else if (ev.type === 'finish') {
          clearInputs();
          const track = TRACKS[ev.trackIndex];
          const prev = bestTimesRef.current[track.id];
          if (prev === undefined || ev.timeSec < prev) {
            const updated = { ...bestTimesRef.current, [track.id]: ev.timeSec };
            bestTimesRef.current = updated;
            setBestTimes(updated);
            saveBestTimes(updated);
            setNewBestTrackId(track.id);
          } else {
            setNewBestTrackId(null);
          }
          setLiveMsg(`Finished ${track.name} in ${formatRideTime(ev.timeSec)}`);
        }
      }
      events.length = 0;
    }

    stepTrailFx(fx, s, dt, inp.gas, prefs.reducedMotion);

    const engineAudible = active && !prefs.muted && audioUnlockedRef.current && s.phase === 'riding';
    if (engineAudible && !voiceRef.current) {
      voiceRef.current = createMopedVoice();
    }
    voiceRef.current?.update(s.rpm, engineAudible);

    syncHud();
    draw();
  }, active);

  // Stop & dispose continuous WebAudio oscillators and pending SFX tails when paused, muted, or unmounted
  useEffect(() => {
    if (!active || prefs.muted) {
      voiceRef.current?.dispose();
      voiceRef.current = null;
      cancelScheduledSounds();
    }
  }, [active, prefs.muted, cancelScheduledSounds]);

  useEffect(() => {
    return () => {
      voiceRef.current?.dispose();
      voiceRef.current = null;
      cancelScheduledSounds();
    };
  }, [cancelScheduledSounds]);

  // Focus "Again" automatically after 350 ms when finish card appears
  useEffect(() => {
    if (hud.phase !== 'finished' || !active) return;
    const timer = window.setTimeout(() => {
      againBtnRef.current?.focus({ preventScroll: true });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [hud.phase, active]);

  // Keyboard handling & window blur cleanup
  useEffect(() => {
    if (!active) {
      clearInputs();
      return;
    }

    canvasRef.current?.focus({ preventScroll: true });
    const onBlur = () => clearInputs();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || !ownsShortcut(e, canvasRef.current)) return;
      ensureAudio();

      const s = rideRef.current!;
      if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (s.phase === 'crashed' && !e.repeat && animClockRef.current - crashedAtRef.current > 0.16) {
          selectOrRestartTrack(s.trackIndex);
        }
        keysRef.current.gas = true;
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        keysRef.current.brake = true;
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        keysRef.current.leanLeft = true;
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        keysRef.current.leanRight = true;
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (e.repeat) return;
        if (s.phase === 'crashed' || s.phase === 'finished') {
          selectOrRestartTrack(s.trackIndex);
        } else {
          turnQueuedRef.current = true;
        }
      } else if (e.code === 'KeyR') {
        e.preventDefault();
        if (e.repeat) return;
        selectOrRestartTrack(s.trackIndex);
      } else if (e.code === 'Enter') {
        if (e.repeat) return;
        if (s.phase === 'crashed') {
          e.preventDefault();
          selectOrRestartTrack(s.trackIndex);
        } else if (s.phase === 'finished') {
          e.preventDefault();
          selectOrRestartTrack((s.trackIndex + 1) % TRACKS.length);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowUp' || e.code === 'KeyW') keysRef.current.gas = false;
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') keysRef.current.brake = false;
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') keysRef.current.leanLeft = false;
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') keysRef.current.leanRight = false;
    };

    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [active, clearInputs, ensureAudio, selectOrRestartTrack]);

  // Multi-touch zone pointer handlers
  const bindTouchZone = (zone: TouchZone) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (!active) {
        canvasRef.current?.focus({ preventScroll: true });
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      ensureAudio();
      if (rideRef.current!.phase === 'crashed') {
        if (animClockRef.current - crashedAtRef.current > 0.18) {
          selectOrRestartTrack(rideRef.current!.trackIndex);
        }
        return;
      }
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        /* pointer capture unavailable */
      }
      touchPointersRef.current.set(e.pointerId, zone);
      syncTouchLit();
    },
    onPointerUp: (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (touchPointersRef.current.delete(e.pointerId)) {
        syncTouchLit();
      }
    },
    onPointerCancel: (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (touchPointersRef.current.delete(e.pointerId)) {
        syncTouchLit();
      }
    },
    onLostPointerCapture: (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (touchPointersRef.current.delete(e.pointerId)) {
        syncTouchLit();
      }
    },
  });

  const handleCanvasPointerDown = () => {
    ensureAudio();
    canvasRef.current?.focus({ preventScroll: true });
    if (!active) return;
    if (rideRef.current!.phase === 'crashed' && animClockRef.current - crashedAtRef.current > 0.18) {
      selectOrRestartTrack(rideRef.current!.trackIndex);
    }
  };

  const track = TRACKS[hud.trackIndex];
  const bestForTrack = bestTimes[track.id];
  const isLastTrack = hud.trackIndex === TRACKS.length - 1;
  const isNewBest = newBestTrackId === track.id;

  return (
    <div
      ref={rootRef}
      className="rt-root"
      data-active={active || undefined}
      data-touch={touch || undefined}
      onContextMenu={(e) => e.preventDefault()}
    >
      <header className="rt-hud">
        <div className="rt-track-bar">
          <button
            type="button"
            className="rt-nav-btn"
            aria-label="Previous track"
            onClick={() => selectOrRestartTrack(hud.trackIndex - 1)}
          >
            ◀
          </button>
          <select
            className="rt-track-select"
            aria-label="Select track"
            value={hud.trackIndex}
            onChange={(e) => selectOrRestartTrack(Number(e.target.value))}
            onKeyDown={(e) => {
              if (e.key === 'Escape' || e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                canvasRef.current?.focus({ preventScroll: true });
              }
            }}
            onBlur={(e) => {
              if (!e.relatedTarget && active && rideRef.current?.phase !== 'finished') {
                canvasRef.current?.focus({ preventScroll: true });
              }
            }}
          >
            {TRACKS.map((t, idx) => (
              <option key={t.id} value={idx}>
                {idx + 1}/{TRACKS.length} {t.name} ({t.difficulty})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="rt-nav-btn"
            aria-label="Next track"
            onClick={() => selectOrRestartTrack(hud.trackIndex + 1)}
          >
            ▶
          </button>
          <span className="rt-diff">{track.difficulty}</span>
        </div>

        <div className="rt-stats">
          <div
            className="rt-bells"
            role="img"
            aria-label={`${hud.bellsCollected} of ${BELL_COUNT} bells collected`}
          >
            {Array.from({ length: BELL_COUNT }, (_, i) => (
              <BellIcon key={i} lit={i < hud.bellsCollected} />
            ))}
            <span className="rt-bell-count">{hud.bellsCollected}/{BELL_COUNT}</span>
          </div>

          <div className="rt-times">
            <span className="rt-time">{formatRideTime(hud.timeSec)}</span>
            <span className="rt-best">
              Best {bestForTrack !== undefined ? formatRideTime(bestForTrack) : '--:--.--'}
            </span>
          </div>

          <button
            type="button"
            className="rt-again-btn"
            onClick={() => selectOrRestartTrack(hud.trackIndex)}
          >
            Again
          </button>
        </div>
      </header>

      <div ref={stageRef} className="rt-stage">
        <canvas
          ref={canvasRef}
          className="rt-canvas"
          tabIndex={0}
          role="application"
          aria-label={
            touch
              ? 'Rusty Trail countryside course. Hold Go to ride, brake, lean, and turn to collect 5 brass bells and pass through the gate.'
              : 'Rusty Trail countryside course. Hold Up or W to ride, Down or S to brake, Left and Right or A and D to lean, Space to turn around, R to restart.'
          }
          onPointerDown={handleCanvasPointerDown}
        />

        {hud.phase === 'riding' && hud.gateShort > 0 && active && (
          <div className="rt-start-prompt" role="status">
            Gate shut. {hud.gateShort} {hud.gateShort === 1 ? 'bell' : 'bells'} missing.
          </div>
        )}

        {hud.phase === 'ready' && active && (
          <div className="rt-start-prompt">
            {touch ? (
              'Hold Go to ride · Collect 5 bells'
            ) : (
              <>
                Hold <kbd className="rt-kbd">Up</kbd> to ride · <kbd className="rt-kbd">Left</kbd>
                <kbd className="rt-kbd">Right</kbd> lean · Collect 5 bells
              </>
            )}
          </div>
        )}

        {hud.phase === 'crashed' && active && (
          <button
            type="button"
            className="rt-crash-banner"
            onClick={() => selectOrRestartTrack(hud.trackIndex)}
          >
            <strong>Head bumped</strong>
            <span>{touch ? 'Tap to ride again' : 'Click or press Space or R to ride again'}</span>
          </button>
        )}

        {!active && hud.phase !== 'finished' && (
          <div className="rt-paused">
            <strong>Paused</strong>
            <span>{touch ? 'Tap to carry on' : 'Click to carry on'}</span>
          </div>
        )}

        {touch && hud.phase !== 'finished' && (
          <div className="rt-touch-overlay" aria-label="Riding controls">
            <div className="rt-touch-left">
              <button
                type="button"
                className="rt-pad rt-pad-lean"
                data-pressed={touchLit.leanLeft || undefined}
                aria-label="Lean back"
                {...bindTouchZone('leanLeft')}
              >
                <svg className="rt-pad-icon" viewBox="0 0 28 28" width="24" height="24" aria-hidden="true">
                  <path
                    d="M19 19C19 12.5 14.2 8.5 8.5 9.5M8.5 9.5L11.5 6.2M8.5 9.5L11.8 12.4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>Lean back</span>
              </button>
              <button
                type="button"
                className="rt-pad rt-pad-lean"
                data-pressed={touchLit.leanRight || undefined}
                aria-label="Lean forward"
                {...bindTouchZone('leanRight')}
              >
                <svg className="rt-pad-icon" viewBox="0 0 28 28" width="24" height="24" aria-hidden="true">
                  <path
                    d="M9 19C9 12.5 13.8 8.5 19.5 9.5M19.5 9.5L16.5 6.2M19.5 9.5L16.2 12.4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>Lean forward</span>
              </button>
            </div>

            <div className="rt-touch-right">
              <div className="rt-touch-brake-col">
                <button
                  type="button"
                  className="rt-pad rt-pad-turn"
                  data-pressed={touchLit.turn || undefined}
                  aria-label="Turn around"
                  {...bindTouchZone('turn')}
                >
                  <svg className="rt-pad-icon" viewBox="0 0 28 24" width="20" height="18" aria-hidden="true">
                    <path
                      d="M7 9H17.5C20.5 9 22.5 11 22.5 13.8C22.5 16.6 20.5 18.5 17.5 18.5H10.5M7 9L10.2 5.8M7 9L10.2 12.2"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>Turn</span>
                </button>
                <button
                  type="button"
                  className="rt-pad rt-pad-brake"
                  data-pressed={touchLit.brake || undefined}
                  aria-label="Brake"
                  {...bindTouchZone('brake')}
                >
                  <span>Brake</span>
                </button>
              </div>
              <button
                type="button"
                className="rt-pad rt-pad-gas"
                data-pressed={touchLit.gas || undefined}
                aria-label="Go"
                {...bindTouchZone('gas')}
              >
                <span>Go</span>
              </button>
            </div>
          </div>
        )}

        {hud.phase === 'finished' && (
          <div className="rt-finish-overlay">
            <div className="rt-finish-card" role="dialog" aria-label="Gate cleared">
              <h2>Gate cleared</h2>
              <p className="rt-finish-track">
                {hud.trackIndex + 1}/{TRACKS.length} {track.name}
              </p>
              <p className="rt-finish-time">{formatRideTime(hud.timeSec)}</p>
              {isNewBest ? (
                <span className="rt-new-best">New best</span>
              ) : (
                <p className="rt-finish-best">
                  Best {bestForTrack !== undefined ? formatRideTime(bestForTrack) : formatRideTime(hud.timeSec)}
                </p>
              )}
              <div className="rt-finish-actions">
                <button
                  ref={againBtnRef}
                  type="button"
                  className="rt-finish-btn rt-finish-again"
                  onClick={() => selectOrRestartTrack(hud.trackIndex)}
                >
                  Again
                </button>
                <button
                  type="button"
                  className="rt-finish-btn rt-finish-next"
                  onClick={() => selectOrRestartTrack((hud.trackIndex + 1) % TRACKS.length)}
                >
                  {isLastTrack ? 'First track' : 'Next track'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {!touch && (
        <footer className="rt-legend">
          Up: Go · Down: Brake · Left/Right: Lean · Space: Turn · R: Restart
        </footer>
      )}

      <div className="sr-only" aria-live="polite">
        {liveMsg}
      </div>
    </div>
  );
}
