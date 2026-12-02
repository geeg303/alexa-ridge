// Lifts (DESIGN.md section 9): place a bottom and a top station; towers are placed automatically so the cable keeps its
// clearance over the snow. Capacity and ride time come from data/lifts.json and the lift's length.
import type { LiftDef } from "./catalog";
import { diffCommand } from "./commands";
import type { Plan } from "./plan";
import { samplePolyline, skiableAt, type P2 } from "./trails";
import type { World } from "./world";

export interface Tower {
  d: number; // horizontal distance from the bottom station (m)
  h: number; // tower height above the ground (m)
}
export interface Lift {
  id: string;
  def: string;
  name: string;
  base: P2; // bottom station centre
  top: P2; // top station centre
  towers: Tower[];
}

export interface LiftStats {
  length: number; // horizontal m
  rise: number;
  slopeLength: number; // along the cable
  avgSlope: number; // degrees
  maxGroundSlope: number; // steepest ground under the line
  rideTime: number; // s, including loading
  capacity: number; // riders per hour
  carrierSpacing: number; // m between chairs/cabins/T-bars
  carriers: number; // on the whole loop
  towers: number;
  minClearance: number; // lowest cable height above the snow, between the stations
  tallest: number; // tallest tower
}

const empty = (issues: string[]): Plan => ({ cmd: null, cost: 0, issues, newWalls: [], newFloors: [] });
const STATION_CABLE = 4.5; // cable height at the stations (m)

/** Cable height above sea level at horizontal distance d, from the supports (stations + towers). */
export function cableHeightAt(supports: { d: number; y: number }[], d: number): number {
  for (let i = 1; i < supports.length; i++) {
    const a = supports[i - 1],
      b = supports[i];
    if (d <= b.d) return a.y + ((b.y - a.y) * (d - a.d)) / Math.max(1e-6, b.d - a.d);
  }
  return supports[supports.length - 1].y;
}

/** Supports (distance, absolute cable height) for a lift: station, towers, station. */
export function liftSupports(ground: (d: number) => number, length: number, towers: Tower[], def: LiftDef): { d: number; y: number }[] {
  const sc = def.kind === "carpet" ? 0 : def.kind === "surface" ? def.clearance : STATION_CABLE;
  return [{ d: 0, y: ground(0) + sc }, ...towers.map((t) => ({ d: t.d, y: ground(t.d) + t.h })), { d: length, y: ground(length) + sc }];
}

/**
 * Towers at the lift's spacing, then more where the cable would come too close to the snow (a rise in the ground between
 * towers), and taller towers where a new one would be too close to another. Deterministic for a given terrain.
 */
export function placeTowers(ground: (d: number) => number, length: number, def: LiftDef): Tower[] {
  if (def.kind === "carpet" || length <= 0) return [];
  const base = def.clearance + 2;
  const n = Math.max(0, Math.ceil(length / def.towerSpacing) - 1);
  const towers: Tower[] = [];
  for (let i = 1; i <= n; i++) towers.push({ d: (length * i) / (n + 1), h: base });
  for (let iter = 0; iter < 80; iter++) {
    const sup = liftSupports(ground, length, towers, def);
    let worst = Infinity,
      wd = 0;
    // stations themselves are exempt for the first/last few metres (riders load there)
    for (let d = 6; d <= length - 6; d += 2) {
      const c = cableHeightAt(sup, d) - ground(d);
      if (c < worst) {
        worst = c;
        wd = d;
      }
    }
    if (worst >= def.clearance - 1e-6) break;
    const deficit = def.clearance - worst;
    const near = towers.reduce<Tower | null>((b, t) => (!b || Math.abs(t.d - wd) < Math.abs(b.d - wd) ? t : b), null);
    if (near && Math.abs(near.d - wd) < def.towerSpacing * 0.3) near.h += deficit + 0.5;
    else {
      towers.push({ d: wd, h: base });
      towers.sort((a, b) => a.d - b.d);
    }
  }
  for (const t of towers) {
    t.d = Math.round(t.d * 10) / 10;
    t.h = Math.round(t.h * 10) / 10;
  }
  return towers;
}

/** Ground height along the lift line, as a function of horizontal distance from the base. */
export function lineGround(world: World, base: P2, top: P2): { ground: (d: number) => number; length: number; dx: number; dz: number } {
  const length = Math.hypot(top.x - base.x, top.z - base.z);
  const dx = (top.x - base.x) / (length || 1),
    dz = (top.z - base.z) / (length || 1);
  return { ground: (d: number) => world.heightAt(base.x + dx * d, base.z + dz * d), length, dx, dz };
}

