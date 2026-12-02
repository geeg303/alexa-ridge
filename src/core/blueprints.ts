// Blueprints: a building (walls, floors, doors/windows, coverings, stairs, roofs, objects) saved relative to its
// corner, so it can be placed again on any lot, turned in 90° steps. Starter buildings ship as data/blueprints/*.json.
import { parseRef } from "./catalog";
import { diffCommand } from "./commands";
import { roofCost } from "./build2";
import { footprint, objectTiles, type PlacedObject } from "./objects";
import type { Plan } from "./plan";
import type { Roof } from "./roofs";
import { stairTiles, type Dir, type Stair } from "./stairs";
import type { Lot } from "./terrain";
import { MAX_LEVEL, MIN_LEVEL, type GP, type Quarter } from "./types";
import { canon, floorKey, parseFloorKey, parseWallKey, wallKey, type Opening, type Wall } from "./walls";
import type { World } from "./world";

export interface Blueprint {
  id: string;
  name: string;
  desc?: string;
  /** size in tiles */
  w: number;
  h: number;
  walls: { level: number; a: [number, number]; b: [number, number]; style: string; cover?: { pos?: string; neg?: string } }[];
  openings: { def: string; level: number; segs: [number, number, number, number][]; flip: boolean }[];
  floors: [number, number, number, number, string][]; // level, x, y, quarter, covering ref
  roofs: Omit<Roof, "id">[];
  stairs: Omit<Stair, "id">[];
  objects: Omit<PlacedObject, "id">[];
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number; // exclusive (grid points)
  y1: number;
}

// ------------------------------------------------------------------ capture

/** Everything inside the rectangle (grid points x0..x1, y0..y1) on the lot, relative to its corner. */
export function captureBlueprint(world: World, r: Rect, name: string, id = `bp-${Date.now().toString(36)}`): Blueprint {
  const inP = (p: GP) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;
  const inT = (x: number, y: number) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;
  const rel = (p: GP): [number, number] => [p.x - r.x0, p.y - r.y0];
  const walls: Blueprint["walls"] = [];
  const kept = new Set<string>();
  for (const w of world.walls.values())
    if (inP(w.a) && inP(w.b)) {
      walls.push({ level: w.level, a: rel(w.a), b: rel(w.b), style: w.style, ...(w.cover ? { cover: { ...w.cover } } : {}) });
      kept.add(w.key);
    }
  const openings: Blueprint["openings"] = [];
  for (const o of world.openings.values())
    if (o.segs.every((k) => kept.has(k)))
      openings.push({
        def: o.def,
        level: o.level,
        flip: o.flip,
        segs: o.segs.map((k) => {
          const { a, b } = parseWallKey(k);
          return [...rel(a), ...rel(b)] as [number, number, number, number];
        }),
      });
  const floors: Blueprint["floors"] = [];
  for (const [k, ref] of world.floors) {
    const f = parseFloorKey(k);
    if (inT(f.x, f.y)) floors.push([f.level, f.x - r.x0, f.y - r.y0, f.q, ref]);
  }
  floors.sort((p, q) => p[0] - q[0] || p[2] - q[2] || p[1] - q[1] || p[3] - q[3]);
  const roofs: Blueprint["roofs"] = [];
  for (const rf of world.roofs.values())
    if (rf.x0 >= r.x0 && rf.x1 <= r.x1 && rf.y0 >= r.y0 && rf.y1 <= r.y1) {
      const { id: _id, ...rest } = rf;
      void _id;
      roofs.push({ ...rest, x0: rf.x0 - r.x0, x1: rf.x1 - r.x0, y0: rf.y0 - r.y0, y1: rf.y1 - r.y0 });
    }
  const stairs: Blueprint["stairs"] = [];
  for (const s of world.stairs.values())
    if (stairTiles(s, world.catalog.stair(s.def)).every((t) => inT(t.x, t.y))) stairs.push({ def: s.def, level: s.level, dir: s.dir, x: s.x - r.x0, y: s.y - r.y0 });
  const objects: Blueprint["objects"] = [];
  for (const o of world.objects.values())
    if (objectTiles(o, world.catalog.object(o.def)).every((t) => inT(t.x, t.y))) objects.push({ def: o.def, sw: o.sw, level: o.level, rot: o.rot, x: o.x - r.x0, y: o.y - r.y0 });
  return { id, name, w: r.x1 - r.x0, h: r.y1 - r.y0, walls, openings, floors, roofs, stairs, objects };
}

