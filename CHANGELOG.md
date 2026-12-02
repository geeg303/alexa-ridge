# Changelog

## Starting budget: $10 million (after M5)
- New games start with **$10,000,000** instead of $250,000, so there's room to build whatever you like.
- Games saved before this change get the difference ($9,750,000) added the first time they load, once. Saves are now version 4.

## M5: The mountain, trails and lifts (tag `m5`)
- **Mountain view** (⛰ Mountain button, or M): the slopes north of the village are now a real ski mountain. It is built from the game's seed with ridged noise and a weathering pass: about 290 m of vertical, gentle near the village and steeper near the top, with forest up to a tree line and snow-dusted rock on the steepest faces. It meets the village and the far mountains without seams.
- **Trails:** pick a width (8, 12, 20 or 30 m) and drag down the mountain. Draw one uphill and it's flipped. Trees are cut along the trail; tick **Glade** to leave them standing, which is cheaper and rates harder. Groomed trails show corduroy, and each one gets a sign at the top.
- **Automatic ratings:** the steepest 10% of the trail sets the sign: ● Easy under 15°, ■ Intermediate under 25°, ◆ Advanced under 35°, ◆◆ Expert steeper. Narrow trails (under 10 m) and glades rate harder. You can choose a different sign, and guests will trust it; the Ski area tab warns if a trail is signed easier than it skis.
- **Lifts:** 7 types in 5 families: magic carpet, T-bar, fixed-grip double and quad, detachable quad and six-pack, and gondola. Click the bottom station, then the top. Towers are placed automatically and grow taller where the cable would come too close to a ridge. Capacity, ride time, tower count and cost come from `data/lifts.json` and the lift's length. Lifts can't cross each other or climb steeper than their type allows.
- **Ski area tab:** trails and lifts form a network. It shows runs by colour, km of trails, lift capacity and vertical drop, and flags trails with no way up, trails that end nowhere, trails that climb, lifts with nothing to ski down, and anything you can't reach from the village.
- **Trail and lift panels:** rename, change a trail's sign, grooming on/off, snowmaking on/off (snow guns along the edge, $2,500 each), close a trail or remove a lift. Everything can be undone, and removing gives a full refund for now.
- **Placeholders:** grooming and snowmaking don't affect anything until weather arrives in M7. Lift queues and upkeep start when guests arrive in M6.
- Saves are version 3 (trails and lifts); older saves still load.
- **Fixed:** the message bubble at the top could swallow clicks meant for the game.
- Tests: 91 unit tests (20 new, including slope rating on planes of known steepness, a steep pitch on an easy run, narrow and glade bonuses, tower clearance over a ridge, branching runs, and a lift plus 3 trails rated green, blue and black on a stepped mountain) and 5 browser tests. The new one builds a chairlift and paints 3 trails through the UI, checks their ratings and that the ski area connects, then tries snowmaking, a new sign, undo and the Remove tool.

