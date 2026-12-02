// Planners turn tool input into a validated Command plus a cost preview and issues.
// Nothing here mutates the World; History.exec(plan.cmd) does.
import { buyLotCommand, diffCommand, type Command } from "./commands";
import { parseRef } from "./catalog";
import { detectRooms, triFromIndex } from "./rooms";
import { stairwellTiles, tileSupported, wallPoints, wallSupported } from "./support";
import { MAX_LEVEL, MIN_LEVEL } from "./types";
import type { Lot } from "./terrain";
import type { GP, Quarter } from "./types";
import { canon, diagTile, floorKey, isDiagonal, parseWallKey, rectRuns, splitRun, wallKey, type Opening, type Wall } from "./walls";
import type { World } from "./world";
import { objectsCutByWall, objectsOnTiles, objectsOnWalls, objectTiles } from "./objects";

export interface Plan {
  cmd: Command | null;
  cost: number;
  issues: string[];
  /** wall segments the plan would add (for ghost preview) */
  newWalls: Wall[];
  /** floor keys the plan would paint */
  newFloors: string[];
}

const empty = (issues: string[] = []): Plan => ({ cmd: null, cost: 0, issues, newWalls: [], newFloors: [] });

function editableLot(world: World, lotId: number, issues: string[]): Lot | null {
  const lot = world.lot(lotId);
  if (!lot) {
    issues.push("No lot selected.");
    return null;
  }
  if (!lot.owned) {
    issues.push("You need to buy this lot before building on it.");
    return null;
  }
  return lot;
}

const inLotPoint = (l: Lot, p: GP) => p.x >= l.x && p.x <= l.x + l.w && p.y >= l.y && p.y <= l.y + l.h;
const inLotTile = (l: Lot, x: number, y: number) => x >= l.x && x < l.x + l.w && y >= l.y && y < l.y + l.h;

function wallsFromRuns(world: World, lot: Lot, level: number, runs: [GP, GP][], styleId: string, issues: string[], plannedFloors: Set<string> = new Set()): Wall[] {
  if (level < MIN_LEVEL || level > MAX_LEVEL) {
    issues.push("That level is out of range.");
    return [];
  }
  const style = world.catalog.wallStyle(styleId);
  const out = new Map<string, Wall>();
  for (const [a, b] of runs) {
    const segs = splitRun(a, b);
    if (segs === null) {
      issues.push("Walls must run straight or at 45 degrees.");
      return [];
    }
    for (const [p, q] of segs) {
      if (!inLotPoint(lot, p) || !inLotPoint(lot, q)) {
        issues.push("Walls must stay inside the lot.");
        return [];
      }
      const key = wallKey(level, p, q);
      if (world.walls.has(key) || out.has(key)) continue;
      const [ca, cb] = canon(p, q);
      out.set(key, { key, level, a: ca, b: cb, style: style.id, kind: style.kind });
    }
  }
  // two diagonals can't cross inside one tile
  for (const w of out.values()) {
    if (!isDiagonal(w.a, w.b)) continue;
    const t = diagTile(w.a, w.b);
    const other = t.tlbr ? wallKey(level, { x: t.x + 1, y: t.y }, { x: t.x, y: t.y + 1 }) : wallKey(level, { x: t.x, y: t.y }, { x: t.x + 1, y: t.y + 1 });
    if (world.walls.has(other) || out.has(other)) {
      issues.push("Diagonal walls can't cross each other.");
      return [];
    }
  }
  for (const w of out.values())
    if (!wallSupported(world, w, plannedFloors)) {
      issues.push("Upper-floor walls need a wall or floor underneath them.");
      return [];
    }
    for (const w of out.values()) {
      const cut = objectsCutByWall(world, level, w.a, w.b);
      if (cut.length) {
        issues.push(`Move the ${world.catalog.object(cut[0].def).name.toLowerCase()} first: the wall would go through it.`);
        return [];
      }
    }
  return [...out.values()];
}

