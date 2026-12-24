// M2 planners: wall painting, stairs/elevators, roofs, foundations and terrain. Pure: nothing mutates the World.
import { parseRef, type RoofTypeId } from "./catalog";
import { diffCommand } from "./commands";
import type { Plan } from "./plan";
import { autoRoofs, inLotRoof, roofArea, type Roof } from "./roofs";
import { detectRooms, roomAt } from "./rooms";
import { stairCutTiles, stairLanding, stairTiles, tileInLot, type Dir, type Stair } from "./stairs";
import { stairwellTiles } from "./support";
import type { Lot } from "./terrain";
import { MAX_LEVEL, MIN_LEVEL, type Quarter } from "./types";
import { floorKey, wallKey, wallSides, type Side, type Wall } from "./walls";
import type { World } from "./world";
import { objectsOnTiles } from "./objects";

const empty = (issues: string[] = []): Plan => ({ cmd: null, cost: 0, issues, newWalls: [], newFloors: [] });

function ownedLot(world: World, lotId: number, issues: string[]): Lot | null {
  const lot = world.lot(lotId);
  if (!lot) issues.push("No lot selected.");
  else if (!lot.owned) issues.push("You need to buy this lot before building on it.");
  return lot && lot.owned ? lot : null;
}

// ------------------------------------------------------------------ wall coverings

export function wallCover(world: World, w: Wall, side: Side): string {
  return w.cover?.[side] ?? world.catalog.wallStyle(w.style).cover ?? "wc-plaster";
}

function coverDiff(world: World, sides: [Wall, Side][], ref: string) {
  const covers = new Map<string, [Wall["cover"], Wall["cover"]]>();
  let cost = 0;
  const price = (r: string) => world.catalog.wallCovering(parseRef(r).id).price;
  for (const [w, side] of sides) {
    if (w.kind === "fence") continue;
    const cur = covers.get(w.key)?.[1] ?? w.cover;
    const before = cur?.[side] ?? wallCover(world, w, side);
    if (before === ref) continue;
    covers.set(w.key, [w.cover, { ...cur, [side]: ref }]);
    cost += price(ref) - (w.cover?.[side] ? price(before) : 0); // custom coverings are refunded when replaced
  }
  return { covers, cost: Math.round(cost) };
}

/** Paint one side of each given wall segment. */
export function planPaintWalls(world: World, lotId: number, sides: [string, Side][], ref: string): Plan {
  const issues: string[] = [];
  const lot = ownedLot(world, lotId, issues);
  if (!lot) return empty(issues);
  const list: [Wall, Side][] = [];
  for (const [k, side] of sides) {
    const w = world.walls.get(k);
    if (w && w.kind !== "fence") list.push([w, side]);
  }
  if (!list.length) return empty(["Point at a wall (fences can't be painted)."]);
  const d = coverDiff(world, list, ref);
  if (!d.covers.size) return empty(["Already that covering."]);
  return { cmd: diffCommand(`Paint ${d.covers.size} wall side${d.covers.size > 1 ? "s" : ""}`, d.cost, [lot.id], { covers: d.covers }), cost: d.cost, issues, newWalls: [], newFloors: [] };
}

/** Paint every wall side that faces into the room containing triangle (x,y,q). */
export function planPaintRoom(world: World, lotId: number, level: number, x: number, y: number, q: Quarter, ref: string): Plan {
  const issues: string[] = [];
  const lot = ownedLot(world, lotId, issues);
  if (!lot) return empty(issues);
  const rm = detectRooms(world, lot, level);
  if (!tileInLot(lot, x, y)) return empty(["Click inside a room."]);
  const r = roomAt(rm, x, y, q);
  if (r < 0) return empty(["That side faces outdoors: untick 'Whole room' to paint outside walls."]);
  const list: [Wall, Side][] = [];
  for (const w of world.walls.values()) {
    if (w.level !== level || w.kind === "fence") continue;
    const s = wallSides(w.a, w.b);
    if (roomAt(rm, ...s.pos) === r) list.push([w, "pos"]);
    if (roomAt(rm, ...s.neg) === r) list.push([w, "neg"]);
  }
  const d = coverDiff(world, list, ref);
  if (!d.covers.size) return empty(["Already that covering."]);
  return { cmd: diffCommand(`Paint room (${list.length} wall sides)`, d.cost, [lot.id], { covers: d.covers }), cost: d.cost, issues, newWalls: [], newFloors: [] };
}

