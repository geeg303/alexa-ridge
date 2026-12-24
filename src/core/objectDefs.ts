// Buy-mode content types: objects (furniture, fixtures, structure), room types, catalog tags.
// The data lives in data/objects/*.json and data/roomTypes.json. See DESIGN.md section 5.4.

/** Catalog "by room" tags. */
export const ROOM_TAGS = [
  "lobby", "dining", "kitchen", "bedroom", "bathroom", "living", "retail", "rental", "bar", "spa", "locker", "staff", "storage", "outdoor",
] as const;
export type RoomTag = (typeof ROOM_TAGS)[number];

/** Catalog "by function" tags. */
export const FUNC_TAGS = [
  "seating", "surfaces", "lighting", "decor", "plumbing", "appliances", "electronics", "storage", "signage", "skiing", "structure", "outdoor", "amenities",
] as const;
export type FuncTag = (typeof FUNC_TAGS)[number];

/** What an object lets a room do. Room types (data/roomTypes.json) are detected from these. */
export const CAPABILITIES = [
  "checkin", "seat", "table", "cook", "fridge", "sink", "prep", "dishwash", "bar", "coffee", "sleep", "register", "display",
  "toilet", "shower", "bath", "locker", "boot-dry", "ski-rack", "rent-skis", "rent-boots", "tune", "sauna", "massage", "hot-tub",
  "pool", "storage", "staff", "desk", "wardrobe", "tv", "games", "fire", "light", "decor", "bench", "luggage", "info",
  "skating", "tubing", "park", "shuttle", "events",
  // M9 summer
  "rent-bikes", "bike-repair", "bike-rack", "beach", "swim", "boats", "fishing", "minigolf", "alpine-slide", "shade", "picnic",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export const STAT_KEYS = ["comfort", "beauty", "light", "fun", "hygiene", "warmth"] as const;
export type StatKey = (typeof STAT_KEYS)[number];

/**
 * How an object is placed:
 * - floor: stands on floor tiles (or on the ground at level 0 if `outdoor`), blocks other floor objects
 * - wall: hangs on the face of a full wall; `elev` = height of its bottom edge
 * - counter: sits on top of a surface object (anything with `surface`)
 * - ceiling: hangs from the ceiling of the level (needs floor under it)
 * - rug: flat decor on the floor (h <= 0.05); furniture can stand on it
 */
export type Placement = "floor" | "wall" | "counter" | "ceiling" | "rug";

/**
 * Model recipe primitive. Local space: x across the width (0..size[0]), y up, z through the depth (0..size[1]);
 * the front of the object faces +z. Wall objects have their back (z = 0) against the wall face.
 * m = material: a swatch slot "a" | "b" | "c" | "d", or a fixed colour "#rrggbb".
 */
export type ModelPart =
  /** axis-aligned box between corners p and q; optional rotation (degrees, X then Y then Z) about its centre */
  | { s: "box"; p: [number, number, number]; q: [number, number, number]; m: string; rot?: [number, number, number] }
  /** cylinder or cone: base centre c, radius r (top radius r2, default r), height h along axis (default y), n sides */
  | { s: "cyl"; c: [number, number, number]; r: number; r2?: number; h: number; n?: number; axis?: "x" | "y" | "z"; m: string }
  /** ellipsoid centred at c with radii r; half = upper half only */
  | { s: "sph"; c: [number, number, number]; r: number | [number, number, number]; n?: number; half?: boolean; m: string }
  /** surface of revolution around the vertical axis through c: pts are [radius, height] pairs bottom to top */
  | { s: "lathe"; c: [number, number, number]; pts: [number, number][]; n?: number; m: string }
  /** triangular prism: a right-angle wedge in box p..q, sloping down toward +z (rotate it for other directions) */
  | { s: "wedge"; p: [number, number, number]; q: [number, number, number]; m: string; rot?: [number, number, number] };

export interface ObjSwatch {
  name?: string;
  a: string;
  b?: string;
  c?: string;
  d?: string;
}

export interface ObjectDef {
  id: string;
  name: string;
  desc?: string;
  price: number;
  rooms: RoomTag[];
  func: FuncTag;
  size: [number, number]; // tiles [width, depth]
  h: number; // height in m (for picking and clearance)
  place: Placement;
  elev?: number; // wall objects: bottom height above the floor
  outdoor?: boolean; // floor objects that may stand on the ground outside
  surface?: number; // if set, counter objects can sit on top; the top's height in m
  stats?: Partial<Record<StatKey, number>>;
  provides?: Capability[];
  seats?: number;
  swatches: ObjSwatch[];
  model: ModelPart[];
}

export interface RoomTypeDef {
  id: string;
  name: string;
  /** detected when every capability in ANY one of these groups is present */
  needs: Capability[][];
  /** nice to have; shown as hints when missing */
  wants: Capability[];
  /** higher wins when a room qualifies for several types */
  priority: number;
  hint: string;
}

const HEX = /^#[0-9a-f]{6}$/i;
const SLOTS = new Set(["a", "b", "c", "d"]);

export function swatchColor(sw: ObjSwatch, m: string): string {
  if (m.startsWith("#")) return m;
  return (sw as unknown as Record<string, string | undefined>)[m] ?? sw.a;
}

export function validateObjects(objects: ObjectDef[], roomTypes: RoomTypeDef[]): string[] {
  const errs: string[] = [];
  const seen = new Set<string>();
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  for (const o of objects) {
    const w = `object ${o.id}`;
    if (!o.id || seen.has(o.id)) errs.push(`${w}: missing or duplicate id`);
    seen.add(o.id);
    if (!o.name) errs.push(`${w}: needs a name`);
    if (!(o.price > 0)) errs.push(`${w}: price must be > 0`);
    if (!o.rooms?.length || o.rooms.some((r) => !(ROOM_TAGS as readonly string[]).includes(r))) errs.push(`${w}: bad rooms ${o.rooms}`);
    if (!(FUNC_TAGS as readonly string[]).includes(o.func)) errs.push(`${w}: bad func ${o.func}`);
    if (!Array.isArray(o.size) || o.size.length !== 2 || o.size.some((n) => !Number.isInteger(n) || n < 1 || n > 6)) errs.push(`${w}: size must be [w, d] whole tiles 1-6`);
    if (!(o.h > 0 && o.h <= 12)) errs.push(`${w}: h must be 0-12 m`);
    if (!["floor", "wall", "counter", "ceiling", "rug"].includes(o.place)) errs.push(`${w}: bad place ${o.place}`);
    if (o.place === "wall" && !(num(o.elev) && o.elev! >= 0 && o.elev! + o.h <= 3)) errs.push(`${w}: wall objects need elev with elev + h <= 3`);
    if (o.place === "wall" && o.size[1] !== 1) errs.push(`${w}: wall objects must be 1 tile deep`);
    if (o.place === "ceiling" && o.h > 1.5) errs.push(`${w}: ceiling objects hang at most 1.5 m`);
    if (o.surface !== undefined && !(o.surface > 0 && o.surface <= o.h + 0.001)) errs.push(`${w}: surface must be within the object height`);
    if (o.outdoor && o.place !== "floor" && o.place !== "rug") errs.push(`${w}: only floor objects and rugs can be outdoor`);
    if (o.place === "rug" && o.h > 0.05) errs.push(`${w}: rugs must be at most 0.05 m high`);
    for (const c of o.provides ?? []) if (!(CAPABILITIES as readonly string[]).includes(c)) errs.push(`${w}: unknown capability ${c}`);
    for (const [k, v] of Object.entries(o.stats ?? {})) if (!(STAT_KEYS as readonly string[]).includes(k) || !num(v) || v < -10 || v > 10) errs.push(`${w}: bad stat ${k}`);
    if (!o.swatches?.length) errs.push(`${w}: needs at least one swatch`);
    for (const s of o.swatches ?? []) for (const k of ["a", "b", "c", "d"] as const) if (s[k] !== undefined && !HEX.test(s[k]!)) errs.push(`${w}: swatch colour ${s[k]} must be #rrggbb`);
    if (!o.model?.length) errs.push(`${w}: needs a model`);
    const [W, D] = o.size ?? [1, 1];
    for (const p of o.model ?? []) {
      if (!["box", "cyl", "sph", "lathe", "wedge"].includes(p.s)) errs.push(`${w}: unknown shape ${p.s}`);
      if (!(SLOTS.has(p.m) || HEX.test(p.m))) errs.push(`${w}: material ${p.m} must be a/b/c/d or #rrggbb`);
      const pts: [number, number, number][] = p.s === "box" || p.s === "wedge" ? [p.p, p.q] : [p.c];
      for (const v of pts) {
        if (!Array.isArray(v) || v.length !== 3 || v.some((n) => !num(n))) {
          errs.push(`${w}: bad coordinates in a ${p.s}`);
          continue;
        }
        const slack = 0.35; // small overhangs are fine (chair backs, lamp shades)
        if (v[0] < -slack || v[0] > W + slack || v[2] < -slack || v[2] > D + slack || v[1] < -0.05 || v[1] > o.h + 0.6) errs.push(`${w}: a ${p.s} sticks out of the footprint/height`);
      }
      if (p.s === "lathe" && (!Array.isArray(p.pts) || p.pts.length < 2)) errs.push(`${w}: lathe needs 2+ points`);
    }
  }
  const caps = new Set<string>(CAPABILITIES);
  const rtSeen = new Set<string>();
  for (const r of roomTypes) {
    if (rtSeen.has(r.id)) errs.push(`room type ${r.id}: duplicate`);
    rtSeen.add(r.id);
    if (!r.needs.length || r.needs.some((g) => !g.length)) errs.push(`room type ${r.id}: needs at least one capability group`);
    for (const c of [...r.needs.flat(), ...r.wants]) if (!caps.has(c)) errs.push(`room type ${r.id}: unknown capability ${c}`);
  }
  // every room type must be reachable with the current catalog
  const provided = new Set(objects.flatMap((o) => o.provides ?? []));
  for (const r of roomTypes) if (!r.needs.some((g) => g.every((c) => provided.has(c)))) errs.push(`room type ${r.id}: no objects provide what it needs`);
  return errs;
}
