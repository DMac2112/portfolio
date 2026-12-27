import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import './ampdeck.css';
import type { AppProps } from '../../types';
import { useOSStore } from '../../store/osStore';
import { useSystem } from '../../context/SystemContext';
import { useGameLoop } from '../../hooks/useGameLoop';
import { ownsShortcut, useProgramVisible } from '../../hooks/useProgramVisible';
import { canvasDpr } from '../../hooks/canvasDpr';
import { setNowPlaying } from '../../nowPlaying';
import {
  BAR_COUNT,
  EQ_BANDS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  EQ_PRESETS,
  EQ_PRESET_NAMES,
  SKINS,
  TRACKS,
  addLocalTrack,
  applyEqPreset,
  clampSeek,
  computeBarLevels,
  createDeckState,
  cycleRepeat,
  cycleVisualMode,
  formatTime,
  getPlaylistItem,
  modemPhaseAt,
  modemSpectrumAt,
  nextTrack,
  nudgeVolume,
  playlistLength,
  prevTrack,
  selectTrack,
  serializePrefs,
  setEqBand,
  setPreamp,
  setSkin,
  setVolume,
  stepBarPeaks,
  toggleEq,
  toggleShuffle,
  type DeckState,
  type EqPresetName,
  type LocalTrackEntry,
  type PlaylistItem,
  type SavedDeckPrefs,
  type SkinId,
  type TrackSpec,
  type VisualMode,
} from './engine';
import { AmpDeckSynth } from './synth';

const PREFS_KEY = 'dmos.v1.ampdeck';
const EQ_LABELS = ['60', '170', '310', '600', '1K', '3K', '6K', '12K', '14K', '16K'] as const;
const SKIN_LABELS: Readonly<Record<SkinId, string>> = {
  amber: 'Amber',
  blue: 'Blue',
  beige: 'Beige',
};
const TUNNEL_W = 160;
const TUNNEL_H = 90;
const WATERFALL_W = 180;
const WATERFALL_H = 64;

interface VisPalette {
  readonly bg: string;
  readonly grid: string;
  readonly barOff: string;
  readonly barLow: string;
  readonly barMid: string;
  readonly barPeak: string;
  readonly scopeGlow: string;
  readonly scopeLine: string;
  readonly tunnelStroke: string;
  readonly textMuted: string;
  readonly textBright: string;
  readonly connectedBg: string;
  readonly heat: readonly string[];
}

const VIS_PALETTES: Readonly<Record<SkinId, VisPalette>> = {
  amber: {
    bg: '#0b0e0b',
    grid: '#182118',
    barOff: '#231b0a',
    barLow: '#d98916',
    barMid: '#f4b531',
    barPeak: '#ff6b3d',
    scopeGlow: 'rgba(244, 169, 34, 0.25)',
    scopeLine: '#ffd36e',
    tunnelStroke: '#f4a922',
    textMuted: '#a68746',
    textBright: '#ffd36e',
    connectedBg: '#1c3b1b',
    heat: ['#0d120d', '#3a2508', '#8a550e', '#d98a18', '#f4b938', '#ffe18c'],
  },
  blue: {
    bg: '#070d15',
    grid: '#122438',
    barOff: '#0f2332',
    barLow: '#239cd6',
    barMid: '#58d4ff',
    barPeak: '#ff7d60',
    scopeGlow: 'rgba(88, 212, 255, 0.24)',
    scopeLine: '#b8eeff',
    tunnelStroke: '#58d4ff',
    textMuted: '#6397b8',
    textBright: '#b8eeff',
    connectedBg: '#12384a',
    heat: ['#070d15', '#0e283b', '#175478', '#258dc2', '#58d4ff', '#d4f6ff'],
  },
  beige: {
    bg: '#0c140d',
    grid: '#182b1b',
    barOff: '#142614',
    barLow: '#50b034',
    barMid: '#8ae048',
    barPeak: '#ff9633',
    scopeGlow: 'rgba(138, 224, 72, 0.25)',
    scopeLine: '#d7ff82',
    tunnelStroke: '#8ae048',
    textMuted: '#6d9b58',
    textBright: '#d7ff82',
    connectedBg: '#1f491a',
    heat: ['#0c140d', '#153314', '#2b6821', '#54a632', '#8ae048', '#dcff9c'],
  },
};

function loadSavedPrefs(): Partial<SavedDeckPrefs> | undefined {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as Partial<SavedDeckPrefs>;
    }
  } catch {
    /* ignore malformed or unavailable storage */
  }
  return undefined;
}

function savePrefs(state: DeckState): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(serializePrefs(state)));
  } catch {
    /* ignore quota/private mode */
  }
}

function findTrackSpec(id: string): TrackSpec | null {
  for (let i = 0; i < TRACKS.length; i++) {
    if (TRACKS[i].id === id) return TRACKS[i];
  }
  return null;
}

function cleanFileTitle(name: string): string {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  return base.trim() || 'Local Track';
}

function makeOffscreenCanvas(w: number, h: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
} {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d') };
}

function activeSectionLabel(spec: TrackSpec | null, t: number, playing: boolean): string {
  if (!spec) return playing ? 'LOCAL' : 'READY';
  if (spec.isModem) {
    if (!playing && t <= 0.01) return '56K MODEM';
    return modemPhaseAt(t).kind.toUpperCase();
  }
  if (!playing && t <= 0.01) return 'READY';
  for (let i = 0; i < spec.sections.length; i++) {
    const s = spec.sections[i];
    if (t >= s.startSec && t < s.endSec) {
      return s.name.replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase();
    }
  }
  return spec.mood.toUpperCase();
}

function matchingEqPreset(state: DeckState): EqPresetName | null {
  for (let p = 0; p < EQ_PRESET_NAMES.length; p++) {
    const name = EQ_PRESET_NAMES[p];
    const spec = EQ_PRESETS[name];
    if (spec.preamp !== state.preamp) continue;
    let same = true;
    for (let i = 0; i < EQ_BANDS.length; i++) {
      if ((state.eq[i] ?? 0) !== (spec.bands[i] ?? 0)) {
        same = false;
        break;
      }
    }
    if (same) return name;
  }
  return null;
}

/* ----------------------------- Inline SVG Icons ----------------------------- */

function IconPrev(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true">
      <rect x="2" y="3" width="2" height="10" />
      <polygon points="13,3 5,8 13,13" />
    </svg>
  );
}

function IconPlay(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">
      <polygon points="4,2.5 14,8 4,13.5" />
    </svg>
  );
}

function IconPause(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">
      <rect x="3" y="3" width="3.5" height="10" />
      <rect x="9.5" y="3" width="3.5" height="10" />
    </svg>
  );
}

function IconStop(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
      <rect x="3" y="3" width="10" height="10" />
    </svg>
  );
}

