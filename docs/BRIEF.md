# Ski Resort Tycoon: Agent Build Prompt
You are building an original ski resort tycoon / village builder game, inspired by classic games like Ski Resort Tycoon, with a resort village modeled on the feel of Vail, Colorado (an alpine, Bavarian-style pedestrian village at the base of a big mountain). Do not use real trademarked names, logos, or copied assets. Everything must be original.

## Core vision
The player builds and runs a ski resort: the mountain (lifts, trails, snowmaking) AND a detailed base village (lodges, hotels, restaurants, shops, cabins). The building mode is the heart of the game and must be deep and satisfying, modeled on the Build and Buy modes of The Sims 2.

## Tech stack (default; propose changes before switching)
- TypeScript + Vite + Three.js, runs in the browser
- Low-poly procedural/placeholder art generated in code (no external asset downloads)
- All walls, floors, doors, windows, roofs, objects, lifts and items defined in data files (JSON/TS), not hardcoded
- Save/load to local storage + export/import JSON
- Unit tests (Vitest) for simulation/economy logic; Playwright smoke test that the game loads and a wall, room and object can be placed

## Building mode (most important; modeled on The Sims 2 Build/Buy modes)
Buildings are NOT prefabs. The player constructs them piece by piece, like The Sims 2, then furnishes and decorates them. Also provide a library of ready-made starter buildings that players can place whole, then edit.

### Build tools (structure)
- Wall tool: draw walls on a grid, including diagonal walls; room tool drags out rectangular rooms; half walls, railings, fences
- Auto-detect enclosed rooms; each room gets a type (lobby, dining room, kitchen, guest room, retail floor, restroom, locker room, bar, spa room, storage, staff room) that determines what it does in the sim
- Floors/levels: multiple stories, foundations, basements, platforms/decks, balconies, stairs, elevators; camera can cut away walls (walls up / cutaway / walls down) and view one level at a time
- Doors and windows: many styles and sizes (single, double, French, sliding, garage, automatic, arched windows, picture windows, dormers, skylights)
- Roofs: auto-roof plus manual roof tool with types (gable, hip, mansard, A-frame, shed, flat), pitch slider, eaves; roof materials (shingle, slate, metal, snow-dusted)
- Columns, arches, beams, timber framing, covered porches, awnings, chimneys
- Terrain tools: raise/lower/flatten/smooth, plus paint snow, gravel, stone and grass
- Pools/hot tubs, ponds, outdoor fireplaces

### Decorate tools (surfaces)
- Wall coverings applied per wall segment or per room: wood paneling, log, stone, brick, plaster, wallpaper, tile; separate interior and exterior sides
- Floor coverings per tile or per room: hardwood, stone, tile, carpet, rubber mat (for ski boot areas)
- Exterior facade materials and trim colors; Bavarian painted-facade style options
- Color/recolor system: most items come in multiple color and material swatches

### Buy mode (furniture and objects)
- Catalog sorted by room (lobby, dining, kitchen, bedroom, bathroom, retail, bar, spa, outdoor) and by function (seating, surfaces, lighting, decor, plumbing, appliances, electronics, storage, signage)
- Examples: check-in desks, sofas, fireplaces, dining tables, bar counters, stools, kitchen stations, beds, bunk beds, dressers, display racks, ski rental counters, boot dryers, ski racks, lockers, cash registers, hot tubs, saunas, massage tables, art, rugs, plants, chandeliers, antler lights, holiday decor
- Objects snap to the grid with rotation; toggle free placement for decor items
- Objects have gameplay stats: comfort, environment/beauty, capacity, function (e.g. a bed adds room capacity, a register enables sales, a kitchen station enables food service), price, upkeep
- Room quality = sum of objects, beauty, lighting and cleanliness; it affects guest satisfaction and what you can charge

