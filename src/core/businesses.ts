// Businesses (DESIGN.md section 7):
//   buildings = rooms joined by doors and stairs; businesses are derived from the building's room types and capabilities,
//   checked for problems (validation), scored for quality, and run with player settings (price, hours, staff).
// Outdoor amenities (rink, tubing, terrain park, shuttle, stage) are object-based businesses.
import { parseRef, type BusinessDef } from "./catalog";
import { diffCommand } from "./commands";
import type { Capability, RoomTypeDef } from "./objectDefs";
import { footprint, objectTiles, type PlacedObject } from "./objects";
import type { Plan } from "./plan";
import { classifyRooms, CAP_LABEL, type RoomInfo } from "./roomTypes";
import { detectRooms, roomAt, triFromIndex, type RoomMap } from "./rooms";
import { stairLanding, stairTiles } from "./stairs";
import { GROUND, type Lot } from "./terrain";
import { MAX_LEVEL, MIN_LEVEL, type Quarter } from "./types";
import { floorKey, parseWallKey, wallSides } from "./walls";
import { COMMONS, type BizSettings, type World } from "./world";

export type Severity = "error" | "warn" | "tip";
export interface Issue {
  severity: Severity;
  text: string;
  /** where to show the icon: a room, or the building */
  roomId?: string;
}

export interface Quality {
  score: number; // 0..100
  decor: number; // parts, each 0..its weight
  light: number;
  comfort: number;
  space: number;
}

export interface RoomNode {
  info: RoomInfo;
  level: number;
  quality: Quality;
  issues: Issue[];
}

export interface Building {
  id: string; // stable-ish: lot + first room id
  lotId: number;
  rooms: RoomNode[];
  entrances: number; // doors from the ground floor to the outside
  caps: Set<Capability>;
  /** centre (grid coords) and top for labels */
  cx: number;
  cy: number;
  topLevel: number;
  issues: Issue[];
  businesses: Business[];
}

export interface Business {
  key: string; // settings key, see bizKey()
  def: BusinessDef;
  name: string; // e.g. "Bergblick 12 Hotel"
  tier: string | null;
  quality: number; // average over the rooms it uses (0..100); amenities: 60
  rooms: RoomNode[];
  objects: PlacedObject[]; // object-based businesses
  building: Building | null;
  settings: BizSettings;
  staffNeeded: Record<string, number>;
  wages: number; // per day at current staffing
  issues: Issue[];
  /** where to draw the label (grid coords) */
  at: { x: number; y: number; level: number; lotId: number };
}

// ------------------------------------------------------------------ room quality

const WALL_PRICE: [number, number] = [4, 18];
const FLOOR_PRICE: [number, number] = [8, 40];
const norm = (v: number, [a, b]: [number, number]) => Math.max(0, Math.min(1, (v - a) / (b - a)));
/** Room types where seating and beds matter. */
const COMFORT_TYPES = new Set(["lobby", "dining", "bar", "guest", "lounge", "spa", "staff", "locker", "rental"]);

