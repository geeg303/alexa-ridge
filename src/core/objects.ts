// Buy mode: placed objects, placement rules, and the place / move / sell planners.
import { diffCommand } from "./commands";
import type { ObjectDef } from "./objectDefs";
import { parseRef } from "./catalog";
import { stairCutTiles, stairTiles } from "./stairs";
import type { Plan } from "./plan";
import type { Lot } from "./terrain";
import { floorKey, parseWallKey, wallKey, type Wall } from "./walls";
import { COMMONS, type World } from "./world";
import type { GP } from "./types";
import { isColumn, tileSupported, wallPoints } from "./support";

export interface PlacedObject {
  id: string;
  def: string; // object id (data/objects/*.json)
  sw: number; // swatch index
  level: number;
  x: number; // min tile of the rotated footprint
  y: number;
  rot: 0 | 1 | 2 | 3; // 0 = front faces south (+y), 1 = west, 2 = north, 3 = east
}

/** Direction the front of an object faces, per rotation: (dx, dy) on the grid. */
export const FRONT: Record<0 | 1 | 2 | 3, [number, number]> = { 0: [0, 1], 1: [-1, 0], 2: [0, -1], 3: [1, 0] };

export const objRef = (o: PlacedObject) => (o.sw ? `${o.def}@${o.sw}` : o.def);

export function footprint(def: Pick<ObjectDef, "size">, rot: number): [number, number] {
  return rot % 2 ? [def.size[1], def.size[0]] : [def.size[0], def.size[1]];
}

export function objectTiles(o: Pick<PlacedObject, "x" | "y" | "rot">, def: Pick<ObjectDef, "size">): { x: number; y: number }[] {
  const [W, D] = footprint(def, o.rot);
  const out: { x: number; y: number }[] = [];
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) out.push({ x: o.x + i, y: o.y + j });
  return out;
}

/** Wall segments a wall object hangs on (its back edge), in footprint order. */
export function backSegments(o: Pick<PlacedObject, "x" | "y" | "rot" | "level">, def: Pick<ObjectDef, "size">): string[] {
  const [W, D] = footprint(def, o.rot);
  const [fx, fy] = FRONT[o.rot];
  const segs: string[] = [];
  if (fx === 0) {
    const y = fy > 0 ? o.y : o.y + D; // front faces +y: the back is the north edge
    for (let i = 0; i < W; i++) segs.push(wallKey(o.level, { x: o.x + i, y }, { x: o.x + i + 1, y }));
  } else {
    const x = fx > 0 ? o.x : o.x + W;
    for (let j = 0; j < D; j++) segs.push(wallKey(o.level, { x, y: o.y + j }, { x, y: o.y + j + 1 }));
  }
  return segs;
}

export type Layer = "floor" | "wall" | "counter" | "ceiling" | "rug";

/** Occupancy keys an object claims. Two objects conflict if they share a key. */
export function occupancy(o: PlacedObject, def: ObjectDef): string[] {
  const tiles = objectTiles(o, def);
  if (def.place === "wall") return tiles.map((t) => `w:${o.level}:${t.x}:${t.y}:${o.rot}`);
  return tiles.map((t) => `${def.place[0]}${def.place === "counter" ? "o" : ""}:${o.level}:${t.x}:${t.y}`);
}

/** Lookup structures for one level, built once per plan. */
export class Occupancy {
  readonly keys = new Map<string, string>(); // key -> object id
  readonly surfaces = new Map<string, { id: string; h: number }>(); // "x:y" -> tallest surface on this level
  constructor(world: World, level: number, ignore: Set<string> = new Set()) {
    for (const o of world.objects.values()) {
      if (o.level !== level || ignore.has(o.id)) continue;
      const def = world.catalog.object(o.def);
      for (const k of occupancy(o, def)) this.keys.set(k, o.id);
      if (def.surface !== undefined && def.place === "floor")
        for (const t of objectTiles(o, def)) {
          const k = `${t.x}:${t.y}`;
          const cur = this.surfaces.get(k);
          if (!cur || cur.h < def.surface) this.surfaces.set(k, { id: o.id, h: def.surface });
        }
    }
  }
}