// ------------------------------------------------------------------ stairs & elevators

export function planStair(world: World, lotId: number, level: number, x: number, y: number, dir: Dir, defId: string): Plan & { stair?: Stair } {
  const issues: string[] = [];
  const lot = ownedLot(world, lotId, issues);
  if (!lot) return empty(issues);
  const def = world.catalog.stair(defId);
  if (level < MIN_LEVEL || level >= MAX_LEVEL) return empty(["There's no level above this one to connect to."]);
  const st: Stair = { id: world.newId("s"), def: def.id, level, x, y, dir };
  const tiles = stairTiles(st, def);
  if (!tiles.every((t) => tileInLot(lot, t.x, t.y))) return empty(["The staircase must fit on the lot."]);
  // no overlap with other stairs on this level, or with stairwells/stairs from the level below
  const taken = new Set<string>();
  for (const o of world.stairs.values()) {
    const od = world.catalog.stair(o.def);
    if (o.level === level) for (const t of stairTiles(o, od)) taken.add(`${t.x},${t.y}`);
    if (o.level === level - 1) for (const t of stairCutTiles(o, od)) taken.add(`${t.x},${t.y}`); // open stairwell here
  }
  if (tiles.some((t) => taken.has(`${t.x},${t.y}`))) return empty(["Something is already there."]);
  // the floor needs to exist under the stairs (except on the ground, where the lot is the floor)
  if (level !== 0) {
    for (const t of tiles) if (![0, 1, 2, 3].some((q) => world.floors.has(floorKey(level, t.x, t.y, q as Quarter)))) return empty(["Stairs need floor under them."]);
  }
  // no walls through the footprint (edges between its own tiles, or diagonals in its tiles)
  const set = new Set(tiles.map((t) => `${t.x},${t.y}`));
  for (const t of tiles) {
    const blockers = [
      set.has(`${t.x + 1},${t.y}`) ? wallKey(level, { x: t.x + 1, y: t.y }, { x: t.x + 1, y: t.y + 1 }) : null,
      set.has(`${t.x},${t.y + 1}`) ? wallKey(level, { x: t.x, y: t.y + 1 }, { x: t.x + 1, y: t.y + 1 }) : null,
      wallKey(level, { x: t.x, y: t.y }, { x: t.x + 1, y: t.y + 1 }),
      wallKey(level, { x: t.x + 1, y: t.y }, { x: t.x, y: t.y + 1 }),
    ];
    if (blockers.some((k) => k && world.walls.has(k))) return empty(["A wall is in the way."]);
  }
  // you must be able to step off at the top
  for (const t of stairLanding(st, def)) {
    if (!tileInLot(lot, t.x, t.y) || ![0, 1, 2, 3].some((q) => world.floors.has(floorKey(level + 1, t.x, t.y, q as Quarter))))
      return empty(["The top of the stairs needs floor to step onto (build the upper floor first)."]);
  }
  // furniture in the way, on this level or in the stairwell above
  const onStairs = objectsOnTiles(world, level, set, true).filter((o) => world.catalog.object(o.def).place !== "wall");
  const cut = new Set(stairCutTiles(st, def).map((t) => `${t.x},${t.y}`));
  const above = objectsOnTiles(world, level + 1, cut);
  const blocker = onStairs[0] ?? above[0];
  if (blocker) return empty([`Move the ${world.catalog.object(blocker.def).name.toLowerCase()} first.`]);
  // floors above the stairwell are cut away (and refunded)
  const floors = new Map<string, [string | undefined, string | undefined]>();
  let refund = 0;
  for (const t of stairCutTiles(st, def))
    for (let q = 0; q < 4; q++) {
      const k = floorKey(level + 1, t.x, t.y, q as Quarter);
      const f = world.floors.get(k);
      if (f) {
        floors.set(k, [f, undefined]);
        refund += world.catalog.floor(parseRef(f).id).price / 4;
      }
    }
  const cost = Math.round(def.price - refund);
  return { cmd: diffCommand(`Place ${def.name}`, cost, [lot.id], { addStairs: [st], floors }), cost, issues, newWalls: [], newFloors: [], stair: st };
}