export function planWalls(world: World, lotId: number, level: number, a: GP, b: GP, styleId: string): Plan {
  const issues: string[] = [];
  const lot = editableLot(world, lotId, issues);
  if (!lot) return empty(issues);
  const walls = wallsFromRuns(world, lot, level, [[a, b]], styleId, issues);
  if (issues.length) return empty(issues);
  if (!walls.length) return empty(["Those walls are already built."]);
  const cost = walls.length * world.catalog.wallStyle(styleId).price;
  return { cmd: diffCommand(`Build ${walls.length} m of wall`, cost, [lot.id], { addWalls: walls }), cost, issues, newWalls: walls, newFloors: [] };
}

function floorDiff(world: World, keys: string[], floorRef: string | undefined): { map: Map<string, [string | undefined, string | undefined]>; cost: number } {
  const map = new Map<string, [string | undefined, string | undefined]>();
  let cost = 0;
  const price = (ref: string) => world.catalog.floor(parseRef(ref).id).price / 4;
  for (const k of keys) {
    const before = world.floors.get(k);
    if (before === floorRef) continue;
    map.set(k, [before, floorRef]);
    if (floorRef) cost += price(floorRef);
    if (before) cost -= price(before); // replacing/removing refunds the old covering
  }
  return { map, cost: Math.round(cost) };
}

/** Drops floor keys over stairwells; reports unsupported upper-floor tiles. */
function buildableFloorKeys(world: World, lot: Lot, level: number, keys: string[], issues: string[], adding: boolean): string[] {
  const well = stairwellTiles(world, level);
  const below = level > 0 ? wallPoints(world, lot, level - 1) : new Set<string>();
  const out: string[] = [];
  let unsupported = false;
  for (const k of keys) {
    const [, xs, ys] = k.split(":");
    if (well.has(`${xs},${ys}`)) continue;
    if (adding && !tileSupported(level, Number(xs), Number(ys), below)) {
      unsupported = true;
      continue;
    }
    out.push(k);
  }
  if (unsupported && !out.length) issues.push("Upper floors need walls below them (they can stick out 2 m).");
  return out;
}

function rectTris(level: number, x0: number, y0: number, x1: number, y1: number): string[] {
  const keys: string[] = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let q = 0; q < 4; q++) keys.push(floorKey(level, x, y, q as Quarter));
  return keys;
}

/** Room tool: 4 walls around the rectangle a..b (grid points) plus a floor inside (if floorId). */
export function planRoom(world: World, lotId: number, level: number, a: GP, b: GP, styleId: string, floorId: string | null): Plan {
  const issues: string[] = [];
  const lot = editableLot(world, lotId, issues);
  if (!lot) return empty(issues);
  if (Math.abs(a.x - b.x) < 1 || Math.abs(a.y - b.y) < 1) return empty(["Drag out a room at least 1 x 1 m."]);
  const x0 = Math.min(a.x, b.x),
    y0 = Math.min(a.y, b.y),
    x1 = Math.max(a.x, b.x),
    y1 = Math.max(a.y, b.y);
  const fkeys = floorId ? buildableFloorKeys(world, lot, level, rectTris(level, x0, y0, x1, y1), issues, true) : [];
  if (issues.length) return empty(issues);
  if (level > 0 && floorId && fkeys.length < (x1 - x0) * (y1 - y0) * 4) return empty(["Part of that room would have no support: upper floors can stick out only 2 m past the walls below."]);
  const walls = wallsFromRuns(world, lot, level, rectRuns(a, b), styleId, issues, new Set(fkeys));
  if (issues.length) return empty(issues);
  const fd = floorId ? floorDiff(world, fkeys, floorId) : { map: new Map(), cost: 0 };
  if (!walls.length && !fd.map.size) return empty(["That room is already built."]);
  const cost = walls.length * world.catalog.wallStyle(styleId).price + fd.cost;
  return {
    cmd: diffCommand(`Build ${x1 - x0}x${y1 - y0} room`, cost, [lot.id], { addWalls: walls, floors: fd.map }),
    cost,
    issues,
    newWalls: walls,
    newFloors: [...fd.map.keys()],
  };
}

