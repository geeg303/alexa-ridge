# Authoring Buy-mode objects

Every object in the Buy catalog is plain data in `data/objects/*.json` (`{ "objects": [ ... ] }`). All files are merged, sorted by file name. Types and validation live in `src/core/objectDefs.ts`; `data/objects/core.json` has worked examples of every shape and placement.

## Fields
| field | meaning |
|---|---|
| `id` | unique, kebab-case, e.g. `sofa-leather-3` |
| `name` | shown in the catalog, original (no brand names) |
| `price` | dollars, > 0. Rough guide: chair 60–200, sofa 400–1500, bed 300–1800, appliance 500–3000, hot tub 5000–9000 |
| `rooms` | 1+ of `lobby dining kitchen bedroom bathroom living retail rental bar spa locker staff storage outdoor` |
| `func` | one of `seating surfaces lighting decor plumbing appliances electronics storage signage skiing structure outdoor` |
| `size` | `[width, depth]` in whole 1 m tiles (1–6) |
| `h` | height in metres (0–12) |
| `place` | `floor` (stands on floor tiles), `wall` (hangs on a full wall, needs `elev` = bottom height, depth must be 1, `elev + h <= 3`), `counter` (sits on top of anything with `surface`), `ceiling` (hangs from the ceiling, `h <= 1.5`; model y=0 is its bottom, it is hung so its top touches the 3 m ceiling), `rug` (flat floor decor `h <= 0.05`, furniture can stand on it) |
| `outdoor` | `true` if a floor object or rug may also stand on the ground outside |
| `surface` | for tables/counters/desks/nightstands: height (m) of the top, so `counter` objects can go on it |
| `stats` | optional `comfort beauty light fun hygiene warmth`, each -10..10 |
| `provides` | capabilities (see `CAPABILITIES` in objectDefs.ts). Room types in `data/roomTypes.json` are detected from these |
| `seats` | how many guests can sit/lie |
| `swatches` | 1+ colour sets `{ "name", "a", "b", "c", "d" }` (`#rrggbb`; missing slots fall back to `a`). Give most objects 2–3 |
| `model` | list of primitives (below) |

## Model space
- Units are metres. x runs across the width `0..size[0]`, y is up from the floor, z runs through the depth `0..size[1]`.
- **The front faces +z** (z = depth). Chairs face +z, so their backrest is near z = 0. Wall objects have their back on the wall at z = 0 and stick out toward +z.
- `counter` objects: y = 0 is the top of the surface they sit on. `ceiling` objects: y = 0 is their lowest point.
- Small overhangs (up to 0.35 m past the footprint) are allowed, e.g. a sofa cushion or tree canopy.

## Primitives (`m` = swatch slot `a`/`b`/`c`/`d` or a fixed `#rrggbb`)
- `{ "s": "box", "p": [x0,y0,z0], "q": [x1,y1,z1], "m": "a", "rot": [rx,ry,rz] }`: box between two corners; optional rotation in degrees about its centre (X, then Y, then Z).
- `{ "s": "cyl", "c": [x,y,z], "r": 0.2, "r2": 0.1, "h": 0.5, "n": 10, "axis": "y", "m": "b" }`: cylinder from base centre `c` along `axis` (`x`, `y` or `z`) for length `h`. `r2` = top radius (0 makes a cone). `n` = sides (3 makes a triangular prism: with `axis: "z"` it points up, handy for little mountains in pictures).
- `{ "s": "sph", "c": [x,y,z], "r": 0.3 or [rx,ry,rz], "n": 8, "half": true, "m": "a" }`: ellipsoid; `half` keeps the top half (domes, cushions, shrubs).
- `{ "s": "lathe", "c": [x,y,z], "pts": [[r,y], ...], "n": 12, "m": "a" }`: surface of revolution around a vertical axis through `c`, points bottom to top (vases, lamp bases, bowls, tubs, pots).
- `{ "s": "wedge", "p": [...], "q": [...], "m": "a", "rot": [...] }`: right-angle ramp inside the box, full height at the back (z0) sloping to zero at the front (z1).

## Style
Low-poly alpine lodge look: warm woods, iron, wool reds and greens, slate and stone, cream plaster. Keep it chunky and readable from a distance: 3–15 primitives per object, cylinders 6–12 sides. Colours should be distinct enough that the parts read.

## Checking your work
With a dev server running (`npx vite --port 5175 --host 127.0.0.1`), open `http://127.0.0.1:5175/?preview=objects&file=<yourfile>` or screenshot it:
```
node tools/preview-shot.mjs out.png "file=lobby&cols=6"
node tools/preview-shot.mjs out.png "only=sofa-leather-3,armchair-wing&cols=2&sw=1"
```
The status box in the top-left lists catalog problems: it must say `catalog problems: 0`.
