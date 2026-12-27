// Content catalog: loads the data/*.json files and validates them. Adding content = editing data only.
import wallData from "../../data/wallStyles.json";
import floorData from "../../data/floorCoverings.json";
import openingData from "../../data/openings.json";
import coverData from "../../data/wallCoverings.json";
import roofData from "../../data/roofs.json";
import stairData from "../../data/stairs.json";
import groundData from "../../data/ground.json";
import roomTypeData from "../../data/roomTypes.json";
import businessData from "../../data/businesses.json";
import pathData from "../../data/paths.json";
import liftData from "../../data/lifts.json";
import trailData from "../../data/trails.json";
import guestData from "../../data/guests.json";
import economyData from "../../data/economy.json";
import weatherData from "../../data/weather.json";
import { validateObjects, type ObjectDef, type ObjSwatch, type RoomTypeDef } from "./objectDefs";

// every data/objects/*.json file contributes objects (sorted by file name for a stable catalog order)
const objectFiles = import.meta.glob("../../data/objects/*.json", { eager: true, import: "default" }) as Record<string, { objects: ObjectDef[] }>;
const allObjects = (): ObjectDef[] =>
  Object.keys(objectFiles)
    .sort()
    .flatMap((k) => objectFiles[k].objects);

export type WallKind = "full" | "half" | "fence";

export interface WallStyle {
  id: string;
  name: string;
  kind: WallKind;
  price: number;
  color: string;
  trim: string;
  fence?: "picket" | "rail" | "bars" | "glass";
  cover?: string; // default covering ref for both sides
}

export interface Swatch {
  name?: string;
  color: string;
  alt: string;
  trim?: string;
}

export type FloorPattern = "solid" | "plank" | "checker" | "tile" | "stone" | "herring";
export interface FloorCovering {
  id: string;
  name: string;
  price: number; // per full tile
  color: string;
  alt: string;
  pattern: FloorPattern;
  rooms: string[];
  swatches?: Swatch[]; // extra variants; swatch 0 = color/alt
}

export const WALL_PATTERNS = [
  "plain", "painted", "halftimber", "log", "plank-v", "plank-h", "shingle", "stone", "ledger", "brick", "tile", "mosaic",
  "stripe", "damask", "plaid", "wainscot", "batten", "speckle",
] as const;
export type WallPattern = (typeof WALL_PATTERNS)[number];
export interface WallCovering {
  id: string;
  name: string;
  price: number; // per side per 1 m segment
  pattern: WallPattern;
  swatches: Swatch[];
}

export type { ObjectDef, ObjSwatch, RoomTypeDef };

