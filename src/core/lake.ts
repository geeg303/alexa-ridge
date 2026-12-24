// The lake (DESIGN.md 15.6): water is a ground cover (GROUND.water) that guests can't walk on. The renderer draws a flat
// water surface over each connected patch of it (ice in winter). New games get a small lake in the free base area.
import { GROUND } from "./terrain";
import type { World } from "./world";

/** Number of water tiles in the village. */
export function waterTiles(world: World): number {
  let n = 0;
  for (const g of world.terrain.ground) if (g === GROUND.water) n++;
  return n;
}

/** Where a starter lake fits: flat open land in the base area (north of the lots), off to the side so the middle stays
 *  free for lifts. Returns the ellipse centre and radii in tiles, or null when nothing fits. */
export function starterLakeSpot(world: World, rx = 9, ry = 6): { cx: number; cy: number; rx: number; ry: number } | null {
  const t = world.terrain;
  const n = t.size;
  const firstLot = Math.min(...world.lots.map((l) => l.y));
  let best: { cx: number; cy: number; score: number } | null = null;
  for (let cy = ry + 6; cy <= firstLot - ry - 4; cy += 2)
    for (let cx = rx + 8; cx <= n - rx - 8; cx += 2) {
      if (Math.abs(cx - n / 2) < 40) continue; // leave the middle for lift bases
      let lo = Infinity,
        hi = -Infinity,
        ok = true;
      for (let y = cy - ry - 1; y <= cy + ry + 1 && ok; y++)
        for (let x = cx - rx - 1; x <= cx + rx + 1; x++) {
          const i = y * n + x;
          if (world.lotAtTile(x, y) || world.paths.has(i) || t.ground[i] === GROUND.street) {
            ok = false;
            break;
          }
          const h = t.h(x, y);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
      if (!ok) continue;
      const score = hi - lo + Math.abs(cx - n * 0.3) * 0.01; // flattest, a little west of centre
      if (!best || score < best.score) best = { cx, cy, score };
    }
  return best ? { cx: best.cx, cy: best.cy, rx, ry } : null;
}

/** Paint a small lake with a sandy south shore into a new game's terrain (saved as terrain differences like any edit). */
export function addStarterLake(world: World): boolean {
  const spot = starterLakeSpot(world);
  if (!spot) return false;
  const t = world.terrain;
  const n = t.size;
  const inside = (x: number, y: number, grow = 0) => ((x + 0.5 - spot.cx) / (spot.rx + grow)) ** 2 + ((y + 0.5 - spot.cy) / (spot.ry + grow)) ** 2 <= 1;
  for (let y = spot.cy - spot.ry - 3; y <= spot.cy + spot.ry + 3; y++)
    for (let x = spot.cx - spot.rx - 3; x <= spot.cx + spot.rx + 3; x++) {
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      const i = y * n + x;
      if (inside(x, y)) t.ground[i] = GROUND.water;
      else if (inside(x, y, 2) && y >= spot.cy) t.ground[i] = GROUND.sand;
    }
  world.touch("terrain");
  return true;
}
