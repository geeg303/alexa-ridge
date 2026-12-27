# TODO / known issues

## Known issues (M1)
- The village terrain meets the coarser valley-wall mesh with small seams at the map edge, visible from far away.
- Lots are flat shelves with hard drops at their edges. The terrain tools can now smooth these by hand; nothing does it automatically.
- Doors don't yet check that there's floor on both sides. Validation warnings come in M4.
- Selling refunds 100%. Depreciation comes with the economy in M6.
- Undo/redo history is lost on reload (the world itself is saved).
- ~~The JS bundle is 610 KB~~: by M9 it was one 1,574 KB chunk (398 KB gzipped). Since M9.5 three.js is its own chunk (556 KB, 137 KB gzipped) and the app chunk is about 1,020 KB (263 KB gzipped), mostly content data needed at startup. Lazy-loading the reports UI and sound engine was left for later: both are used from the first frame (weather badge, alerts, the sound unlock).

## Known issues (M2)
- Roofs are rectangles. L-shaped buildings get one section per rectangle from Auto-roof, and the joins between sections aren't merged into valleys.
- Dormers and skylights are not in yet (they need roof-mounted placement); planned for M8 polish. Columns, arches, beams, chimneys, awnings, pools and hot tubs are in as objects.
- Stairs don't block walls drawn across them yet.
- Terrain under a building's footprint is locked; to reshape it, remove the building first.
- Elevators are a stair type for now (they climb one level). Multi-level elevators wait for guests in M6.

## Known issues (M3)
- Glass is drawn as pale opaque colour (no transparency yet), so things inside glass cases are hard to see.
- Your own blueprints are stored in this browser only; they aren't included in exported save files yet.
- Selling refunds 100% (depreciation comes with the economy in M6). Room types don't affect anything until businesses arrive in M4.
- Thumbnails are drawn the first time the catalog is opened, so the first open of the Buy panel takes a moment on slow computers.
- Hallways show as an untyped "Room" label.

## Known issues (M4)
- ~~Nothing earns money yet~~ (done in M6).
- Guests walk faster on paths since M6. "No path" checks only look 2 m around an amenity.
- Quality weights (decor 45, light 25, comfort 15, space 15) are first guesses and will be tuned when guests react to them.
- "Dark room" checks count windows and lamps, not the time of day.
- A building on two lots, or a path through a building's doorway, isn't checked.
- Business names use the lot name; you can't rename businesses yet.

## Known issues (M5)
- ~~Nothing moves yet~~ (done in M6: chairs move, guests queue).
- Trails are ribbons laid on the terrain; on sharp bumps the snow can show through at the edges. Trails can't be edited after painting (close and repaint).
- The mountain's shape can't be changed with the terrain tools (they work on village lots only).
- Grooming and snowmaking are switches only; they take effect with weather in M7. Avalanche control and lift breakdowns are M7.
- Most of this mountain is steep near the top, so long runs from the summit usually rate ◆ Advanced or harder. Easy runs belong on the lower slopes near the village.
- Lift prices are first guesses and will be balanced with the economy in M6 (the $10M starting budget makes them easy to afford for now).

## Known issues (M6)
- Balance is a first pass. A small resort lands around 3 stars; prices, wages, how many guests come and how fast needs drop will need tuning once there's more to build. Costs are the same every day (weather and seasons are M7).
- Riders move at the chair's speed but aren't lined up with individual chairs. Lift lines are drawn as a loose crowd at the bottom station.
- Guests cross open snow in a straight line between the village edge and a lift, and walk through trees on the way.
- Routes are flow fields over one walking graph (village, buildings and stairs), not a true hierarchical pathfinder. They're cached per destination and rebuilt after edits; fine at a few hundred guests.
- Guests only pick lifts whose bottom station is near the village; a lift that starts higher up is used only by people skiing down to it.
- Selling still refunds 100% (no depreciation yet). Multi-level elevators still climb one level.
- Staff are a number per role, not people walking around.

## Known issues (M7)
- ~~Only winter~~ (summer added in M9).
- Snowcats aren't vehicles yet: grooming is a per-run switch that takes effect overnight. Avalanche control is a resort-wide switch, not per run.
- Breakdowns happen anywhere along a lift at once; riders already on the chair still finish their ride.
- The bank only warns (alerts) when you're below the debt limit; nothing is repossessed.
- Balance is still first-pass: one café gets very crowded, and the demo resort earns about $1M a season.
- Weather visuals are sky, fog, light and falling snow; snow depth doesn't change how the terrain looks yet.

## Known issues (M8)
- ~~60 fps on the reference scene~~: confirmed on Gianna's PC (`?bench=1` holds 60 fps). The build box still draws in software at about 8 fps.
- ~~Sound mix~~: checked on real speakers, sounds fine.
- The tutorial's trail step only checks that a trail exists, not that it starts at a lift.
- Guests are small at village zoom; there's no level of detail for far-away guests yet.

## Known issues (M9)
- The off-season weeks between winter and summer pass in a blink (you pay a share of upkeep for them); there's no spring or autumn.
- The alpine slide is 4×6 tiles (objects are capped at 6×6), so it's a short track.
- Sightseers riding back down a lift are drawn walking, not sitting on a chair.
- Hikers walk straight between the village edge and the trailhead, through trees, like skiers walking to a lift.
- Starter buildings don't put furniture outside (bike racks, deck chairs); place those yourself.
- Fountains and string lights look the same in both seasons.
- Summer balance is first-pass: the demo resort makes about $460k over a summer against about $1M in winter, and its small beach gets very crowded.

## Known issues (M9.5)
- Pass holders are added on top of the day-visitor cap, so on a busy day the hill can go a little over `maxGuests` (700).
- The Load menu describes the save slot before checking it; a damaged slot can break the menu render.
- Older autosaves set aside as `alexa-ridge:autosave-corrupt-<time>` can only be reached through the browser's dev tools (Application → Local Storage); there's no in-game list yet. The newest three are kept.
- User blueprints in localStorage aren't shape-checked yet (needed before M10 puts them in exported saves).
- Selling still refunds 100%, and money has no consequence below zero beyond the credit freeze.

## Next
- M10: village expansion (DESIGN.md section 16): staff housing, lodging, restaurants and bars, building tools.

## Ideas for after M8 (not scheduled)
- ~~Summer season (hiking, mountain biking, lake)~~: done in M9.
- Snowcats and ski patrol as visible vehicles and staff; walking staff.
- A level of detail for distant trees and guests; snow depth shown on the terrain.
- Loans, land prices that rise with the resort, depreciation when selling.