export function roomQuality(world: World, rm: RoomMap, info: RoomInfo): Quality {
  const c = world.catalog;
  const room = info.room;
  const area = Math.max(1, room.area);
  const lot = rm.lot;
  const lvl = rm.level;
  const idx = rm.rooms.indexOf(room);
  const inRoom = (x: number, y: number, q: Quarter) => roomAt(rm, x, y, q) === idx;
  // coverings: average price of floor triangles and inside wall sides
  let fSum = 0,
    fN = 0;
  for (const t of room.tris) {
    const [x, y, q] = triFromIndex(lot, t);
    const f = world.floors.get(floorKey(lvl, x, y, q));
    fSum += f ? c.floor(parseRef(f).id).price : 0;
    fN++;
  }
  let wSum = 0,
    wN = 0,
    windows = 0;
  const b = room.bbox;
  for (const w of world.walls.values()) {
    if (w.level !== lvl || w.kind === "fence") continue;
    if (Math.max(w.a.x, w.b.x) < b.x0 || Math.min(w.a.x, w.b.x) > b.x1 || Math.max(w.a.y, w.b.y) < b.y0 || Math.min(w.a.y, w.b.y) > b.y1) continue;
    const s = wallSides(w.a, w.b);
    for (const side of ["pos", "neg"] as const) {
      const [x, y, q] = s[side];
      if (!inRoom(x, y, q)) continue;
      const ref = w.cover?.[side] ?? c.wallStyle(w.style).cover ?? "wc-plaster";
      wSum += c.wallCovering(parseRef(ref).id).price;
      wN++;
      const oid = world.openingBySeg.get(w.key);
      if (oid) {
        const od = c.opening(world.openings.get(oid)!.def);
        windows += od.type === "window" ? 1 : /french|sliding/.test(od.id) ? 0.6 : 0;
      }
    }
  }
  let beauty = 0,
    light = windows * 2.5,
    comfort = 0,
    used = 0;
  for (const o of info.objects) {
    const d = c.object(o.def);
    beauty += d.stats?.beauty ?? 0;
    light += d.stats?.light ?? 0;
    comfort += d.stats?.comfort ?? 0;
    if (d.place === "floor") used += d.size[0] * d.size[1];
  }
  const decor = Math.max(0, Math.min(1, beauty / (area * 0.35 + 3))) * 30 + norm(wN ? wSum / wN : 0, WALL_PRICE) * 8 + norm(fN ? fSum / fN : 0, FLOOR_PRICE) * 7;
  const lightScore = Math.min(1, light / (area * 0.3 + 2)) * 25;
  const comfortScore = info.type && COMFORT_TYPES.has(info.type.id) ? Math.min(1, comfort / Math.max(2, area * 0.2)) * 15 : 9;
  const frac = used / area;
  let space = frac <= 0.45 ? 15 : Math.max(0, 15 * (1 - (frac - 0.45) / 0.35));
  const minArea = info.type ? MIN_AREA[info.type.id] ?? 4 : 4;
  if (area < minArea) space *= area / minArea;
  const score = Math.round(Math.max(0, Math.min(100, decor + lightScore + comfortScore + space)));
  return { score, decor: Math.round(decor), light: Math.round(lightScore), comfort: Math.round(comfortScore), space: Math.round(space) };
}

/** Smallest comfortable size per room type (m²). Smaller rooms lose their "space" points and get a warning. */
export const MIN_AREA: Record<string, number> = {
  lobby: 16, kitchen: 9, bar: 16, spa: 9, rental: 16, retail: 12, restroom: 3, locker: 9, guest: 9, staff: 9, dining: 12, lounge: 12, storage: 2,
};

// ------------------------------------------------------------------ buildings