export interface StaffRole {
  id: string;
  name: string;
  wage: number; // per day
}
export interface BusinessDef {
  id: string;
  name: string;
  category: "lodging" | "food" | "retail" | "service" | "recreation" | "transport" | "staff";
  icon: string;
  desc: string;
  /** building-based: room type -> minimum count */
  rooms?: Record<string, number>;
  /** building-based: room type -> maximum count */
  maxRooms?: Record<string, number>;
  /** capabilities the building must have somewhere */
  caps?: string[];
  /** needs a cash register (capability "register") in the building */
  register?: boolean;
  /** object-based (outdoor amenities): capability -> number of objects needed close together */
  objects?: Record<string, number>;
  /** open to guests */
  public: boolean;
  /** set false for quick-stop businesses where guests don't expect a restroom (default: same as public) */
  restroom?: boolean;
  /** M9: only operates in this season (absent = all year) */
  season?: "winter" | "summer";
  /** M9 object-based: one of its objects must be within 2 tiles of water (the lake) */
  needsWater?: boolean;
  price: { unit: string; base: number; min: number; max: number } | null;
  hours: [number, number];
  staff: { role: string; base: number; perRooms?: { type: string; every: number } }[];
  excludes: string[];
  tiers?: { name: string; minQuality: number; withAny?: string[] }[];
}
export interface LiftDef {
  id: string;
  name: string;
  kind: "carpet" | "surface" | "chair" | "gondola";
  desc: string;
  seats: number;
  capacity: number; // riders per hour
  speed: number; // m/s along the cable
  loadTime: number; // s spent in the two stations
  minLength: number;
  maxLength: number; // m along the ground (horizontal)
  maxRise: number;
  maxSlope: number; // degrees, average for chairs/gondolas, everywhere for carpets and surface lifts
  towerSpacing: number;
  clearance: number; // min cable height above the snow (m)
  towerMax: number;
  corridor: number; // cleared width (m)
  price: number;
  pricePerM: number;
  pricePerTower: number;
  upkeep: number; // per day (charged from M6)
  station: [number, number]; // width across the line, depth along it (m)
  colors: { station: string; cable: string; carrier: string; tower: string };
  /** M9: runs in summer (sightseeing), and carries bikes */
  summer?: { runs: boolean; bikes: boolean };
}
export interface TrailRating {
  id: "green" | "blue" | "black" | "double";
  name: string;
  maxSlope: number;
  sign: "circle" | "square" | "diamond" | "double-diamond";
  color: string;
}
export interface TrailData {
  ratings: TrailRating[];
  rules: {
    percentile: number;
    narrowWidth: number;
    narrowBonus: number;
    gladeBonus: number;
    minWidth: number;
    maxWidth: number;
    minLength: number;
    minDrop: number;
    climbTolerance: number;
    connectRadius: number;
  };
  costs: { clearOpen: number; clearForest: number; snowGun: number; snowGunSpacing: number; groomPerM2: number };
  widths: number[];
  names: string[];
  /** M9 bike trails: rated like ski runs from the p90 slope, with their own thresholds; features add to the slope */
  bike: {
    ratings: { id: TrailRating["id"]; name: string; maxSlope: number }[];
    featureBonus: Record<"berms" | "jumps" | "rocks", number>; // degrees added to the effective slope
    featureFun: Record<"berms" | "jumps" | "rocks", number>; // extra fun per lap
    featureCost: Record<"berms" | "jumps" | "rocks", number>; // per 100 m
    widths: number[];
    minWidth: number;
    maxWidth: number;
    minLength: number;
    minDrop: number;
    buildPerM: number;
    names: string[];
  };
  /** M9 hiking trails: rated by length and climb */
  hike: {
    ratings: { id: TrailRating["id"]; name: string; maxClimb: number; maxLength: number }[];
    widths: number[];
    minWidth: number;
    maxWidth: number;
    minLength: number;
    buildPerM: number;
    names: string[];
  };
}
/** "warmth" is shown as Comfort in summer (heat, rain and storms lower it; shade, the lake and indoors restore it). */
export type NeedId = "energy" | "hunger" | "warmth" | "fun" | "bathroom" | "shopping";
/** M9 summer guest types. `does` = what they come for: hike, bike, sightsee, lake, play (mini golf, alpine slide). */
export interface SummerArchetype {
  id: "sfamily" | "hiker" | "rider" | "expertRider" | "sightseer" | "sluxury" | "sbudget";
  name: string;
  share: number;
  skill: [number, number, number, number]; // riders: bike rating; others: hiking fitness (green, blue, black, -)
  budget: 0 | 1 | 2;
  gear: number; // chance they need to rent a bike (riders only)
  does: ("hike" | "bike" | "sightsee" | "lake" | "play")[];
  likes: string[];
  jacket: string; // shirt colour
}
export interface Archetype {
  id: "family" | "beginner" | "intermediate" | "expert" | "luxury" | "budget";
  name: string;
  share: number;
  skill: [number, number, number, number]; // chance of each max rating: green, blue, black, double
  budget: 0 | 1 | 2;
  gear: number; // chance they need to rent skis
  likes: string[];
  jacket: string;
}
export interface GuestData {
  archetypes: Archetype[];
  names: string[];
  surnames: string[];
  needs: { start: Record<NeedId, [number, number]>; decayPerMinute: Record<NeedId, Record<string, number>> };
  walkSpeed: number;
  skiSpeed: [number, number, number, number];
  pace: { snow: number; packed: number; street: number; path: number; inside: number };
  /** M9 summer guests */
  summer: {
    archetypes: SummerArchetype[];
    /** replaces needs.decayPerMinute entries in summer (warmth = comfort) */
    decayPerMinute: Partial<Record<NeedId, Record<string, number>>>;
    bikeSpeed: [number, number, number, number]; // m/s down bike trails by rating
    hikeSpeed: number; // m/s along hiking trails (horizontal)
    grassPace: number; // walking pace on open ground in summer (snow pace in winter)
  };
}
export interface EconomyData {
  day: { open: number; close: number; liftsOpen: number; liftsClose: number; dayVisitorsLeave: [number, number] };
  tickSeconds: number;
  arrivals: {
    base: number;
    perStar: number;
    perLift: number;
    perTrail: number;
    /** M9.5 trail-spam guard (Sim.trailDraw): runs shorter than this (m) count in part */
    trailFullLength: number;
    /** trails counted in full: base + perLift x lifts; past that, extra trails count as a square root */
    trailSoftBase: number;
    trailSoftPerLift: number;
    noSkiing: number;
    jitter: number;
    window: [number, number];
    walkIns: number;
    carsPerParkingTile: number;
    perShuttleStop: number;
    maxGuests: number;
  };
  lodging: { baseOccupancy: number; perStar: number; maxOccupancy: number; nights: [number, number]; guestsPerRoom: [number, number]; checkout: number };
  rating: { start: number; ema: number };
  upkeep: { perFloorM2: number; snowGunPerDay: number; parkingFee: number };
  prices: { fallbackTicket: number };
  /** M9 summer economy */
  summer: {
    arrivals: { base: number; perStar: number; perLift: number; perTrail: number; perLake: number; mult: number };
    trailCrewPerM: number; // daily, per metre of hiking and bike trail
    lakeUpkeepPerTile: number; // daily, per water tile
    offSeason: { buildings: number; lifts: number; days: number }; // share of daily upkeep charged per closed day, and how many days
    offSeasonLiftCare: [number, number, number]; // lift condition regained over the off-season by maintenance level
  };
}
export type WeatherKindId = "clear" | "cloudy" | "snow" | "storm" | "warm" | "rain" | "thunder" | "heat";
export interface WeatherData {
  season: { start: string; length: number; months: string[] };
  /** M9 summer: its own calendar, Markov model and temperatures; trail wetness; lightning; prices */
  summer: {
    season: { start: string; length: number; months: string[] };
    transitions: Partial<Record<WeatherKindId, Partial<Record<WeatherKindId, number>>>>;
    monthTemp: Record<string, [number, number]>;
    heatBonus: number;
    lateCooling: number; // deg per day over the last 30% of summer
    rain: Partial<Record<WeatherKindId, [number, number]>>; // mm
    wind: Partial<Record<WeatherKindId, [number, number]>>;
    arrivals: Partial<Record<WeatherKindId, number>>;
    comfortDecay: Partial<Record<WeatherKindId, number>>; // multiplier on the outdoor comfort (warmth) decay
    wet: { perMm: number; dryPerDay: number; dryPerDegree: number; bikeCloseAt: number; hikeCloseAt: number };
    lightning: { from: number; to: number }; // minutes of the day chairs and gondolas stop on thunder days
    prices: { bikePass: [number, number, number]; sightseeing: [number, number, number]; summerPass: [number, number, number] }; // default, min, max
    summerPassBuyers: number; // share of the winter pass formula
  };
  kinds: Record<WeatherKindId, { name: string; icon: string; arrivals: number; warmthDecay: number }>;
  transitions: Record<WeatherKindId, Record<WeatherKindId, number>>;
  monthTemp: Record<string, [number, number]>;
  warmBonus: number;
  springWarming: number;
  snowfall: Partial<Record<WeatherKindId, [number, number]>>;
  wind: Record<WeatherKindId, [number, number]>;
  windClose: number;
  stormUpperLifts: number;
  powderDay: number;
  powderArrivals: number;
  snow: { startBase: number; minDepth: number; settle: number; meltPerDegree: number; snowmakingPerGunNight: number; snowmakingMaxTemp: number; snowmakingCostPerGunNight: number; icyAfterThaw: boolean };
  surfaceQuality: Record<"powder" | "groomed" | "packed" | "icy" | "slush" | "bare", number>;
  avalanche: { minSlope: number; perCm: number; decay: number; closeAt: number; controlCostPerTrail: number; openAt: number };
  breakdowns: {
    basePerHour: [number, number, number];
    ageFactorPerSeason: number;
    conditionLossPerDay: [number, number, number];
    conditionGainPerNight: [number, number, number];
    repairMinutes: [[number, number], [number, number], [number, number]];
    repairCost: [number, number, number];
    maintenancePerLiftDay: [number, number, number];
  };
  seasonPass: { default: number; min: number; max: number; baseBuyers: number; perStar: number; fairAt: number; elasticity: number; visitsPerDay: number };
  bankruptcy: { debtLimit: number; graceDays: number };
}
export interface PathDef {
  id: string;
  name: string;
  price: number;
  pattern: "cobble" | "pavers" | "heated" | "packed" | "plaza" | "asphalt" | "parking" | "boards";
  color: string;
  alt: string;
  edge: string;
  speed: number;
  upkeep?: number;
  vehicles?: boolean;
  parking?: number;
  desc?: string;
}