export function stairAt(world: World, level: number, x: number, y: number): Stair | undefined {
  for (const s of world.stairs.values()) if (s.level === level && stairTiles(s, world.catalog.stair(s.def)).some((t) => t.x === x && t.y === y)) return s;
  return undefined;
}

export function planSellStair(world: World, lotId: number, stairId: string): Plan {
  const s = world.stairs.get(stairId);
  if (!s) return empty(["Nothing to sell there."]);
  const def = world.catalog.stair(s.def);
  return { cmd: diffCommand(`Sell ${def.name}`, -def.price, [lotId], { removeStairs: [s] }), cost: -def.price, issues: [], newWalls: [], newFloors: [] };
}

// ------------------------------------------------------------------ roofs

export interface RoofOptions {
  type: RoofTypeId;
  pitch: number;
  material: string;
  eave: number;
  ridge: "x" | "y";
}

export const roofCost = (world: World, r: Pick<Roof, "x0" | "y0" | "x1" | "y1" | "eave" | "material">) =>
  Math.round(roofArea(r) * world.catalog.roofMaterial(parseRef(r.material).id).price);

export function planRoof(world: World, lotId: number, level: number, a: { x: number; y: number }, b: { x: number; y: number }, opt: RoofOptions): Plan & { roof?: Roof } {
  const issues: string[] = [];
  const lot = ownedLot(world, lotId, issues);
  if (!lot) return empty(issues);
  if (level < 0) return empty(["Roofs go on the ground floor or above."]);
  const x0 = Math.min(a.x, b.x),
    y0 = Math.min(a.y, b.y),
    x1 = Math.max(a.x, b.x),
    y1 = Math.max(a.y, b.y);
  if (x1 - x0 < 1 || y1 - y0 < 1) return empty(["Drag out a roof at least 1 x 1 m."]);
  const roof: Roof = { id: world.newId("r"), level, x0, y0, x1, y1, type: opt.type, pitch: opt.pitch, ridge: opt.ridge, eave: opt.eave, material: opt.material };
  if (!inLotRoof(lot, roof)) return empty(["Roofs must stay inside the lot."]);
  const cost = roofCost(world, roof);
  return { cmd: diffCommand(`Build ${world.catalog.roofType(opt.type).name.toLowerCase()} roof`, cost, [lot.id], { addRoofs: [roof] }), cost, issues, newWalls: [], newFloors: [], roof };
}

/** Replace every roof on the lot with an automatic one over the top-most rooms. */
export function planAutoRoof(world: World, lotId: number, opt: Omit<RoofOptions, "ridge">): Plan & { roofs?: Roof[] } {
  const issues: string[] = [];
  const lot = ownedLot(world, lotId, issues);
  if (!lot) return empty(issues);
  const roofs = autoRoofs(world, lot, opt, () => world.newId("r"));
  if (!roofs.length) return empty(["Build some closed rooms first, then auto-roof covers them."]);
  const old = [...world.roofs.values()].filter((r) => inLotRoof(lot, r));
  const cost = roofs.reduce((s, r) => s + roofCost(world, r), 0) - old.reduce((s, r) => s + roofCost(world, r), 0);
  return { cmd: diffCommand(`Auto-roof (${roofs.length} section${roofs.length > 1 ? "s" : ""})`, cost, [lot.id], { addRoofs: roofs, removeRoofs: old }), cost, issues, newWalls: [], newFloors: [], roofs };
}