const hasFloorTile = (world: World, level: number, x: number, y: number) => {
  for (let q = 0; q < 4; q++) if (world.floors.has(floorKey(level, x, y, q as 0 | 1 | 2 | 3))) return true;
  return false;
};

/** Height of the surface a counter object would sit on (or null if any tile has no surface). */
export function counterHeight(world: World, o: Pick<PlacedObject, "x" | "y" | "rot" | "level">, def: ObjectDef, occ = new Occupancy(world, o.level)): number | null {
  let h = -1;
  for (const t of objectTiles(o, def)) {
    const s = occ.surfaces.get(`${t.x}:${t.y}`);
    if (!s) return null;
    h = Math.max(h, s.h);
  }
  return h;
}

/** Capabilities of objects that may stand on water (docks and piers). */
const ON_WATER = new Set<string>(["swim", "boats", "fishing"]);

/** Why an object can't go here (empty list = OK). */
export function placementIssues(world: World, lot: Lot, o: PlacedObject, def: ObjectDef, occ = new Occupancy(world, o.level, new Set([o.id]))): string[] {
  const issues: string[] = [];
  const tiles = objectTiles(o, def);
  if (!lot.owned) return ["You don't own this lot."];
  if (tiles.some((t) => t.x < lot.x || t.y < lot.y || t.x >= lot.x + lot.w || t.y >= lot.y + lot.h)) return ["That's off the edge of your lot."];
  if (lot.id === COMMONS) {
    // public land: outdoor things only, on the ground, not inside anyone's lot
    if (!def.outdoor) return [`${def.name} goes inside a building. Out here you can place outdoor things.`];
    if (o.level !== 0) return ["Outdoor things go on the ground."];
    if (tiles.some((t) => world.lotAtTile(t.x, t.y))) return ["That's inside a lot. Build on lots from their Build screen."];
  }
  for (const k of occupancy(o, def))
    if (occ.keys.has(k)) {
      const other = world.objects.get(occ.keys.get(k)!);
      return [`There's already ${other ? aName(world.catalog.object(other.def).name) : "something"} there.`];
    }

  const floorOk = (t: { x: number; y: number }) => hasFloorTile(world, o.level, t.x, t.y);
  // M9: only docks and piers go out on the lake
  if (o.level === 0 && tiles.some((t) => world.catalog.ground[world.terrain.groundAt(t.x, t.y)]?.blocked && !floorOk(t)) && !(def.provides ?? []).some((c) => ON_WATER.has(c)))
    return ["That's water. Only docks and piers go out on the lake."];
  if (def.place === "floor" || def.place === "rug") {
    const outside = (t: { x: number; y: number }) => !floorOk(t);
    if (tiles.some(outside)) {
      if (!def.outdoor) issues.push(`${def.name} needs floor under it.`);
      else if (o.level !== 0) issues.push("Outdoor items go on the ground or on a floor.");
    }
    if (def.place === "floor") {
      // walls through the footprint (between its own tiles, or diagonals across them)
      const inside = new Set(tiles.map((t) => `${t.x},${t.y}`));
      for (const t of tiles) {
        if (inside.has(`${t.x + 1},${t.y}`) && blocking(world.walls.get(wallKey(o.level, { x: t.x + 1, y: t.y }, { x: t.x + 1, y: t.y + 1 })))) {
          issues.push("A wall runs through that spot.");
          break;
        }
        if (inside.has(`${t.x},${t.y + 1}`) && blocking(world.walls.get(wallKey(o.level, { x: t.x, y: t.y + 1 }, { x: t.x + 1, y: t.y + 1 })))) {
          issues.push("A wall runs through that spot.");
          break;
        }
        if (world.walls.has(wallKey(o.level, { x: t.x, y: t.y }, { x: t.x + 1, y: t.y + 1 })) || world.walls.has(wallKey(o.level, { x: t.x + 1, y: t.y }, { x: t.x, y: t.y + 1 }))) {
          issues.push("A diagonal wall runs through that spot.");
          break;
        }
      }
      if (stairBlocked(world, o.level, tiles)) issues.push("Stairs are in the way.");
      if (doorwayBlocked(world, o.level, tiles)) issues.push("That would block a doorway.");
    }
  } else if (def.place === "wall") {
    if (tiles.some((t) => !floorOk(t)) && o.level !== 0) issues.push(`${def.name} needs floor in front of the wall.`);
    for (const k of backSegments(o, def)) {
      const w = world.walls.get(k);
      if (!w || w.kind !== "full") {
        issues.push(`${def.name} hangs on a full wall: point at one, then R turns it to face out.`);
        break;
      }
      if (world.openingBySeg.has(k)) {
        issues.push("There's a door or window there.");
        break;
      }
    }
  } else if (def.place === "counter") {
    if (counterHeight(world, o, def, occ) === null) issues.push(`${def.name} goes on a table, counter or desk.`);
  } else if (def.place === "ceiling") {
    if (tiles.some((t) => !floorOk(t))) issues.push(`${def.name} hangs from a ceiling: put it inside, over floor.`);
  }
  return issues;
}

