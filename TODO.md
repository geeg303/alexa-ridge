# TODO / known issues

## Known issues (M1)
- The village terrain meets the coarser valley-wall mesh with small seams at the map edge, visible from far away.
- Lots are flat shelves with hard drops at their edges. The terrain tools can now smooth these by hand; nothing does it automatically.
- Doors don't yet check that there's floor on both sides. Validation warnings come in M4.
- Selling refunds 100%. Depreciation comes with the economy in M6.
- Undo/redo history is lost on reload (the world itself is saved).
- The JS bundle is 610 KB (160 KB gzipped), mostly three.js. Code-splitting can wait until there is more content.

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
- Nothing earns money yet: prices, hours and wages are settings only until guests arrive in M6.
- Paths are flat decoration; guests don't walk on them yet (M6). "No path" checks only look 2 m around an amenity.
- Quality weights (decor 45, light 25, comfort 15, space 15) are first guesses and will be tuned when guests react to them.
- "Dark room" checks count windows and lamps, not the time of day.
- A building on two lots, or a path through a building's doorway, isn't checked.
- Business names use the lot name; you can't rename businesses yet.

## Next: M5
The mountain: shape the slopes, paint trails that rate themselves (green / blue / black) from their steepness, build 5 lift types with towers and queues, and placeholders for snowmaking and grooming.