export type Prim =
  | { s: "box"; u: [number, number]; y: [number, number]; z: [number, number]; m: string }
  | { s: "disc"; cu: number; cy: number; r: number; z: [number, number]; half?: boolean; m: string };

export interface OpeningDef {
  id: string;
  name: string;
  type: "door" | "window";
  width: number; // segments
  sill: number;
  top: number;
  price: number;
  colors: Record<string, string>;
  model: Prim[];
}

export type RoofTypeId = "gable" | "hip" | "mansard" | "aframe" | "shed" | "flat";
export interface RoofType {
  id: RoofTypeId;
  name: string;
  defaultPitch: number;
}
export interface RoofMaterial {
  id: string;
  name: string;
  price: number; // per m^2 footprint
  pattern: "rows" | "seams" | "snow" | "plain";
  swatches: Swatch[];
}

export interface StairDef {
  id: string;
  name: string;
  kind: "straight" | "spiral" | "elevator";
  price: number;
  footprint: [number, number]; // [width, run length] in tiles
  cutTiles: number;
  colors: { tread: string; stringer: string; rail: string };
}

export interface GroundDef {
  id: string;
  name: string;
  color: string;
  alt: string;
  price: number;
  /** M9: colours in summer (absent = same all year) */
  summer?: { color: string; alt: string; name?: string };
  /** M9: guests can't walk on it (water) */
  blocked?: boolean;
  /** M9: only placed by the Water tool, not the ground paint brush */
  tool?: "water";
}