export function roofAt(world: World, lot: Lot, x: number, y: number, maxLevel: number): Roof | undefined {
  let best: Roof | undefined;
  for (const r of world.roofs.values()) {
    if (!inLotRoof(lot, r) || r.level > maxLevel) continue;
    if (x >= r.x0 - r.eave && x < r.x1 + r.eave && y >= r.y0 - r.eave && y < r.y1 + r.eave && (!best || r.level > best.level)) best = r;
  }
  return best;
}

export function planSellRoof(world: World, lotId: number, roofId: string): Plan {
  const r = world.roofs.get(roofId);
  if (!r) return empty(["Nothing to sell there."]);
  const c = roofCost(world, r);
  return { cmd: diffCommand("Remove roof", -c, [lotId], { removeRoofs: [r] }), cost: -c, issues: [], newWalls: [], newFloors: [] };
}

/** Change the restyle of an existing roof (type/pitch/material/ridge) as one undoable step. */
export function planRestyleRoof(world: World, lotId: number, roofId: string, opt: Partial<RoofOptions>): Plan {
  const r = world.roofs.get(roofId);
  if (!r) return empty(["No roof there."]);
  const next: Roof = { ...r, ...opt, id: r.id };
  const cost = roofCost(world, next) - roofCost(world, r);
  return { cmd: diffCommand("Change roof", cost, [lotId], { removeRoofs: [r], addRoofs: [next] }), cost, issues: [], newWalls: [], newFloors: [] };
}

// ------------------------------------------------------------------ foundation

export const FOUNDATION_HEIGHTS = [0, 0.5, 1.0];
export const FOUNDATION_PRICE = 900; // per 0.5 m of foundation height across the lot's buildings (flat fee for M2)

export function planFoundation(world: World, lotId: number, height: number): Plan {
  const issues: string[] = [];
  const lot = ownedLot(world, lotId, issues);
  if (!lot) return empty(issues);
  if (lot.foundation === height) return empty(["Already that foundation."]);
  const cost = Math.round(((height - lot.foundation) / 0.5) * FOUNDATION_PRICE);
  return {
    cmd: diffCommand(height ? `Foundation ${height} m` : "Remove foundation", cost, [lot.id], { foundation: { lotId: lot.id, before: lot.foundation, after: height } }),
    cost,
    issues,
    newWalls: [],
    newFloors: [],
  };
}

// ------------------------------------------------------------------ terrain

/** "lake" paints water (M9: the Water tool), "drain" turns water back into grass. Both are ground paints. */
export type TerrainMode = "raise" | "lower" | "flatten" | "smooth" | "paint" | "lake" | "drain";
export const GROUND_MODES: TerrainMode[] = ["paint", "lake", "drain"];
export const TERRAIN_PRICE = 3; // per grid point changed (paint: per tile, ground price)
const SKIRT = 4; // you may landscape this far past your lot's edge (not into other lots)

/** Grid points that can't move: anything under level-0 walls, floors or stairs, or outside your editable area. */
export function terrainLocked(world: World, lot: Lot): (x: number, y: number) => boolean {
  const locked = new Set<string>();
  const lockTile = (x: number, y: number) => {
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) locked.add(`${x + dx},${y + dy}`);
  };
  for (const k of world.floors.keys()) {
    const [l, x, y] = k.split(":").map(Number);
    if (l <= 0) lockTile(x, y);
  }
  for (const w of world.walls.values())
    if (w.level <= 0) {
      locked.add(`${w.a.x},${w.a.y}`);
      locked.add(`${w.b.x},${w.b.y}`);
    }
  for (const s of world.stairs.values()) if (s.level <= 0) for (const t of stairTiles(s, world.catalog.stair(s.def))) lockTile(t.x, t.y);
  const n = world.terrain.size;
  return (x, y) => {
    if (x < 0 || y < 0 || x > n || y > n) return true;
    if (locked.has(`${x},${y}`)) return true;
    const inMine = x >= lot.x - SKIRT && x <= lot.x + lot.w + SKIRT && y >= lot.y - SKIRT && y <= lot.y + lot.h + SKIRT;
    if (!inMine) return true;
    // inside another lot (strictly) is off-limits
    for (const o of world.lots) if (o.id !== lot.id && x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h) return true;
    return false;
  };
}

