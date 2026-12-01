# Changelog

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