function IconNext(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true">
      <polygon points="3,3 11,8 3,13" />
      <rect x="12" y="3" width="2" height="10" />
    </svg>
  );
}

function IconFolder(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
      <path d="M1.5 3h4.5l1.5 1.5h7v8.5h-13z" />
    </svg>
  );
}

function IconSpeaker({ muted }: { muted: boolean }): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true">
      <polygon points="2,6 5,6 9,2.5 9,13.5 5,10 2,10" />
      {muted ? (
        <path d="M11 5.5l3.5 5M14.5 5.5l-3.5 5" stroke="currentColor" strokeWidth="1.6" />
      ) : (
        <>
          <path d="M11 5.5a3.5 3.5 0 0 1 0 5" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M13 3.8a6 6 0 0 1 0 8.4" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </>
      )}
    </svg>
  );
}

/* ----------------------------- Visualiser State ----------------------------- */

interface VisScratch {
  freqBuf: Uint8Array<ArrayBuffer>;
  timeBuf: Uint8Array<ArrayBuffer>;
  barLevels: Float32Array;
  barPeaks: Float32Array;
  modemBins: Float32Array;
  tunnelPrev: HTMLCanvasElement | null;
  tunnelPrevCtx: CanvasRenderingContext2D | null;
  tunnelCurr: HTMLCanvasElement | null;
  tunnelCurrCtx: CanvasRenderingContext2D | null;
  waterfallPrev: HTMLCanvasElement | null;
  waterfallPrevCtx: CanvasRenderingContext2D | null;
  waterfallCurr: HTMLCanvasElement | null;
  waterfallCurrCtx: CanvasRenderingContext2D | null;
  idlePhase: number;
  fpsAccum: number;
  uiAccum: number;
  lastCanvasW: number;
  lastCanvasH: number;
  lastModemId: string;
  lastModemTime: number;
  wasModem: boolean;
  lastTunnelSkin: string;
  wasTunnel: boolean;
}

