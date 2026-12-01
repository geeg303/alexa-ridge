# TODO / known issues

## Known issues (M1)
- The village terrain meets the coarser valley-wall mesh with small seams at the map edge, visible from far away.
- Lots are flat shelves, and there are hard drops where the ground was levelled for a lot. M2's terrain tools will smooth these.
- Doors don't yet check that there's floor on both sides. Validation warnings come in M4.
- Selling refunds 100%. Depreciation comes with the economy in M6.
- Undo/redo history is lost on reload. Save/load is M3.
- Wall coverings are the same on both sides; separate inside/outside coverings come in M2.
- The JS bundle is 610 KB (160 KB gzipped), mostly three.js. Code-splitting can wait until there is more content.

## Next: M2
Roofs (manual and auto, 6 types), multiple levels, stairs and elevators, foundations, basements, decks and balconies. Decorate tools: 24 wall coverings and 24 floor coverings, colour swatches and an eyedropper. Terrain tools.
