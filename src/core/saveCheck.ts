// Shape checks for save files (imported files, the autosave, the save slot). A save is untrusted JSON: someone can
// hand a player a crafted file. Every entry is checked for the field types the game relies on before it is used;
// broken entries are dropped with a warning, and a file whose core fields are broken is refused.
import type { SaveFile } from "./save";
import { MAX_LEVEL, MIN_LEVEL } from "./types";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const optBool = (v: unknown) => v === undefined || isBool(v);
const optNum = (v: unknown) => v === undefined || isNum(v);
const isArr = Array.isArray;
const oneOf = <T>(v: unknown, set: readonly T[]) => set.includes(v as T);
const isGP = (v: unknown) => isObj(v) && isCoord(v.x) && isCoord(v.y);
const isP2 = (v: unknown) => isObj(v) && isCoord(v.x) && isCoord(v.z);
const isNumRecord = (v: unknown) => smallRecord(v) && Object.values(v).every(isNum);
const isPair = (v: unknown, a: (x: unknown) => boolean, b: (x: unknown) => boolean) => isArr(v) && v.length === 2 && a(v[0]) && b(v[1]);

/**
 * Upper bounds (M9.5) so a giant or crafted file can't hang the tab: list sizes far above anything the game can
 * build, short strings, and coordinates near the map (village 0..256, mountain x -384..640, z -768..0).
 */
export const LIMITS = {
  lots: 1_000,
  walls: 100_000,
  openings: 20_000,
  floors: 200_000,
  roofs: 20_000,
  stairs: 5_000,
  objects: 50_000,
  roomTypes: 200_000,
  terrainCells: 300_000, // village grid points (257^2 = 66k) and tiles, with room to spare
  paths: 100_000,
  biz: 5_000,
  trails: 2_000,
  trailPoints: 2_000,
  lifts: 500,
  towers: 200,
  guests: 5_000, // economy maxGuests is 700, lodgers and pass holders come on top
  pending: 10_000,
  history: 400, // the sim keeps 130 days
  listInSim: 1_000, // thoughts, alerts, reports, queues, ...
  records: 20_000, // keys in a sim record (lifts, booked rooms, snow per trail, ...)
  str: 200, // ids, names, def ids
  coord: 5_000, // |x|, |z| in metres or grid units
  money: 1e13,
  nextId: 1e9,
} as const;

const isId = (v: unknown): v is string => isStr(v) && v.length <= LIMITS.str;
const optId = (v: unknown) => v === undefined || isId(v);
const isCoord = (v: unknown): v is number => isNum(v) && Math.abs(v) <= LIMITS.coord;
const isLevel = (v: unknown) => isInt(v) && v >= MIN_LEVEL && v <= MAX_LEVEL;
const inRange = (v: unknown, lo: number, hi: number) => isNum(v) && v >= lo && v <= hi;
const shortArr = (v: unknown, max: number): v is unknown[] => isArr(v) && v.length <= max;
const smallRecord = (v: unknown): v is Obj => isObj(v) && Object.keys(v).length <= LIMITS.records;

const DIRS = [0, 1, 2, 3] as const;
const WALL_KINDS = ["full", "half", "fence"] as const;
const TRAIL_KINDS = ["ski", "hike", "bike"] as const;
const BIKE_FEATURES = ["berms", "jumps", "rocks"] as const;