### Business logic tied to the build
- A building's business type comes from its rooms and objects (e.g. kitchen + dining room + registers = restaurant; guest rooms with beds + lobby with check-in desk = hotel)
- Supported businesses include: luxury hotel, mid-range hotel, condos, cabins, chalets, hostel, fine dining, casual restaurant, cafe/bakery, food court, mid-mountain lodge, apres-ski bar, hot cocoa stand, ski/snowboard shop, rental shop, apparel and gift shops, grocery, ticket office, ski school, ski patrol/first aid, lockers, spa, staff housing, maintenance garage
- Validation checks warn about missing essentials (no restroom, no entrance, kitchen with no stove, guest room with no bed)
- Set prices, hours, and staff per business

### Village layout
- Lots: the village is divided into lots the player buys and builds on
- Paths: pedestrian walkways, heated walkways, roads, parking lots, bridges (incl. covered bridge), plazas
- Outdoor amenities: ice rink, event plaza, tubing hill, terrain park, gondola base station, shuttle stops
- Outdoor decor: lamps, pine trees, benches, fire pits, fountains (frozen in winter), signage, holiday lights
- Overlays: guest traffic, appeal/land value, noise, walking distance to lifts

### Quality-of-life
- Undo/redo, eyedropper (copy any wall/floor/object style), Hand tool to move items, sell/delete with refund, cost preview before placing
- Save a finished building as a reusable blueprint and place copies elsewhere
- Separate "village view" (whole resort) from "lot edit" (zoom into one lot to build), like the Sims neighborhood vs lot mode

### Content scale
- Adding variety must only require adding data
- Launch with lots of variety: aim for 20+ wall coverings, 20+ floors, 15+ doors, 20+ windows, 6 roof types, and 150+ buy-mode objects across categories, generated as low-poly procedural models

## Mountain mode
- Procedurally generated mountain terrain
- Draw ski trails with difficulty auto-rated from slope (green / blue / black / double black), plus manual override
- Lifts: magic carpet, T-bar, fixed chair, high-speed detachable quad/six-pack, gondola; lift queues and capacity
- Snowmaking, grooming (snowcats), avalanche control, lift maintenance/breakdowns

## Simulation
- Guests arrive by car/shuttle and have skill level, budget, and needs (energy, hunger, warmth, fun, bathroom, shopping)
- Guests pathfind between lodging, village, lifts and trails, and make choices based on needs, room quality and prices
- Satisfaction and resort rating drive future visitors
- Economy: lift tickets, season passes, room rates, food/retail revenue, staff wages, upkeep, loans
- Time: days, weather (powder days, storms, warm spells), seasons with opening and closing dates; summer mode is a later stretch goal

## UI
- Top bar: money, date, weather, guest count, rating
- Mode switcher: Live / Build / Buy / Mountain, with category tabs and item cards showing cost and stats
- Click any building, room, object or guest for an info panel
- Finance and guest-satisfaction reports
- Camera: orbit, pan, zoom, level up/down, wall cutaway toggle; keyboard + mouse

## How to work
1. Before writing code, write DESIGN.md (systems, data model, milestones) and ask me any clarifying questions.
2. Build in milestones. After each one, make sure it runs and the tests pass, commit to git, and give me a short summary plus how to play-test it. Then wait for my go-ahead before starting the next milestone.
3. Keep the code modular (simulation separate from rendering) so new content can be added by editing data only.
4. Keep a CHANGELOG.md and a TODO.md of known issues.

### Milestones
- M1: Terrain, camera, lot system, wall/room tool, floors, doors/windows, cutaway view, undo/redo
- M2: Roofs, stairs/multi-level, decorate tools (wall/floor coverings, swatches), terrain tools
- M3: Buy mode catalog and object placement, room detection and room types, blueprints/starter buildings, save/load
- M4: Business logic (buildings become hotels/restaurants/shops from their contents), prices/staff, village paths and outdoor amenities
- M5: Mountain mode: lifts and trails with auto difficulty rating
- M6: Guests with needs and pathfinding, economy loop, room quality
- M7: Weather, seasons, reports, overlays
- M8: Polish: sound, tutorial, balancing, content expansion