const blocking = (w: Wall | undefined) => !!w && w.kind !== "fence";
const aName = (n: string) => (/^[aeiou]/i.test(n) ? "an " : "a ") + n.toLowerCase();

function stairBlocked(world: World, level: number, tiles: { x: number; y: number }[]): boolean {
  const used = new Set<string>();
  for (const s of world.stairs.values()) {
    const def = world.catalog.stair(s.def);
    if (s.level === level) for (const t of stairTiles(s, def)) used.add(`${t.x},${t.y}`);
    if (s.level + 1 === level) for (const t of stairCutTiles(s, def)) used.add(`${t.x},${t.y}`);
  }
  return tiles.some((t) => used.has(`${t.x},${t.y}`));
}

/** Tiles directly in front of and behind every door on this level must stay clear. */
export function doorwayTiles(world: World, level: number): Set<string> {
  const out = new Set<string>();
  for (const op of world.openings.values()) {
    if (op.level !== level || world.catalog.opening(op.def).type !== "door") continue;
    for (const k of op.segs) {
      const { a, b } = parseWallKey(k);
      if (a.y === b.y) {
        const x = Math.min(a.x, b.x);
        out.add(`${x},${a.y}`).add(`${x},${a.y - 1}`);
      } else if (a.x === b.x) {
        const y = Math.min(a.y, b.y);
        out.add(`${a.x},${y}`).add(`${a.x - 1},${y}`);
      }
    }
  }
  return out;
}

function doorwayBlocked(world: World, level: number, tiles: { x: number; y: number }[]): boolean {
  const d = doorwayTiles(world, level);
  return tiles.some((t) => d.has(`${t.x},${t.y}`));
}

const emptyPlan = (issues: string[]): Plan => ({ cmd: null, cost: 0, issues, newWalls: [], newFloors: [] });

/** Place a new object. ref = "id@swatch". */
export function planPlaceObject(world: World, lotId: number, ref: string, level: number, x: number, y: number, rot: 0 | 1 | 2 | 3): Plan & { obj?: PlacedObject } {
  const lot = world.lot(lotId);
  if (!lot) return emptyPlan(["No lot here."]);
  const { id, sw } = parseRef(ref);
  if (!world.catalog.hasObject(id)) return emptyPlan([`Unknown object ${id}.`]);
  const def = world.catalog.object(id);
  const obj: PlacedObject = { id: world.peekId("o"), def: id, sw: Math.min(sw, def.swatches.length - 1), level, x, y, rot };
  const issues = placementIssues(world, lot, obj, def);
  if (issues.length) return { ...emptyPlan(issues), obj };
  const fresh = { ...obj, id: world.newId("o") };
  return { cmd: diffCommand(`Buy ${def.name}`, def.price, [lot.id], { addObjects: [fresh] }), cost: def.price, issues: [], newWalls: [], newFloors: [], obj: fresh };
}

