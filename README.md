# Alexa Ridge

An original ski resort tycoon and village builder, built with TypeScript, Vite, Three.js and Preact. See `DESIGN.md` for the full design.

## Play-test on Windows (PowerShell)

### One-time setup
```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
# close and reopen PowerShell so the new commands are found, then:
git clone https://github.com/geeg303/alexa-ridge $HOME\alexa-ridge
```

### Each new milestone
```powershell
cd $HOME\alexa-ridge
git pull
npm install
npm run dev
```
Then open the address it prints (http://localhost:5173). Press Ctrl+C in PowerShell to stop the game.

### Controls
- **New here?** A short tutorial starts on a new game and walks you through your first building, lift and trail. Press **?** at the top for all the controls or to start the tutorial again. 🔊 next to it sets the sound.
- **Camera:** right-drag to orbit; middle-drag or WASD/arrow keys to pan; mouse wheel to zoom; Q and E rotate 90°.
- **Village view:** click a lot to select it. Gold outlines are yours and white ones are for sale. "Build on this lot" (or Tab) enters lot edit. The bottom bar has:
  - **Paths & roads:** pick a path type and width, then drag on the ground (one corner per drag). "Remove path" refunds.
  - **Outdoor:** rinks, tubing lanes, terrain-park features, trees and benches, placed on the land between lots or on your own. R turns them; "Sell outdoor things" removes them.
  - **Businesses:** every business in the village (see below).
- **Mountain view** (⛰ Mountain at the top, or M):
  - **Trails:** pick a width, then drag down the mountain from top to bottom. The sign (●, ■, ◆, ◆◆) is set by how steep the steepest parts are. Click a trail in the list for its details: rename, sign, grooming, snowmaking.
  - **Lifts:** pick a lift type, click where the bottom station goes, then where the top goes (Esc cancels). Towers go in by themselves.
  - **Ski area:** totals, and a list of anything that doesn't connect (a trail with no lift up, a lift with nothing to ski down).
  - **Pick** selects a trail or lift by clicking it; **Remove** removes one (full refund).
- **Lot edit, bottom panel** (five tabs: Build, Buy, Blueprints, Room types, Businesses). In **Build**:
  - **Rooms:** drag a rectangle to get 4 walls plus a floor.
  - **Walls:** drag; runs snap straight or to 45°.
  - **Floors:** drag to paint, or tick "Fill whole room".
  - **Doors and Windows:** point at a wall and click; F flips which side faces out.
  - **Wallpaper:** click a wall side or drag along a run; tick "Whole room" to do every wall in a room. Click the coloured dots on a card to pick a colour.
  - **Stairs:** click to place; R turns them. Build the upper floor first so the top step has somewhere to land.
  - **Roofs:** drag over a building, or press Auto-roof. Pick the type, pitch and eaves in the panel; R turns the ridge; click a roof to restyle it.
  - **Terrain:** raise, lower, flatten, smooth or paint ground by dragging on your lot.
  - **Sell:** click furniture, a door, window, stairs or roof, or drag along walls.
  - **Eyedropper** (or Ctrl+click with any tool): copy a style from something already built.
- **Buy:** pick an item (filter by room or by type at the top), then click to place it; R turns it. Wall items hang on the wall you point at; lamps, registers and vases go on tables and counters. **Move** picks things up (free), **Sell** sells them, Ctrl+click copies anything you've placed.
- **Blueprints:** 10 ready-made, furnished buildings. Pick one, click an empty spot on your lot, R turns it. **Save a building** lets you drag a box around your own building to reuse it.
- **Room types:** each room is labelled from what's in it (a bed makes a guest room). The tab lists your rooms, what each one still needs, and lets you choose a type.
- **Businesses:** buildings become businesses from their rooms (lobby + 4 guest rooms = hotel, kitchen + dining room + register = restaurant, and so on; the empty tab lists every type). Each gets a label over it: ✓ ready, ⚠ warning, ⛔ problem. Click a label or a row for its quality, problems, price, opening hours and staff.
- **The resort clock** (just under the top bar): the game opens paused at 8:00. ▶ runs it, ▶▶ and ▶▶▶ are faster, ⏩ fast-forwards (a day in a couple of seconds), ❚❚ (or **Space**) pauses. Guests start arriving in the morning, the lifts run 8:30-16:00 and everyone goes home or to bed by 22:00. The stars are your resort rating and 👥 is how many guests are here now.
- **📊 Resort** opens the resort panel: **Overview** (today's guests, happiness, top complaints and praise), **Money** (income and costs today, and the last few days), **Guests** (everyone here and what they're doing; click one), **Places** (each business: price against what guests think is fair, open or closed and why, how busy). Click a guest on screen, or in the list, to see their needs, money spent and thoughts.
- **Weather and seasons** (M7): the clock bar shows the date, weather and new snow; hover it for the forecast. The 🗺 menu next to it shows map overlays (snow depth, snow surface, avalanche risk, lift status, crowds). In **📊 Resort**, **Conditions** is the lift and trail board, **Operations** sets lift maintenance, avalanche control, overnight snowmaking and the season pass price, and **Reports** has the week and season so far. At the end of each 120-day season you get a report card.
- **Speed keys:** Space pauses, **1 / 2 / 3** are the three speeds and **4** fast-forwards. **F3** shows frame stats.
- **Summer** (M9): after the 120-day winter the resort opens for a 93-day summer (Jun 15 to Sep 15; turn it off in **Operations**). The mountain turns green. In the trail tool, pick **Ski run**, **🥾 Hiking trail** or **🚵 Bike trail** before painting. Hiking trails can start at the village and climb up; bike trails need a lift that carries bikes (detachable quad, six-pack, gondola) and can get berms, jumps and rock gardens in the trail panel. Rain makes trails muddy and closes bike trails until they dry; thunderstorms stop chairs and gondolas for the afternoon. **Terrain → Lake / Drain** digs or fills water (new games start with a small lake); beaches, swim docks, boat and kayak rentals, fishing piers, mini golf, an alpine slide and a bike shop are in **Buy**. **Operations** has summer lift hours and the bike park, sightseeing and summer pass prices; **Reports** has a tab per season and a year total.
- **Performance check:** open http://localhost:5173/?bench=1 to build a big test village (30 buildings, about 500 guests) with the frame stats on. 55+ fps shows green. It's a throwaway test scene: it starts fresh and never autosaves, so your own game is untouched.
- **Game menu** (top right): Save, Load, Export to a file, Import from a file, New game. The game also autosaves as you build and picks up where you left off.
- **Levels:** the ▲/▼ buttons at the top (or Page Up/Page Down) change floors. The Foundation setting is in the Rooms panel.
- **Ctrl+Z / Ctrl+Y** undo and redo. **C** cycles the wall view (Walls up, Cutaway, Walls down). **Esc** cancels the current tool; Esc again or the Village button goes back.
- The cursor shows the cost before you click (red means invalid or too expensive).

### For developers
`npm test` runs the unit tests, `npx playwright test` the browser smoke test, and `npm run build` makes a production build. `SHOWCASE=1 npx playwright test showcase` saves screenshots of sample buildings to `test-results/`. Every catalog object can be previewed at `http://localhost:5173/?preview=objects` (see `docs/OBJECT_AUTHORING.md`); starter buildings are generated with `GEN_STARTERS=1 npx vitest run tests/gen-starters.test.ts`.

Milestones are tagged `m1`, `m2`, and so on. To play a specific one, run `git checkout m1`; to go back to the newest, run `git checkout master`.