/** Floor tool: paint whole tiles in the tile rectangle a..b (inclusive tiles). floorId null = remove floor. */
export function planFloorRect(world: World, lotId: number, level: number, a: GP, b: GP, floorId: string | null): Plan {
  const issues: string[] = [];
  const lot = editableLot(world, lotId, issues);
  if (!lot) return empty(issues);
  const x0 = Math.max(lot.x, Math.min(a.x, b.x)),
    y0 = Math.max(lot.y, Math.min(a.y, b.y)),
    x1 = Math.min(lot.x + lot.w, Math.max(a.x, b.x) + 1),
    y1 = Math.min(lot.y + lot.h, Math.max(a.y, b.y) + 1);
  if (x1 <= x0 || y1 <= y0) return empty(["Floors must be inside the lot."]);
  const keys = buildableFloorKeys(world, lot, level, rectTris(level, x0, y0, x1, y1), issues, !!floorId);
  if (issues.length) return empty(issues);
  const fd = floorDiff(world, keys, floorId ?? undefined);
  if (!fd.map.size) return empty([floorId ? "Already that floor." : "No floor there."]);
  if (!floorId) {
    // tiles left with no floor at all can't keep furniture on them
    const bare = new Set<string>();
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        let left = 0;
        for (let q = 0; q < 4; q++) {
          const k = floorKey(level, x, y, q as Quarter);
          if (world.floors.has(k) && !fd.map.has(k)) left++;
        }
        if (!left) bare.add(`${x},${y}`);
      }
    const on = objectsOnTiles(world, level, bare);
    if (on.length) return empty([`Move or sell the ${world.catalog.object(on[0].def).name.toLowerCase()} on that floor first.`]);
  }
  const label = floorId ? `Floor ${fd.map.size / 4} m²` : `Remove floor ${fd.map.size / 4} m²`;
  return { cmd: diffCommand(label, fd.cost, [lot.id], { floors: fd.map }), cost: fd.cost, issues, newWalls: [], newFloors: [...fd.map.keys()] };
}

/** Floor tool "fill room": paints every triangle of the room containing the clicked triangle. */
export function planFloorFillRoom(world: World, lotId: number, level: number, x: number, y: number, q: Quarter, floorId: string): Plan {
  const issues: string[] = [];
  const lot = editableLot(world, lotId, issues);
  if (!lot) return empty(issues);
  if (!inLotTile(lot, x, y)) return empty(["Click inside a room on this lot."]);
  const rm = detectRooms(world, lot, level);
  const r = rm.roomOf[((y - lot.y) * lot.w + (x - lot.x)) * 4 + q];
  if (r < 0) return empty(["That spot isn't inside a closed room."]);
  const keys = rm.rooms[r].tris.map((t) => {
    const [tx, ty, tq] = triFromIndex(lot, t);
    return floorKey(level, tx, ty, tq);
  });
  const fd = floorDiff(world, buildableFloorKeys(world, lot, level, keys, [], true), floorId);
  if (!fd.map.size) return empty(["Already that floor."]);
  return { cmd: diffCommand(`Floor room (${rm.rooms[r].area} m²)`, fd.cost, [lot.id], { floors: fd.map }), cost: fd.cost, issues, newWalls: [], newFloors: [...fd.map.keys()] };
}

/** The consecutive collinear wall run an opening of width n would occupy, starting at the hovered segment. */
export function openingRun(world: World, hoverKey: string, n: number): string[] | null {
  const { level, a, b } = parseWallKey(hoverKey);
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const segAt = (i: number) => wallKey(level, { x: a.x + dx * i, y: a.y + dy * i }, { x: b.x + dx * i, y: b.y + dy * i });
  // prefer centring on the hovered segment: try offsets so the hovered segment is inside the run
  for (let start = 0; start > -n; start--) {
    const run: string[] = [];
    for (let i = start; i < start + n; i++) run.push(segAt(i));
    if (run.every((k) => world.walls.has(k))) return run;
  }
  return null;
}