/** Objects that ride along when `o` moves or is sold: counter items on top of it. */
export function riders(world: World, o: PlacedObject): PlacedObject[] {
  const def = world.catalog.object(o.def);
  if (def.surface === undefined || def.place !== "floor") return [];
  const mine = new Set(objectTiles(o, def).map((t) => `${t.x}:${t.y}`));
  const out: PlacedObject[] = [];
  for (const p of world.objects.values()) {
    if (p.id === o.id || p.level !== o.level) continue;
    const pd = world.catalog.object(p.def);
    if (pd.place !== "counter") continue;
    if (objectTiles(p, pd).some((t) => mine.has(`${t.x}:${t.y}`))) out.push(p);
  }
  return out;
}

/** If removing this column would leave floor above it unsupported, says so. */
function columnHoldsFloor(world: World, o: PlacedObject): string | null {
  if (!isColumn(world, o.def)) return null;
  const lot = world.ownerLot(o.x, o.y);
  const without = new Map(world.objects);
  without.delete(o.id);
  const fake = Object.create(world, { objects: { value: without } }) as World;
  const below = wallPoints(fake, lot, o.level);
  for (const k of world.floors.keys()) {
    const [lv, xs, ys] = k.split(":");
    if (Number(lv) !== o.level + 1) continue;
    const x = Number(xs),
      y = Number(ys);
    if (Math.abs(x - o.x) > 4 || Math.abs(y - o.y) > 4) continue;
    if (!tileSupported(o.level + 1, x, y, below)) return "This column holds up the floor above. Add another column or wall first.";
  }
  return null;
}

/** Hand tool: move/rotate an object (free). Counter items on top of it move with it. */
export function planMoveObject(world: World, objId: string, level: number, x: number, y: number, rot: 0 | 1 | 2 | 3): Plan & { obj?: PlacedObject } {
  const o = world.objects.get(objId);
  if (!o) return emptyPlan(["That object is gone."]);
  const lot = world.ownerLot(o.x, o.y);
  const def = world.catalog.object(o.def);
  if (o.level !== level || o.x !== x || o.y !== y || o.rot !== rot) {
    const held = columnHoldsFloor(world, o);
    if (held) return emptyPlan([held]);
  }
  const moved: PlacedObject = { ...o, level, x, y, rot };
  const ride = riders(world, o);
  const ignore = new Set([o.id, ...ride.map((r) => r.id)]);
  const occ = new Occupancy(world, level, ignore);
  const issues = placementIssues(world, lot, moved, def, occ);
  if (issues.length) return { ...emptyPlan(issues), obj: moved };
  // riders keep their offset and turn with the object
  const [W0, D0] = footprint(def, o.rot);
  const turns = (((rot - o.rot) % 4) + 4) % 4;
  const movedRiders = ride.map((r) => {
    const rd = world.catalog.object(r.def);
    let [rx, ry] = [r.x - o.x, r.y - o.y];
    let [rw, rh] = footprint(rd, r.rot);
    let [cw, ch] = [W0, D0];
    for (let i = 0; i < turns; i++) {
      // rotate the rider's rect inside the parent's rect by a quarter turn: (x, y) -> (ch - y - rh, x)
      [rx, ry] = [ch - ry - rh, rx];
      [rw, rh] = [rh, rw];
      [cw, ch] = [ch, cw];
    }
    return { ...r, level, x: x + rx, y: y + ry, rot: ((r.rot + turns) % 4) as 0 | 1 | 2 | 3 };
  });
  const same = o.level === level && o.x === x && o.y === y && o.rot === rot;
  if (same) return emptyPlan(["It's already there."]);
  return {
    cmd: diffCommand(`Move ${def.name}`, 0, [lot.id], { removeObjects: [o, ...ride], addObjects: [moved, ...movedRiders] }),
    cost: 0,
    issues: [],
    newWalls: [],
    newFloors: [],
    obj: moved,
  };
}

