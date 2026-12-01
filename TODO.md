# TODO / known issues

## Known issues (M1)
- The village terrain meets the coarser valley-wall mesh with small seams at the map edge, visible from far away.
- Lots are flat shelves with hard drops at their edges. The terrain tools can now smooth these by hand; nothing does it automatically.
- Doors don't yet check that there's floor on both sides. Validation warnings come in M4.
- Selling refunds 100%. Depreciation comes with the economy in M6.
- Undo/redo history is lost on reload. Save/load is M3.
- The JS bundle is 610 KB (160 KB gzipped), mostly three.js. Code-splitting can wait until there is more content.

## Known issues (M2)
- Roofs are rectangles. L-shaped buildings get one section per rectangle from Auto-roof, and the joins between sections aren't merged into valleys.
- Dormers, skylights, columns, arches, chimneys, awnings, pools and hot tubs from the brief are not in yet; they come with Buy mode (M3) as placeable objects.
- Stairs don't block walls drawn across them yet.
- Terrain under a building's footprint is locked; to reshape it, remove the building first.
- Elevators are a stair type for now (they climb one level). Multi-level elevators wait for guests in M6.

## Next: M3
Buy mode (catalog by room and function, place/rotate/recolour objects), room types from what's inside, ready-made starter buildings, save/load to local storage plus JSON export/import.