const checks = {
  lot: (l: unknown) => isObj(l) && isInt(l.id) && optBool(l.owned) && (l.foundation === undefined || inRange(l.foundation, -100, 100)),
  wall: (w: unknown) =>
    isObj(w) && isId(w.key) && isLevel(w.level) && isGP(w.a) && isGP(w.b) && isId(w.style) && oneOf(w.kind, WALL_KINDS) &&
    (w.cover === undefined || (isObj(w.cover) && optId(w.cover.pos) && optId(w.cover.neg))),
  opening: (o: unknown) =>
    isObj(o) && isId(o.id) && isId(o.def) && isLevel(o.level) && shortArr(o.segs, 64) && o.segs.length > 0 && o.segs.every(isId) && isBool(o.flip),
  floor: (f: unknown) => isPair(f, isId, isId),
  roof: (r: unknown) =>
    isObj(r) && isId(r.id) && isLevel(r.level) && isCoord(r.x0) && isCoord(r.y0) && isCoord(r.x1) && isCoord(r.y1) && isId(r.type) &&
    inRange(r.pitch, -90, 90) && oneOf(r.ridge, ["x", "y"]) && inRange(r.eave, -100, 100) && isId(r.material),
  stair: (s: unknown) => isObj(s) && isId(s.id) && isId(s.def) && isLevel(s.level) && isCoord(s.x) && isCoord(s.y) && oneOf(s.dir, DIRS),
  object: (o: unknown) =>
    isObj(o) && isId(o.id) && isId(o.def) && (o.sw === undefined || (isInt(o.sw) && o.sw >= 0 && o.sw < 1000)) && isLevel(o.level) &&
    isCoord(o.x) && isCoord(o.y) && oneOf(o.rot, DIRS),
  roomType: (r: unknown) => isPair(r, isId, isId),
  terrainCell: (c: unknown) => isPair(c, (i) => isInt(i) && (i as number) >= 0, (v) => inRange(v, -1e4, 1e4)),
  path: (p: unknown) => isPair(p, (i) => isInt(i) && (i as number) >= 0, isId),
  biz: (b: unknown) =>
    isPair(b, isId, (v) =>
      isObj(v) && inRange(v.price, 0, 1e6) && inRange(v.open, 0, 24) && inRange(v.close, 0, 24) && isObj(v.staff) &&
      Object.keys(v.staff).length <= 100 && Object.values(v.staff).every((n) => inRange(n, 0, 1000)),
    ),
  trail: (t: unknown) =>
    isObj(t) && isId(t.id) && isId(t.name) && shortArr(t.points, LIMITS.trailPoints) && t.points.length >= 2 && t.points.every(isP2) &&
    inRange(t.width, Number.MIN_VALUE, 500) && isBool(t.glade) && isBool(t.groom) && isBool(t.snow) && optId(t.rating) && optBool(t.closed) &&
    (t.kind === undefined || oneOf(t.kind, TRAIL_KINDS)) &&
    (t.features === undefined || (shortArr(t.features, 10) && t.features.every((f) => oneOf(f, BIKE_FEATURES)))),
  lift: (l: unknown) =>
    isObj(l) && isId(l.id) && isId(l.def) && isId(l.name) && isP2(l.base) && isP2(l.top) &&
    shortArr(l.towers, LIMITS.towers) && l.towers.every((t) => isObj(t) && inRange(t.d, -1e4, 1e4) && inRange(t.h, -1000, 1000)),
};

function guestOk(g: unknown): boolean {
  if (!isObj(g)) return false;
  const stayOk =
    isObj(g.stay) &&
    (g.stay.kind === "day" ||
      (g.stay.kind === "lodging" && isStr(g.stay.place) && isStr(g.stay.room) && isNum(g.stay.nightsLeft) && isBool(g.stay.checkedIn)));
  return (
    isInt(g.id) && isStr(g.name) && isStr(g.arch) && isNum(g.skill) && oneOf(g.budget, [0, 1, 2]) && stayOk && isNumRecord(g.needs) &&
    isNum(g.sat) && isNum(g.spent) && isBool(g.ticket) && isBool(g.gear) && isGP(g.arrived) && isObj(g.act) && isId(g.act.k) &&
    Object.keys(g.act).length <= 20 && isNum(g.node) && isCoord(g.x) && isCoord(g.z) && (g.level === null || isNum(g.level)) &&
    optNum(g.px) && optNum(g.pz) && optNum(g.leaveAt) && isNum(g.runs) && shortArr(g.thoughts, LIMITS.listInSim) &&
    (g.avoid === undefined || shortArr(g.avoid, LIMITS.listInSim)) && (g.tallied === undefined || shortArr(g.tallied, LIMITS.listInSim))
  );
}

const liftStateOk = (l: unknown) =>
  isObj(l) && shortArr(l.queue, LIMITS.guests) && l.queue.every(isNum) && inRange(l.board, -1e6, 1e6) && inRange(l.riders, 0, 1e6) && inRange(l.rides, 0, 1e9);