/** Every building on a lot: rooms joined by doors (any level) and stairs (between levels). */
export function lotBuildings(world: World, lot: Lot): Building[] {
  if (lot.id === COMMONS) return [];
  const maps = new Map<number, RoomMap>();
  const infos = new Map<number, RoomInfo[]>();
  for (let l = MIN_LEVEL; l <= MAX_LEVEL; l++) {
    const rm = detectRooms(world, lot, l);
    if (!rm.rooms.length) continue;
    maps.set(l, rm);
    infos.set(l, classifyRooms(world, lot, l, rm));
  }
  // nodes: level:index
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(k, r);
    return r;
  };
  const join = (a: string, b: string) => parent.set(find(a), find(b));
  for (const [l, list] of infos) list.forEach((_, i) => parent.set(`${l}:${i}`, `${l}:${i}`));
  const entrances = new Map<string, number>();
  const doorsOf = new Map<string, number>();
  for (const o of world.openings.values()) {
    if (world.catalog.opening(o.def).type !== "door") continue;
    const rm = maps.get(o.level);
    const { a, b } = parseWallKey(o.segs[0]);
    if (!rm || a.x < lot.x || a.x > lot.x + lot.w || a.y < lot.y || a.y > lot.y + lot.h) continue;
    const s = wallSides(a, b);
    const ra = roomAt(rm, ...s.pos),
      rb = roomAt(rm, ...s.neg);
    for (const r of [ra, rb]) if (r >= 0) doorsOf.set(`${o.level}:${r}`, (doorsOf.get(`${o.level}:${r}`) ?? 0) + 1);
    if (ra >= 0 && rb >= 0 && ra !== rb) join(`${o.level}:${ra}`, `${o.level}:${rb}`);
    else if ((ra >= 0) !== (rb >= 0) && o.level === 0) {
      const r = `${o.level}:${Math.max(ra, rb)}`;
      entrances.set(r, (entrances.get(r) ?? 0) + 1);
    }
  }
  for (const st of world.stairs.values()) {
    const def = world.catalog.stair(st.def);
    const lo = maps.get(st.level),
      hi = maps.get(st.level + 1);
    if (!lo || !hi) continue;
    const t0 = stairTiles(st, def)[0];
    if (!t0 || t0.x < lot.x || t0.y < lot.y || t0.x >= lot.x + lot.w || t0.y >= lot.y + lot.h) continue;
    const bottom = roomAt(lo, t0.x, t0.y, 0);
    const land = stairLanding(st, def)[0] ?? stairTiles(st, def).at(-1)!;
    const top = [0, 1, 2, 3].map((q) => roomAt(hi, land.x, land.y, q as Quarter)).find((r) => r >= 0) ?? -1;
    if (bottom >= 0 && top >= 0) join(`${st.level}:${bottom}`, `${st.level + 1}:${top}`);
  }
  // group
  const groups = new Map<string, string[]>();
  for (const k of parent.keys()) {
    const r = find(k);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(k);
  }
  const out: Building[] = [];
  for (const keys of groups.values()) {
    keys.sort();
    const rooms: RoomNode[] = keys.map((k) => {
      const [l, i] = k.split(":").map(Number);
      const info = infos.get(l)![i];
      return { info, level: l, quality: roomQuality(world, maps.get(l)!, info), issues: [] };
    });
    const caps = new Set<Capability>();
    for (const r of rooms) for (const c of r.info.caps) caps.add(c);
    const ent = keys.reduce((s, k) => s + (entrances.get(k) ?? 0), 0);
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const r of rooms) {
      const bb = r.info.room.bbox;
      x0 = Math.min(x0, bb.x0);
      y0 = Math.min(y0, bb.y0);
      x1 = Math.max(x1, bb.x1);
      y1 = Math.max(y1, bb.y1);
    }
    const bld: Building = {
      id: `${lot.id}:${rooms[0].info.room.id}`,
      lotId: lot.id,
      rooms,
      entrances: ent,
      caps,
      cx: (x0 + x1) / 2,
      cy: (y0 + y1) / 2,
      topLevel: Math.max(...rooms.map((r) => r.level)),
      issues: [],
      businesses: [],
    };
    out.push(bld);
  }
  // per-room door counts (room ids are unique per lot/level)
  for (const b of out)
    for (const r of b.rooms) {
      const idx = infos.get(r.level)!.indexOf(r.info);
      r.issues = roomIssues(world, r, doorsOf.get(`${r.level}:${idx}`) ?? 0);
    }
  out.sort((a, b) => a.cy - b.cy || a.cx - b.cx);
  return out;
}

function roomIssues(world: World, r: RoomNode, doors: number | undefined): Issue[] {
  const out: Issue[] = [];
  const id = r.info.room.id;
  const t = r.info.type;
  if (!doors) {
    // a closed room with no door at all (stairs may still reach it)
    const viaStairs = [...world.stairs.values()].some((s) => s.level === r.level || s.level + 1 === r.level);
    if (!viaStairs) out.push({ severity: "warn", text: "No door: nobody can get into this room.", roomId: id });
  }
  if (t && r.info.needs.length) out.push({ severity: "error", text: `${t.name} needs ${r.info.needs.map((c) => CAP_LABEL[c]).join(" and ")}.`, roomId: id });
  if (t && r.info.room.area < (MIN_AREA[t.id] ?? 0)) out.push({ severity: "warn", text: `Cramped: a ${t.name.toLowerCase()} should be at least ${MIN_AREA[t.id]} m².`, roomId: id });
  if (t && t.id !== "storage" && r.quality.light < 8) out.push({ severity: "tip", text: "Dark: add windows or lights.", roomId: id });
  if (t?.id === "kitchen" && !r.info.caps.has("fridge")) out.push({ severity: "tip", text: "Kitchen without a fridge.", roomId: id });
  if (t?.id === "dining") {
    const seats = r.info.objects.reduce((s, o) => s + (world.catalog.object(o.def).provides?.includes("seat") ? world.catalog.object(o.def).seats ?? 1 : 0), 0);
    if (seats < 2) out.push({ severity: "tip", text: "Only one seat: add more chairs.", roomId: id });
  }
  return out;
}

