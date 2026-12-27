// Save / load: the whole game as plain JSON. Terrain is stored as differences from the seed's generated terrain.
import type { SimState } from "./sim/types";
import type { Catalog } from "./catalog";
import type { PlacedObject } from "./objects";
import type { Roof } from "./roofs";
import type { Stair } from "./stairs";
import type { Opening, Wall } from "./walls";
import { OLD_START_MONEY, START_MONEY, World, type BizSettings } from "./world";
import type { Trail } from "./trails";
import type { Lift } from "./lifts";
import { checkSave } from "./saveCheck";

export const SAVE_VERSION = 6; // v2 adds paths and business settings; v3 trails and lifts; v4 the $10M starting budget; v5 the simulation; v6 summer (trail kinds, water, summer sim state)
export const SAVE_TAG = "alexa-ridge";

export interface SaveFile {
  game: typeof SAVE_TAG;
  version: number;
  savedAt: string;
  name?: string;
  seed: number;
  money: number;
  nextId: number;
  lots: { id: number; owned: boolean; foundation: number }[];
  walls: Wall[];
  openings: Opening[];
  floors: [string, string][];
  roofs: Roof[];
  stairs: Stair[];
  objects: PlacedObject[];
  roomTypes: [string, string][];
  terrain: { heights: [number, number][]; ground: [number, number][] };
  paths?: [number, string][];
  biz?: [string, BizSettings][];
  trails?: Trail[];
  lifts?: Lift[];
  sim?: SimState | null;
}

const baseTerrain = new Map<number, World>();
function base(seed: number, cat?: Catalog): World {
  let w = baseTerrain.get(seed);
  if (!w) {
    w = new World(seed, undefined, cat);
    baseTerrain.set(seed, w);
  }
  return w;
}

export function serializeWorld(world: World, name?: string): SaveFile {
  const b = base(world.seed, world.catalog).terrain;
  const heights: [number, number][] = [];
  const ground: [number, number][] = [];
  const t = world.terrain;
  for (let i = 0; i < t.heights.length; i++) if (t.heights[i] !== b.heights[i]) heights.push([i, t.heights[i]]);
  for (let i = 0; i < t.ground.length; i++) if (t.ground[i] !== b.ground[i]) ground.push([i, t.ground[i]]);
  const byKey = <T,>(m: Map<string, T>) => [...m.entries()].sort((p, q) => (p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : 0)).map(([, v]) => v);
  return {
    game: SAVE_TAG,
    version: SAVE_VERSION,
    savedAt: new Date().toISOString(),
    ...(name ? { name } : {}),
    seed: world.seed,
    money: world.money,
    nextId: world.nextId,
    lots: world.lots.map((l) => ({ id: l.id, owned: l.owned, foundation: l.foundation })),
    walls: byKey(world.walls).map((w) => ({ ...w, a: { ...w.a }, b: { ...w.b }, ...(w.cover ? { cover: { ...w.cover } } : {}) })),
    openings: byKey(world.openings).map((o) => ({ ...o, segs: [...o.segs] })),
    floors: [...world.floors.entries()].sort((p, q) => (p[0] < q[0] ? -1 : 1)),
    roofs: byKey(world.roofs).map((r) => ({ ...r })),
    stairs: byKey(world.stairs).map((s) => ({ ...s })),
    objects: byKey(world.objects).map((o) => ({ ...o })),
    roomTypes: [...world.roomTypes.entries()].sort((p, q) => (p[0] < q[0] ? -1 : 1)),
    terrain: { heights, ground },
    paths: [...world.paths.entries()].sort((p, q) => p[0] - q[0]),
    trails: byKey(world.trails).map((t) => ({ ...t, points: t.points.map((p) => ({ ...p })) })),
    lifts: byKey(world.lifts).map((l) => ({ ...l, base: { ...l.base }, top: { ...l.top }, towers: l.towers.map((t) => ({ ...t })) })),
    sim: world.sim ? JSON.parse(JSON.stringify(world.sim)) : null,
    biz: [...world.biz.entries()].sort((p, q) => (p[0] < q[0] ? -1 : 1)).map(([k, v]) => [k, { ...v, staff: { ...v.staff } }]),
  };
}

export interface LoadResult {
  world: World;
  warnings: string[];
}