const ledgerOk = (d: unknown) =>
  isObj(d) && isNum(d.day) && isNumRecord(d.income) && isNumRecord(d.costs) && isNum(d.arrivals) && isNum(d.lodgers) && isNum(d.departed);

/** The simulation is checked as a whole: if any part is broken it is dropped and a fresh day starts. */
function simOk(s: unknown): boolean {
  return (
    isObj(s) && isInt(s.day) && s.day >= 0 && s.day <= 1e7 && isNum(s.tick) && oneOf(s.speed, [0, 1, 3, 10, 100]) && isNum(s.rng) &&
    inRange(s.rating, 0, 5) && isNum(s.nextGuest) && shortArr(s.guests, LIMITS.guests) && s.guests.every(guestOk) &&
    smallRecord(s.lifts) && Object.values(s.lifts).every(liftStateOk) && isNumRecord(s.using) &&
    smallRecord(s.booked) && Object.values(s.booked).every((v) => shortArr(v, 64) && v.every(isNum)) &&
    shortArr(s.pending, LIMITS.pending) && s.pending.every((p) => isPair(p, isNum, isId)) &&
    ledgerOk(s.today) && shortArr(s.history, LIMITS.history) && s.history.every(ledgerOk) &&
    // M7/M9 optional parts: only their size is bounded here (the sim fills in missing ones)
    [s.alerts, s.reports, s.forecast].every((v) => v === undefined || v === null || shortArr(v, LIMITS.listInSim)) &&
    [s.snow, s.wet, s.liftOps].every((v) => v === undefined || v === null || smallRecord(v))
  );
}

/**
 * Returns a copy of the save with every malformed entry removed (one warning per kind of entry).
 * Throws if the core fields (seed, money, id counter, lots) are broken, since nothing sensible can be loaded then.
 */
export function checkSave(s: SaveFile, warnings: string[]): SaveFile {
  const raw = s as unknown as Obj;
  if (!isInt(raw.seed) || !inRange(raw.money, -LIMITS.money, LIMITS.money) || !isInt(raw.nextId) || raw.nextId < 0 || raw.nextId > LIMITS.nextId || !isArr(raw.lots)) {
    throw new Error("That save file is damaged and can't be loaded.");
  }
  const keep = <T>(what: string, list: unknown, ok: (v: unknown) => boolean, max: number): T[] | undefined => {
    if (list === undefined || list === null) return undefined;
    if (!isArr(list)) {
      warnings.push(`Skipped the ${what} list: it was damaged.`);
      return [];
    }
    if (list.length > max) {
      // far more than the game can build: a crafted file; nothing in it is checked or loaded
      warnings.push(`Skipped the ${what} list: it was too long (${list.length}, at most ${max}).`);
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
    lots: keep("lot", raw.lots, checks.lot, LIMITS.lots) ?? [],
    walls: keep("wall", raw.walls, checks.wall, LIMITS.walls) ?? [],
    openings: keep("door or window", raw.openings, checks.opening, LIMITS.openings) ?? [],
    floors: keep("floor", raw.floors, checks.floor, LIMITS.floors) ?? [],
    roofs: keep("roof", raw.roofs, checks.roof, LIMITS.roofs) ?? [],
    stairs: keep("staircase", raw.stairs, checks.stair, LIMITS.stairs) ?? [],
    objects: keep("object", raw.objects, checks.object, LIMITS.objects) ?? [],
    roomTypes: keep("room type", raw.roomTypes, checks.roomType, LIMITS.roomTypes) ?? [],
    terrain: {
      heights: keep("terrain height", terrain?.heights, checks.terrainCell, LIMITS.terrainCells) ?? [],
      ground: keep("ground cell", terrain?.ground, checks.terrainCell, LIMITS.terrainCells) ?? [],
    },
    paths: keep("path", raw.paths, checks.path, LIMITS.paths),
    biz: keep("business setting", raw.biz, checks.biz, LIMITS.biz),
    trails: keep("trail", raw.trails, checks.trail, LIMITS.trails),
    lifts: keep("lift", raw.lifts, checks.lift, LIMITS.lifts),
    sim,
  };
}