export interface CatalogData {
  wallStyles: WallStyle[];
  floors: FloorCovering[];
  openings: OpeningDef[];
  wallCoverings: WallCovering[];
  roofTypes: RoofType[];
  roofMaterials: RoofMaterial[];
  stairs: StairDef[];
  ground: GroundDef[];
  objects: ObjectDef[];
  roomTypes: RoomTypeDef[];
  businesses: BusinessDef[];
  roles: StaffRole[];
  paths: PathDef[];
  lifts: LiftDef[];
  trails: TrailData;
  guests: GuestData;
  economy: EconomyData;
  weather: WeatherData;
}

export interface Catalog extends CatalogData {
  object(id: string): ObjectDef;
  hasObject(id: string): boolean;
  roomTypeDef(id: string): RoomTypeDef;
  objLook(ref: string): { def: ObjectDef; sw: ObjSwatch };
  business(id: string): BusinessDef;
  role(id: string): StaffRole;
  path(id: string): PathDef;
  lift(id: string): LiftDef;
  rating(id: string): TrailRating;
  wallStyle(id: string): WallStyle;
  floor(id: string): FloorCovering;
  opening(id: string): OpeningDef;
  wallCovering(id: string): WallCovering;
  roofType(id: string): RoofType;
  roofMaterial(id: string): RoofMaterial;
  stair(id: string): StairDef;
  /** Resolve a covering ref "id@swatch" (or bare id) to colours + pattern. */
  floorLook(ref: string): { covering: FloorCovering; sw: Swatch };
  wallLook(ref: string): { covering: WallCovering; sw: Swatch };
  roofLook(ref: string): { material: RoofMaterial; sw: Swatch };
}

