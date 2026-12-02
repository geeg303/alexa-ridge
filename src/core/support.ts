// Structural rules for multi-level building: what holds up upper floors and walls, and where stairwells are.
import { stairCutTiles } from "./stairs";
import type { Lot } from "./terrain";
import { floorKey, wallKey, wallSides, type Wall } from "./walls";
import type { World } from "./world";

export const CANTILEVER = 2; // tiles an upper floor may extend past the walls below it

const inLot = (l: Lot, x: number, y: number) => x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h;

/** Is this object a load-bearing column (structure, floor-standing, at least 2.5 m tall)? */
export function isColumn(world: World, defId: string): boolean {
  const d = world.catalog.object(defId);
  return d.func === "structure" && d.place === "floor" && d.h >= 2.5;
}

/** Grid points on (level) that hold up the floor above: ends of full/half walls, and the corners of columns, as "x,y". */
export function wallPoints(world: World, lot: Lot, level: number): Set<string> {
  const pts = new Set<string>();
  for (const w of world.walls.values()) {
    if (w.level !== level || w.kind === "fence" || !inLot(lot, w.a.x, w.a.y) || !inLot(lot, w.b.x, w.b.y)) continue;
    pts.add(`${w.a.x},${w.a.y}`);
    pts.add(`${w.b.x},${w.b.y}`);
  }
  for (const o of world.objects.values()) {
    if (o.level !== level || !inLot(lot, o.x, o.y) || !isColumn(world, o.def)) continue;
    const d = world.catalog.object(o.def);
    const [W, D] = o.rot % 2 ? [d.size[1], d.size[0]] : d.size;
    for (let j = 0; j <= D; j++) for (let i = 0; i <= W; i++) pts.add(`${o.x + i},${o.y + j}`);
  }
  return pts;
}

/** Can a floor tile on `level` be held up? Ground and basement always; upper levels need a wall below within CANTILEVER. */
export function tileSupported(level: number, x: number, y: number, below: Set<string>): boolean {
  if (level <= 0) return true;
  for (let dy = -CANTILEVER; dy <= CANTILEVER + 1; dy++) for (let dx = -CANTILEVER; dx <= CANTILEVER + 1; dx++) if (below.has(`${x + dx},${y + dy}`)) return true;
  return false;
}

/** An upper-level wall needs a wall directly below it, or floor (existing or planned) on either side. */
export function wallSupported(world: World, w: Wall, plannedFloors: Set<string>): boolean {
  if (w.level <= 0) return true;
  if (world.walls.has(wallKey(w.level - 1, w.a, w.b))) return true;
  const s = wallSides(w.a, w.b);
  for (const [x, y, q] of [s.pos, s.neg]) {
    const k = floorKey(w.level, x, y, q);
    if (world.floors.has(k) || plannedFloors.has(k)) return true;
  }
  return false;
}

/** Tiles on `level` that are open stairwells (cut by stairs coming up from level-1). */
export function stairwellTiles(world: World, level: number): Set<string> {
  const out = new Set<string>();
  for (const s of world.stairs.values()) {
    if (s.level !== level - 1) continue;
    for (const t of stairCutTiles(s, world.catalog.stair(s.def))) out.add(`${t.x},${t.y}`);
  }
  return out;
}