export function liftStats(world: World, def: LiftDef, base: P2, top: P2, towers: Tower[]): LiftStats {
  const { ground, length } = lineGround(world, base, top);
  const rise = ground(length) - ground(0);
  const slopeLength = Math.hypot(length, rise);
  let maxGround = 0;
  // steepest 10 m stretch (skis and belts ride over small bumps)
  for (let d = 0; d + 10 <= length; d += 2) maxGround = Math.max(maxGround, (Math.atan(Math.abs(ground(d + 10) - ground(d)) / 10) * 180) / Math.PI);
  const sup = liftSupports(ground, length, towers, def);
  let minC = Infinity;
  for (let d = 6; d <= length - 6; d += 2) minC = Math.min(minC, cableHeightAt(sup, d) - ground(d));
  const rideTime = slopeLength / def.speed + def.loadTime;
  const carrierSpacing = (def.speed * 3600 * def.seats) / def.capacity;
  return {
    length,
    rise,
    slopeLength,
    avgSlope: (Math.atan2(rise, length || 1) * 180) / Math.PI,
    maxGroundSlope: maxGround,
    rideTime,
    capacity: def.capacity,
    carrierSpacing,
    carriers: Math.ceil((2 * slopeLength) / carrierSpacing),
    towers: towers.length,
    minClearance: minC === Infinity ? 0 : minC,
    tallest: Math.max(0, ...towers.map((t) => t.h)),
  };
}

/** Do two segments cross (or come within `pad` metres of each other)? */
export function segmentsClose(a: P2, b: P2, c: P2, d: P2, pad: number): boolean {
  const cross = (p: P2, q: P2, r: P2) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const d1 = cross(c, d, a),
    d2 = cross(c, d, b),
    d3 = cross(a, b, c),
    d4 = cross(a, b, d);
  if (d1 * d2 < 0 && d3 * d4 < 0) return true;
  const ps = (p: P2, s0: P2, s1: P2) => {
    const vx = s1.x - s0.x,
      vz = s1.z - s0.z;
    const L2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - s0.x) * vx + (p.z - s0.z) * vz) / L2));
    return Math.hypot(p.x - (s0.x + vx * t), p.z - (s0.z + vz * t));
  };
  return Math.min(ps(a, c, d), ps(b, c, d), ps(c, a, b), ps(d, a, b)) < pad;
}

const LIFT_NAMES = ["Alpine", "Summit", "Valley", "Eagle", "Sunrise", "Gemsbock", "Panorama", "Edelweiss", "Gipfel", "Larch", "Morgenrot", "Ridge"];
export function nextLiftName(world: World, def: LiftDef): string {
  const used = new Set([...world.lifts.values()].map((l) => l.name));
  const suffix = def.kind === "carpet" ? "Carpet" : def.kind === "surface" ? "T-bar" : def.kind === "gondola" ? "Gondola" : def.speed >= 4 ? "Express" : "Chair";
  for (const n of LIFT_NAMES) if (!used.has(`${n} ${suffix}`)) return `${n} ${suffix}`;
  let i = 2;
  while (used.has(`${suffix} ${i}`)) i++;
  return `${suffix} ${i}`;
}

export function liftCost(world: World, def: LiftDef, stats: LiftStats, base: P2, top: P2): number {
  const c = world.catalog.trails.costs;
  let forest = 0;
  const samples = samplePolyline([base, top], 4);
  for (const s of samples) forest += world.mountain.treeAt(s.x, s.z);
  forest /= Math.max(1, samples.length);
  const clearing = stats.length * def.corridor * (c.clearOpen + (c.clearForest - c.clearOpen) * forest);
  return Math.round((def.price + def.pricePerM * stats.slopeLength + def.pricePerTower * stats.towers + clearing) / 100) * 100;
}