// ------------------------------------------------------------------ rotation

/** Turns a blueprint a quarter turn clockwise (as seen from above, north up) `turns` times. */
export function rotateBlueprint(bp: Blueprint, turns: number, world: World): Blueprint {
  let out = bp;
  for (let i = 0; i < ((turns % 4) + 4) % 4; i++) out = rotateOnce(out, world);
  return out;
}

function rotateOnce(bp: Blueprint, world: World): Blueprint {
  const H = bp.h;
  // grid point (x, y) -> (H - y, x); tile (x, y) -> (H - 1 - y, x); quarter q -> q + 1
  const P = ([x, y]: [number, number]): [number, number] => [H - y, x];
  const walls = bp.walls.map((w) => {
    const a = P(w.a),
      b = P(w.b);
    const [ca] = canon({ x: a[0], y: a[1] }, { x: b[0], y: b[1] });
    const swapped = ca.x !== a[0] || ca.y !== a[1]; // the canonical order flipped: pos and neg sides trade places
    const cover = w.cover && swapped ? { pos: w.cover.neg, neg: w.cover.pos } : w.cover;
    return { ...w, a, b, ...(cover ? { cover: clean(cover) } : {}) };
  });
  const openings = bp.openings.map((o) => {
    const before = frontNormal(o.segs, o.flip);
    const segs = o.segs.map(([ax, ay, bx, by]) => [...P([ax, ay]), ...P([bx, by])] as [number, number, number, number]);
    const want: [number, number] = [-before[1], before[0]];
    const nat = frontNormal(segs, false);
    return { ...o, segs, flip: nat[0] * want[0] + nat[1] * want[1] < 0 };
  });
  const floors = bp.floors.map(([l, x, y, q, ref]) => [l, H - 1 - y, x, (q + 1) % 4, ref] as Blueprint["floors"][number]);
  const roofs = bp.roofs.map((r) => ({ ...r, x0: H - r.y1, x1: H - r.y0, y0: r.x0, y1: r.x1, ridge: (r.ridge === "x" ? "y" : "x") as "x" | "y" }));
  const stairs = bp.stairs.map((s) => ({ ...s, x: H - 1 - s.y, y: s.x, dir: ((s.dir + 1) % 4) as Dir }));
  const objects = bp.objects.map((o) => {
    const [W, D] = footprint(world.catalog.object(o.def), o.rot);
    void W;
    return { ...o, x: H - (o.y + D), y: o.x, rot: ((o.rot + 1) % 4) as 0 | 1 | 2 | 3 };
  });
  return { ...bp, w: bp.h, h: bp.w, walls, openings, floors, roofs, stairs, objects };
}

const clean = (c: { pos?: string; neg?: string }) => {
  const o: { pos?: string; neg?: string } = {};
  if (c.pos) o.pos = c.pos;
  if (c.neg) o.neg = c.neg;
  return o;
};

/** The way a door/window faces (grid direction), using the same rule as the renderer. */
function frontNormal(segs: [number, number, number, number][], flip: boolean): [number, number] {
  const count = new Map<string, { p: [number, number]; n: number }>();
  for (const [ax, ay, bx, by] of segs)
    for (const p of [[ax, ay], [bx, by]] as [number, number][]) {
      const k = p.join(",");
      const e = count.get(k) ?? { p, n: 0 };
      e.n++;
      count.set(k, e);
    }
  const ends = [...count.values()].filter((e) => e.n === 1).map((e) => e.p);
  ends.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  const dx = ends[1][0] - ends[0][0],
    dy = ends[1][1] - ends[0][1];
  const l = Math.hypot(dx, dy);
  const n: [number, number] = [dy / l, -dx / l];
  return flip ? [-n[0], -n[1]] : n;
}

// ------------------------------------------------------------------ cost and placement