/** Builds a World from a save. Throws on files that aren't saves; skips (with a warning) content the catalog no longer has. */
export function loadWorld(data: unknown, cat?: Catalog): LoadResult {
  const raw = data as SaveFile;
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || raw.game !== SAVE_TAG) throw new Error("That file isn't an Alexa Ridge save.");
  if (typeof raw.version !== "number" || !Number.isFinite(raw.version) || raw.version > SAVE_VERSION) {
    throw new Error(`This save is from a newer version of the game (v${String(raw.version)}).`);
  }
  const warnings: string[] = [];
  // the file may come from anyone (Import), so every entry's shape is checked before it is used
  const s = checkSave(raw, warnings);
  const world = new World(s.seed, undefined, cat);
  const c = world.catalog;
  const known = (what: string, id: string, has: (id: string) => unknown) => {
    try {
      has(id);
      return true;
    } catch {
      warnings.push(`Skipped a ${what} the game no longer has (${id}).`);
      return false;
    }
  };
  world.money = s.money;
  // games started before the budget went up to $10M get the difference, so older saves can build big too
  if ((s.version ?? 1) < 4) world.money += START_MONEY - OLD_START_MONEY;
  // ids are <prefix><number> from one counter; a save whose counter is behind its own ids (hand-edited or crafted)
  // would make the next new object reuse an id and replace an existing entry, so the counter is moved past them
  world.nextId = Math.max(s.nextId, 1 + maxIdNumber(s));
  for (const l of s.lots ?? []) {
    const lot = world.lot(l.id);
    if (lot) {
      lot.owned = !!l.owned;
      lot.foundation = l.foundation ?? 0;
    }
  }
  for (const w of s.walls ?? []) if (known("wall style", w.style, c.wallStyle)) world.addWall({ ...w });
  for (const o of s.openings ?? []) if (known("door or window", o.def, c.opening) && o.segs.every((k) => world.walls.has(k))) world.addOpening({ ...o });
  for (const [k, ref] of s.floors ?? []) world.floors.set(k, ref);
  for (const r of s.roofs ?? []) world.roofs.set(r.id, { ...r });
  for (const st of s.stairs ?? []) if (known("staircase", st.def, c.stair)) world.stairs.set(st.id, { ...st });
  for (const o of s.objects ?? []) if (known("object", o.def, c.object)) world.objects.set(o.id, { ...o });
  for (const [k, v] of s.roomTypes ?? []) if (c.roomTypes.some((t) => t.id === v)) world.roomTypes.set(k, v);
  for (const [i, v] of s.terrain.heights) if (i < world.terrain.heights.length) world.terrain.heights[i] = v;
  for (const [i, v] of s.terrain.ground) if (i < world.terrain.ground.length) world.terrain.ground[i] = v;
  const pathIds = new Set(c.paths.map((p) => p.id));
  for (const [i, id] of s.paths ?? []) if (pathIds.has(id)) world.paths.set(i, id);
  for (const [k, v] of s.biz ?? []) world.biz.set(k, { ...v, staff: { ...v.staff } });
  const liftIds = new Set(c.lifts.map((l) => l.id));
  for (const t of s.trails ?? []) world.trails.set(t.id, { ...t, points: t.points.map((p) => ({ ...p })) });
  for (const l of s.lifts ?? []) if (liftIds.has(l.def)) world.lifts.set(l.id, { ...l, base: { ...l.base }, top: { ...l.top }, towers: l.towers.map((t) => ({ ...t })) });
  if (s.sim && typeof s.sim === "object" && Array.isArray(s.sim.guests)) {
    world.sim = JSON.parse(JSON.stringify(s.sim)) as SimState;
    // the same for guest ids
    world.sim.nextGuest = Math.max(world.sim.nextGuest, 1 + Math.max(-1, ...world.sim.guests.map((g) => g.id)));
  }
  return { world, warnings };
}

/** The largest number at the end of any saved id (o12, t3, l7, r4, s9), -1 when there are none. */
function maxIdNumber(s: SaveFile): number {
  let max = -1;
  const lists: ({ id: string }[] | undefined)[] = [s.openings, s.roofs, s.stairs, s.objects, s.trails, s.lifts];
  for (const list of lists)
    for (const e of list ?? []) {
      const m = /(\d+)$/.exec(e.id);
      if (m) max = Math.max(max, Number(m[1]));
    }
  return Number.isSafeInteger(max) ? max : -1;
}

/** A short description for the load menu. */
export function describeSave(s: SaveFile): string {
  const owned = s.lots.filter((l) => l.owned).length;
  return `${owned} lot${owned === 1 ? "" : "s"}, ${s.walls.length} m of wall, ${s.objects.length} object${s.objects.length === 1 ? "" : "s"}, $${Math.round(s.money).toLocaleString("en-US")}`;
}