/** Build a lift from base to top (the lower end becomes the bottom station automatically). */
export function planLift(world: World, defId: string, a: P2, b: P2): Plan & { lift?: Lift; stats?: LiftStats } {
  const def = world.catalog.lift(defId);
  let base = { x: a.x, z: a.z },
    top = { x: b.x, z: b.z };
  if (world.heightAt(base.x, base.z) > world.heightAt(top.x, top.z)) [base, top] = [top, base];
  const [sw, sd] = def.station;
  const { ground, length, dx, dz } = lineGround(world, base, top);
  // stations stick out half their depth beyond each end
  const ends = [
    { x: base.x - dx * (sd / 2), z: base.z - dz * (sd / 2) },
    { x: top.x + dx * (sd / 2), z: top.z + dz * (sd / 2) },
  ];
  for (const s of [...samplePolyline([base, top], 4), ...ends.map((e) => ({ ...e }))]) {
    const why = skiableAt(world, s.x, s.z);
    if (why) return empty([why]);
  }
  if (length < def.minLength) return empty([`Too short: a ${def.name.toLowerCase()} needs at least ${def.minLength} m.`]);
  if (length > def.maxLength) return empty([`Too long: a ${def.name.toLowerCase()} can be at most ${def.maxLength} m (this is ${Math.round(length)} m).`]);
  const towers = placeTowers(ground, length, def);
  const stats = liftStats(world, def, base, top, towers);
  const draft: Lift = { id: world.peekId("l"), def: def.id, name: nextLiftName(world, def), base, top, towers };
  const issues: string[] = [];
  if (stats.rise < 3) issues.push("The top station must be higher than the bottom one.");
  else if (stats.rise > def.maxRise) issues.push(`Too steep a climb: a ${def.name.toLowerCase()} can rise at most ${def.maxRise} m (this rises ${Math.round(stats.rise)} m).`);
  if (def.kind === "carpet" || def.kind === "surface") {
    if (stats.maxGroundSlope > def.maxSlope) issues.push(`Too steep in places (${Math.round(stats.maxGroundSlope)}°): a ${def.name.toLowerCase()} works up to ${def.maxSlope}°.`);
  } else if (stats.avgSlope > def.maxSlope) issues.push(`Too steep: a ${def.name.toLowerCase()} works up to ${def.maxSlope}° (this is ${Math.round(stats.avgSlope)}°).`);
  if (stats.tallest > def.towerMax) issues.push(`A ridge is in the way: a tower would need to be ${Math.round(stats.tallest)} m tall (max ${def.towerMax} m). Move the line.`);
  for (const o of world.lifts.values()) {
    const od = world.catalog.lift(o.def);
    if (segmentsClose(base, top, o.base, o.top, (def.corridor + od.corridor) / 2)) {
      issues.push(`It would cross ${o.name}.`);
      break;
    }
  }
  for (const e of [base, top]) for (const o of world.lifts.values()) for (const f of [o.base, o.top]) if (Math.hypot(e.x - f.x, e.z - f.z) < (sw + world.catalog.lift(o.def).station[0]) / 2 + 2) {
    issues.push(`Too close to the ${o.name} station.`);
  }
  if (issues.length) return { ...empty([...new Set(issues)]), lift: draft, stats };
  const cost = liftCost(world, def, stats, base, top);
  const lift: Lift = { ...draft, id: world.newId("l") };
  return {
    cmd: diffCommand(`Build ${lift.name} (${Math.round(stats.length)} m)`, cost, [], { lifts: new Map([[lift.id, [undefined, lift]]]) }),
    cost,
    issues: [],
    newWalls: [],
    newFloors: [],
    lift,
    stats,
  };
}

export function planSellLift(world: World, id: string): Plan {
  const l = world.lifts.get(id);
  if (!l) return empty(["No lift there."]);
  const def = world.catalog.lift(l.def);
  const refund = liftCost(world, def, liftStats(world, def, l.base, l.top, l.towers), l.base, l.top);
  return { cmd: diffCommand(`Remove ${l.name}`, -refund, [], { lifts: new Map([[id, [l, undefined]]]) }), cost: -refund, issues: [], newWalls: [], newFloors: [] };
}

export function planRenameLift(world: World, id: string, name: string): Plan {
  const l = world.lifts.get(id);
  const nm = name.trim().slice(0, 32);
  if (!l || !nm || nm === l.name) return empty(["No change."]);
  return { cmd: diffCommand(`Rename ${l.name}`, 0, [], { lifts: new Map([[id, [l, { ...l, name: nm }]]]) }), cost: 0, issues: [], newWalls: [], newFloors: [] };
}

/** The lift whose line or stations are under a point. */
export function liftAt(world: World, p: P2): Lift | undefined {
  let best: Lift | undefined,
    bd = Infinity;
  for (const l of world.lifts.values()) {
    const def = world.catalog.lift(l.def);
    const vx = l.top.x - l.base.x,
      vz = l.top.z - l.base.z;
    const L2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - l.base.x) * vx + (p.z - l.base.z) * vz) / L2));
    const d = Math.hypot(p.x - (l.base.x + vx * t), p.z - (l.base.z + vz * t));
    if (d <= Math.max(def.corridor / 2, def.station[0] / 2) + 1 && d < bd) {
      bd = d;
      best = l;
    }
  }
  return best;
}