export default function AmpDeckApp({ windowId, focused, setTitle }: AppProps): JSX.Element {
  const { prefs, setPref, device, input } = useSystem();
  const visible = useProgramVisible();
  const minimized = useOSStore((st) => st.windows[windowId]?.state === 'minimized');
  const throttle30 = input === 'touch' || device === 'phone';

  const [deck, setDeck] = useState<DeckState>(() => createDeckState(loadSavedPrefs()));
  const [highlightedIdx, setHighlightedIdx] = useState<number>(deck.trackIndex);
  const [playing, setPlaying] = useState(false);
  // Music goes on while another window is in front, so its clock and picture do too. A phone shows one window at a time.
  const visualActive = visible && !minimized && (focused || (playing && device !== 'phone'));
  const shortcutsActive = visualActive && focused;
  const [displayTimeSec, setDisplayTimeSec] = useState(0);
  const [showRemaining, setShowRemaining] = useState(false);
  const [eqOpen, setEqOpen] = useState(() => device !== 'phone');
  const [showMuteBanner, setShowMuteBanner] = useState(false);

  const synthRef = useRef<AmpDeckSynth | null>(null);
  if (!synthRef.current) {
    synthRef.current = new AmpDeckSynth();
  }

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });
  const suppressClickRef = useRef(false);
  const scrubbingRef = useRef(false);
  const localSeqRef = useRef(1);

  const visRef = useRef<VisScratch>({
    freqBuf: new Uint8Array(512),
    timeBuf: new Uint8Array(1024),
    barLevels: new Float32Array(BAR_COUNT),
    barPeaks: new Float32Array(BAR_COUNT),
    modemBins: new Float32Array(32),
    tunnelPrev: null,
    tunnelPrevCtx: null,
    tunnelCurr: null,
    tunnelCurrCtx: null,
    waterfallPrev: null,
    waterfallPrevCtx: null,
    waterfallCurr: null,
    waterfallCurrCtx: null,
    idlePhase: 0,
    fpsAccum: 0,
    uiAccum: 0,
    lastCanvasW: 0,
    lastCanvasH: 0,
    lastModemId: '',
    lastModemTime: 0,
    wasModem: false,
    lastTunnelSkin: '',
    wasTunnel: false,
  });

  const activeItem = useMemo(() => getPlaylistItem(deck), [deck]);
  const activeSpec = useMemo(
    () => (activeItem.isLocal ? null : findTrackSpec(activeItem.id)),
    [activeItem],
  );

  // Refs kept fresh for imperative callbacks / loop / keyboard shortcuts
  const deckRef = useRef(deck);
  deckRef.current = deck;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const mutedRef = useRef(prefs.muted);
  mutedRef.current = prefs.muted;
  const reducedMotionRef = useRef(prefs.reducedMotion);
  reducedMotionRef.current = prefs.reducedMotion;
  const displayTimeRef = useRef(displayTimeSec);
  displayTimeRef.current = displayTimeSec;

  // Persist deck prefs cleanly
  useEffect(() => {
    savePrefs(deck);
  }, [
    deck.skin,
    deck.volume,
    deck.preamp,
    deck.eq,
    deck.eqEnabled,
    deck.visualMode,
    deck.trackIndex,
    deck.shuffle,
    deck.repeat,
  ]);

  // Propagate audio params & OS mute state into synth immediately
  useEffect(() => {
    synthRef.current?.setAudioParams({
      volume: deck.volume,
      preamp: deck.preamp,
      eq: deck.eq,
      eqEnabled: deck.eqEnabled,
      osMuted: prefs.muted,
    });
  }, [deck.volume, deck.preamp, deck.eq, deck.eqEnabled, prefs.muted]);

  // Auto-dismiss mute banner if OS sound is turned on externally
  useEffect(() => {
    if (!prefs.muted && showMuteBanner) {
      setShowMuteBanner(false);
    }
  }, [prefs.muted, showMuteBanner]);

  // A track tapped far down the list must not leave the sound question out of sight.
  const bannerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (showMuteBanner) bannerRef.current?.scrollIntoView({ block: 'nearest' });
  }, [showMuteBanner, deck.trackIndex]);

  // Keep playlist cursor aligned when active track advances or changes
  useEffect(() => {
    setHighlightedIdx(deck.trackIndex);
  }, [deck.trackIndex]);

  // Immediately sync clock readout when regaining focus or restoring from minimized
  useEffect(() => {
    if (visualActive && playingRef.current && synthRef.current && !scrubbingRef.current) {
      setDisplayTimeSec(synthRef.current.getCurrentTime());
    }
  }, [visualActive]);

  // Window title & taskbar tray now-playing pub/sub
  useEffect(() => {
    setTitle(playing ? `AmpDeck — ${activeItem.title}` : 'AmpDeck');
    setNowPlaying({
      playing,
      title: playing ? activeItem.title : '',
      appId: 'ampdeck',
    });
  }, [playing, activeItem.title, setTitle]);

  const startPlaybackAt = useCallback(
    (targetDeck: DeckState, idx: number, startSec: number, bypassMuteCheck = false): void => {
      const synth = synthRef.current;
      if (!synth) return;

      if (!bypassMuteCheck && mutedRef.current) {
        // A change of track while muted must not leave the old one running underneath.
        if (playingRef.current) {
          synth.stop();
          setPlaying(false);
          setDisplayTimeSec(startSec);
        }
        setShowMuteBanner(true);
        return;
      }

      const item = getPlaylistItem(targetDeck, idx);
      const dur = item.durationSec;
      const safeStart = dur > 0 ? clampSeek(startSec, dur) : Math.max(0, startSec);

      setShowMuteBanner(false);
      setPlaying(true);
      setDisplayTimeSec(safeStart);

      if (item.isLocal) {
        synth.playLocal(item.objectUrl, safeStart);
      } else {
        const spec = findTrackSpec(item.id);
        if (spec) {
          synth.playBuiltIn(spec, safeStart);
        }
      }
    },
    [],
  );

  // Wire synth.onEnded to auto-advance playlist
  useEffect(() => {
    const synth = synthRef.current;
    if (!synth) return;
    synth.onEnded = () => {
      const current = deckRef.current;
      const { state: advanced, shouldPlay } = nextTrack(current, true);
      setDeck(advanced);
      if (shouldPlay && !mutedRef.current) {
        startPlaybackAt(advanced, advanced.trackIndex, 0, true);
      } else {
        setPlaying(false);
        setDisplayTimeSec(0);
      }
    };
    return () => {
      synth.onEnded = null;
    };
  }, [startPlaybackAt]);

  // Unmount cleanup: kill all audio immediately, clear tray now-playing, revoke URLs
  useEffect(() => {
    const synth = synthRef.current;
    return () => {
      setNowPlaying({ playing: false, title: '', appId: 'ampdeck' });
      synth?.dispose();
    };
  }, []);

  // Transport actions
  const handlePlayPause = useCallback((): void => {
    const synth = synthRef.current;
    if (!synth) return;
    if (playingRef.current) {
      const cur = synth.getCurrentTime();
      synth.pause();
      setPlaying(false);
      setDisplayTimeSec(cur);
      return;
    }
    const current = deckRef.current;
    startPlaybackAt(current, current.trackIndex, displayTimeRef.current);
  }, [startPlaybackAt]);

  const handleTurnOnAndPlay = useCallback((): void => {
    setPref('muted', false);
    setShowMuteBanner(false);
    const current = deckRef.current;
    startPlaybackAt(current, current.trackIndex, displayTimeRef.current, true);
  }, [setPref, startPlaybackAt]);

  const handleStop = useCallback((): void => {
    synthRef.current?.stop();
    setPlaying(false);
    setDisplayTimeSec(0);
  }, []);

  const handleNext = useCallback((): void => {
    const wasPlaying = playingRef.current;
    const { state: advanced } = nextTrack(deckRef.current, false);
    setDeck(advanced);
    setDisplayTimeSec(0);
    if (wasPlaying) {
      startPlaybackAt(advanced, advanced.trackIndex, 0);
    } else {
      synthRef.current?.stop();
    }
  }, [startPlaybackAt]);

  const handlePrev = useCallback((): void => {
    const wasPlaying = playingRef.current;
    const curSec = wasPlaying ? synthRef.current?.getCurrentTime() ?? displayTimeRef.current : displayTimeRef.current;
    const { state: backed, seekZeroOnly } = prevTrack(deckRef.current, curSec);
    if (seekZeroOnly) {
      synthRef.current?.seek(0);
      setDisplayTimeSec(0);
      return;
    }
    setDeck(backed);
    setDisplayTimeSec(0);
    if (wasPlaying) {
      startPlaybackAt(backed, backed.trackIndex, 0);
    } else {
      synthRef.current?.stop();
    }
  }, [startPlaybackAt]);

  const handleSeek = useCallback((targetSec: number): void => {
    const item = getPlaylistItem(deckRef.current);
    const dur = item.durationSec;
    const clamped = dur > 0 ? clampSeek(targetSec, dur) : Math.max(0, targetSec);
    synthRef.current?.seek(clamped);
    setDisplayTimeSec(clamped);
  }, []);

  const handleSelectAndMaybePlay = useCallback(
    (index: number, shouldPlay: boolean): void => {
      const updated = selectTrack(deckRef.current, index);
      setDeck(updated);
      setDisplayTimeSec(0);
      if (shouldPlay) {
        startPlaybackAt(updated, updated.trackIndex, 0);
      } else {
        synthRef.current?.stop();
        setPlaying(false);
      }
    },
    [startPlaybackAt],
  );

  const handleOpenFiles = useCallback(
    (e: ChangeEvent<HTMLInputElement>): void => {
      const files = e.target.files;
      if (!files || files.length === 0) return;
      const synth = synthRef.current;
      let nextDeck = deckRef.current;
      let firstAddedIdx = -1;

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const objectUrl = URL.createObjectURL(file);
        synth?.trackObjectUrl(objectUrl);
        const id = `local-${localSeqRef.current++}`;
        const entry: LocalTrackEntry = {
          id,
          title: cleanFileTitle(file.name),
          durationSec: 0,
          objectUrl,
          isLocal: true,
        };
        const idx = playlistLength(nextDeck);
        if (firstAddedIdx < 0) firstAddedIdx = idx;
        nextDeck = addLocalTrack(nextDeck, entry);

        // Probe local file duration cleanly
        const probe = document.createElement('audio');
        probe.preload = 'metadata';
        probe.src = objectUrl;
        probe.onloadedmetadata = () => {
          const d = Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : 0;
          if (d > 0) {
            setDeck((prev) => ({
              ...prev,
              localTracks: prev.localTracks.map((lt) =>
                lt.id === id ? { ...lt, durationSec: d } : lt,
              ),
            }));
          }
          probe.removeAttribute('src');
          probe.load();
        };
      }

      if (firstAddedIdx >= 0) {
        nextDeck = selectTrack(nextDeck, firstAddedIdx);
        setDeck(nextDeck);
        setDisplayTimeSec(0);
        startPlaybackAt(nextDeck, firstAddedIdx, 0);
      }
      e.target.value = '';
    },
    [startPlaybackAt],
  );

  // Keyboard shortcuts belong to the window in front.
  useEffect(() => {
    if (!shortcutsActive) return;

    const onKeyDown = (e: KeyboardEvent): void => {
      if (!ownsShortcut(e, canvasRef.current)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target;
      const isRangeInput =
        target instanceof HTMLInputElement && target.type === 'range';
      if (
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLInputElement && !isRangeInput)
      ) {
        return;
      }

      const key = e.key;
      if (key === ' ') {
        e.preventDefault();
        handlePlayPause();
        return;
      }
      if (key === 'v' || key === 'V') {
        e.preventDefault();
        setDeck((d) => cycleVisualMode(d));
        return;
      }
      if (key === 'n' || key === 'N') {
        e.preventDefault();
        handleNext();
        return;
      }
      if (key === 'p' || key === 'P') {
        e.preventDefault();
        handlePrev();
        return;
      }

      // Preserve native slider arrow behavior when an <input type="range"> has focus
      if (isRangeInput) return;

      if (key === 'ArrowLeft') {
        e.preventDefault();
        const cur = playingRef.current
          ? synthRef.current?.getCurrentTime() ?? displayTimeRef.current
          : displayTimeRef.current;
        handleSeek(cur - 5);
      } else if (key === 'ArrowRight') {
        e.preventDefault();
        const cur = playingRef.current
          ? synthRef.current?.getCurrentTime() ?? displayTimeRef.current
          : displayTimeRef.current;
        handleSeek(cur + 5);
      } else if (key === 'ArrowUp') {
        e.preventDefault();
        setDeck((d) => nudgeVolume(d, 0.05));
      } else if (key === 'ArrowDown') {
        e.preventDefault();
        setDeck((d) => nudgeVolume(d, -0.05));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsActive, handlePlayPause, handleNext, handlePrev, handleSeek]);

  // -------------------------------------------------------------------------
  // Canvas Visualiser Renderer (zero per-frame heap allocations)
  // -------------------------------------------------------------------------

  const ensureOffscreen = useCallback((vis: VisScratch): void => {
    if (!vis.tunnelPrev) {
      const a = makeOffscreenCanvas(TUNNEL_W, TUNNEL_H);
      vis.tunnelPrev = a.canvas;
      vis.tunnelPrevCtx = a.ctx;
      const b = makeOffscreenCanvas(TUNNEL_W, TUNNEL_H);
      vis.tunnelCurr = b.canvas;
      vis.tunnelCurrCtx = b.ctx;
    }
    if (!vis.waterfallPrev) {
      const a = makeOffscreenCanvas(WATERFALL_W, WATERFALL_H);
      vis.waterfallPrev = a.canvas;
      vis.waterfallPrevCtx = a.ctx;
      const b = makeOffscreenCanvas(WATERFALL_W, WATERFALL_H);
      vis.waterfallCurr = b.canvas;
      vis.waterfallCurrCtx = b.ctx;
    }
  }, []);

  const renderVisualFrame = useCallback(
    (dt: number, forceDraw: boolean): void => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const vis = visRef.current;
      ensureOffscreen(vis);

      const currentDeck = deckRef.current;
      const isPlayingNow = playingRef.current;
      const isReduced = reducedMotionRef.current;
      const isMutedNow = mutedRef.current;
      const synth = synthRef.current;
      const item = getPlaylistItem(currentDeck);
      const spec = item.isLocal ? null : findTrackSpec(item.id);
      const isModem = Boolean(spec?.isModem);
      const palette = VIS_PALETTES[currentDeck.skin];

      // Update playback clock readout (~10 Hz) while playing
      if (isPlayingNow && synth && !scrubbingRef.current) {
        vis.uiAccum += dt;
        if (vis.uiAccum >= 0.1) {
          vis.uiAccum = 0;
          setDisplayTimeSec(synth.getCurrentTime());
        }
      }

      // Draw at ~30 fps on phone/touch, ~60 fps elsewhere
      vis.fpsAccum += dt;
      // The waterfall and tunnel move per drawn frame, so cap fast screens too.
      if (!forceDraw && vis.fpsAccum < (throttle30 ? 1 / 30 : 1 / 60) - 0.002) {
        return;
      }
      const stepDt = forceDraw ? dt : vis.fpsAccum;
      vis.fpsAccum = 0;

      // Resize canvas backing buffer only when layout size or DPR changes
      const cw = canvas.clientWidth;
      const ch = canvas.clientHeight;
      if (cw <= 0 || ch <= 0) return;
      const dpr = canvasDpr(canvas);
      const targetW = Math.max(1, Math.round(cw * dpr));
      const targetH = Math.max(1, Math.round(ch * dpr));
      if (vis.lastCanvasW !== targetW || vis.lastCanvasH !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        vis.lastCanvasW = targetW;
        vis.lastCanvasH = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Clear background
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, cw, ch);

      const activeAudio = isPlayingNow && !isMutedNow && synth !== null;
      const trackTime = activeAudio && synth ? synth.getCurrentTime() : displayTimeRef.current;

      // Populate frequency & time-domain buffers
      if (activeAudio && synth) {
        synth.getFrequencyData(vis.freqBuf);
        synth.getTimeDomainData(vis.timeBuf);
        computeBarLevels(vis.freqBuf, vis.barLevels);
      } else {
        // Gentle idle breathing wave when paused (static calm contour if reducedMotion)
        if (!isReduced) {
          vis.idlePhase += stepDt * 1.85;
        }
        const phase = isReduced ? 0.6 : vis.idlePhase;
        for (let i = 0; i < BAR_COUNT; i++) {
          const wave =
            0.12 +
            0.09 * Math.sin(phase + i * 0.42) +
            0.04 * Math.cos(phase * 0.7 - i * 0.25);
          vis.barLevels[i] = wave < 0.04 ? 0.04 : wave;
        }
        for (let i = 0; i < vis.timeBuf.length; i++) {
          const s = isReduced ? 0 : Math.sin(phase * 2 + i * 0.045) * 10;
          vis.timeBuf[i] = 128 + s;
        }
      }

      stepBarPeaks(vis.barLevels, vis.barPeaks, stepDt, isReduced);

      // -------------------------------------------------------------------
      // Special Mode: modem_56k.mid Live Waterfall Spectrogram
      // -------------------------------------------------------------------
      if (isModem) {
        const wfCurr = vis.waterfallCurr;
        const wfCurrCtx = vis.waterfallCurrCtx;
        const wfPrev = vis.waterfallPrev;
        const wfPrevCtx = vis.waterfallPrevCtx;

        if (wfCurr && wfCurrCtx && wfPrev && wfPrevCtx) {
          const jumpedBack = trackTime + 0.25 < vis.lastModemTime;
          if (!vis.wasModem || vis.lastModemId !== currentDeck.skin || jumpedBack) {
            wfCurrCtx.fillStyle = palette.bg;
            wfCurrCtx.fillRect(0, 0, WATERFALL_W, WATERFALL_H);
            vis.lastModemId = currentDeck.skin;
          }
          vis.lastModemTime = trackTime;
          vis.wasModem = true;
          vis.wasTunnel = false;

          modemSpectrumAt(trackTime, vis.modemBins);

          if (!isReduced || forceDraw) {
            // Scroll left by 2 px
            wfPrevCtx.clearRect(0, 0, WATERFALL_W, WATERFALL_H);
            wfPrevCtx.drawImage(wfCurr, 0, 0);
            wfCurrCtx.fillStyle = palette.bg;
            wfCurrCtx.fillRect(0, 0, WATERFALL_W, WATERFALL_H);
            wfCurrCtx.drawImage(wfPrev, -2, 0);

            const bins = vis.modemBins.length;
            const cellH = WATERFALL_H / bins;
            const heat = palette.heat;
            const energyBoost = activeAudio ? 1 : 0.45;
            for (let b = 0; b < bins; b++) {
              const v = Math.min(1, vis.modemBins[b] * energyBoost);
              const bucket = Math.min(heat.length - 1, Math.floor(v * (heat.length - 0.01)));
              wfCurrCtx.fillStyle = heat[bucket];
              const y = WATERFALL_H - (b + 1) * cellH;
              wfCurrCtx.fillRect(WATERFALL_W - 2, y, 2, Math.ceil(cellH));
            }
          }

          const plotX = 32;
          const plotY = 4;
          const plotW = Math.max(40, cw - plotX - 4);
          const plotH = Math.max(24, ch - 24);

          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(wfCurr, plotX, plotY, plotW, plotH);
          ctx.strokeStyle = palette.grid;
          ctx.lineWidth = 1;
          ctx.strokeRect(plotX + 0.5, plotY + 0.5, plotW - 1, plotH - 1);

          // Frequency axis labels
          ctx.fillStyle = palette.textMuted;
          ctx.font = '9px "DejaVu Sans Mono", monospace';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          ctx.fillText('3.6k', plotX - 4, plotY + 6);
          ctx.fillText('2.4k', plotX - 4, plotY + plotH * 0.34);
          ctx.fillText('1.2k', plotX - 4, plotY + plotH * 0.67);
          ctx.fillText('0.3k', plotX - 4, plotY + plotH - 5);

          // Active handshake phase status bar
          const phase = modemPhaseAt(trackTime);
          const statusY = ch - 16;
          if (phase.kind === 'connected') {
            ctx.fillStyle = palette.connectedBg;
            ctx.fillRect(4, statusY, cw - 8, 13);
            ctx.fillStyle = palette.textBright;
          } else {
            ctx.fillStyle = palette.grid;
            ctx.fillRect(4, statusY, cw - 8, 13);
            ctx.fillStyle = palette.barMid;
          }
          ctx.font = 'bold 10px "DejaVu Sans Mono", monospace';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          const statusText =
            !activeAudio && trackTime <= 0.01 ? 'Ready: 56k handshake sequence' : phase.label;
          ctx.fillText(statusText, 8, statusY + 6.5);
        }

        ctx.restore();
        return;
      }

      // -------------------------------------------------------------------
      // Mode 0: Segmented Phosphor LED Spectrum Bars
      // -------------------------------------------------------------------
      const mode: VisualMode = currentDeck.visualMode;
      vis.wasModem = false;
      vis.lastModemTime = 0;
      if (mode !== 'tunnel') {
        vis.wasTunnel = false;
      }
      if (mode === 'bars') {
        const padX = 6;
        const padY = 5;
        const usableW = cw - padX * 2;
        const usableH = ch - padY * 2;
        const gapX = 2;
        const barW = Math.max(3, (usableW - gapX * (BAR_COUNT - 1)) / BAR_COUNT);
        const segCount = 14;
        const segGap = 1;
        const segH = Math.max(2, (usableH - segGap * (segCount - 1)) / segCount);

        for (let i = 0; i < BAR_COUNT; i++) {
          const x = padX + i * (barW + gapX);
          const litCount = Math.round(vis.barLevels[i] * segCount);

          for (let s = 0; s < segCount; s++) {
            const y = padY + usableH - (s + 1) * segH - s * segGap;
            if (s < litCount) {
              if (s >= segCount - 2) {
                ctx.fillStyle = palette.barPeak;
              } else if (s >= segCount - 5) {
                ctx.fillStyle = palette.barMid;
              } else {
                ctx.fillStyle = palette.barLow;
              }
            } else {
              ctx.fillStyle = palette.barOff;
            }
            ctx.fillRect(x, y, barW, segH);
          }

          // Peak-hold cap
          const peakSeg = Math.min(segCount - 1, Math.floor(vis.barPeaks[i] * segCount));
          if (vis.barPeaks[i] > 0.02) {
            const peakY = padY + usableH - (peakSeg + 1) * segH - peakSeg * segGap;
            ctx.fillStyle = palette.textBright;
            ctx.fillRect(x, peakY, barW, Math.max(1.5, segH * 0.65));
          }
        }
      } else if (mode === 'scope') {
        // -----------------------------------------------------------------
        // Mode 1: CRT Reticle + Triggered Oscilloscope
        // -----------------------------------------------------------------
        ctx.strokeStyle = palette.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let gx = 1; gx < 8; gx++) {
          const x = Math.round((cw * gx) / 8) + 0.5;
          ctx.moveTo(x, 0);
          ctx.lineTo(x, ch);
        }
        for (let gy = 1; gy < 4; gy++) {
          const y = Math.round((ch * gy) / 4) + 0.5;
          ctx.moveTo(0, y);
          ctx.lineTo(cw, y);
        }
        ctx.stroke();

        // Rising zero-crossing trigger in first half of time buffer
        const buf = vis.timeBuf;
        const half = buf.length >> 1;
        let trigger = 0;
        for (let i = 1; i < half; i++) {
          if (buf[i - 1] < 128 && buf[i] >= 128) {
            trigger = i;
            break;
          }
        }

        const span = half;
        const midY = ch * 0.5;
        const amp = ch * 0.42;

        // Soft phosphor glow pass
        ctx.strokeStyle = palette.scopeGlow;
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let px = 0; px <= cw; px += 2) {
          const idx = trigger + Math.floor((px / cw) * span);
          const sample = (buf[idx] - 128) / 128;
          const y = midY - sample * amp;
          if (px === 0) ctx.moveTo(px, y);
          else ctx.lineTo(px, y);
        }
        ctx.stroke();

        // Crisp beam trace
        ctx.strokeStyle = palette.scopeLine;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let px = 0; px <= cw; px += 2) {
          const idx = trigger + Math.floor((px / cw) * span);
          const sample = (buf[idx] - 128) / 128;
          const y = midY - sample * amp;
          if (px === 0) ctx.moveTo(px, y);
          else ctx.lineTo(px, y);
        }
        ctx.stroke();
      } else {
        // -----------------------------------------------------------------
        // Mode 2: 160x90 Feedback Zoom-Rotate Tunnel (static rings on reducedMotion)
        // -----------------------------------------------------------------
        const bass = (vis.barLevels[0] + vis.barLevels[1] + vis.barLevels[2]) / 3;
        const mid = (vis.barLevels[8] + vis.barLevels[10] + vis.barLevels[12]) / 3;

        const tCurr = vis.tunnelCurr;
        const tCurrCtx = vis.tunnelCurrCtx;
        const tPrev = vis.tunnelPrev;
        const tPrevCtx = vis.tunnelPrevCtx;

        if (tCurr && tCurrCtx && tPrev && tPrevCtx) {
          if (!vis.wasTunnel || vis.lastTunnelSkin !== currentDeck.skin) {
            tCurrCtx.fillStyle = palette.bg;
            tCurrCtx.fillRect(0, 0, TUNNEL_W, TUNNEL_H);
            vis.lastTunnelSkin = currentDeck.skin;
            vis.wasTunnel = true;
          }
          if (isReduced) {
            tCurrCtx.fillStyle = palette.bg;
            tCurrCtx.fillRect(0, 0, TUNNEL_W, TUNNEL_H);
            const cx = TUNNEL_W * 0.5;
            const cy = TUNNEL_H * 0.5;
            for (let r = 0; r < 5; r++) {
              const rad = 7 + r * 8 + vis.barLevels[r * 4] * 7;
              tCurrCtx.strokeStyle = r === 0 ? palette.textBright : palette.tunnelStroke;
              tCurrCtx.lineWidth = 1.2;
              tCurrCtx.beginPath();
              tCurrCtx.arc(cx, cy, rad, 0, Math.PI * 2);
              tCurrCtx.stroke();
            }
          } else {
            tPrevCtx.clearRect(0, 0, TUNNEL_W, TUNNEL_H);
            tPrevCtx.drawImage(tCurr, 0, 0);

            tCurrCtx.fillStyle = palette.bg;
            tCurrCtx.fillRect(0, 0, TUNNEL_W, TUNNEL_H);

            tCurrCtx.save();
            tCurrCtx.globalAlpha = 0.84;
            tCurrCtx.translate(TUNNEL_W * 0.5, TUNNEL_H * 0.5);
            tCurrCtx.rotate(0.016 + bass * 0.045);
            const zoom = 1.045 + bass * 0.04;
            tCurrCtx.scale(zoom, zoom);
            tCurrCtx.drawImage(tPrev, -TUNNEL_W * 0.5, -TUNNEL_H * 0.5);
            tCurrCtx.restore();

            // Stamp center audio-reactive ring
            const cx = TUNNEL_W * 0.5;
            const cy = TUNNEL_H * 0.5;
            const baseR = 7 + mid * 18;
            const sides = 12;
            tCurrCtx.strokeStyle = bass > 0.55 ? palette.textBright : palette.tunnelStroke;
            tCurrCtx.lineWidth = 1.3;
            tCurrCtx.beginPath();
            for (let s = 0; s <= sides; s++) {
              const ang = (s / sides) * Math.PI * 2 + vis.idlePhase * 0.35;
              const lvl = vis.barLevels[(s * 2) % BAR_COUNT];
              const rad = baseR + lvl * 10;
              const x = cx + Math.cos(ang) * rad;
              const y = cy + Math.sin(ang) * rad;
              if (s === 0) tCurrCtx.moveTo(x, y);
              else tCurrCtx.lineTo(x, y);
            }
            tCurrCtx.stroke();
          }

          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(tCurr, 0, 0, cw, ch);
        }
      }

      ctx.restore();
    },
    [ensureOffscreen, throttle30],
  );

  // The loop stops when the window is minimised, the tab is hidden or nothing plays behind another window.
  useGameLoop((dt) => {
    renderVisualFrame(dt, false);
  }, visualActive);

  // Repaint once immediately when skin, mode, track, or reducedMotion changes while idle/unfocused
  useEffect(() => {
    renderVisualFrame(0, true);
  }, [
    deck.skin,
    deck.visualMode,
    deck.trackIndex,
    playing,
    prefs.reducedMotion,
    prefs.muted,
    renderVisualFrame,
  ]);

  // Canvas click & touch swipe handlers
  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    swipeStartRef.current = { x: e.clientX, y: e.clientY, active: true };
    suppressClickRef.current = false;
  };

  const handleCanvasPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (!swipeStartRef.current.active) return;
    const dx = e.clientX - swipeStartRef.current.x;
    const dy = e.clientY - swipeStartRef.current.y;
    swipeStartRef.current.active = false;
    if (e.pointerType === 'touch' && Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(dy)) {
      suppressClickRef.current = true;
      const dir: 1 | -1 = dx < 0 ? 1 : -1;
      setDeck((d) => cycleVisualMode(d, dir));
    }
  };

  const handleCanvasClick = (): void => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setDeck((d) => cycleVisualMode(d));
  };

  // EQ Curve SVG points
  const eqCurvePoints = useMemo(() => {
    const w = 112;
    const h = 28;
    const padX = 5;
    const stepX = (w - padX * 2) / (EQ_BANDS.length - 1);
    const pts: string[] = [];
    for (let i = 0; i < EQ_BANDS.length; i++) {
      const db = deck.eqEnabled ? deck.eq[i] ?? 0 : 0;
      const x = padX + i * stepX;
      const norm = (db - EQ_MIN_DB) / (EQ_MAX_DB - EQ_MIN_DB);
      const y = h - 4 - norm * (h - 8);
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(' ');
  }, [deck.eq, deck.eqEnabled]);

  const activeEqPreset = useMemo(() => matchingEqPreset(deck), [deck]);

  const totalDuration = activeItem.durationSec;
  const clampedDisplayTime = totalDuration > 0 ? clampSeek(displayTimeSec, totalDuration) : displayTimeSec;
  const mainTimeStr = formatTime(clampedDisplayTime, showRemaining, totalDuration);
  const trackNumStr =
    deck.trackIndex + 1 < 10 ? `0${deck.trackIndex + 1}` : `${deck.trackIndex + 1}`;
  const marqueeLabel = activeSpec
    ? `${trackNumStr}. ${activeSpec.title} — ${activeSpec.mood} · ${activeSpec.bpm} BPM`
    : `${trackNumStr}. ${activeItem.title} — Local Audio`;
  const sectionBadge = activeSectionLabel(activeSpec, clampedDisplayTime, playing);

  const playlistCount = playlistLength(deck);
  const playlistRows: PlaylistItem[] = [];
  for (let i = 0; i < playlistCount; i++) {
    playlistRows.push(getPlaylistItem(deck, i));
  }

  return (
    <div
      className="ampdeck"
      data-skin={deck.skin}
      data-reduced-motion={prefs.reducedMotion ? 'true' : 'false'}
      data-device={device}
      data-input={input}
    >
      {/* Hidden local file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        multiple
        className="ampdeck__file-input"
        onChange={handleOpenFiles}
        aria-label="Open local audio files"
      />

      {/* Header */}
      <header className="ampdeck__header ampdeck__bevel-out">
        <div className="ampdeck__brand">
          <span className="ampdeck__badge">AMPDECK</span>
          <span className="ampdeck__subbadge">10-BAND HI-FI</span>
        </div>

        <div className="ampdeck__header-actions">
          <div className="ampdeck__skin-group" role="group" aria-label="Deck finish">
            {SKINS.map((s) => (
              <button
                key={s}
                type="button"
                className={`ampdeck__skin-btn${deck.skin === s ? ' is-active' : ''}`}
                onClick={() => setDeck((d) => setSkin(d, s))}
                aria-pressed={deck.skin === s}
              >
                {SKIN_LABELS[s]}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="ampdeck__btn"
            onClick={() => setDeck((d) => cycleVisualMode(d, 1))}
            title="Cycle visualiser mode (V)"
            aria-label={`Visualiser mode ${deck.visualMode}. Changes the mode.`}
          >
            VIS:{deck.visualMode.toUpperCase()}
          </button>

          <button
            type="button"
            className={`ampdeck__btn${eqOpen ? ' is-active' : ''}`}
            onClick={() => setEqOpen((o) => !o)}
            aria-expanded={eqOpen}
          >
            <span className={`ampdeck__led-dot${eqOpen ? ' is-on' : ''}`} aria-hidden="true" />
            EQ
          </button>

          <button
            type="button"
            className="ampdeck__btn"
            onClick={() => fileInputRef.current?.click()}
            title="Open local audio file"
          >
            <IconFolder />
            Open
          </button>
        </div>
      </header>

      {/* Section 1: LCD + Visualiser + Seek + Transport */}
      <section className="ampdeck__deck ampdeck__bevel-out" aria-label="Deck display and transport">
        <div className="ampdeck__display-row">
          {/* Recessed LCD */}
          <div className="ampdeck__lcd ampdeck__bevel-in">
            <div className="ampdeck__lcd-top">
              <button
                type="button"
                className="ampdeck__time-btn"
                onClick={() => setShowRemaining((r) => !r)}
                title="Click to toggle elapsed or remaining time"
                aria-label={`Playback time ${mainTimeStr}, switches between elapsed and remaining`}
              >
                {mainTimeStr}
              </button>

              <div className="ampdeck__lcd-specs">
                <div className="ampdeck__spec-row">
                  <span className="ampdeck__spec-tag">STEREO</span>
                  <span className="ampdeck__spec-tag">44kHz</span>
                  <span className="ampdeck__spec-tag">128k</span>
                </div>
                <span className="ampdeck__section-tag">{sectionBadge}</span>
              </div>
            </div>

            <div className="ampdeck__marquee-box" title={marqueeLabel}>
              <span
                className={`ampdeck__marquee-text${
                  playing && !prefs.reducedMotion ? ' is-scrolling' : ''
                }`}
              >
                {marqueeLabel}
              </span>
            </div>

            {!playing && !showMuteBanner && (
              <div className="ampdeck__helper-line">{input === 'touch' ? 'Tap Play to start' : 'Press Play or Space to start'}</div>
            )}
          </div>

          {/* Live Canvas Visualiser */}
          <div className="ampdeck__vis-wrap ampdeck__bevel-in">
            <canvas
              ref={canvasRef}
              className="ampdeck__canvas"
              role="img"
              aria-label={`Audio visualiser in ${activeSpec?.isModem ? 'modem spectrogram' : deck.visualMode} mode. Changes the mode.`}
              onPointerDown={handleCanvasPointerDown}
              onPointerUp={handleCanvasPointerUp}
              onClick={handleCanvasClick}
            />
            <button
              type="button"
              className="ampdeck__vis-mode-btn"
              onClick={() => setDeck((d) => cycleVisualMode(d, 1))}
              title="Switch visualiser mode (V)"
              aria-label={`Visualiser mode: ${activeSpec?.isModem ? '56k spectrogram' : deck.visualMode}. Changes the mode.`}
            >
              {activeSpec?.isModem ? '56K SPEC' : deck.visualMode}
            </button>
          </div>

          {/* OS Mute Gate Banner */}
          {showMuteBanner && (
            <div ref={bannerRef} className="ampdeck__mute-banner" role="alert">
              <span className="ampdeck__mute-msg">Sound is off</span>
              <div className="ampdeck__mute-actions">
                <button
                  type="button"
                  className="ampdeck__mute-cta"
                  onClick={handleTurnOnAndPlay}
                >
                  Turn sound on &amp; Play
                </button>
                <button
                  type="button"
                  className="ampdeck__btn"
                  onClick={() => setShowMuteBanner(false)}
                  aria-label="Dismiss sound alert"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
        </div>


        {/* Seek Scrubber */}
        <div className="ampdeck__seek-row">
          <span className="ampdeck__seek-time">{formatTime(clampedDisplayTime)}</span>
          <input
            type="range"
            className="ampdeck__range ampdeck__seek"
            min={0}
            max={totalDuration > 0 ? totalDuration : 1}
            step={0.1}
            value={totalDuration > 0 ? clampedDisplayTime : 0}
            disabled={totalDuration <= 0}
            aria-label="Seek position"
            onPointerDown={() => {
              scrubbingRef.current = true;
            }}
            onPointerUp={() => {
              scrubbingRef.current = false;
            }}
            onPointerCancel={() => {
              scrubbingRef.current = false;
            }}
            onChange={(e) => {
              handleSeek(Number(e.target.value));
            }}
          />
          <span className="ampdeck__seek-time">
            {totalDuration > 0 ? formatTime(totalDuration) : '--:--'}
          </span>
        </div>

        {/* Transport & Volume */}
        <div className="ampdeck__transport-row">
          <div className="ampdeck__transport-main">
            <button
              type="button"
              className="ampdeck__transport-btn"
              onClick={handlePrev}
              title="Previous track (P)"
              aria-label="Previous track"
            >
              <IconPrev />
            </button>
            <button
              type="button"
              className={`ampdeck__transport-btn is-primary${playing ? ' is-playing' : ''}`}
              onClick={handlePlayPause}
              title={playing ? 'Pause (Space)' : 'Play (Space)'}
              aria-label={playing ? 'Pause' : 'Play'}
            >
              {playing ? <IconPause /> : <IconPlay />}
            </button>
            <button
              type="button"
              className="ampdeck__transport-btn"
              onClick={handleStop}
              title="Stop"
              aria-label="Stop"
            >
              <IconStop />
            </button>
            <button
              type="button"
              className="ampdeck__transport-btn"
              onClick={handleNext}
              title="Next track (N)"
              aria-label="Next track"
            >
              <IconNext />
            </button>
          </div>

          <div className="ampdeck__transport-flags">
            <button
              type="button"
              className={`ampdeck__btn${deck.shuffle ? ' is-active' : ''}`}
              onClick={() => setDeck((d) => toggleShuffle(d))}
              aria-pressed={deck.shuffle}
              title="Toggle shuffle"
            >
              <span className={`ampdeck__led-dot${deck.shuffle ? ' is-on' : ''}`} aria-hidden="true" />
              SHUF
            </button>
            <button
              type="button"
              className={`ampdeck__btn${deck.repeat !== 'off' ? ' is-active' : ''}`}
              onClick={() => setDeck((d) => cycleRepeat(d))}
              title="Cycle repeat mode (Off / All / One)"
            >
              <span
                className={`ampdeck__led-dot${deck.repeat !== 'off' ? ' is-on' : ''}`}
                aria-hidden="true"
              />
              REP:{deck.repeat.toUpperCase()}
            </button>
          </div>

          <div className="ampdeck__vol-group">
            <IconSpeaker muted={prefs.muted || deck.volume === 0} />
            <input
              type="range"
              className="ampdeck__range ampdeck__vol-slider"
              min={0}
              max={100}
              step={1}
              value={Math.round(deck.volume * 100)}
              aria-label="Deck volume"
              onChange={(e) => setDeck((d) => setVolume(d, Number(e.target.value) / 100))}
            />
            <span className="ampdeck__vol-readout">{Math.round(deck.volume * 100)}%</span>
          </div>
        </div>
      </section>

      {/* Section 2: 10-Band Graphic Equalizer */}
      {eqOpen && (
        <section className="ampdeck__eq ampdeck__bevel-out" aria-label="10-band graphic equalizer">
          <div className="ampdeck__eq-top">
            <div className="ampdeck__eq-presets">
              <button
                type="button"
                className={`ampdeck__btn${deck.eqEnabled ? ' is-active' : ''}`}
                onClick={() => setDeck((d) => toggleEq(d))}
                aria-pressed={deck.eqEnabled}
              >
                <span
                  className={`ampdeck__led-dot${deck.eqEnabled ? ' is-on' : ''}`}
                  aria-hidden="true"
                />
                {deck.eqEnabled ? 'ON' : 'OFF'}
              </button>

              {EQ_PRESET_NAMES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`ampdeck__preset-btn${activeEqPreset === preset ? ' is-active' : ''}`}
                  onClick={() => setDeck((d) => applyEqPreset(d, preset))}
                >
                  {EQ_PRESETS[preset].label}
                </button>
              ))}
            </div>

            <svg
              viewBox="0 0 112 28"
              className={`ampdeck__eq-curve${deck.eqEnabled ? '' : ' is-bypassed'}`}
              aria-hidden="true"
            >
              <line
                x1="2"
                y1="14"
                x2="110"
                y2="14"
                stroke="currentColor"
                strokeOpacity="0.25"
                strokeDasharray="2 2"
              />
              <polyline
                fill="none"
                stroke="var(--ad-phosphor)"
                strokeWidth="1.6"
                points={eqCurvePoints}
              />
            </svg>
          </div>

          <div className="ampdeck__eq-bank">
            <div className="ampdeck__eq-ticks" aria-hidden="true">
              <span>+12</span>
              <span>0dB</span>
              <span>-12</span>
            </div>

            <div className="ampdeck__eq-col is-preamp">
              <div className="ampdeck__eq-slider-box">
                <div className="ampdeck__eq-zero-line" />
                <input
                  type="range"
                  className="ampdeck__range ampdeck__eq-slider"
                  min={EQ_MIN_DB}
                  max={EQ_MAX_DB}
                  step={1}
                  value={deck.preamp}
                  aria-label="Preamp gain dB"
                  onChange={(e) => setDeck((d) => setPreamp(d, Number(e.target.value)))}
                />
              </div>
              <span className="ampdeck__eq-label">PRE</span>
            </div>

            {EQ_BANDS.map((hz, i) => (
              <div key={hz} className="ampdeck__eq-col">
                <div className="ampdeck__eq-slider-box">
                  <div className="ampdeck__eq-zero-line" />
                  <input
                    type="range"
                    className="ampdeck__range ampdeck__eq-slider"
                    min={EQ_MIN_DB}
                    max={EQ_MAX_DB}
                    step={1}
                    value={deck.eq[i] ?? 0}
                    aria-label={`${hz} Hz equalizer band dB`}
                    onChange={(e) => setDeck((d) => setEqBand(d, i, Number(e.target.value)))}
                  />
                </div>
                <span className="ampdeck__eq-label">{EQ_LABELS[i]}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Section 3: Playlist */}
      <section className="ampdeck__playlist ampdeck__bevel-out" aria-label="Track playlist">
        <div className="ampdeck__playlist-head">
          <span>Playlist</span>
          <span>
            {playlistRows.length} {playlistRows.length === 1 ? 'track' : 'tracks'}
          </span>
        </div>

        <div className="ampdeck__playlist-list" role="listbox" aria-label="Tracks">
          {playlistRows.map((row, idx) => {
            const isActive = idx === deck.trackIndex;
            const isHighlighted = idx === highlightedIdx;
            const num = idx + 1 < 10 ? `0${idx + 1}` : `${idx + 1}`;
            const mood = row.isLocal ? 'Local' : row.mood;
            const durText = row.durationSec > 0 ? formatTime(row.durationSec) : '--:--';
            return (
              <button
                key={row.id}
                type="button"
                role="option"
                aria-selected={isHighlighted}
                aria-current={isActive ? 'true' : undefined}
                className={`ampdeck__playlist-row${isHighlighted ? ' is-highlighted' : ''}${
                  isActive ? ' is-active' : ''
                }`}
                onClick={() => {
                  if (input === 'touch') {
                    handleSelectAndMaybePlay(idx, true);
                  } else {
                    setHighlightedIdx(idx);
                  }
                }}
                onDoubleClick={() => handleSelectAndMaybePlay(idx, true)}
                onKeyDown={(e: ReactKeyboardEvent<HTMLButtonElement>) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSelectAndMaybePlay(idx, true);
                  }
                }}
              >
                <span className="ampdeck__playlist-num">
                  <span className="ampdeck__playlist-ind" aria-hidden="true">
                    {isActive && playing ? (
                      <svg viewBox="0 0 8 8" width="7" height="7" fill="currentColor">
                        <polygon points="1,1 7,4 1,7" />
                      </svg>
                    ) : isActive ? (
                      <svg viewBox="0 0 8 8" width="7" height="7" fill="currentColor">
                        <circle cx="4" cy="4" r="2.2" />
                      </svg>
                    ) : null}
                  </span>
                  {num}.
                </span>
                <span className="ampdeck__playlist-title">{row.title}</span>
                <span className="ampdeck__playlist-mood">{mood}</span>
                <span className="ampdeck__playlist-dur">{durText}</span>
              </button>
            );
          })}
        </div>

        <div className="ampdeck__hint-bar">
          {input === 'touch'
            ? 'Tap track to play · Swipe visualiser to switch'
            : 'Double-click a track to play · Space Play · ←/→ ±5s · ↑/↓ Vol · V Visual · N/P Track'}
        </div>
      </section>
    </div>
  );
}