export function blueprintCost(world: World, bp: Blueprint): number {
  const c = world.catalog;
  let cost = 0;
  for (const w of bp.walls) {
    cost += c.wallStyle(w.style).price;
    for (const ref of [w.cover?.pos, w.cover?.neg]) if (ref) cost += c.wallCovering(parseRef(ref).id).price;
  }
  for (const o of bp.openings) cost += c.opening(o.def).price;
  for (const f of bp.floors) cost += c.floor(parseRef(f[4]).id).price / 4;
  for (const r of bp.roofs) cost += roofCost(world, r);
  for (const s of bp.stairs) cost += c.stair(s.def).price;
  for (const o of bp.objects) cost += c.object(o.def).price;
  return Math.round(cost);
}

export interface PlacedBlueprint {
  walls: Wall[];
  openings: Opening[];
  floors: Map<string, [string | undefined, string | undefined]>;
  roofs: Roof[];
  stairs: Stair[];
  objects: PlacedObject[];
}

/** Concrete world pieces for a (rotated) blueprint with its corner at grid point (x, y). Ids are not allocated. */
export function instantiate(bp: Blueprint, x: number, y: number): PlacedBlueprint {
  const at = ([px, py]: [number, number]): GP => ({ x: px + x, y: py + y });
  const walls = bp.walls.map((w) => {
    const [a, b] = canon(at(w.a), at(w.b));
    const kind = "full" as Wall["kind"];
    return { key: wallKey(w.level, a, b), level: w.level, a, b, style: w.style, kind, ...(w.cover ? { cover: { ...w.cover } } : {}) };
  });
  const openings = bp.openings.map((o, i) => ({ id: `?o${i}`, def: o.def, level: o.level, flip: o.flip, segs: o.segs.map(([ax, ay, bx, by]) => wallKey(o.level, at([ax, ay]), at([bx, by]))) }));
  const floors = new Map<string, [string | undefined, string | undefined]>();
  for (const [l, fx, fy, q, ref] of bp.floors) floors.set(floorKey(l, fx + x, fy + y, q as Quarter), [undefined, ref]);
  const roofs = bp.roofs.map((r, i) => ({ ...r, id: `?r${i}`, x0: r.x0 + x, x1: r.x1 + x, y0: r.y0 + y, y1: r.y1 + y }));
  const stairs = bp.stairs.map((s, i) => ({ ...s, id: `?s${i}`, x: s.x + x, y: s.y + y }));
  const objects = bp.objects.map((o, i) => ({ ...o, id: `?b${i}`, x: o.x + x, y: o.y + y }));
  return { walls, openings, floors, roofs, stairs, objects };
}

/** Place a blueprint with its corner at grid point (x, y), turned `turns` quarter turns. The area must be empty. */
export function planPlaceBlueprint(world: World, lotId: number, source: Blueprint, x: number, y: number, turns: number): Plan & { placed?: PlacedBlueprint; bp?: Blueprint } {
  const empty = (issues: string[], extra: object = {}) => ({ cmd: null, cost: 0, issues, newWalls: [], newFloors: [], ...extra });
  const lot = world.lot(lotId);
  if (!lot) return empty(["No lot here."]);
  if (!lot.owned) return empty(["You need to buy this lot before building on it."]);
  let bp: Blueprint;
  try {
    bp = rotateBlueprint(source, turns, world);
  } catch (e) {
    return empty([`This blueprint uses something the game doesn't have: ${(e as Error).message}`]);
  }
  const placed = instantiate(bp, x, y);
  // fix wall kinds from their styles
  for (const w of placed.walls) w.kind = world.catalog.wallStyle(w.style).kind;
  const extra = { placed, bp };
  if (x < lot.x || y < lot.y || x + bp.w > lot.x + lot.w || y + bp.h > lot.y + lot.h) return empty(["The building doesn't fit on the lot there."], extra);
  const levels = new Set([...bp.walls.map((w) => w.level), ...bp.floors.map((f) => f[0])]);
  if ([...levels].some((l) => l < MIN_LEVEL || l > MAX_LEVEL)) return empty(["That blueprint has levels this game can't build."], extra);
  const issue = areaConflict(world, lot, { x0: x, y0: y, x1: x + bp.w, y1: y + bp.h }, placed);
  if (issue) return empty([issue], extra);
  const cost = blueprintCost(world, bp);
  // real ids, allocated now (the preview plan is rebuilt on every hover; that's fine, ids just skip ahead)
  const ids = new Map<string, string>();
  const id = (tmp: string, prefix: string) => {
    if (!ids.has(tmp)) ids.set(tmp, world.newId(prefix));
    return ids.get(tmp)!;
  };
  const openings = placed.openings.map((o) => ({ ...o, id: id(o.id, "o") }));
  const roofs = placed.roofs.map((r) => ({ ...r, id: id(r.id, "r") }));
  const stairs = placed.stairs.map((s) => ({ ...s, id: id(s.id, "s") }));
  const objects = placed.objects.map((o) => ({ ...o, id: id(o.id, "o") }));
  const cmd = diffCommand(`Place ${source.name}`, cost, [lot.id], { addWalls: placed.walls, addOpenings: openings, floors: placed.floors, addRoofs: roofs, addStairs: stairs, addObjects: objects });
  return { cmd, cost, issues: [], newWalls: placed.walls, newFloors: [...placed.floors.keys()], placed, bp };
}

