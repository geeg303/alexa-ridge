// Village paths: walkways, plazas, roads and parking painted on the ground, tile by tile (a layer above the terrain).
import { diffCommand } from "./commands";
import { footprint } from "./objects";
import type { Plan } from "./plan";
import type { GP, Quarter } from "./types";
import { floorKey } from "./walls";
import type { World } from "./world";

const empty = (issues: string[]): Plan => ({ cmd: null, cost: 0, issues, newWalls: [], newFloors: [] });

/** Tiles (x, y) in the rectangle between two tiles, inclusive. */
export function tileRect(a: GP, b: GP): GP[] {
  const out: GP[] = [];
  for (let y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y++) for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) out.push({ x, y });
  return out;
}

/** Tiles of an L-shaped run from a to b (horizontal first, then vertical), `width` tiles wide. */
export function tileRun(a: GP, b: GP, width = 1): GP[] {
  const seen = new Set<string>();
  const out: GP[] = [];
  const add = (x: number, y: number) => {
    for (let j = 0; j < width; j++)
      for (let i = 0; i < width; i++) {
        const k = `${x + i},${y + j}`;
        if (!seen.has(k)) {
          seen.add(k);
          out.push({ x: x + i, y: y + j });
        }
      }
  };
  const sx = Math.sign(b.x - a.x) || 1;
  for (let x = a.x; x !== b.x + sx; x += sx) add(x, a.y);
  const sy = Math.sign(b.y - a.y) || 1;
  for (let y = a.y; y !== b.y + sy; y += sy) add(b.x, y);
  return out;
}

/** Why a path can't go on this tile (null = fine). */
export function pathBlocked(world: World, x: number, y: number, blockers?: Set<string>): string | null {
  const n = world.terrain.size;
  if (x < 0 || y < 0 || x >= n || y >= n) return "That's off the map.";
  const lot = world.lotAtTile(x, y);
  if (lot && !lot.owned) return "That's someone else's lot. Buy it first.";
  if (lot) for (let q = 0; q < 4; q++) if (world.floors.has(floorKey(0, x, y, q as Quarter))) return "There's a building there.";
  if (blockers?.has(`${x},${y}`)) return "Something's standing there.";
  return null;
}

/** Tiles covered by things standing on the ground (not rugs). Paths can't be laid under them: move them first. */
export function groundBlockers(world: World): Set<string> {
  const out = new Set<string>();
  for (const o of world.objects.values()) {
    if (o.level !== 0) continue;
    const d = world.catalog.object(o.def);
    if (d.place !== "floor") continue;
    const [W, D] = footprint(d, o.rot);
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) out.add(`${o.x + i},${o.y + j}`);
  }
  return out;
}

/** Paint a path type (or erase with null) on tiles. Tiles that can't take a path are skipped; if none can, explains why. */
export function planPaths(world: World, tiles: GP[], pathId: string | null): Plan & { tiles?: GP[] } {
  const n = world.terrain.size;
  const def = pathId ? world.catalog.path(pathId) : null;
  const blockers = pathId ? groundBlockers(world) : undefined;
  const change = new Map<number, [string | undefined, string | undefined]>();
  const lots = new Set<number>();
  let cost = 0;
  let why: string | null = null;
  const ok: GP[] = [];
  for (const t of tiles) {
    const reason = pathBlocked(world, t.x, t.y, blockers);
    if (reason) {
      why ??= reason;
      continue;
    }
    const i = t.y * n + t.x;
    const before = world.paths.get(i);
    if (before === (pathId ?? undefined)) continue;
    change.set(i, [before, pathId ?? undefined]);
    if (def) cost += def.price;
    if (before) cost -= world.catalog.path(before).price; // replacing or erasing refunds the old path
    lots.add(world.ownerLot(t.x, t.y).id);
    ok.push(t);
  }
  if (!change.size) return { ...empty([why ?? (pathId ? "Already that path." : "No path there to remove.")]), tiles: [] };
  const label = def ? `${def.name} (${change.size} m²)` : `Remove ${change.size} m² of path`;
  return { cmd: diffCommand(label, cost, [...lots], { paths: change }), cost, issues: [], newWalls: [], newFloors: [], tiles: ok };
}
