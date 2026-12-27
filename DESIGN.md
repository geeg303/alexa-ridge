# Ski Resort Tycoon: Design Document

Title: **Alexa Ridge** (named for Gianna's wife Alexa); the player's resort is "Alexa Ridge" and its base village "Alexa Ridge Village". This is an original ski-resort tycoon and village builder. The mountain and the base village are both player-built, and the building mode, modeled on the Build and Buy modes of The Sims 2, is the heart of the game. No real resort names, trademarks or copied assets are used: everything is original and generated as low-poly geometry in code.

Status: **M9 complete (tag `m9`), plus the M9.5 hardening and balance pass (tag `m9.5`). M10 (village expansion, section 16) is planned and waiting for Gianna's go-ahead.**

---

## 1. Goals and non-goals

**Goals**
- Deep, satisfying, piece-by-piece construction: walls, rooms, levels, roofs, surfaces and furniture, all on a grid.
- Buildings do real work. What a building *is* (hotel, restaurant, shop) comes from its rooms and objects, not from a prefab label.
- Content is pure data: a new wall covering, door, sofa or lift type means adding a JSON or TS data entry, with no engine code.
- A simulation that is deterministic, tested and independent of rendering.
- Runs in a desktop browser at 60 fps for a village of about 30 built lots and about 500 guests (target hardware: a mid-range laptop iGPU).

**Non-goals for v1**
- Multiplayer, mobile and touch controls. (Summer was a v1 non-goal; it is now M9, section 15.)
- Photoreal art. The look is flat-shaded low-poly with a warm, painterly color palette.
- Individual Sims-style guests with personalities. Guests are lightweight agents driven by needs.

---

## 2. Tech stack

| Area | Choice | Why |
|---|---|---|
| Language/build | TypeScript (strict) + Vite | As requested; fast HMR |
| 3D | Three.js | As requested; `InstancedMesh` + merged chunk geometry for performance |
| UI panels | Preact (3 KB) + plain CSS | Approved by Gianna. Catalogs, tabs, info panels and reports are a lot of UI. |
| State | Plain TS world model + command pattern | Undo/redo, save/load and testing all fall out of it |
| Tests | Vitest (core logic), Playwright (smoke) | As requested |
| Save | `localStorage` (autosave + 3 slots) + JSON export/import | As requested; versioned with migrations |
| Lint/format | `tsc --strict` only; no ESLint or Prettier is installed (code is formatted Prettier-style by hand, 160 columns) | The core-purity rule below is checked by a unit test instead |

No external asset downloads. Every mesh is built from data "model recipes" (section 5.6).

---

## 3. Architecture

```
src/
  core/        # PURE TS: no three.js, no DOM. Fully unit-tested. One flat folder of modules:
               #   world.ts, commands.ts, plan.ts / build2.ts (walls, floors, openings, stairs, roofs), objects.ts,
               #   rooms.ts / roomTypes.ts / businesses.ts, terrain.ts, mountain.ts, trails.ts, lifts.ts, skiNetwork.ts,
               #   lake.ts, season.ts, catalog.ts (loads + validates data/), blueprints.ts, save.ts + saveCheck.ts, rng.ts
    sim/         clock, weather, guests (needs, decisions), nav (flow fields), ski graph, hiking, economy ledger
  render/      # three.js: reads World, never mutates it (lot meshes, objects, roofs, mountain, guests, overlays, camera)
  ui/          # Preact: top bar, catalogs, info panels, resort/reports, tutorial, sound control
  game/        # engine.ts: the Game (input, tools -> Commands, camera, sim loop, autosave, UI state); storage.ts, boot.ts
  audio/       # sound.ts: synthesized effects, ambience and music (Web Audio)
  dev/         # demo, summer and reference scenes shared by tests, e2e and ?bench=1
data/          # ALL content: coverings, doors, windows, roofs, objects, lifts, businesses, room types, starter buildings
tests/  e2e/
```
A separate `tools/` layer (input -> tool -> Command) is planned (it lives in `game/engine.ts` today); see M10.

**Rules**
- `core/` never imports `render/`, `ui/`, `game/`, `audio/`, three.js or Preact, and never touches the DOM; a unit test enforces it (`tests/m9_5.test.ts`).
- The renderer keeps a "dirty set" from the world's change events and rebuilds only the affected chunk meshes.
- The sim runs on a fixed tick of 6 game seconds (`economy.json` `tickSeconds`; 3 ticks a real second at 1×). Speeds are pause, 1×, 3×, 10× and fast-forward (as many ticks as fit in a frame).

---

## 4. Spatial model (the core of build mode)

### 4.1 Grid and units
- 1 tile = 1 m × 1 m. A wall segment spans one tile edge (1 m). Each level is 3 m high, and a half wall is 1 m.
- **Village map:** 256 × 256 tiles, holding about 40 lots of varying size (12 × 12 up to 40 × 40).
- **Mountain:** a separate, larger heightmap (512 × 1024 cells at 4 m per cell) joined to the village at the base area. Lift base stations sit in the village.
- Coordinates are integer **grid points** (tile corners). Walls connect adjacent grid points, either orthogonally or diagonally (diagonal = across one tile).

### 4.2 Terrain
- Heightmap at grid points; a tile's height is the average of its corners.
- Each tile has a paint layer for ground material (snow, packed snow, gravel, stone, grass, dirt) and a snow-depth value for the sim.
- **Tools:** raise, lower, flatten (to a clicked height), smooth, and paint. Brush sizes are 1, 3, 5 and 9.
- Building on a lot auto-creates a **foundation platform**: walls on sloped ground sit on a foundation whose height is the highest corner. This matches The Sims 2 behavior and avoids leaning walls.

### 4.3 Levels
- `level` is an integer from −1 (basement) up to +4.
- A floor at level *n* exists on a tile quarter when the player places one. Rooms on upper levels need floor tiles beneath them.
- Platforms and decks are floor tiles without enclosing walls, and can have railings. Balconies are deck tiles that overhang the level below.

### 4.4 Walls
```ts
WallSegment {
  id, level, a: GridPoint, b: GridPoint,        // unit length; orthogonal or diagonal
  kind: 'full' | 'half' | 'railing' | 'fence',  // style id from data for railing/fence
  side: { front: CoveringId, back: CoveringId }, // per-side coverings (interior/exterior auto-resolved)
  openings: OpeningId[]
}
```
- **Wall tool:** drag between grid points to place a straight run, which becomes multiple unit segments. Shift snaps to 45°.
- **Room tool:** drag a rectangle to place 4 runs, skipping any that already exist. Shift+drag deletes.
- Overlapping or crossing walls are rejected. A diagonal and an orthogonal wall may meet only at grid points.
- **Wall joins:** corner geometry is computed per grid point from its incident segments (mitred, like Sims walls), not stored.

### 4.5 Room detection
- Each tile is split into **4 triangles** (N, E, S, W quarters). Diagonal walls run along triangle edges, so this exactly represents spaces split diagonally.
- **Flood-fill** over the triangles on each level. Wall segments, and the level's outer boundary, block movement between adjacent triangles.
- Any component that doesn't touch the lot boundary is an **enclosed room**. Recomputing is incremental: only components touching the edited walls are re-flooded.
- Each room stores: id, level, triangle set, area (m²), bounding box, adjacent rooms (via doors), assigned **room type** (data-driven), and cached **quality** (section 7.3).
- **Room type** is player-assigned through a room-info click. The game also suggests one from the room's contents (beds → guest room).

### 4.6 Openings (doors and windows)
```ts
Opening { id, wallRun: SegmentId[], defId, offset, swatch, flip }
```
- The opening definition gives the width in segments (1–4), the height, the sill height, whether it's a door (passable, adds a nav link) or a window (light and view), and a model recipe.
- Openings are placed on full walls only. Skylights are roof openings, and dormers are roof features.
- Validation: openings can't overlap, a door needs floor on both sides, and a garage door needs exterior access.

### 4.7 Floors and coverings
- Floor coverings are set **per tile quarter** (so diagonal rooms paint cleanly), with a "fill room" mode.
- Wall coverings are set **per segment side**, with a "fill room" mode (all inward-facing sides of a room) and an exterior-only mode.
- Bavarian facades are exterior coverings: painted plaster with trim patterns, and half-timbering with decals that are generated procedurally from a seed plus a palette.

### 4.8 Stairs and elevators
- Stairs are objects with a 1 × 4 footprint (straight) or 2 × 2 (switchback, L-shape) that connect level *n* and *n+1*. Placing them cuts a stair hole in the floor above automatically.
- Elevators are a 2 × 2 shaft object placed on every level they serve, and they connect vertically.
- Both add **nav links** between levels.

### 4.9 Roofs
```ts
Roof { id, level, rect | polygon, type: 'gable'|'hip'|'mansard'|'aframe'|'shed'|'flat', pitch: 15–60°, eave: 0–1 m, ridgeDir, material, snowCover: auto }
```
- **Manual tool:** drag a rectangle, choose a type and pitch, and rotate the ridge.
- **Auto-roof:** take the union of the topmost walled footprint, decompose it into rectangles (greedy maximal rectangles), and put a hip or gable on each. Overlapping roof meshes are left to intersect visually, the way Sims roofs do.
- Roof features: chimneys, dormers and skylights are objects that snap onto roof planes.
- Roof snow cover is driven by the weather sim (section 9), using a vertex-color blend.

### 4.10 Structural extras
Columns, arches, beams, timber framing, porches, awnings and chimneys are **objects with snapping modes**: snap to grid points, snap to wall tops, or snap to roof edge. They need no special engine code.

### 4.11 Camera and visibility
- **Orbit:** right mouse drag. **Pan:** middle mouse or WASD. **Zoom:** scroll wheel. Q/E rotate 90° steps; holding Alt allows free rotation.
- **Levels:** Page Up / Page Down. Levels above the active one are hidden.
- **Walls:** Up / **Cutaway** / Down, toggled with the `C` key. Cutaway lowers to half height any wall segment whose front face points toward the camera and that has a room behind it.
- **Views:** "Village view" (the whole map, lot outlines, overview camera) and "Lot edit" (camera clamped to one lot, build tools enabled). Mountain mode has its own camera bounds.

---

## 5. Data model and content (data-only extensibility)

All content lives in `data/*.json`. Each file is validated against a TS type and a runtime schema at load time; Vitest runs the same validation, so a typo in a data file fails the tests.

### 5.1 Coverings
`data/wallCoverings.json`, `data/floorCoverings.json`:
`{ id, name, category, price, beauty, material: MaterialRecipe, swatches: [...], tags }`

**Launch target: 24 wall coverings and 24 floor coverings.** Examples:
- **Wood and log:** knotty pine, log round, barn board
- **Stone and brick:** river stone, slate, brick
- **Plaster:** plain, Bavarian painted plaster
- **Wallpaper:** 6 wallpapers
- **Tile:** subway tile, mosaic
- **Floors:** carpets, rubber mat (boot-safe), heated stone

### 5.2 Openings
- **Doors (16):** single, double, French, sliding glass, barn, garage, automatic, arched, Dutch, and more.
- **Windows (22):** small, tall, picture, bay, arched, round, transom, shuttered alpine, dormer, skylight, and more.

### 5.3 Roof materials
Shingle, slate, standing-seam metal, cedar shake and copper. Each can be snow-dusted.

### 5.4 Objects (Buy mode)
**Launch target: 150+ objects.**
```ts
ObjectDef {
  id, name, price, upkeep, catalog: { room: RoomTag[], func: FuncTag },
  footprint: [w, d], height, placement: 'grid'|'free'|'wall'|'ceiling'|'counter'|'roof'|'gridPoint',
  stats: { comfort?, beauty?, light?, capacity?, hygiene?, fun?, warmth? },
  provides: Capability[],      // e.g. 'sleep', 'checkin', 'sell:retail', 'cook', 'serve', 'rent:skis', 'toilet', 'boot-dry'
  slots?: { seats?: n, serviceSpots?: [...] },  // where guests/staff stand or sit
  swatches: Swatch[],
  model: ModelRecipe
}
```

### 5.5 Business, room-type and lift data
- `data/roomTypes.json`: required and recommended capabilities, quality weights and allowed businesses.
- `data/businesses.json`: detection rules, default price ranges, staff roles, opening hours.
- `data/lifts.json`: capacity, speed, cost, maintenance needs.

### 5.6 Procedural models ("model recipes")
Every mesh is a small **data recipe**: a list of primitives (box, cylinder, cone, sphere, wedge, torus, and lathe or extrude profiles), each with a transform and a material slot. The material slot maps to the chosen swatch.

Example recipe for a stool: a cylinder seat plus 4 angled cylinder legs, with materials `{seat: swatch.primary, legs: swatch.secondary}`.

A builder turns the recipe into a single `BufferGeometry` (vertex colors, flat-shaded) and caches it by recipe and swatch. Repeated objects render as one `InstancedMesh`.

This keeps "add a new sofa" a pure data edit, and keeps the download tiny. An in-game **recipe preview page** (dev-only) shows every catalog item for visual QA.

### 5.7 Starter buildings and blueprints
- A blueprint is a lot-relative snapshot of walls, floors, openings, roofs, objects and coverings. It is plain JSON, so starter buildings are just blueprints shipped in `data/blueprints/`.
- **Launch target: 10 starter buildings.** Examples: a small chalet, A-frame cabin, 3-story alpine hotel, café, ski rental shop, après bar, ticket office, staff dorm, mid-mountain lodge and a gondola base station shell.
- The player can save any building as a blueprint and place copies, with a cost preview and a terrain/fit check.

---

## 6. Commands, undo/redo, cost

```ts
interface Command { label; cost(world): Money; validate(world): Issue[]; apply(world): void; revert(world): void }
```
- Every tool produces Commands, and a drag produces one composite Command.
- **History:** stores 200 Commands and supports Ctrl+Z / Ctrl+Y. Undoing a purchase refunds it in full, but only within the same build session (Sims-style). Selling an object later refunds less, depreciating to 85% after 1 game-day.
- **Cost preview:** the ghost preview shows `cost(world)` and any issues live. Red means you can't afford it or the placement is invalid.
- **Eyedropper (Ctrl+click):** picks a wall, floor, object or covering plus its swatch into the active tool.
- **Hand tool:** move or rotate a placed object as a move command, which costs nothing.

---

## 7. Business logic

### 7.1 Derivation
A building is a set of rooms connected by doors, or a union of walled components on one lot. Its business type is derived each time it is edited:
```
capabilities = union of objects' `provides` in valid rooms
businesses.json rules, e.g.
  restaurant(casual): rooms{kitchen, dining} + caps{cook, serve, register} + restroom
  hotel(mid):         rooms{lobby, guestRoom×≥4} + caps{checkin, sleep} + restroom
  luxury hotel:       hotel + avg room quality ≥ 70 + spa or fine dining in building
```
A building can host more than one business, for example a hotel with a ground-floor bar.

### 7.2 Validation
Validation warnings show as issue icons on rooms and buildings. Examples:
- no entrance door
- kitchen without a stove
- guest room without a bed
- no restroom in a public building
- business without a register
- stairs to nowhere

### 7.3 Room quality
```
quality = clamp( Σbeauty(objects, coverings) / area-normalizer
                 + lighting score (windows + lights vs area)
                 + comfort coverage (seats/beds vs capacity)
                 + cleanliness (sim) − crowding penalty, 0..100 )
```
Weights come per room type from `roomTypes.json`. Quality sets the price guests will accept and how much satisfaction they gain.

### 7.4 Management
Each business has a price level (or explicit prices for tickets and rooms), opening hours, and staff counts per role (front desk, cook, server, cashier, housekeeper, instructor, patroller, lift operator, groomer). Staff are abstract headcount with wages. If a role is understaffed, service slows down.

---

## 8. Village layout
- **Lots:** buy a lot (the price depends on land value). Village view shows them as buyable plots. The starting map has a few pre-owned lots plus a free base area.
- **Paths:** walkways, heated walkways (no snow-clearing cost, but they draw power), roads, parking, plazas, bridges and a covered bridge. These are path tiles on a separate layer, with auto-joined edges.
- **Outdoor amenities:** ice rink, event plaza, tubing hill, terrain park, gondola base, shuttle stop. These are larger multi-tile objects with businesses attached.
- **Outdoor decor:** lamps, pines, benches, fire pits, fountains, signs, holiday lights. All are objects. Fountains switch to their frozen variant when the temperature is below 0 °C.
- **Overlays:** guest traffic (heatmap from the sim), appeal/land value (beauty diffusion), noise, and walking distance to the nearest lift base. These are computed in `core/` as grids, drawn as a colored terrain overlay.

---

## 9. Mountain mode
- **Terrain:** procedural, using ridged fBm noise with an erosion pass. Its seed is chosen at new game and can be shown. Includes tree-line and forest density maps.
- **Trails:** paint a polyline with a width. Difficulty is auto-rated from the 90th-percentile slope along the trail: green < 15°, blue < 25°, black < 35°, double black above that. Narrow trails, or trails through dense trees, rate harder. The player can override the rating, and guests trust the sign.
- **Lifts:**
  - **Types:** magic carpet, T-bar, fixed double/quad, detachable quad/six-pack and gondola.
  - **Placement:** place the base and top stations, and towers auto-place along the terrain.
  - **Stats:** capacity (guests per hour) and ride time come from the data and the lift's length.
  - **Queues:** visible lines that guests wait in.
- **Operations:**
  - **Snowmaking:** guns on trails cost water, power and time, and only work when it's cold.
  - **Grooming:** assign snowcats to trails nightly. Grooming improves trail quality.
  - **Avalanche control:** risk on steep terrain after storms. Closing or controlling terrain costs staff time.
  - **Lift breakdowns:** happen randomly, scaled by age and maintenance budget.
- **Ski network graph:** trails and lifts form a directed graph that guest pathfinding runs on.

---

## 10. Simulation

### 10.1 Time and weather
- **Time:** a day runs 8:00–22:00 active, with nights fast-forwarded. The season has a player-set opening and closing date.
- **Weather:** a daily Markov model (clear / cloudy / snow / storm / warm spell) with temperature and snowfall. Powder days boost arrivals. Storms close upper lifts.
- **Seasons:** v1 is winter, with spring melt reducing snow depth. Summer comes in M9 (section 15).

### 10.2 Guests
- **Arrival:** by car (needs parking) or shuttle, with a daily volume driven by resort rating, weather, price level and lodging capacity.
- **Archetypes:** family, beginner, intermediate, expert, luxury, budget.
- **Attributes:** skill, budget, lodging (a booked room, or a day visitor) and needs (energy, hunger, warmth, fun, bathroom, shopping), each 0–100 and decaying at rates that depend on activity.
- **Decisions:** a utility AI scores candidate actions (ski a trail at my level, eat at a nearby restaurant, warm up at a lodge, shop, go to my room, leave). Scores weigh need urgency, quality, price vs. budget, and travel and queue time.
- **Pathfinding:** cached flow fields (as built; not hierarchical A*).
  - **Village and buildings:** one nav graph over the village tiles (ground level, inside and out) plus the floor tiles of the other levels, joined by doors and stairs (walls, fences and furniture block; paths are fastest, deep snow slowest). Each goal gets a Dijkstra distance field over the whole graph (`sim/nav.ts`), stored compactly and kept in an LRU cache; guests step to the neighbour closer to the goal.
  - **Mountain:** the trail/lift graph (`sim/skiNav.ts`): weighted choices of lift, run and branch at each node; hiking trails in `sim/hikeNav.ts`.
  - **Caching:** the nav graph, fields, places and ski graph are rebuilt from the world's version counters after build edits.
- **Arrival volume (M9.5):** the trail part of the daily volume counts only runs a lift leads to, and each run only for ground no other run already covers; runs under 150 m count in part, and past 3 + 5 per lift each further run adds a square root. Stacking many short or unconnected runs no longer buys guests.
- **Rendering:** guests are instanced capsule-and-ski figures with skill-colored jackets. Every guest is simulated individually; there is no statistical level of detail. Instead the number of day visitors is capped at `maxGuests` (700, `data/economy.json`).

### 10.3 Satisfaction and rating
Each guest's satisfaction is a running score built from met needs, quality, price fairness, crowding and queue time. The resort rating (0–5 stars) is an exponential moving average of departing guests' satisfaction, plus snow, terrain variety and village appeal. The rating drives future demand.

### 10.4 Economy
A daily ledger tracks:
- **Income:** lift tickets, season passes (sold before the season, which adds to the visitor base), room nights, food, retail, rentals and ski school.
- **Costs:** wages, upkeep (objects plus buildings by area), utilities (snowmaking, heated paths), loans with interest, and land purchases.
- **Reports:** daily, weekly and seasonal profit and loss.
- **Bankruptcy:** happens below a debt limit, after a warning period.

---

## 11. UI
- **Top bar:** money (with a +/− flash), date and time, weather icon and temperature, guest count, star rating, and speed controls.
- **Mode switcher:** Live / Build / Buy / Mountain. Village view vs Lot edit is toggled with `Tab`.
- **Build tabs:** walls, rooms, floors, doors, windows, roofs, stairs, structure, terrain, paths, decorate.
- **Buy catalog:** filter by room or by function. Item cards show a rendered thumbnail (generated from the recipe into an offscreen canvas), price, key stats and swatch dots.
- **Info panels:** click a building, room, object, guest, lift or trail.
- **Reports:** finances (charts), guest satisfaction breakdown, businesses table and lift stats.
- **Keyboard:** WASD/QE camera, Page Up/Down levels, C cutaway, Ctrl+Z/Y undo/redo, Delete to sell, R to rotate, Esc to cancel the tool, Space to pause, 1/2/3 for speed.

---

## 12. Decisions (answered by Gianna)
1. **Code and play-testing:** public GitHub repo `geeg303/alexa-ridge`. Gianna play-tests on her Windows PC: she pulls the repo and runs `npm install` then `npm run dev` (the README has PowerShell steps). Each milestone is a git tag (`m1`, `m2`, ...) and a GitHub release whose notes include play-test steps. Nothing is hosted on the box.
2. **Look and camera:** flat-shaded low-poly with warm alpine colors. Sims 2-style camera: orbit and zoom, with Q/E rotating in 90° steps.
3. **Map scale:** one village map of about 40 lots at the base of one big mountain (sections 4.1 and 9).
4. **Title:** *Alexa Ridge*.
5. **UI:** Preact approved.

## 13. Milestones
Each milestone ends running, with tests passing and a commit, plus a short summary and play-test steps. Then it waits for your go-ahead.

| # | Scope | "Done" means |
|---|---|---|
| **M1** | Project scaffold, village terrain, camera, lot system (buy/enter lot), wall + room tool (incl. diagonals, half walls, fences), floors, doors and windows (initial ~6 of each), cutaway view, undo/redo, cost preview | Playwright: load → enter lot → draw room → place door + window → undo/redo works. Vitest: wall graph, room detection incl. diagonals, commands |
| **M2** | Roofs (manual + auto, 6 types), levels/stairs/elevator/foundations/basement/decks/balconies, decorate tools (24 wall + 24 floor coverings, swatches, eyedropper), terrain tools | Build a 2-story chalet with a gable roof and painted facade |
| **M3** | Buy mode: catalog UI, 150+ objects from recipes, placement modes, hand tool, sell; room types + detection hints; blueprints + 10 starter buildings; save/load + export/import | Furnish a café; save → reload → identical world (round-trip test) |
| **M4** | Business derivation + validation, prices/hours/staff, village paths, outdoor amenities + decor | Hotel/restaurant/shop detected and validated with issue icons |
| **M5** | Mountain terrain, trail painting + auto rating, 5 lift types with towers and queues, snowmaking/grooming placeholders | Build a lift + 3 trails rated correctly (unit tests on slope rating) |
| **M6** | Guests (needs, utility AI, hierarchical pathfinding), economy loop, room quality | Guests arrive, ski, eat, sleep; money moves; deterministic sim test with seed |
| **M7** | Weather, seasons, breakdowns, avalanche control, reports, overlays | A full season plays out with reports |
| **M8** | Polish: sound (procedural WebAudio), tutorial, balancing, content expansion, performance pass | Content targets met, 60 fps target on reference scene |
| **M9** | Summer season (section 15): a year calendar, summer weather, green terrain, hiking and bike trails, summer lifts, a lake, summer guests, businesses and content, summer reports | A full year (winter, then summer) plays out with both report cards; guests hike, bike and use the lake; deterministic year test with seed |
| **M9.5** | Hardening and balance (from the Dec 26 review): arrivals from served, distinct trails; unreadable autosaves kept aside; id counters reconciled on load; save size/range limits; three.js chunk; keyboard-accessible catalogs; doc sync and a core-purity test | Trail spam test (40 stacked unconnected runs add no guests), autosave set-aside unit + browser tests, keyboard browser test |
| **M10** | Village expansion (section 16): staff housing and morale, 8 lodging types with room classes, 11 food and bar types with menus, meal times, terraces, evenings and noise, build-tool gaps (dormers, roof valleys, elevators, glass, lot merging, copy/paste, rename), 120 objects and 13 starters | Every new starter detected cleanly; staff, lodging and menus change the money in a deterministic season test; Staff and Lodging tabs work in the browser |

---

## 14. Risks and mitigations
- **Build-mode complexity (walls, rooms, roofs):** a large unit-test suite around the triangle flood-fill and wall joins; ship features incrementally behind tool flags.
- **Performance:** chunked merged geometry per lot and level, instancing, and simulation level-of-detail for guests. A frame-time overlay in the dev build.
- **Content volume (150+ objects):** the recipe system plus a dev preview page. Content is authored in batches per milestone.
- **Scope creep:** strict milestone gates; extras go to TODO.md.

---

## 15. M9: Summer season

The resort opens a second season each year. Everything built for winter stays; summer adds what's needed to earn money on the same mountain and village without snow. Summer is optional: an **Operations** switch decides whether the resort opens for summer (on by default). With it off, the game skips to the next winter as it does now.

### 15.1 Calendar
- A year is: **winter** (Dec 1, 120 days, as now) → spring shoulder (closed, skipped) → **summer** (Jun 15 to Sep 15, 93 days) → fall shoulder (closed, skipped).
- The clock bar shows the date, the season (Winter 2 / Summer 2) and the weather. Each season ends with its own report card and a pause, as winter does today. The skipped shoulders charge a reduced upkeep (buildings 25%, lifts 10%) in one lump on the report card, so off-seasons still cost something.
- Season dates and lengths live in `data/weather.json`: `season` (winter) and `summer.season`. (There is no separate `seasons.json`.)
- Lift condition recovers part-way over each shoulder (off-season maintenance), scaled by the maintenance setting.

### 15.2 Summer weather
- Its own Markov model in `data/weather.json` under `summer`: **sunny, cloudy, rain, thunderstorm, heat wave**, with monthly temperatures (Jun 8–20 °C, Jul 12–26 °C, Aug 11–25 °C, early Sep cooling).
- **Thunderstorms** close chairs and gondolas in the afternoon (lightning) and send hikers down. **Rain** cuts arrivals and turns bike trails muddy. **Heat waves** bring people to the lake and make guests thirsty and tired faster.
- **Trail wetness** (0–100) per hike and bike trail replaces snow depth: rain raises it, sun and wind dry it. Bike trails close above a set wetness ("too muddy"), and riding them while wet wears them.
- The village and mountain skies, light, rain (re-using the snowfall particles as rain) and fog follow the weather. Thunderstorms flash and rumble.

### 15.3 How it looks
- The mountain heightmap gets a summer colouring: meadow and grass on gentle slopes, darker forest floor under trees, rock on steep faces, and snowfields left only on the highest, steepest north faces. Pines lose their snow caps.
- Each village ground cover in `data/ground.json` gets a `summer` colour (fresh snow → grass, packed snow → dry grass, frozen dirt → soil, plowed street → asphalt). Roof snow, frozen fountains and holiday lights switch off.
- Ski runs show as mown grass strips with their signs; lifts keep running visibly when they're open for summer.
- Switching seasons rebuilds the terrain colours only (no geometry change), so it costs one mesh colour update, not a reload.

### 15.4 Hiking and bike trails
- The trail tool gets a **kind**: ski run (as now), **hiking trail** or **bike trail**. Hiking and bike trails are narrower (2–4 m), can be painted both uphill and downhill, and can share ground with ski runs.
- **Hiking trails** are rated by length and climb (easy / moderate / strenuous). Guests can walk them up or down, so a hike can start in the village with no lift. Viewpoints at the top add fun.
- **Bike trails** are downhill-only, rated from slope like ski runs but with their own thresholds (green < 8°, blue < 14°, black < 20°, double black above), plus **features** you can drop on them (berms, jumps, rock gardens) that make the rating harder and the ride more fun.
- A trail can be closed for summer or winter separately. Ski runs are closed in summer; hiking and bike trails are closed in winter.

### 15.5 Summer lifts
- Lifts in `data/lifts.json` get `summer: { runs, bikes }`. Chairs and gondolas run in summer; detachables and gondolas carry bikes; the magic carpet and T-bar don't run.
- **Sightseeing rides**: a guest can ride a gondola or chair up and back down just for the view (a ride ticket priced separately from the bike park pass).
- Summer lift hours default to 9:00–17:00 and are set in Operations. Lightning closures and breakdowns work as in winter.

### 15.6 The lake
- A new **Water** terrain tool in the village: dig a basin on lots you own (or the free base area) and it fills to a flat water level. Water is a new ground cover with its own nav rule (guests can't walk on it), and it freezes over in winter (shown as ice, and a skating area counts as a rink).
- Lakeside amenities (object-based businesses, like the rink and tubing hill today): **beach** (needs sand next to water), **swim dock**, **boat rental dock** (kayaks, paddleboards, rowboats), and **fishing pier**. Each checks that it touches water and warns if not.
- A small default lake is added to new games' free base area; existing saves get none (they can dig one).

### 15.7 Summer guests
- Summer uses its own archetype list in `data/guests.json` under `summer`: **family, hiker, casual rider, expert rider, sightseer, luxury, budget**. Riders have a bike skill (0–3) like ski skill; hikers have a fitness level that limits how strenuous a trail they choose.
- Needs stay the same six, but their rates change with the season: warmth becomes **comfort** in summer (falls in heat, rain and storms; shade, the lake, cafés and indoor places restore it). The utility AI gains actions: hike a trail, ride a bike trail, sightsee on a lift, swim, rent a boat, fish, play mini golf.
- Guests rent bikes like skis: a bike rental is any shop with the new bike rack/repair stand objects (the same rule that makes a rental room from ski racks).
- Rendering: summer guests wear t-shirts and shorts in archetype colours, hikers carry packs, riders are drawn on bikes (instanced, same LOD scheme).

### 15.8 Businesses, economy and content
- Winter-only amenities (rink, tubing hill, terrain park) close in summer; the new lake amenities, **mini golf** and an **alpine slide** (a placeable mountain amenity with its own track) are summer-only. Buildings (hotels, food, shops, spa, bars) run all year.
- New income lines: bike park passes, sightseeing rides, bike rentals, boat rentals, mini golf, alpine slide. New costs: trail crew (by trail length), lake upkeep. Snowmaking and grooming costs are winter-only.
- Operations gets a **Summer** section: open for summer, lift hours, bike park day pass price, sightseeing price, summer pass price.
- Content: about 30 summer objects (bike racks, repair stand, trail signs, picnic tables, sun loungers, umbrellas, kayak and paddleboard racks, flower boxes, a hammock, outdoor grills, a fire-pit ring), 2 new furnished starters (**Trailhead Bike Shop** and **Lakeside Boathouse Café**), sand and lawn ground covers, and 2 summer music cues.
- Sound: birds and insects by day, crickets at dusk, rain and thunder, bike freewheels near trails, water lapping near the lake.

### 15.9 Reports, overlays and UI
- The summer report card shows profit, guests, hikes, bike laps, sightseeing rides, lake visits, rain and thunderstorm days, muddy closures, breakdowns, the rating start → end, and top complaints and praise. The Reports tab can switch between seasons and shows a year total.
- The Conditions board shows hiking and bike trails (open, muddy, closed) in summer. New overlays: trail wetness and summer crowds.
- The tutorial gets a short "Your first summer" set of steps the first time summer opens (paint a bike trail, open a lift for bikes, dig a lake, place a beach), skippable like the winter tutorial.

### 15.10 Saves and tests
- Saves gain the year calendar, summer weather, trail wetness and water. A winter-only save loads into the same winter day it was saved on; summer starts after its next season.
- Unit tests (Vitest): the year calendar and shoulder skipping, the summer weather model, hike and bike ratings, wetness and mud closures, lightning closures, which lifts run in summer, bike rental detection, lake basin fill and water nav, lake amenity validation, summer guest decisions, summer economy lines, and a deterministic full-year run (winter then summer) with both reports.
- Browser tests (Playwright): switch a game to summer, paint a bike trail, open a lift for bikes, dig a lake and place a beach, run to the end of summer, and check the report card; the reference scene in summer still fits the frame budget.

---

## 16. M10: Village expansion: housing, lodging, food and drink, building (planned)

The village becomes the second half of the game. Today there are 2 lodging types, 3 food and drink types, a staff-housing type that does nothing, and the build tools still carry gaps from M2–M3. M10 makes where guests sleep, eat and drink, and where staff live, as deep as the mountain, and fills the build-tool gaps.

### 16.1 Staff housing and the workforce
- Staff become a real pool. Every staffed role needs workers. Each worker needs a **staff bed** (in staff housing, or a staff room in any building) or they **commute**: a commuter costs a wage premium (+35%) and is late on storm days, which slows service at the start of the day.
- **Staff morale** (0–100) comes from housing quality (bed quality, a staff kitchen and lounge), crowding and overwork (too few staff for the guests served). Low morale slows service and, below 25, staff quit, so roles go short until rehired (rehiring takes 1–3 days).
- A **Staff** tab in 📊 Resort shows headcount per role, housed vs commuting, morale, and the wage bill. Wages stay abstract, with no individual workers.
- Staff housing types: **staff dorm** (bunks, cheap), **staff apartments** (better morale), plus the existing **staff room** in any building.

### 16.2 Lodging
- **New lodging types:**
  - **Hostel**: bunk rooms; cheap, budget guests.
  - **B&B**: a guesthouse with breakfast included.
  - **Inn / lodge**: small hotel, 2–6 rooms.
  - **Hotel**: as now.
  - **Boutique hotel**: few rooms, quality 70+.
  - **Grand hotel / resort**: 12+ rooms; needs a restaurant, a bar and a spa or pool in the building.
  - **Condos**: units with a bedroom, a kitchenette and a living room, rented nightly.
  - **Cabins**: a whole small building rented to one party.
- **New room types:**
  - **suite**: bedroom plus lounge
  - **bunk room**
  - **kitchenette**
  - **en-suite bathroom**: a restroom inside a guest room; it raises that room's quality
  - **breakfast room**
  - **indoor pool / hot tub room**
- **Prices per room class** (standard, suite, bunk) instead of one nightly price per building. Guests pick a room by budget, quality and party size. Families take suites, condos and cabins; budget guests take hostels.
- **Ski-in / ski-out:** lodging near a lift base or trail end gets a location bonus (higher fair price, more bookings), and an overlay shows it.
- **Bookings:** occupancy depends on rating, season, price vs fair price, and lodging reputation, which is a separate rating per lodging business built from its guests' stays. A **Lodging** tab shows each business's rooms, who's in them, tonight's occupancy, average nightly rate and booking trend.
- Lodging guests eat breakfast (where included), spend evenings in the village, and complain about noise if a nightclub or bar is next door (see 16.3).

### 16.3 Restaurants and bars
- **New food types:**
  - **Bakery**: morning
  - **Pizzeria**
  - **Fondue / Alpine restaurant**
  - **Steakhouse / fine dining**
  - **Food truck / kiosk**: outdoor, no building
  - **Mountain hut**: a food place at a lift's top station, built as a small building on a mountain pad next to the lift
- **New bar types:**
  - **Après-ski bar**: busy 15:00–19:00
  - **Pub**
  - **Wine bar**
  - **Brewery**: brewing equipment, sells its own beer at a better margin
  - **Nightclub**: dance floor, DJ booth; open late, loud
- **Menus:** each food or drink business picks a **menu** from `data/menus.json`, e.g. coffee and pastries, burgers, pizza, fondue, tasting menu, craft beer, cocktails. A menu sets the price range, needs specific kitchen objects (pizza oven, fondue stations, brew kettles) and appeals differently to each guest type.
- **Meal times:** guests get hungry in waves (breakfast, lunch, après, dinner). Each business has seats (tables × chairs) and a kitchen capacity (stoves, ovens and cooks), so a full place makes guests wait or leave.
- **Terraces:** outdoor seating next to a food or bar building (a deck or patio with tables) adds seats and, on sunny days, appeal. Heaters make terraces usable in winter.
- **Evenings:** the day is extended to 02:00 for bars and clubs, so lodging guests go out after dinner. Bars and clubs are loud: they cut the quality of nearby guest rooms (a noise radius). An overlay shows it.

### 16.4 Building tools
These fill the M2–M3 gaps:
- **Roofs:** dormers and skylights; L-shaped and T-shaped buildings get joined roofs with valleys; gambrel and cross-gable types (8 in all).
- **Elevators** go up through every level.
- Decks and balconies get **railings and stairs to the ground** and count as terrace seating.
- **Glass** is drawn see-through.
- **Rename** any business.
- **Merge** two adjacent lots you own into one bigger lot, so you can build bigger.
- **Copy and paste** a room or a whole floor within a lot.
- Your own **blueprints are included in exported saves**.

### 16.5 Content
- About **120 new objects**:
  - bedroom sets in three tiers, bunks, sofa beds
  - kitchenettes, en-suite fixtures, hot tubs, an indoor pool
  - kitchen equipment per menu: pizza oven, fondue stations, grill line, bakery ovens, brew kettles and tanks, an espresso bar
  - bar sets per bar type, a dance floor, DJ booth and stage lights
  - terrace furniture and heaters
  - staff bunks and lockers
- **12 wall coverings, 12 floor coverings, 8 doors and windows.**
- **13 new furnished starter buildings** (27 in all):
  - Backpacker Hostel
  - Edelweiss B&B
  - Fireside Inn
  - Alpenblick Boutique Hotel
  - Summit Grand Hotel (a large multi-floor resort)
  - Ridge Condos
  - Larch Cabin
  - Staff Dorm
  - Holzofen Pizzeria
  - Fondue Stübli
  - Gipfel Mountain Hut
  - Après Barn (après-ski bar with a terrace)
  - Nightowl Club
- Each starter is detected as its business with no problems.

### 16.6 Economy and balance
- New income lines: breakfast, condo and cabin rentals, menu-specific food and drink, nightclub cover charge.
- New cost lines: commuter premium, food and drink stock (a share of sales, set per menu).
- Balancing target: a resort with a good lodging and dining village earns about as much in the village as on the mountain.

### 16.7 Saves and tests
- Saves gain staff pools and morale, room classes and prices, menus, lodging reputation, merged lots and evening hours. Old saves load: existing staff counts become commuters until housing exists, and existing hotels get a single "standard" room class at their old price.
- Unit tests:
  - staff beds and commuter wages, morale and quitting
  - detection of every new lodging, food and bar type and room type
  - room classes and party-size booking
  - ski-in/ski-out bonus
  - menus and their kitchen requirements
  - meal-time waves, seat and kitchen capacity
  - terrace seating, noise radius
  - elevators across levels, lot merging, copy/paste, roof valleys
  - every new starter detected cleanly
  - a deterministic season with a lodging-heavy village
- Browser tests: build a hostel and a condo from starters, set room prices, pick a menu, merge two lots, add a terrace, run to an evening and check the nightclub crowd and noise overlay, and check the Staff and Lodging tabs.