/** "floor-oak@1" -> { id: "floor-oak", sw: 1 } */
export function parseRef(ref: string): { id: string; sw: number } {
  const i = ref.indexOf("@");
  return i < 0 ? { id: ref, sw: 0 } : { id: ref.slice(0, i), sw: Number(ref.slice(i + 1)) || 0 };
}
export const makeRef = (id: string, sw = 0) => (sw ? `${id}@${sw}` : id);

export function floorSwatches(f: FloorCovering): Swatch[] {
  return [{ color: f.color, alt: f.alt }, ...(f.swatches ?? [])];
}

const defaultData = (): CatalogData => ({
  wallStyles: wallData.styles as WallStyle[],
  floors: floorData.coverings as FloorCovering[],
  openings: openingData.openings as unknown as OpeningDef[],
  wallCoverings: coverData.coverings as WallCovering[],
  roofTypes: roofData.types as RoofType[],
  roofMaterials: roofData.materials as RoofMaterial[],
  stairs: stairData.items as StairDef[],
  ground: groundData.ground as GroundDef[],
  objects: allObjects(),
  roomTypes: roomTypeData.types as RoomTypeDef[],
  businesses: businessData.businesses as unknown as BusinessDef[],
  roles: businessData.roles as StaffRole[],
  paths: pathData.paths as PathDef[],
  lifts: liftData.lifts as LiftDef[],
  trails: trailData as TrailData,
  guests: guestData as unknown as GuestData,
  economy: economyData as unknown as EconomyData,
  weather: weatherData as unknown as WeatherData,
});