// ------------------------------------------------------------------ businesses

export function bizKey(lotId: number, defId: string, n: number): string {
  return `${lotId}:${defId}:${n}`;
}

export function defaultSettings(def: BusinessDef, needed: Record<string, number>): BizSettings {
  return { price: def.price?.base ?? 0, open: def.hours[0], close: def.hours[1], staff: { ...needed } };
}

function countRooms(b: Building, type: string): number {
  return b.rooms.filter((r) => r.info.type?.id === type && !r.info.needs.length).length;
}

function staffNeeded(def: BusinessDef, count: (type: string) => number): Record<string, number> {
  const need: Record<string, number> = {};
  for (const s of def.staff) need[s.role] = (need[s.role] ?? 0) + s.base + (s.perRooms ? Math.max(0, Math.ceil(count(s.perRooms.type) / s.perRooms.every) - 1) : 0);
  return need;
}

function wagesOf(world: World, staff: Record<string, number>): number {
  return Object.entries(staff).reduce((s, [r, n]) => s + world.catalog.role(r).wage * n, 0);
}

/** The businesses a building qualifies for, honouring `excludes`. */
function buildingBusinesses(world: World, lot: Lot, b: Building, counter: Map<string, number>): Business[] {
  const c = world.catalog;
  const matched: BusinessDef[] = [];
  for (const def of c.businesses) {
    if (!def.rooms) continue;
    const ok =
      Object.entries(def.rooms).every(([t, n]) => countRooms(b, t) >= n) &&
      Object.entries(def.maxRooms ?? {}).every(([t, n]) => countRooms(b, t) <= n) &&
      (def.caps ?? []).every((cap) => b.caps.has(cap as Capability));
    if (ok) matched.push(def);
  }
  const excluded = new Set(matched.flatMap((d) => d.excludes));
  const list = matched.filter((d) => !excluded.has(d.id));
  const restroom = countRooms(b, "restroom") > 0;
  return list.map((def) => {
    const n = counter.get(def.id) ?? 0;
    counter.set(def.id, n + 1);
    const key = bizKey(lot.id, def.id, n);
    const types = new Set([...Object.keys(def.rooms ?? {}), "restroom"]);
    const rooms = b.rooms.filter((r) => r.info.type && types.has(r.info.type.id));
    const qRooms = rooms.filter((r) => r.info.type?.id !== "restroom");
    const quality = qRooms.length ? Math.round(qRooms.reduce((s, r) => s + r.quality.score * r.info.room.area, 0) / qRooms.reduce((s, r) => s + r.info.room.area, 0)) : 0;
    const need = staffNeeded(def, (t) => countRooms(b, t));
    const settings = world.biz.get(key) ?? defaultSettings(def, need);
    const issues: Issue[] = [];
    if (!b.entrances) issues.push({ severity: "error", text: "No entrance: add a door from the ground floor to the outside." });
    if (def.register && !b.caps.has("register")) issues.push({ severity: "error", text: "No cash register: put one on a counter." });
    if ((def.restroom ?? def.public) && !restroom) issues.push({ severity: "warn", text: "No restroom: guests will want one (a small room with a toilet)." });
    for (const [role, n] of Object.entries(need))
      if ((settings.staff[role] ?? 0) < n) issues.push({ severity: "warn", text: `Understaffed: needs ${n} ${c.role(role).name.toLowerCase()}${n > 1 ? "s" : ""}, has ${settings.staff[role] ?? 0}.` });
    if (def.price && settings.price > 0) {
      const fair = fairPrice(def, quality);
      if (settings.price > fair * 1.4) issues.push({ severity: "warn", text: `Overpriced for its quality: guests expect about $${fair}.` });
    }
    for (const r of rooms) for (const i of r.issues) if (i.severity === "error") issues.push(i);
    return {
      key,
      def,
      name: `${lot.name.replace(/ \d+$/, "")} ${def.name}`,
      tier: null,
      quality,
      rooms,
      objects: [],
      building: b,
      settings,
      staffNeeded: need,
      wages: wagesOf(world, settings.staff),
      issues,
      at: { x: b.cx, y: b.cy, level: b.topLevel, lotId: lot.id },
    } as Business;
  });
}

