// Shape checks for save files (imported files, the autosave, the save slot). A save is untrusted JSON: someone can
// hand a player a crafted file. Every entry is checked for the field types the game relies on before it is used;
// broken entries are dropped with a warning, and a file whose core fields are broken is refused.
import type { SaveFile } from "./save";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const optStr = (v: unknown) => v === undefined || isStr(v);
const optBool = (v: unknown) => v === undefined || isBool(v);
const optNum = (v: unknown) => v === undefined || isNum(v);
const isArr = Array.isArray;
const oneOf = <T>(v: unknown, set: readonly T[]) => set.includes(v as T);
const isGP = (v: unknown) => isObj(v) && isNum(v.x) && isNum(v.y);
const isP2 = (v: unknown) => isObj(v) && isNum(v.x) && isNum(v.z);
const isNumRecord = (v: unknown) => isObj(v) && Object.values(v).every(isNum);
const isPair = (v: unknown, a: (x: unknown) => boolean, b: (x: unknown) => boolean) => isArr(v) && v.length === 2 && a(v[0]) && b(v[1]);

const DIRS = [0, 1, 2, 3] as const;
const TRAIL_KINDS = ["ski", "hike", "bike"] as const;
const BIKE_FEATURES = ["berms", "jumps", "rocks"] as const;

const checks = {
  lot: (l: unknown) => isObj(l) && isInt(l.id) && optBool(l.owned) && optNum(l.foundation),
  wall: (w: unknown) =>
    isObj(w) && isStr(w.key) && isInt(w.level) && isGP(w.a) && isGP(w.b) && isStr(w.style) && isStr(w.kind) &&
    (w.cover === undefined || (isObj(w.cover) && optStr(w.cover.pos) && optStr(w.cover.neg))),
  opening: (o: unknown) =>
    isObj(o) && isStr(o.id) && isStr(o.def) && isInt(o.level) && isArr(o.segs) && o.segs.length > 0 && o.segs.every(isStr) && isBool(o.flip),
  floor: (f: unknown) => isPair(f, isStr, isStr),
  roof: (r: unknown) =>
    isObj(r) && isStr(r.id) && isInt(r.level) && isNum(r.x0) && isNum(r.y0) && isNum(r.x1) && isNum(r.y1) && isStr(r.type) &&
    isNum(r.pitch) && oneOf(r.ridge, ["x", "y"]) && isNum(r.eave) && isStr(r.material),
  stair: (s: unknown) => isObj(s) && isStr(s.id) && isStr(s.def) && isInt(s.level) && isNum(s.x) && isNum(s.y) && oneOf(s.dir, DIRS),
  object: (o: unknown) =>
    isObj(o) && isStr(o.id) && isStr(o.def) && (o.sw === undefined || isInt(o.sw)) && isInt(o.level) && isNum(o.x) && isNum(o.y) && oneOf(o.rot, DIRS),
  roomType: (r: unknown) => isPair(r, isStr, isStr),
  terrainCell: (c: unknown) => isPair(c, (i) => isInt(i) && (i as number) >= 0, isNum),
  path: (p: unknown) => isPair(p, (i) => isInt(i) && (i as number) >= 0, isStr),
  biz: (b: unknown) =>
    isPair(b, isStr, (v) => isObj(v) && isNum(v.price) && isNum(v.open) && isNum(v.close) && isNumRecord(v.staff)),
  trail: (t: unknown) =>
    isObj(t) && isStr(t.id) && isStr(t.name) && isArr(t.points) && t.points.length >= 2 && t.points.every(isP2) &&
    isNum(t.width) && t.width > 0 && isBool(t.glade) && isBool(t.groom) && isBool(t.snow) && optStr(t.rating) && optBool(t.closed) &&
    (t.kind === undefined || oneOf(t.kind, TRAIL_KINDS)) &&
    (t.features === undefined || (isArr(t.features) && t.features.every((f) => oneOf(f, BIKE_FEATURES)))),
  lift: (l: unknown) =>
    isObj(l) && isStr(l.id) && isStr(l.def) && isStr(l.name) && isP2(l.base) && isP2(l.top) &&
    isArr(l.towers) && l.towers.every((t) => isObj(t) && isNum(t.d) && isNum(t.h)),
};