## M4: Businesses, management, village paths and outdoor amenities (tag `m4`)
- **Businesses are detected from what you build.** A building (rooms joined by doors and stairs) becomes a business when its rooms fit one of 15 types in `data/businesses.json`: hotel (lobby + 4 guest rooms), guesthouse, staff housing, café, restaurant, bar, shop, ski rental, spa, ticket office, plus outdoor ones (ice rink, tubing hill, terrain park, shuttle stop, event plaza). One building can hold more than one business. All 10 starter buildings are detected as the right business.
- **Problems are flagged with icons.** Each business gets a floating label over its building: ✓ ready, ⚠ warning or ⛔ problem. Checks: no entrance door, no cash register, no restroom (only where guests expect one), a room missing what it needs (kitchen without a stove, guest room without a bed), cramped or windowless rooms, rooms nobody can reach, understaffed, overpriced, and amenities with no path to them.
- **Quality from 0 to 100** per room and per business: decor (beauty of objects plus the price of the wallpaper and floor), light (windows and lamps), comfort (seats and beds) and space (crowded rooms lose points). Hotels, guesthouses and restaurants get tiers (Budget / Mid-range / Luxury, Casual / Fine dining). Luxury hotels also need a spa or restaurant in the building.
- **Management panel** (Businesses tab, in lot view and village view): price with a "Fair / Pricey / Too expensive" verdict from quality, opening hours, and staff per role with wages. Every change can be undone. Money doesn't flow yet: guests and income arrive in M6.
- **Village paths:** 8 path types (cobblestone, brick pavers, heated walkway, packed-snow trail, stone plaza, road, parking, timber boardwalk). Drag on the ground in village view to lay an L-shaped run 1-4 m wide. Not inside buildings or on lots you don't own. Removing refunds in full.
- **Outdoor amenities on public land:** outdoor things can now go on the land between lots, not just on your lots. 11 new objects: ice rink, skate hut, tubing lanes, terrain-park rail, box and kicker, shuttle shelter, event stage, village holiday tree, string lights, and a parking pay station.
- **Village bar** at the bottom in village view: Lots, Paths & roads, Outdoor, Businesses.
- Saves are version 2 (paths and business settings); version 1 saves still load.
- Tests: 71 unit tests (23 new) and 4 browser tests. The new one places the hotel, checks it's detected, changes its price, under-staffs it and sees the warning, undoes, then lays a path in village view and builds an ice rink on public land.

## M3: Buy mode, room types, blueprints, save/load (tag `m3`)
- **Buy mode:** a catalog of 207 original objects (furniture, kitchen and bar equipment, ski rental gear, spa, bathrooms, lighting, decor, signs, trees and landscaping, columns and beams). Every object is a small recipe of shapes in `data/objects/*.json`, with picture thumbnails and 2-3 colour choices each. Filter by room (lobby, kitchen, bar, rental...) and by function (seating, lighting, decor...).
- **Placement like The Sims 2:** floor items, wall items (paintings, sconces, ski racks: they turn to face out from the wall you point at), items that sit on tables and counters, ceiling lights, and rugs. R turns things. Furniture can't go through walls, block doorways or stairs, or float without a floor; outdoor items (trees, benches, hot tubs) can stand on the ground.
- **Move tool:** pick something up, carry it, turn it, recolour it, put it down (free). Things sitting on a table move with it. Delete sells what you're carrying. Sell refunds in full for now.
- **Columns hold up floors:** timber columns and stone pillars support the floor above, so big open rooms (lobbies, dining halls) can have storeys on top.
- **Room types:** 13 types (lobby, kitchen, bar, spa, rental shop, retail floor, restroom, locker room, guest room, staff room, dining room, lounge, storage) are detected from what's in each room, with labels floating over the rooms and hints for what's missing. You can also choose a room's type by hand. Types start to matter when businesses arrive in M4.
- **Blueprints:** 10 furnished starter buildings (log chalet, A-frame cabin, village café, ski rental shop, après bar, ticket office, two-storey staff dorm, three-storey Gasthof hotel, mid-mountain lodge, gondola base station). Click to place, R turns them, the cost is shown first. "Save a building" saves anything you've built as your own blueprint to place again.
- **Save and load:** the game autosaves as you build and continues where you left off. The Game menu has Save, Load, Export to a file, Import from a file and New game.
- **Fixed:** the cost tooltip next to the cursor was stuck in the top-left corner.
- Tests: 48 unit tests (13 new) and 3 browser tests. The new one furnishes a café through the UI, moves and sells things, sets a room type, saves a building as a blueprint and places a turned copy, then checks save → reload, load, and export → import all give back the identical world.

