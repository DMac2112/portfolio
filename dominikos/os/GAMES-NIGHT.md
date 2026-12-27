# Games Night — DominikOS Studio Build Log

## Reuse Scan Summary (pre-build research)
- **Big Hill**: Studied `Jonek2208/Open-Ski-Jumping` (C#/Unity, GPL — ideas only) and `Antoni-Sokolowski/SJS-Ski-Jumping-Simulator`; no lightweight zero-dep pure-TS 2D ski-jump engine fits our 30 KB gzip budget, so we built an original deterministic TS engine adopting standard angle-of-attack aerodynamics and K-point + 5-judge scoring.
- **Sled Lines**: Studied `subprotocol/verlet-js` (MIT), `anuraghazra/Verly.js` (MIT), `JonasGruenwald/verlet-ts` (MIT), and `planck.js` (MIT); rigid-body engines exceed the budget and lack the classic Verlet stick-break feel, so we built a zero-dep 40 Hz 6-iteration Verlet rig + uniform spatial hash grid in pure TS.
- **Grains**: Studied `MaxBittker/sandspiel` (MIT, Rust/WASM — extra build toolchain) and `Mahnoor-Zaffar/The-2D-Falling-Sand-Physics-Simulator` (MIT, JS typed arrays) plus MIT awake-chunk / alternating-scan cellular automata patterns; built a zero-alloc flat typed-array TS engine for 60 FPS at 320×200 on phones.
- **Tower Hop**: Studied `kumi0708/2d-platformer-jump-lab` (MIT jump/wall-bounce lab) and `jakesgordon/javascript-tower-platformer` (MIT tower prototype); adopted coyote time, jump buffering and wall-bounce patterns in an original endless vertical climber engine with momentum-scaled jumps and falling floors.
- **Curves**: Studied `Curvytron/curvytron` (MIT, server/WebSocket multiplayer); built an offline-capable local multi-player + 3-tier raycast-bot deterministic TS engine with flat occupancy and age grids.
- **Snow Smash**: Studied `Rebanta-Gupta/Bouncing-Ball-Simulation` (Matter.js/p5.js — too heavy) and `kuhe/Angular-Baseball` (TS trajectory structure); built a zero-dep deterministic TS launch, bounce, snowball-growth and arctic-terrain engine.

---

## Big Hill

- **What it is**: Night-time alpine ski jumping across three floodlit hills (**Pine Ridge K90**, **Eagle Peak K120**, **Cloud Giant K185**) with shifting wind gusts, half-meter distance measurement, five style judges (dropping high and low), hill records, and a two-round competition against 8 invented jumpers (`T. Brzoza`, `K. Lind`, `H. Vogt`, `J. Novak`, `M. Soren`, `L. Kemppa`, `D. Kral`, `A. Halvor`).
- **Controls**:
  - Mouse: click to drop in, take off at the red lip, set telemark before touchdown, and advance scoreboards; move mouse vertically in flight to lean.
  - Keyboard: `Space` / `Enter` drop, jump, telemark, advance; `←`/`→` or `↑`/`↓` lean; `R` restart competition.
  - Phone: tap to drop/jump/telemark; slide thumb along canvas in flight to lean (`14px` tap/drag threshold, `touch-action: none`).
- **Key numbers**:
  - Three analytic C1-continuous hill profiles (`K90 / HS100`, `K120 / HS134`, `K185 / HS205`) with `0.5m` arc-length lookup tables (`120 Hz` physics substeps, zero per-frame allocations).
  - Calibrated long quiet float flights (`~3.4–4.2s` on K90, `~4.1–5.0s` on K120, `~5.2–6.3s` on K185) with wind-coupled lift, telemark landing window (`[0.06, 0.72]s`), and FIS scoring (`60 / 60 / 120` base + `2.0 / 1.8 / 1.2` pts/m + 5 judges `0..20` in `0.5` steps).
  - `32` headless Vitest tests (hill C1 continuity & K-point calibration, takeoff timing, headwind vs tailwind, telemark/two-foot/fall rules, 5-judge scoring, 2-round competition, and 200-round Skilled vs Beginner bot proof across all 3 hills).
- **Round 1 & Round 2 tuning**:
  - Round 1: Calibrated per-hill `tableSpeed`, `aeroScale`, and wind-lift factor so headwind extends flight cleanly and calm skilled jumps land right around K+4m with quiet 3.5–6s glides; added in-world takeoff wind pennant, landing distance stake flag, clean unobstructed sky during flight, keyboard button-focus guard, and single-row phone HUD.
  - Round 2: *(pending full pass after all six games are built)*
- **What a tester should look at**:
  - Quiet wind-only audio bed during flight (muted cleanly when OS sound is off or window unfocused), rising cheering crowd when crossing the red K-point line, telemark crouch vs late-landing tumble, 5-judge dropped high/low marks, and persisted hill records across restarts (`dmos.v1.bighill`).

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

---

## Tower Hop

- **What it is**: An endless vertical stone-tower climber where horizontal run speed drives jump height, walls bounce and spin you higher, floors begin scrolling down after floor 5 and speed up every 30 seconds, multi-floor leaps chain combos, and the tower changes look every 50 floors (**Sandstone Keep**, **Slate Clocktower**, **Frost Bastion**, **Obsidian Forge**, **Starlit Spire**).
- **Controls**:
  - Keyboard: `←`/`→` or `A`/`D` run, `Space`/`↑`/`W` jump, `R` instant restart (or `Space`/`Enter` on game over).
  - Phone (tilt-free): hold the left or right half of the tower to run; auto-jump triggers at speed (`>= 150 px/s`) near ledges or swipe up (`dy <= -28 px`) anytime for an immediate jump.
- **Key numbers**:
  - `480 × 640` tower canvas (`36 px` stone walls, `408 px` playable shaft, `FLOOR_GAP = 84 px`, `BASE_JUMP = 565 px/s` + up to `+295 px/s` from run speed, wall bounce `×1.08` horizontal + `+170 px/s` spin lift).
  - `95 ms` coyote time, `115 ms` jump buffer, `3.2 s` combo meter, scroll starts at `50 px/s` on floor 5 and climbs `+28 px/s` every `30 s` up to `250 px/s`, milestone full-width decks every `50` floors.
  - Original code-drawn pixel hero with idle breathe, 4-frame run cycle, crouch-launch, wall-kick spin, and fall poses; `35` headless Vitest tests including 200-round Beginner vs Skilled bot proof.
- **Round 1 & Round 2 tuning**:
  - Round 1: Shortened and clamped ready prompt inside narrow shafts at 200% zoom, fixed two-thumb pointer handoff on phones, guarded toolbar button `Space` activation, and gated spin-star particles on `prefers-reduced-motion`.
  - Round 2: *(pending full pass after all six games are built)*
- **What a tester should look at**:
  - Building run momentum to chain wall-bounce spin jumps skipping 2–4 floors at once, combo banner glow and rising arpeggio tones, crisp biome shifts at floor 50 / 100 / 150 / 200, and smooth tilt-free two-thumb play on a phone.

---

## Curves

- **What it is**: A crisp graphite-court trail-survival multiplayer arcade game where everyone leaves a glowing colored ribbon with periodic gaps and the last rider alive scores. Supports 1 player against 1–5 bots across three skill levels (`Easy`, `Medium`, `Hard`), 2–4 players on one keyboard, or 1–2 players on a touch screen, plus 6 toggleable pick-ups (`Thin`, `Thick`, `Fast`, `Slow`, `Erase`, `Wall-Wrap`).
- **Controls**:
  - Desktop keyboard: P1 `←`/`→`, P2 `A`/`D`, P3 `J`/`L`, P4 `N`/`M`; `Space`/`Enter` next round or play again; `R` restart match.
  - Phone / Touch: 1P holds left or right half of the court to steer; 2P splits bottom half (P1) and top half (P2) with simultaneous multi-touch support (`touch-action: none`).
- **Key numbers**:
  - `640 × 480` arena backed by flat `Uint8Array` occupancy + `Uint32Array` tick-age grids (`307,200` cells) and a preallocated `512`-slot stamp ring buffer (zero per-frame heap allocation in `step()`).
  - `60 Hz` fixed-step physics (`BASE_SPEED = 108 px/s`, `BASE_TURN_RATE = 3.2 rad/s`, periodic `0.26 s` gaps every `2.3–4.1 s`), score target `10 * (players - 1)` with exact-lead tiebreak, `110 px` wall spawn clearance (`>= 95 px` between spawns), `1.1 s` directional spawn countdown.
  - 7-raycast bots (`-70°..+70°`) with three ranges (`76 / 130 / 195 px`) and human-like reaction/mistake cadence (`12% / 4% / 0.8%`); `33` headless Vitest tests including 200-round Easy vs Hard bot proof.
- **Round 1 & Round 2 tuning**:
  - Round 1: Aligned fullscreen target with the enclosing DominikOS window (`.win`/`.mwin`), added a plain Round 1 countdown control hint inside the court for both desktop and phone players, fixed narrow-landscape `flex-direction` override so scoreboard rail stays side-by-side, and added `:root[data-text="large"]` typography support.
  - Round 2: *(pending full pass after all six games are built)*
- **What a tester should look at**:
  - First second opens immediately on a live 1P vs 3 Medium bots Round 1 countdown with clear spawn arrows and control hint; verify no unfair early wall deaths, smooth gap threading, pick-up toggle On/Off, 2P–4P simultaneous keys, and 2P multi-touch halves on a phone.
