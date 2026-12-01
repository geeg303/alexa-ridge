// Roofs: a roof covers a rectangle of grid points on top of a level. Shapes are built in render/roofs.ts.
import type { RoofTypeId } from "./catalog";
import { detectRooms, triFromIndex } from "./rooms";
import type { Lot } from "./terrain";
import { MAX_LEVEL } from "./types";
import type { World } from "./world";

export interface Roof {
  id: string;
  level: number; // sits on top of this level's walls
  x0: number;
  y0: number;
  x1: number; // exclusive grid point (x1 > x0)
  y1: number;
  type: RoofTypeId;
  pitch: number; // degrees
  ridge: "x" | "y"; // ridge runs along this axis
  eave: number; // overhang, m
  material: string; // ref "roof-slate@1"
}

export function roofArea(r: Pick<Roof, "x0" | "y0" | "x1" | "y1" | "eave">): number {
  return (r.x1 - r.x0 + 2 * r.eave) * (r.y1 - r.y0 + 2 * r.eave);
}

export const inLotRoof = (l: Lot, r: Roof) => r.x0 >= l.x && r.x1 <= l.x + l.w && r.y0 >= l.y && r.y1 <= l.y + l.h;

/** Tiles fully inside a closed room on this level. */
function roomTiles(world: World, lot: Lot, level: number): Set<string> {
  const rm = detectRooms(world, lot, level);
  const count = new Map<string, number>();
  for (const r of rm.rooms)
    for (const t of r.tris) {
      const [x, y] = triFromIndex(lot, t);
      const k = `${x},${y}`;
      count.set(k, (count.get(k) ?? 0) + 1);
    }
  return new Set([...count].filter(([, n]) => n === 4).map(([k]) => k));
}

/** Greedy decomposition of a tile set into maximal rectangles (largest first). */
export function rectangles(tiles: Set<string>): { x0: number; y0: number; x1: number; y1: number }[] {
  const left = new Set(tiles);
  const out: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const has = (x: number, y: number) => left.has(`${x},${y}`);
  while (left.size) {
    let best = { x0: 0, y0: 0, x1: 0, y1: 0, a: 0 };
    for (const k of left) {
      const [sx, sy] = k.split(",").map(Number);
      // grow width first, then height, from every start tile
      let w = 0;
      while (has(sx + w, sy)) w++;
      for (let ww = w; ww >= 1; ww--) {
        let h = 0;
        outer: while (true) {
          for (let i = 0; i < ww; i++) if (!has(sx + i, sy + h)) break outer;
          h++;
        }
        if (ww * h > best.a) best = { x0: sx, y0: sy, x1: sx + ww, y1: sy + h, a: ww * h };
      }
    }
    for (let y = best.y0; y < best.y1; y++) for (let x = best.x0; x < best.x1; x++) left.delete(`${x},${y}`);
    out.push({ x0: best.x0, y0: best.y0, x1: best.x1, y1: best.y1 });
  }
  return out;
}

/** Auto-roof: covers every room tile that has nothing built above it with rectangles of the chosen roof. */
export function autoRoofs(world: World, lot: Lot, opt: { type: RoofTypeId; pitch: number; material: string; eave: number }, newId: () => string): Roof[] {
  const out: Roof[] = [];
  const covered = new Set<string>(); // tiles that have rooms on a higher level
  for (let level = MAX_LEVEL; level >= 0; level--) {
    const tiles = roomTiles(world, lot, level);
    const exposed = new Set([...tiles].filter((k) => !covered.has(k)));
    for (const r of rectangles(exposed)) {
      const ridge: "x" | "y" = r.x1 - r.x0 >= r.y1 - r.y0 ? "x" : "y";
      out.push({ id: newId(), level, ...r, type: opt.type, pitch: opt.pitch, ridge, eave: opt.eave, material: opt.material });
    }
    for (const k of tiles) covered.add(k);
  }
  return out;
}