/** Object-based businesses (outdoor amenities) anywhere in the village. */
function amenityBusinesses(world: World): Business[] {
  const c = world.catalog;
  const out: Business[] = [];
  const counter = new Map<string, number>();
  for (const def of c.businesses) {
    if (!def.objects) continue;
    const [cap, min] = Object.entries(def.objects)[0];
    const objs = [...world.objects.values()].filter((o) => (c.object(o.def).provides ?? []).includes(cap as Capability)).sort((a, b) => a.y - b.y || a.x - b.x);
    // cluster features within 12 m of each other; each cluster with >= min objects is one business
    const used = new Set<string>();
    for (const o of objs) {
      if (used.has(o.id)) continue;
      const cluster = [o];
      used.add(o.id);
      for (let i = 0; i < cluster.length; i++)
        for (const p of objs)
          if (!used.has(p.id) && Math.hypot(p.x - cluster[i].x, p.y - cluster[i].y) <= 12) {
            used.add(p.id);
            cluster.push(p);
          }
      const lot = world.ownerLot(o.x, o.y);
      const n = counter.get(def.id) ?? 0;
      counter.set(def.id, n + 1);
      const key = `obj:${def.id}:${cluster[0].id}`;
      const need = staffNeeded(def, () => 0);
      const settings = world.biz.get(key) ?? defaultSettings(def, need);
      const issues: Issue[] = [];
      if (cluster.length < min) issues.push({ severity: "error", text: `Needs ${min} ${CAP_LABEL[cap as Capability]} close together (has ${cluster.length}).` });
      if (!cluster.some((p) => nearPath(world, p, 2))) issues.push({ severity: "warn", text: "No path or street next to it: guests can't find their way in." });
      if (def.needsWater && !cluster.some((p) => nearWater(world, p, 2))) issues.push({ severity: "error", text: "Must touch the lake: place it at the water's edge." });
      for (const [role, k] of Object.entries(need))
        if ((settings.staff[role] ?? 0) < k) issues.push({ severity: "warn", text: `Understaffed: needs ${k} ${c.role(role).name.toLowerCase()}${k > 1 ? "s" : ""}.` });
      const d0 = c.object(o.def);
      const [W, D] = footprint(d0, o.rot);
      out.push({
        key,
        def,
        name: `${lot.id === COMMONS ? "Village" : lot.name.replace(/ \d+$/, "")} ${def.name}`,
        tier: null,
        quality: 60,
        rooms: [],
        objects: cluster,
        building: null,
        settings,
        staffNeeded: need,
        wages: wagesOf(world, settings.staff),
        issues,
        at: { x: o.x + W / 2, y: o.y + D / 2, level: 0, lotId: lot.id },
      });
    }
  }
  return out;
}

/** M9: is there a water tile within `r` tiles of the object's footprint (or under it, for docks and piers)? */
export function nearWater(world: World, o: PlacedObject, r: number): boolean {
  const def = world.catalog.object(o.def);
  const [W, D] = footprint(def, o.rot);
  const n = world.terrain.size;
  for (let y = o.y - r; y < o.y + D + r; y++)
    for (let x = o.x - r; x < o.x + W + r; x++) {
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      if (world.terrain.ground[y * n + x] === GROUND.water) return true;
    }
  return false;
}

/** Is there a path tile (or the village street) within `r` tiles of the object's footprint? */
export function nearPath(world: World, o: PlacedObject, r: number): boolean {
  const def = world.catalog.object(o.def);
  const [W, D] = footprint(def, o.rot);
  const n = world.terrain.size;
  for (let y = o.y - r; y < o.y + D + r; y++)
    for (let x = o.x - r; x < o.x + W + r; x++) {
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      if (x >= o.x && x < o.x + W && y >= o.y && y < o.y + D) continue;
      if (world.paths.has(y * n + x)) return true;
      if (!world.lotAtTile(x, y) && world.terrain.groundAt(x, y) === GROUND.street) return true; // the village street
    }
  return false;
}