## M2: Roofs, levels, stairs, decorating and terrain (tag `m2`)
- **Levels:** basement plus up to 4 storeys (▲/▼ buttons or Page Up/Page Down). Upper floors must sit on walls below, with up to a 2 m overhang, so balconies and decks work. Floor outside the walls upstairs becomes a deck; railings close it off. The level you're editing is shown with everything above it hidden; in the basement the ground is hidden so you can see the dig.
- **Foundations:** 0.5, 1 or 1.5 m stone plinth under the whole ground floor (lifts everything on the lot).
- **Stairs:** straight wooden, straight stone, spiral and a glass elevator. Each climbs one level, cuts its own stairwell in the floor above, and needs floor at the top to step onto. R turns them; Sell removes them.
- **Roofs:** 6 types (gable, hip, mansard, A-frame, shed, flat) with a pitch slider, eave overhang, ridge direction (R) and 6 materials (shingle, slate, metal, cedar shake, snow-dusted, tar-paper) in several colours. Drag to place one, click to restyle it, or **Auto-roof** to cover every building on the lot. Gable ends take the colour of the walls under them.
- **Wallpaper tool:** 24 wall coverings (wood panelling, log, stone, brick, plaster, wallpaper, tile, Bavarian painted plaster, half-timbering and more), each with colour swatches. Inside and outside of each wall are separate. Click one side, drag along a run, or tick "Whole room".
- **Floors:** 24 floor coverings with swatches, including rubber matting for boot rooms.
- **Eyedropper:** Ctrl+click (or the Eyedropper tab) copies any wall side, floor, door, window, stairs or roof style.
- **Terrain tools:** raise, lower, flatten, smooth, and paint ground (snow, packed snow, gravel, stone, grass, path, dirt). Works on your lot plus 4 m around it, never under buildings. One drag = one undo step.
- All new content is data (`data/wallCoverings.json`, `roofs.json`, `stairs.json`, `ground.json`).
- Tests: 35 unit tests (14 new for M2) and 2 Playwright tests. The new one builds a two-storey house with stairs, wallpaper, auto-roof, foundation and terrain through the UI.

## M1: Village, lots, walls, rooms, floors, doors and windows (tag `m1`)
- Vite + TypeScript + Three.js + Preact project. The game rules in `src/core` have no rendering code, so the tests can check them directly.
- Procedural 256 × 256 m village: 40 flat lots laid out in rows with streets, 2 lots pre-owned, the rest for sale. Surrounding valley walls, a mountain range to the north, and about 2,000 low-poly pines.
- Sims 2-style camera: orbit, pan, zoom, and 90° Q/E rotation. Village view and lot edit, with the camera kept inside the lot in lot edit.
- Lots: select, buy (undoable), enter to build.
- Wall tool with straight and 45° runs, including diagonal walls. 8 wall styles: 3 full walls, 2 half walls and 3 fences, with corner posts where walls meet.
- Room tool: 4 walls plus an optional floor in one drag.
- Room detection: each tile is split into 4 triangles and filled outward from each spot until walls stop it, so diagonal rooms work. Fences don't close a room; half walls do. A live count of rooms is shown.
- Floor tool: paint a rectangle, fill a whole room, or remove a floor (refunded). 8 coverings with plank, checker, tile and stone patterns.
- 6 doors and 6 windows, drawn from data-defined models made of simple shapes. 1- and 2-wide openings, which cut their holes in the wall automatically. Flip with F.
- Sell tool: sell a door or window, or drag along walls to remove them (also removes their doors and windows). Full refund for now.
- Cutaway view: walls between the camera and a room drop to 1 m and update as the camera turns. Walls up and Walls down are also available.
- Undo/redo for every edit, including buying a lot (Ctrl+Z / Ctrl+Y or the buttons, 200 steps). Before you click, the cursor shows the cost or the reason a placement isn't allowed.
- Content lives only in `data/*.json`, which is checked for errors at startup and by the tests.
- Tests: 21 unit tests and a Playwright smoke test (load, build a room, place a door and window, undo/redo). GitHub Actions runs them all on every push.

## Design
- DESIGN.md draft (systems, data model, milestones) for review.