/** Sell an object (and anything sitting on it). Full refund until depreciation arrives with the economy (M6). */
export function planSellObject(world: World, objId: string): Plan {
  const o = world.objects.get(objId);
  if (!o) return emptyPlan(["That object is gone."]);
  const held = columnHoldsFloor(world, o);
  if (held) return emptyPlan([held]);
  const lot = world.ownerLot(o.x, o.y);
  const all = [o, ...riders(world, o)];
  const refund = all.reduce((s, p) => s + world.catalog.object(p.def).price, 0);
  const def = world.catalog.object(o.def);
  return {
    cmd: diffCommand(`Sell ${def.name}${all.length > 1 ? ` and ${all.length - 1} item${all.length > 2 ? "s" : ""} on it` : ""}`, -refund, [lot.id], { removeObjects: all }),
    cost: -refund,
    issues: [],
    newWalls: [],
    newFloors: [],
  };
}

/** Restyle an object in place (pick another swatch). Free. */
export function planRecolorObject(world: World, objId: string, sw: number): Plan {
  const o = world.objects.get(objId);
  if (!o) return emptyPlan(["That object is gone."]);
  const def = world.catalog.object(o.def);
  const s = Math.max(0, Math.min(def.swatches.length - 1, sw));
  if (s === o.sw) return emptyPlan(["Already that colour."]);
  const lot = world.ownerLot(o.x, o.y);
  return { cmd: diffCommand(`Recolour ${def.name}`, 0, [lot.id], { removeObjects: [o], addObjects: [{ ...o, sw: s }] }), cost: 0, issues: [], newWalls: [], newFloors: [] };
}

/** Objects that would be left unsupported if these walls went away (wall objects hanging on them). */
export function objectsOnWalls(world: World, wallKeys: Set<string>): PlacedObject[] {
  const out: PlacedObject[] = [];
  for (const o of world.objects.values()) {
    const def = world.catalog.object(o.def);
    if (def.place === "wall" && backSegments(o, def).some((k) => wallKeys.has(k))) out.push(o);
  }
  return out;
}

/** Floor objects that a new wall segment (a-b on level) would cut through. */
export function objectsCutByWall(world: World, level: number, a: GP, b: GP): PlacedObject[] {
  const out: PlacedObject[] = [];
  for (const o of world.objects.values()) {
    if (o.level !== level) continue;
    const def = world.catalog.object(o.def);
    if (def.place !== "floor") continue;
    const [W, D] = footprint(def, o.rot);
    const x0 = o.x,
      y0 = o.y,
      x1 = o.x + W,
      y1 = o.y + D;
    const mx = (a.x + b.x) / 2,
      my = (a.y + b.y) / 2;
    // a segment cuts the footprint if its midpoint is strictly inside, or it lies on an interior grid line
    const strictly = mx > x0 && mx < x1 && my > y0 && my < y1;
    if (strictly) out.push(o);
  }
  return out;
}

/** Objects standing on these tiles. Outdoor objects on the ground are skipped unless includeOutdoor (they don't need the floor). */
export function objectsOnTiles(world: World, level: number, tiles: Set<string>, includeOutdoor = false): PlacedObject[] {
  const out: PlacedObject[] = [];
  for (const o of world.objects.values()) {
    if (o.level !== level) continue;
    const def = world.catalog.object(o.def);
    if (def.outdoor && level === 0 && !includeOutdoor) continue;
    if (objectTiles(o, def).some((t) => tiles.has(`${t.x},${t.y}`))) out.push(o);
  }
  return out;
}

/** Object under a tile on a level, preferring the given layers in order. */
export function objectAtTile(world: World, level: number, x: number, y: number, layers: Layer[] = ["counter", "floor", "wall", "ceiling", "rug"]): PlacedObject | undefined {
  let best: PlacedObject | undefined;
  let rank = 99;
  for (const o of world.objects.values()) {
    if (o.level !== level) continue;
    const def = world.catalog.object(o.def);
    const r = layers.indexOf(def.place);
    if (r < 0 || r >= rank) continue;
    if (objectTiles(o, def).some((t) => t.x === x && t.y === y)) {
      best = o;
      rank = r;
    }
  }
  return best;
}

export { parseRef };
