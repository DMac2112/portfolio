# Games Night — DominikOS Studio Build Log

## Reuse Scan Summary (pre-build research)
- **Big Hill**: Studied `Jonek2208/Open-Ski-Jumping` (C#/Unity, GPL — ideas only) and `Antoni-Sokolowski/SJS-Ski-Jumping-Simulator`; no lightweight zero-dep pure-TS 2D ski-jump engine fits our 30 KB gzip budget, so we built an original deterministic TS engine adopting standard angle-of-attack aerodynamics and K-point + 5-judge scoring.
- **Sled Lines**: Studied `subprotocol/verlet-js` (MIT), `anuraghazra/Verly.js` (MIT), `JonasGruenwald/verlet-ts` (MIT), and `planck.js` (MIT); rigid-body engines exceed the budget and lack the classic Verlet stick-break feel, so we built a zero-dep 40 Hz 6-iteration Verlet rig + uniform spatial hash grid in pure TS.
- **Grains**: Studied `MaxBittker/sandspiel` (MIT, Rust/WASM — extra build toolchain) and `Mahnoor-Zaffar/The-2D-Falling-Sand-Physics-Simulator` (MIT, JS typed arrays) plus MIT awake-chunk / alternating-scan cellular automata patterns; built a zero-alloc flat typed-array TS engine for 60 FPS at 320×200 on phones.
- **Tower Hop**: Studied `kumi0708/2d-platformer-jump-lab` (MIT jump/wall-bounce lab) and `jakesgordon/javascript-tower-platformer` (MIT tower prototype); adopted coyote time, jump buffering and wall-bounce patterns in an original endless vertical climber engine with momentum-scaled jumps and falling floors.
- **Curves**: Studied `Curvytron/curvytron` (MIT, server/WebSocket multiplayer); built an offline-capable local multi-player + 3-tier raycast-bot deterministic TS engine with flat occupancy and age grids.
- **Snow Smash**: Studied `Rebanta-Gupta/Bouncing-Ball-Simulation` (Matter.js/p5.js — too heavy) and `kuhe/Angular-Baseball` (TS trajectory structure); built a zero-dep deterministic TS launch, bounce, snowball-growth and arctic-terrain engine.

---

## Grains

- **What it is**: A tactile falling-sand cellular automata lab with 15 interactive materials (`Sand`, `Water`, `Wall`, `Plant`, `Fire`, `Oil`, `Salt`, `Ice`, `Lava`, `Steam`, `Wood`, `Powder`, `Acid`, `Seed`, `Stone`) plus `Erase`, opening immediately alive on four handcrafted starter scenes (`Volcano Oasis`, `Alchemist's Bench`, `Hourglass Garden`, `Fire & Ice`).
- **Controls**:
  - Mouse / Touch: drag on canvas to paint (hold still with powders/liquids/fire to pour a continuous stream); right-click erases.
  - Keyboard: `Space` play/pause, `.` single step, `[` / `]` brush radius (`1, 3, 6, 12, 20`), `Z` / `Ctrl+Z` undo, `R` reset scene, `C` clear (undoable), `1`–`9` select material, `0` erase.
- **Key numbers**:
  - `320 × 200` (`64,000` cells) stored in flat `Uint8Array` / `Uint32Array` buffers with zero per-frame allocations in `step()` and `renderToBuffer()`.
  - `16 × 16` double-buffered awake chunks (`20 × 13 = 260` chunks) with boundary & corner wake propagation and alternating left/right scan direction every tick.
  - `16`-snapshot undo stack covering strokes and Clear; `34` headless Vitest tests (including awake-chunk sleep proof, all 15 material reactions, 200-step 320×200 perf check, and 200-trial Chemist vs Dropper bot proof).
- **Round 1 & Round 2 tuning**:
  - Round 1: Added continuous pouring while holding pointer still on pourable materials, reduced-motion liquid shimmer toggle, idle CPU skip while paused, active material/brush dot readout, and landscape/200% zoom toolbar compaction.
  - Round 2: *(pending full pass after all six games are built)*
- **What a tester should look at**:
  - Frame 1 life on `Volcano Oasis` (lava forging stone + rising steam + coastal seeds sprouting) and `Alchemist's Bench` (acid eating wood + lit gunpowder fuse).
  - Holding finger/mouse still to pour sand through water or oil onto water (oil floats, sand sinks) without scrolling the page on a phone.
  - Brush preview reticle accuracy, Clear + Undo restoration, and smooth 60 FPS on a phone in portrait and landscape.

---

## Sled Lines

- **What it is**: A warm drafting-paper sled-physics sketchbook where you sketch normal, boost, and scenery lines and launch a small Verlet-simulated wooden-sled rider with a fluttering crimson scarf down your track. Opens immediately alive on **First Drop**, includes **Twin Loop** and **Alpine Slalom** showcase tracks, saves locally, and packs tracks into `#sled=...` share links.
- **Controls**:
  - Mouse / Touch: drag to draw connected track segments (even live while playing!); right-drag, middle-drag, `Space`+drag, or Pan tool pans; wheel or two-finger pinch zooms.
  - Keyboard: `1` Track, `2` Boost, `3` Scenery, `4`/`E` Erase, `5`/`H` Pan, `Space` Play/Stop, `R` Back to Flag, `Ctrl+Z`/`Z` Undo, `Ctrl+Y`/`Y` Redo, `+`/`-` Zoom.
- **Key numbers**:
  - Fixed `40 Hz` Verlet physics (`FIXED_DT = 1/40`, `6` constraint iterations per step), `10`-point sled + rider body (`6` rigid sled sticks, `8` body sticks, `6` breakable mount sticks) + `5`-node trailing scarf, zero per-frame allocations.
  - Uniform spatial hash grid (`CELL_SIZE = 32` with DDA insertion and integer `seenStamp` deduplication) — tested at `3,000` lines with zero snagging and fast frame times.
  - `60`-step undo/redo stack, URL-safe base64 delta-quantized binary `#sled=` codec, `33` headless Vitest tests (all 3 built-in tracks verified end-to-end + 3,000-line perf test + 200-round Beginner vs Skilled builder bot proof).
- **Round 1 & Round 2 tuning**:
  - Round 1: Re-tuned `Twin Loop` exit pullouts (`95` units below loop bottoms to eliminate loop re-capture) and broadened `Alpine Slalom` valley curvature; added clickable one-tap `Restart (R)` pill on dismount, single-row horizontally scrollable phone toolbar, Space-vs-button focus guard, and idle redraw gating when no boost lines exist.
  - Round 2: *(pending full pass after all six games are built)*
- **What a tester should look at**:
  - Opening frame glides smoothly down **First Drop**; test switching to **Twin Loop** and **Alpine Slalom**, drawing live ramps ahead of the rider, erasing, undo/redo, Save/Load, and Share link `#sled=` round-trip.
  - Phone pinch-to-zoom, single-row toolbar scroll, and one-tap dismount restart without page scroll.