/**
 * One brush dab. Returns new heights for changed points (applied on top of `current`, which lets a drag
 * accumulate several dabs into one undoable stroke).
 */
export function brushHeights(
  world: World,
  lot: Lot,
  cx: number,
  cy: number,
  radius: number,
  mode: Exclude<TerrainMode, "paint" | "lake" | "drain">,
  current: Map<number, number>,
  flattenTo: number,
  locked = terrainLocked(world, lot),
): Map<number, number> {
  const t = world.terrain;
  const n = t.size + 1;
  const get = (x: number, y: number) => current.get(y * n + x) ?? t.h(x, y);
  const out = new Map(current);
  const r = Math.max(0.5, radius);
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > r || locked(x, y)) continue;
      const fall = 1 - (d / r) * 0.7;
      const h = get(x, y);
      let v = h;
      if (mode === "raise") v = h + 0.25 * fall;
      else if (mode === "lower") v = h - 0.25 * fall;
      else if (mode === "flatten") v = h + (flattenTo - h) * Math.min(1, fall * 0.8);
      else {
        let sum = 0,
          c = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (x + dx < 0 || y + dy < 0 || x + dx >= n || y + dy >= n) continue;
          sum += get(x + dx, y + dy);
          c++;
        }
        v = h + (sum / c - h) * 0.5 * fall;
      }
      v = Math.max(-5, Math.min(80, v));
      if (Math.abs(v - h) > 1e-4) out.set(y * n + x, v);
    }
  return out;
}

/** Turn accumulated stroke heights into a command (heights already in `after`). */
export function planTerrainStroke(world: World, lotId: number, before: Map<number, number>, after: Map<number, number>, label: string): Plan {
  const heights = new Map<number, [number, number]>();
  for (const [i, v] of after) {
    const b = before.get(i) ?? world.terrain.heights[i];
    if (Math.abs(v - b) > 1e-4) heights.set(i, [b, v]);
  }
  if (!heights.size) return empty(["Nothing changed (that ground is locked under a building or outside your land)."]);
  const cost = heights.size * TERRAIN_PRICE;
  return { cmd: diffCommand(label, cost, [lotId], { heights }), cost, issues: [], newWalls: [], newFloors: [] };
}

/** Tiles a ground-paint dab would change: tile index -> [before, after]. */
export function groundDab(world: World, lot: Lot, cx: number, cy: number, radius: number, groundIdx: number, locked = terrainLocked(world, lot)): Map<number, [number, number]> {
  const t = world.terrain;
  const ground = new Map<number, [number, number]>();
  const r = Math.max(0.5, radius);
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > r || x < 0 || y < 0 || x >= t.size || y >= t.size) continue;
      if (locked(x, y) && locked(x + 1, y + 1)) continue;
      const i = y * t.size + x;
      if (t.ground[i] !== groundIdx) ground.set(i, [t.ground[i], groundIdx]);
    }
  return ground;
}

export function planGroundPaint(world: World, lotId: number, cx: number, cy: number, radius: number, groundIdx: number): Plan {
  const issues: string[] = [];
  const lot = ownedLot(world, lotId, issues);
  if (!lot) return empty(issues);
  return planGroundChange(world, lot.id, groundDab(world, lot, cx, cy, radius, groundIdx), groundIdx);
}

export function planGroundChange(world: World, lotId: number, ground: Map<number, [number, number]>, groundIdx: number): Plan {
  if (!ground.size) return empty(["Already that ground (or it's not your land)."]);
  const g = world.catalog.ground[groundIdx];
  const cost = ground.size * g.price;
  return { cmd: diffCommand(`Paint ${g.name.toLowerCase()}`, cost, [lotId], { ground }), cost, issues: [], newWalls: [], newFloors: [] };
}

export { stairwellTiles };