export function makeCatalog(overrides: Partial<CatalogData> = {}): Catalog {
  const d = { ...defaultData(), ...overrides };
  const idx = <T extends { id: string }>(xs: T[], what: string) => {
    const m = new Map(xs.map((x) => [x.id, x]));
    return (id: string): T => {
      const v = m.get(id);
      if (!v) throw new Error(`unknown ${what}: ${id}`);
      return v;
    };
  };
  const floor = idx(d.floors, "floor covering");
  const wallCovering = idx(d.wallCoverings, "wall covering");
  const roofMaterial = idx(d.roofMaterials, "roof material");
  const pick = <T,>(xs: T[], i: number) => xs[Math.max(0, Math.min(xs.length - 1, i))];
  const object = idx(d.objects, "object");
  const objIds = new Set(d.objects.map((o) => o.id));
  return {
    ...d,
    object,
    hasObject: (id) => objIds.has(id),
    roomTypeDef: idx(d.roomTypes, "room type"),
    business: idx(d.businesses, "business"),
    role: idx(d.roles, "staff role"),
    path: idx(d.paths, "path"),
    lift: idx(d.lifts, "lift"),
    rating: idx(d.trails.ratings, "trail rating"),
    objLook(ref) {
      const r = parseRef(ref);
      const def = object(r.id);
      return { def, sw: pick(def.swatches, r.sw) };
    },
    wallStyle: idx(d.wallStyles, "wall style"),
    floor,
    opening: idx(d.openings, "opening"),
    wallCovering,
    roofType: idx(d.roofTypes, "roof type"),
    roofMaterial,
    stair: idx(d.stairs, "stair"),
    floorLook(ref) {
      const r = parseRef(ref);
      const covering = floor(r.id);
      return { covering, sw: pick(floorSwatches(covering), r.sw) };
    },
    wallLook(ref) {
      const r = parseRef(ref);
      const covering = wallCovering(r.id);
      return { covering, sw: pick(covering.swatches, r.sw) };
    },
    roofLook(ref) {
      const r = parseRef(ref);
      const material = roofMaterial(r.id);
      return { material, sw: pick(material.swatches, r.sw) };
    },
  };
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Returns a list of human-readable problems; empty = valid. Run at startup and in tests. */
export function validateCatalog(c: Catalog): string[] {
  const errs: string[] = [];
  const dupes = (xs: { id: string }[], what: string) => {
    const seen = new Set<string>();
    for (const x of xs) {
      if (seen.has(x.id)) errs.push(`${what}: duplicate id ${x.id}`);
      seen.add(x.id);
    }
  };
  const swatchOk = (what: string, sws: Swatch[]) => {
    if (!sws.length) errs.push(`${what}: needs at least one swatch`);
    for (const s of sws) for (const v of [s.color, s.alt, s.trim ?? "#000000"]) if (!HEX.test(v)) errs.push(`${what}: colour ${v} must be #rrggbb`);
  };
  dupes(c.wallStyles, "wallStyles");
  dupes(c.floors, "floors");
  dupes(c.openings, "openings");
  dupes(c.wallCoverings, "wallCoverings");
  dupes(c.roofMaterials, "roofMaterials");
  dupes(c.stairs, "stairs");
  for (const w of c.wallStyles) {
    if (!["full", "half", "fence"].includes(w.kind)) errs.push(`wall ${w.id}: bad kind ${w.kind}`);
    if (!(w.price > 0)) errs.push(`wall ${w.id}: price must be > 0`);
    if (!HEX.test(w.color) || !HEX.test(w.trim)) errs.push(`wall ${w.id}: colours must be #rrggbb`);
    if (w.kind === "fence" && !w.fence) errs.push(`wall ${w.id}: fence needs a fence style`);
    if (w.kind !== "fence") {
      if (!w.cover) errs.push(`wall ${w.id}: needs a default cover`);
      else {
        try {
          c.wallLook(w.cover);
        } catch {
          errs.push(`wall ${w.id}: cover ${w.cover} doesn't exist`);
        }
      }
    }
  }
  for (const f of c.floors) {
    if (!(f.price > 0)) errs.push(`floor ${f.id}: price must be > 0`);
    swatchOk(`floor ${f.id}`, floorSwatches(f));
    if (!["solid", "plank", "checker", "tile", "stone", "herring"].includes(f.pattern)) errs.push(`floor ${f.id}: bad pattern`);
  }
  for (const w of c.wallCoverings) {
    if (!(w.price > 0)) errs.push(`wall covering ${w.id}: price must be > 0`);
    if (!WALL_PATTERNS.includes(w.pattern)) errs.push(`wall covering ${w.id}: bad pattern ${w.pattern}`);
    swatchOk(`wall covering ${w.id}`, w.swatches);
  }
  for (const r of c.roofMaterials) {
    if (!(r.price > 0)) errs.push(`roof ${r.id}: price must be > 0`);
    swatchOk(`roof ${r.id}`, r.swatches);
  }
  if (c.roofTypes.length !== 6) errs.push("roofs: expected the 6 roof types");
  for (const s of c.stairs) {
    if (!(s.price > 0)) errs.push(`stair ${s.id}: price must be > 0`);
    if (s.footprint.some((n) => !Number.isInteger(n) || n < 1 || n > 6)) errs.push(`stair ${s.id}: bad footprint`);
    if (s.cutTiles < 1 || s.cutTiles > s.footprint[1]) errs.push(`stair ${s.id}: cutTiles must be 1..run length`);
    for (const v of Object.values(s.colors)) if (!HEX.test(v)) errs.push(`stair ${s.id}: colour ${v}`);
  }
  for (const g of c.ground) if (!HEX.test(g.color) || !HEX.test(g.alt)) errs.push(`ground ${g.id}: colours`);
  for (const o of c.openings) {
    if (!["door", "window"].includes(o.type)) errs.push(`opening ${o.id}: bad type`);
    if (!Number.isInteger(o.width) || o.width < 1 || o.width > 4) errs.push(`opening ${o.id}: width must be 1-4 segments`);
    if (!(o.top > o.sill) || o.top > 2.9 || o.sill < 0) errs.push(`opening ${o.id}: needs 0 <= sill < top <= 2.9`);
    if (o.type === "door" && o.sill !== 0) errs.push(`opening ${o.id}: doors must have sill 0`);
    for (const c2 of Object.values(o.colors)) if (!HEX.test(c2)) errs.push(`opening ${o.id}: colour ${c2} must be #rrggbb`);
    for (const p of o.model) {
      if (p.m !== "wall" && !o.colors[p.m]) errs.push(`opening ${o.id}: material ${p.m} has no colour`);
      if (p.s !== "box" && p.s !== "disc") errs.push(`opening ${o.id}: unknown shape`);
    }
  }
  errs.push(...validateObjects(c.objects, c.roomTypes));
  // businesses
  const roleIds = new Set(c.roles.map((r) => r.id));
  const typeIds = new Set(c.roomTypes.map((t) => t.id));
  const bizIds = new Set(c.businesses.map((b) => b.id));
  dupes(c.businesses, "businesses");
  dupes(c.roles, "staff roles");
  dupes(c.paths, "paths");
  const capList = new Set(c.objects.flatMap((o) => o.provides ?? []));
  for (const b of c.businesses) {
    const w = `business ${b.id}`;
    if (!b.rooms && !b.objects) errs.push(`${w}: needs rooms or objects`);
    for (const t of [...Object.keys(b.rooms ?? {}), ...Object.keys(b.maxRooms ?? {})]) if (!typeIds.has(t)) errs.push(`${w}: unknown room type ${t}`);
    for (const cap of [...(b.caps ?? []), ...Object.keys(b.objects ?? {})]) if (!capList.has(cap as never)) errs.push(`${w}: no object provides ${cap}`);
    for (const s of b.staff) {
      if (!roleIds.has(s.role)) errs.push(`${w}: unknown staff role ${s.role}`);
      if (s.perRooms && !typeIds.has(s.perRooms.type)) errs.push(`${w}: unknown room type ${s.perRooms.type}`);
    }
    for (const x of b.excludes) if (!bizIds.has(x)) errs.push(`${w}: excludes unknown ${x}`);
    for (const t of b.tiers ?? []) for (const x of t.withAny ?? []) if (!bizIds.has(x)) errs.push(`${w}: tier needs unknown ${x}`);
    if (b.price && !(b.price.min <= b.price.base && b.price.base <= b.price.max)) errs.push(`${w}: price base must be within min..max`);
    if (!(b.hours[0] >= 0 && b.hours[1] <= 24 && b.hours[0] < b.hours[1])) errs.push(`${w}: bad hours`);
  }
  // lifts and trails
  dupes(c.lifts, "lifts");
  for (const l of c.lifts) {
    const w = `lift ${l.id}`;
    if (!["carpet", "surface", "chair", "gondola"].includes(l.kind)) errs.push(`${w}: bad kind`);
    if (!(l.minLength > 0 && l.minLength < l.maxLength)) errs.push(`${w}: lengths`);
    if (!(l.capacity > 0 && l.speed > 0 && l.seats > 0)) errs.push(`${w}: capacity/speed/seats`);
    if (l.kind !== "carpet" && !(l.towerSpacing > 0 && l.clearance > 0 && l.towerMax > l.clearance)) errs.push(`${w}: towers`);
    if (!Object.values(l.colors).every((v) => HEX.test(v))) errs.push(`${w}: colours`);
  }
  const r = c.trails.ratings;
  for (let i = 1; i < r.length; i++) if (!(r[i].maxSlope > r[i - 1].maxSlope)) errs.push("trail ratings must get steeper in order");
  if (c.trails.names.length < 10) errs.push("trails: need at least 10 names");
  const share = c.guests.archetypes.reduce((t, a) => t + a.share, 0);
  if (Math.abs(share - 1) > 0.001) errs.push(`guest archetype shares add up to ${share}, not 1`);
  for (const a of c.guests.archetypes) {
    if (Math.abs(a.skill.reduce((t, v) => t + v, 0) - 1) > 0.001) errs.push(`archetype ${a.id}: skill chances must add up to 1`);
    if (!HEX.test(a.jacket)) errs.push(`archetype ${a.id}: jacket colour`);
  }
  for (const [k, row] of Object.entries(c.weather.transitions)) {
    const t = Object.values(row).reduce((a, b) => a + b, 0);
    if (Math.abs(t - 1) > 0.001) errs.push(`weather transitions from ${k} add up to ${t}, not 1`);
  }
  if (c.weather.season.months.length * 31 < c.weather.season.length) errs.push("weather: season longer than its months");
  // M9 summer
  const sw = c.weather.summer;
  for (const [k, row] of Object.entries(sw.transitions)) {
    const t = Object.values(row ?? {}).reduce((a, b) => a + (b ?? 0), 0);
    if (Math.abs(t - 1) > 0.001) errs.push(`summer weather transitions from ${k} add up to ${t}, not 1`);
    for (const to of Object.keys(row ?? {})) if (!(to in c.weather.kinds)) errs.push(`summer weather: unknown kind ${to}`);
  }
  if (sw.season.months.length * 31 < sw.season.length) errs.push("summer: season longer than its months");
  for (const m of sw.season.months) if (!sw.monthTemp[m]) errs.push(`summer: no temperatures for ${m}`);
  const sshare = c.guests.summer.archetypes.reduce((t, a) => t + a.share, 0);
  if (Math.abs(sshare - 1) > 0.001) errs.push(`summer guest shares add up to ${sshare}, not 1`);
  for (const a of c.guests.summer.archetypes) {
    if (Math.abs(a.skill.reduce((t, v) => t + v, 0) - 1) > 0.001) errs.push(`summer archetype ${a.id}: skill chances must add up to 1`);
    if (!HEX.test(a.jacket)) errs.push(`summer archetype ${a.id}: shirt colour`);
  }
  for (const g of c.ground) if (g.summer && (!HEX.test(g.summer.color) || !HEX.test(g.summer.alt))) errs.push(`ground ${g.id}: summer colours`);
  for (const r2 of [c.trails.bike.ratings]) for (let i = 1; i < r2.length; i++) if (!(r2[i].maxSlope > r2[i - 1].maxSlope)) errs.push("bike ratings must get steeper in order");
  if (new Set([...c.trails.bike.names, ...c.trails.hike.names]).size !== c.trails.bike.names.length + c.trails.hike.names.length) errs.push("bike/hike trails: duplicate names");
  if (c.guests.names.length < 20 || c.guests.surnames.length < 10) errs.push("guests: need more names");
  if (new Set(c.trails.names).size !== c.trails.names.length) errs.push("trails: duplicate names");
  for (const p of c.paths) if (![p.color, p.alt, p.edge].every((v) => HEX.test(v)) || !(p.price > 0)) errs.push(`path ${p.id}: colours/price`);
  return errs;
}

export const catalog = makeCatalog();