export function planOpening(world: World, lotId: number, hoverKey: string, defId: string, flip: boolean): Plan {
  const issues: string[] = [];
  const lot = editableLot(world, lotId, issues);
  if (!lot) return empty(issues);
  const def = world.catalog.opening(defId);
  const hover = world.walls.get(hoverKey);
  if (!hover) return empty(["Point at a wall."]);
  if (!inLotPoint(lot, hover.a) || !inLotPoint(lot, hover.b)) return empty(["That wall is on another lot."]);
  const run = openingRun(world, hoverKey, def.width);
  if (!run) return empty([`Needs ${def.width} m of straight wall.`]);
  for (const k of run) {
    const w = world.walls.get(k)!;
    if (w.kind !== "full") return empty([`${def.type === "door" ? "Doors" : "Windows"} go in full-height walls.`]);
    if (world.openingBySeg.has(k)) return empty(["There's already a door or window there."]);
  }
  const hung = objectsOnWalls(world, new Set(run));
  if (hung.length) return empty([`Take down the ${world.catalog.object(hung[0].def).name.toLowerCase()} first.`]);
  if (def.type === "door") {
    const door = new Set<string>();
    for (const k of run) {
      const { a: p, b: q } = parseWallKey(k);
      if (p.y === q.y) door.add(`${Math.min(p.x, q.x)},${p.y}`).add(`${Math.min(p.x, q.x)},${p.y - 1}`);
      else if (p.x === q.x) door.add(`${p.x},${Math.min(p.y, q.y)}`).add(`${p.x - 1},${Math.min(p.y, q.y)}`);
    }
    for (const ob of world.objects.values()) {
      if (ob.level !== hover.level) continue;
      const od = world.catalog.object(ob.def);
      if (od.place === "floor" && objectTiles(ob, od).some((t) => door.has(`${t.x},${t.y}`)))
        return empty([`The ${od.name.toLowerCase()} would block that door.`]);
    }
  }
  const o: Opening = { id: world.newId("o"), def: def.id, level: hover.level, segs: run, flip };
  return { cmd: diffCommand(`Place ${def.name}`, def.price, [lot.id], { addOpenings: [o] }), cost: def.price, issues, newWalls: [], newFloors: [] };
}

/** Sell tool on a door/window: full refund (depreciation arrives with the economy in M6). */
export function planSellOpening(world: World, openingId: string): Plan {
  const o = world.openings.get(openingId);
  if (!o) return empty(["Nothing to sell there."]);
  const def = world.catalog.opening(o.def);
  const lot = world.lotAtPoint(parseWallKey(o.segs[0]).a);
  return { cmd: diffCommand(`Sell ${def.name}`, -def.price, lot ? [lot.id] : [], { removeOpenings: [o] }), cost: -def.price, issues: [], newWalls: [], newFloors: [] };
}

/** Sell tool drag over walls: removes the segments (and any doors/windows in them) with a full refund. */
export function planSellWalls(world: World, lotId: number, level: number, a: GP, b: GP): Plan {
  const issues: string[] = [];
  const lot = editableLot(world, lotId, issues);
  if (!lot) return empty(issues);
  const segs = splitRun(a, b);
  if (!segs) return empty(["Drag straight or at 45 degrees."]);
  const walls: Wall[] = [];
  for (const [p, q] of segs) {
    const w = world.walls.get(wallKey(level, p, q));
    if (w) walls.push(w);
  }
  if (!walls.length) return empty(["No walls there."]);
  const ops = new Map<string, Opening>();
  for (const w of walls) {
    const id = world.openingBySeg.get(w.key);
    if (id) ops.set(id, world.openings.get(id)!);
  }
  const hung = objectsOnWalls(world, new Set(walls.map((w) => w.key)));
  const refund =
    walls.reduce((s, w) => s + world.catalog.wallStyle(w.style).price, 0) +
    [...ops.values()].reduce((s, o) => s + world.catalog.opening(o.def).price, 0) +
    hung.reduce((s, o) => s + world.catalog.object(o.def).price, 0);
  return {
    cmd: diffCommand(`Remove ${walls.length} m of wall`, -refund, [lot.id], { removeWalls: walls, removeOpenings: [...ops.values()], removeObjects: hung }),
    cost: -refund,
    issues,
    newWalls: [],
    newFloors: [],
  };
}

export function planBuyLot(world: World, lotId: number): Plan {
  const lot = world.lot(lotId);
  if (!lot) return empty(["No lot selected."]);
  if (lot.owned) return empty(["You already own this lot."]);
  const issues = lot.price > world.money ? [`Costs $${lot.price.toLocaleString()}, you have $${Math.floor(world.money).toLocaleString()}.`] : [];
  return { cmd: issues.length ? null : buyLotCommand(lot), cost: lot.price, issues, newWalls: [], newFloors: [] };
}
