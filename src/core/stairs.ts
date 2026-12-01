// Stairs and elevators: connect level L to L+1. Footprint is laid out along the facing direction.
import type { StairDef } from "./catalog";
import type { Lot } from "./terrain";

export type Dir = 0 | 1 | 2 | 3; // 0 = climbs toward north (-y), 1 = east, 2 = south, 3 = west

export interface Stair {
  id: string;
  def: string;
  level: number; // bottom level
  x: number; // bottom-left tile of the run
  y: number;
  dir: Dir;
}

export const FWD: Record<Dir, [number, number]> = { 0: [0, -1], 1: [1, 0], 2: [0, 1], 3: [-1, 0] };
export const RIGHT: Record<Dir, [number, number]> = { 0: [1, 0], 1: [0, 1], 2: [-1, 0], 3: [0, -1] };

/** All tiles of the footprint, with i = position along the run (0 = bottom) and j across. */
export function stairTiles(s: Pick<Stair, "x" | "y" | "dir">, def: StairDef): { x: number; y: number; i: number; j: number }[] {
  const [w, d] = def.footprint;
  const f = FWD[s.dir],
    r = RIGHT[s.dir];
  const out = [];
  for (let i = 0; i < d; i++) for (let j = 0; j < w; j++) out.push({ x: s.x + f[0] * i + r[0] * j, y: s.y + f[1] * i + r[1] * j, i, j });
  return out;
}

/** Tiles on level+1 whose floor is cut away for headroom. */
export function stairCutTiles(s: Stair, def: StairDef): { x: number; y: number }[] {
  const d = def.footprint[1];
  return stairTiles(s, def).filter((t) => t.i >= d - def.cutTiles);
}

/** Tiles just beyond the top of the run (where you step off on the upper level). Elevators/spirals: none required. */
export function stairLanding(s: Stair, def: StairDef): { x: number; y: number }[] {
  if (def.kind !== "straight") return [];
  const d = def.footprint[1];
  const f = FWD[s.dir];
  return stairTiles(s, def)
    .filter((t) => t.i === d - 1)
    .map((t) => ({ x: t.x + f[0], y: t.y + f[1] }));
}

export const tileInLot = (l: Lot, x: number, y: number) => x >= l.x && x < l.x + l.w && y >= l.y && y < l.y + l.h;