/** Why the rectangle can't take a new building (null = it's clear). */
function areaConflict(world: World, lot: Lot, r: Rect, placed: PlacedBlueprint): string | null {
  const inT = (x: number, y: number) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;
  for (const w of world.walls.values()) {
    const mx = (w.a.x + w.b.x) / 2,
      my = (w.a.y + w.b.y) / 2;
    if (mx > r.x0 && mx < r.x1 && my > r.y0 && my < r.y1) return "There's already a building there. Find an empty spot.";
  }
  for (const w of placed.walls) if (world.walls.has(w.key)) return "It would overlap walls that are already built.";
  for (const k of world.floors.keys()) {
    const f = parseFloorKey(k);
    if (inT(f.x, f.y) && placed.floors.has(k)) return "There's already floor there.";
  }
  for (const o of world.objects.values()) {
    const def = world.catalog.object(o.def);
    if (objectTiles(o, def).some((t) => inT(t.x, t.y))) return `The ${def.name.toLowerCase()} is in the way.`;
  }
  for (const s of world.stairs.values()) if (stairTiles(s, world.catalog.stair(s.def)).some((t) => inT(t.x, t.y))) return "Stairs are in the way.";
  for (const rf of world.roofs.values()) if (rf.x0 < r.x1 && rf.x1 > r.x0 && rf.y0 < r.y1 && rf.y1 > r.y0) return "A roof is in the way.";
  void lot;
  return null;
}

/** Starter buildings shipped with the game (data/blueprints/*.json), sorted by file name. */
const starterFiles = import.meta.glob("../../data/blueprints/*.json", { eager: true, import: "default" }) as Record<string, Blueprint>;
export const STARTERS: Blueprint[] = Object.keys(starterFiles)
  .sort()
  .map((k) => starterFiles[k]);

/** Content problems in a blueprint (unknown ids). Empty = OK. */
export function validateBlueprint(world: World, bp: Blueprint): string[] {
  const errs: string[] = [];
  const c = world.catalog;
  const check = (what: string, id: string, f: (id: string) => unknown) => {
    try {
      f(id);
    } catch {
      errs.push(`${bp.id}: unknown ${what} ${id}`);
    }
  };
  for (const w of bp.walls) check("wall style", w.style, c.wallStyle);
  for (const o of bp.openings) check("opening", o.def, c.opening);
  for (const f of bp.floors) check("floor", parseRef(f[4]).id, c.floor);
  for (const s of bp.stairs) check("stair", s.def, c.stair);
  for (const o of bp.objects) check("object", o.def, c.object);
  for (const r of bp.roofs) check("roof material", parseRef(r.material).id, c.roofMaterial);
  for (const w of bp.walls) for (const ref of [w.cover?.pos, w.cover?.neg]) if (ref) check("wall covering", parseRef(ref).id, c.wallCovering);
  return errs;
}