function guestOk(g: unknown): boolean {
  if (!isObj(g)) return false;
  const stayOk =
    isObj(g.stay) &&
    (g.stay.kind === "day" ||
      (g.stay.kind === "lodging" && isStr(g.stay.place) && isStr(g.stay.room) && isNum(g.stay.nightsLeft) && isBool(g.stay.checkedIn)));
  return (
    isInt(g.id) && isStr(g.name) && isStr(g.arch) && isNum(g.skill) && oneOf(g.budget, [0, 1, 2]) && stayOk && isNumRecord(g.needs) &&
    isNum(g.sat) && isNum(g.spent) && isBool(g.ticket) && isBool(g.gear) && isGP(g.arrived) && isObj(g.act) && isStr(g.act.k) &&
    isNum(g.node) && isNum(g.x) && isNum(g.z) && (g.level === null || isNum(g.level)) && optNum(g.px) && optNum(g.pz) &&
    optNum(g.leaveAt) && isNum(g.runs) && isArr(g.thoughts)
  );
}

const ledgerOk = (d: unknown) =>
  isObj(d) && isNum(d.day) && isNumRecord(d.income) && isNumRecord(d.costs) && isNum(d.arrivals) && isNum(d.lodgers) && isNum(d.departed);

/** The simulation is checked as a whole: if any part is broken it is dropped and a fresh day starts. */
function simOk(s: unknown): boolean {
  return (
    isObj(s) && isInt(s.day) && isNum(s.tick) && oneOf(s.speed, [0, 1, 3, 10, 100]) && isNum(s.rng) && isNum(s.rating) &&
    isNum(s.nextGuest) && isArr(s.guests) && s.guests.every(guestOk) && isObj(s.lifts) && isNumRecord(s.using) &&
    isObj(s.booked) && Object.values(s.booked).every((v) => isArr(v) && v.every(isNum)) &&
    isArr(s.pending) && s.pending.every((p) => isPair(p, isNum, isStr)) &&
    ledgerOk(s.today) && isArr(s.history) && s.history.every(ledgerOk)
  );
}

/**
 * Returns a copy of the save with every malformed entry removed (one warning per kind of entry).
 * Throws if the core fields (seed, money, id counter, lots) are broken, since nothing sensible can be loaded then.
 */
export function checkSave(s: SaveFile, warnings: string[]): SaveFile {
  const raw = s as unknown as Obj;
  if (!isInt(raw.seed) || !isNum(raw.money) || !isInt(raw.nextId) || !isArr(raw.lots)) {
    throw new Error("That save file is damaged and can't be loaded.");
  }
  const keep = <T>(what: string, list: unknown, ok: (v: unknown) => boolean): T[] | undefined => {
    if (list === undefined || list === null) return undefined;
    if (!isArr(list)) {
      warnings.push(`Skipped the ${what} list: it was damaged.`);
      return [];
    }
    const good = list.filter(ok);
    const bad = list.length - good.length;
    if (bad) warnings.push(`Skipped ${bad} damaged ${what}${bad === 1 ? "" : "s"}.`);
    return good as T[];
  };
  const terrain = isObj(raw.terrain) ? raw.terrain : undefined;
  if (raw.terrain !== undefined && !terrain) warnings.push("Skipped the terrain changes: they were damaged.");
  let sim = raw.sim as SaveFile["sim"];
  if (sim !== undefined && sim !== null && !simOk(sim)) {
    warnings.push("The saved guests and day were damaged, so a fresh day starts.");
    sim = null;
  }
  return {
    ...s,
    lots: keep("lot", raw.lots, checks.lot) ?? [],
    walls: keep("wall", raw.walls, checks.wall) ?? [],
    openings: keep("door or window", raw.openings, checks.opening) ?? [],
    floors: keep("floor", raw.floors, checks.floor) ?? [],
    roofs: keep("roof", raw.roofs, checks.roof) ?? [],
    stairs: keep("staircase", raw.stairs, checks.stair) ?? [],
    objects: keep("object", raw.objects, checks.object) ?? [],
    roomTypes: keep("room type", raw.roomTypes, checks.roomType) ?? [],
    terrain: {
      heights: keep("terrain height", terrain?.heights, checks.terrainCell) ?? [],
      ground: keep("ground cell", terrain?.ground, checks.terrainCell) ?? [],
    },
    paths: keep("path", raw.paths, checks.path),
    biz: keep("business setting", raw.biz, checks.biz),
    trails: keep("trail", raw.trails, checks.trail),
    lifts: keep("lift", raw.lifts, checks.lift),
    sim,
  };
}