/** The price guests think is fair, given quality (0..100). */
export function fairPrice(def: BusinessDef, quality: number): number {
  if (!def.price) return 0;
  return Math.round(def.price.base * (0.55 + (quality / 100) * 0.9));
}

export function priceVerdict(def: BusinessDef, price: number, quality: number): { text: string; tone: "good" | "ok" | "bad" } {
  const fair = fairPrice(def, quality);
  if (!def.price || fair <= 0) return { text: "Free", tone: "good" };
  const r = price / fair;
  if (r < 0.75) return { text: "A bargain (you could charge more)", tone: "ok" };
  if (r <= 1.15) return { text: "Fair", tone: "good" };
  if (r <= 1.4) return { text: "Pricey", tone: "ok" };
  return { text: "Too expensive", tone: "bad" };
}

export interface VillageBusinesses {
  buildings: Building[];
  businesses: Business[];
}

/** Everything: buildings on every owned lot (or just one lot) and all businesses, with tiers resolved. */
export function villageBusinesses(world: World, onlyLot?: number): VillageBusinesses {
  const buildings: Building[] = [];
  const businesses: Business[] = [];
  for (const lot of world.lots) {
    if (!lot.owned || (onlyLot !== undefined && lot.id !== onlyLot)) continue;
    const counter = new Map<string, number>();
    for (const b of lotBuildings(world, lot)) {
      b.businesses = buildingBusinesses(world, lot, b, counter);
      // building-level issues: shown once on the building
      if (b.businesses.length && !b.entrances) b.issues.push({ severity: "error", text: "No entrance door." });
      buildings.push(b);
      businesses.push(...b.businesses);
    }
  }
  if (onlyLot === undefined) businesses.push(...amenityBusinesses(world));
  else businesses.push(...amenityBusinesses(world).filter((x) => x.at.lotId === onlyLot));
  // tiers
  for (const biz of businesses) {
    const tiers = biz.def.tiers;
    if (!tiers) continue;
    const others = new Set((biz.building?.businesses ?? []).map((x) => x.def.id));
    let tier = tiers[0].name;
    for (const t of tiers) if (biz.quality >= t.minQuality && (!t.withAny || t.withAny.some((x) => others.has(x)))) tier = t.name;
    biz.tier = tier;
  }
  return { buildings, businesses };
}

// ------------------------------------------------------------------ settings

export function planBizSettings(world: World, biz: Pick<Business, "key" | "def" | "settings">, change: Partial<BizSettings>): Plan {
  const before = world.biz.get(biz.key);
  const after: BizSettings = { ...biz.settings, ...change, staff: { ...biz.settings.staff, ...(change.staff ?? {}) } };
  if (biz.def.price && after.price !== undefined) after.price = Math.max(biz.def.price.min, Math.min(biz.def.price.max, Math.round(after.price)));
  after.open = Math.max(0, Math.min(23, Math.round(after.open)));
  after.close = Math.max(after.open + 1, Math.min(24, Math.round(after.close)));
  for (const k of Object.keys(after.staff)) after.staff[k] = Math.max(0, Math.min(40, Math.round(after.staff[k])));
  if (JSON.stringify(before) === JSON.stringify(after)) return { cmd: null, cost: 0, issues: ["No change."], newWalls: [], newFloors: [] };
  const label = change.price !== undefined ? "Change price" : change.staff ? "Change staff" : "Change hours";
  return { cmd: diffCommand(`${label}: ${biz.def.name}`, 0, [], { biz: new Map([[biz.key, [before, after]]]) }), cost: 0, issues: [], newWalls: [], newFloors: [] };
}

export function issueCounts(issues: Issue[]): { error: number; warn: number; tip: number } {
  const n = { error: 0, warn: 0, tip: 0 };
  for (const i of issues) n[i.severity]++;
  return n;
}

export type { RoomTypeDef };
void objectTiles;
