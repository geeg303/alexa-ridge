// Ski trails (DESIGN.md section 9): a painted polyline with a width. Difficulty is rated automatically from the
// 90th-percentile slope along it (narrow trails and glades rate harder); the player may override the sign.
import type { TrailRating } from "./catalog";
import { diffCommand } from "./commands";
import { MX0, MX1, MZ0, slopeOf } from "./mountain";
import type { Plan } from "./plan";
import type { World } from "./world";

export interface P2 {
  x: number;
  z: number;
}
export interface Trail {
  id: string;
  name: string;
  points: P2[]; // top to bottom
  width: number;
  glade: boolean; // trees left standing (rates harder, cheaper to cut)
  groom: boolean; // groomed nightly (placeholder until M7 operations)
  snow: boolean; // snowmaking guns along it (placeholder until M7 weather)
  rating?: TrailRating["id"]; // player override; auto-rated otherwise
  closed?: boolean; // closed by the player (guests don't ski it); weather closures are separate (sim snow state)
  /** M9: ski run (default), hiking trail (both directions, summer) or bike trail (downhill, summer) */
  kind?: TrailKind;
  /** M9 bike trails: built features (each makes the ride harder and more fun) */
  features?: BikeFeature[];
}
export type TrailKind = "ski" | "hike" | "bike";
export type BikeFeature = "berms" | "jumps" | "rocks";
export const trailKind = (t: Pick<Trail, "kind">): TrailKind => t.kind ?? "ski";

export interface TrailStats {
  length: number; // m along the centreline (horizontal)
  drop: number; // vertical m, start minus end
  topH: number;
  bottomH: number;
  p90: number; // degrees
  maxSlope: number;
  effective: number; // p90 plus narrow/glade bonuses
  auto: TrailRating["id"];
  rating: TrailRating["id"]; // override or auto
  climb: number; // biggest uphill stretch (m)
  forest: number; // mean tree density along it, 0..1
  area: number; // m2
  guns: number; // snowmaking guns it would have
}

const empty = (issues: string[]): Plan => ({ cmd: null, cost: 0, issues, newWalls: [], newFloors: [] });

export function polyLength(pts: P2[]): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  return L;
}

/** Evenly spaced samples along a polyline: position, unit direction and distance from the start. */
export function samplePolyline(pts: P2[], step: number): { x: number; z: number; dx: number; dz: number; d: number }[] {
  const out: { x: number; z: number; dx: number; dz: number; d: number }[] = [];
  let carry = 0,
    total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    if (L < 1e-6) continue;
    const dx = (b.x - a.x) / L,
      dz = (b.z - a.z) / L;
    for (let t = carry; t <= L; t += step) out.push({ x: a.x + dx * t, z: a.z + dz * t, dx, dz, d: total + t });
    carry = step - ((L - carry) % step || step);
    if (carry >= step) carry = 0;
    total += L;
  }
  const last = pts[pts.length - 1];
  const prev = out[out.length - 1];
  if (!prev || Math.hypot(prev.x - last.x, prev.z - last.z) > 0.01) {
    const a = pts[pts.length - 2] ?? last;
    const L = Math.hypot(last.x - a.x, last.z - a.z) || 1;
    out.push({ x: last.x, z: last.z, dx: (last.x - a.x) / L, dz: (last.z - a.z) / L, d: total });
  }
  return out;
}

/** Distance from a point to a polyline (horizontal). */
export function distToPolyline(p: P2, pts: P2[]): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i];
    const vx = b.x - a.x,
      vz = b.z - a.z;
    const L2 = vx * vx + vz * vz;
    const t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.z - a.z) * vz) / L2)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + vx * t), p.z - (a.z + vz * t)));
  }
  if (pts.length === 1) best = Math.hypot(p.x - pts[0].x, p.z - pts[0].z);
  return best;
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const k = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[k];
}

/** Which rating an effective slope earns. */
export function ratingFor(world: World, effective: number): TrailRating["id"] {
  for (const r of world.catalog.trails.ratings) if (effective < r.maxSlope) return r.id;
  return world.catalog.trails.ratings[world.catalog.trails.ratings.length - 1].id;
}

/** M9: rating of a bike trail from its effective slope (p90 plus feature bonuses). */
export function bikeRatingFor(world: World, effective: number): TrailRating["id"] {
  const rs = world.catalog.trails.bike.ratings;
  for (const r of rs) if (effective < r.maxSlope) return r.id;
  return rs[rs.length - 1].id;
}
/** M9: rating of a hiking trail from its climb (top minus bottom) and length. */
export function hikeRatingFor(world: World, climb: number, length: number): TrailRating["id"] {
  const rs = world.catalog.trails.hike.ratings;
  for (const r of rs) if (climb <= r.maxClimb && length <= r.maxLength) return r.id;
  return rs[rs.length - 1].id;
}
/** Display name of a rating for a trail kind ("Easy flow", "Moderate"...). */
export function ratingName(world: World, kind: TrailKind, id: TrailRating["id"]): string {
  if (kind === "bike") return world.catalog.trails.bike.ratings.find((r) => r.id === id)?.name ?? id;
  if (kind === "hike") return world.catalog.trails.hike.ratings.find((r) => r.id === id)?.name ?? id;
  return world.catalog.rating(id).name;
}

/** Everything about a trail's shape on the terrain. */
export function trailStats(world: World, t: Pick<Trail, "points" | "width" | "glade" | "rating"> & Partial<Pick<Trail, "kind" | "features">>): TrailStats {
  const R = world.catalog.trails.rules;
  const h = (x: number, z: number) => world.heightAt(x, z);
  const samples = samplePolyline(t.points, 2);
  const slopes: number[] = [];
  const heights: number[] = [];
  let forest = 0;
  const off = t.width / 3;
  for (const s of samples) {
    heights.push(h(s.x, s.z));
    forest += world.mountain.treeAt(s.x, s.z);
    // across the width: centre and both sides (skiers use the whole trail)
    for (const k of [-1, 0, 1]) slopes.push(slopeOf(h, s.x - s.dz * off * k, s.z + s.dx * off * k));
  }
  forest /= Math.max(1, samples.length);
  const p90 = percentile(slopes, R.percentile);
  const effective = p90 + (t.width < R.narrowWidth ? R.narrowBonus : 0) + (t.glade ? R.gladeBonus * Math.min(1, forest * 2) : 0);
  let climb = 0,
    low = Infinity;
  for (const v of heights) {
    low = Math.min(low, v);
    climb = Math.max(climb, v - low);
  }
  const length = polyLength(t.points);
  const kind = trailKind(t);
  let auto: TrailRating["id"];
  let eff = effective;
  if (kind === "bike") {
    const B = world.catalog.trails.bike;
    eff = p90 + (t.features ?? []).reduce((s, f) => s + (B.featureBonus[f] ?? 0), 0);
    auto = bikeRatingFor(world, eff);
  } else if (kind === "hike") auto = hikeRatingFor(world, Math.abs(heights[0] - heights[heights.length - 1]), length);
  else auto = ratingFor(world, effective);
  return {
    length,
    drop: heights[0] - heights[heights.length - 1],
    topH: heights[0],
    bottomH: heights[heights.length - 1],
    p90,
    maxSlope: Math.max(0, ...slopes),
    effective: eff,
    auto,
    rating: t.rating ?? auto,
    climb,
    forest,
    area: length * t.width,
    guns: Math.max(1, Math.floor(length / world.catalog.trails.costs.snowGunSpacing)),
  };
}

/** Where trails and lifts may go: the mountain, and the open land between the mountain and the village (not on lots). */
export function skiableAt(world: World, x: number, z: number): string | null {
  if (x < MX0 || x > MX1 || z < MZ0) return "That's past the edge of the mountain.";
  const n = world.terrain.size;
  if (z > n || ((x < 0 || x > n) && z > 0)) return "That's outside the ski area.";
  if (z >= 0 && world.lotAtTile(Math.floor(x), Math.floor(z))) return "Trails and lifts can't go through village lots.";
  if (z >= 0 && world.paths.has(Math.floor(z) * n + Math.floor(x)) && z > 60) return "That's a village path.";
  return null;
}

/** Clearing cost: open snow is cheap, forest costs more (glades only thin the trees). */
export function clearingCost(world: World, stats: Pick<TrailStats, "area" | "forest">, glade: boolean): number {
  const c = world.catalog.trails.costs;
  const perM2 = glade ? c.clearOpen + (c.clearForest - c.clearOpen) * 0.3 * stats.forest : c.clearOpen + (c.clearForest - c.clearOpen) * stats.forest;
  return Math.round((stats.area * perM2) / 10) * 10;
}

export function nextTrailName(world: World, kind: TrailKind = "ski"): string {
  const used = new Set([...world.trails.values()].map((t) => t.name));
  const T = world.catalog.trails;
  const names = kind === "bike" ? T.bike.names : kind === "hike" ? T.hike.names : T.names;
  for (const n of names) if (!used.has(n)) return n;
  const base = kind === "bike" ? "Bike trail" : kind === "hike" ? "Hiking trail" : "Run";
  let i = 2;
  while (used.has(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

/** Thin a painted stroke: drop points closer than `min` m to the previous kept one (keeps the last point). */
export function simplifyStroke(pts: P2[], min = 6): P2[] {
  const out: P2[] = [];
  for (const p of pts) if (!out.length || Math.hypot(p.x - out[out.length - 1].x, p.z - out[out.length - 1].z) >= min) out.push({ x: p.x, z: p.z });
  const last = pts[pts.length - 1];
  if (last && out.length > 1 && (out[out.length - 1].x !== last.x || out[out.length - 1].z !== last.z)) {
    if (Math.hypot(last.x - out[out.length - 1].x, last.z - out[out.length - 1].z) < min / 2) out[out.length - 1] = { ...last };
    else out.push({ ...last });
  }
  return out;
}

export interface TrailOpts {
  width: number;
  glade?: boolean;
  name?: string;
  kind?: TrailKind; // M9 (default ski)
}

/** Cut a new trail along the painted points. Drawn uphill? It's flipped so it always runs top to bottom. */
export function planTrail(world: World, points: P2[], opts: TrailOpts): Plan & { trail?: Trail; stats?: TrailStats } {
  const kind = opts.kind ?? "ski";
  if (kind !== "ski") return planSummerTrail(world, points, { ...opts, kind });
  const R = world.catalog.trails.rules;
  const pts = simplifyStroke(points);
  if (pts.length < 2) return empty(["Drag down the mountain to paint a trail."]);
  if (opts.width < R.minWidth || opts.width > R.maxWidth) return empty([`Trails are ${R.minWidth}-${R.maxWidth} m wide.`]);
  for (const s of samplePolyline(pts, 4)) {
    const why = skiableAt(world, s.x, s.z);
    if (why) return empty([why]);
  }
  if (world.heightAt(pts[0].x, pts[0].z) < world.heightAt(pts[pts.length - 1].x, pts[pts.length - 1].z)) pts.reverse();
  const draft: Trail = { id: world.peekId("t"), name: opts.name ?? nextTrailName(world), points: pts, width: opts.width, glade: !!opts.glade, groom: true, snow: false };
  const stats = trailStats(world, draft);
  const issues: string[] = [];
  if (stats.length < R.minLength) issues.push(`Too short: trails need at least ${R.minLength} m (this one is ${Math.round(stats.length)} m).`);
  else if (stats.drop < R.minDrop) issues.push(`Too flat: it only drops ${Math.max(0, Math.round(stats.drop))} m. Paint it down the slope.`);
  if (issues.length) return { ...empty(issues), trail: draft, stats };
  const cost = clearingCost(world, stats, draft.glade);
  const trail: Trail = { ...draft, id: world.newId("t") };
  return {
    cmd: diffCommand(`Cut trail ${trail.name} (${Math.round(stats.length)} m)`, cost, [], { trails: new Map([[trail.id, [undefined, trail]]]) }),
    cost,
    issues: [],
    newWalls: [],
    newFloors: [],
    trail,
    stats,
  };
}

/** What a hiking or bike trail costs to build: clearing its corridor plus trail work per metre (bike features extra). */
export function summerTrailCost(world: World, t: Pick<Trail, "kind" | "features" | "glade">, stats: Pick<TrailStats, "area" | "forest" | "length">): number {
  const T = world.catalog.trails;
  const kind = t.kind === "bike" ? "bike" : "hike";
  let c = clearingCost(world, stats, true) + stats.length * T[kind].buildPerM;
  if (kind === "bike") for (const f of t.features ?? []) c += (T.bike.featureCost[f] ?? 0) * (stats.length / 100);
  return Math.round(c / 10) * 10;
}

/** M9: a hiking or bike trail. Both are stored top to bottom (guests hike them either way; bikes ride them down). */
function planSummerTrail(world: World, points: P2[], opts: TrailOpts & { kind: "hike" | "bike" }): Plan & { trail?: Trail; stats?: TrailStats } {
  const D = world.catalog.trails[opts.kind];
  const what = opts.kind === "bike" ? "Bike trails" : "Hiking trails";
  const pts = simplifyStroke(points, 4);
  if (pts.length < 2) return empty([`Drag across the mountain to paint a ${opts.kind === "bike" ? "bike" : "hiking"} trail.`]);
  if (opts.width < D.minWidth || opts.width > D.maxWidth) return empty([`${what} are ${D.minWidth}-${D.maxWidth} m wide.`]);
  for (const s of samplePolyline(pts, 4)) {
    const why = skiableAt(world, s.x, s.z);
    if (why) return empty([why]);
  }
  if (world.heightAt(pts[0].x, pts[0].z) < world.heightAt(pts[pts.length - 1].x, pts[pts.length - 1].z)) pts.reverse();
  const draft: Trail = { id: world.peekId("t"), name: opts.name ?? nextTrailName(world, opts.kind), points: pts, width: opts.width, glade: true, groom: false, snow: false, kind: opts.kind };
  const stats = trailStats(world, draft);
  const issues: string[] = [];
  if (stats.length < D.minLength) issues.push(`Too short: ${what.toLowerCase()} need at least ${D.minLength} m (this one is ${Math.round(stats.length)} m).`);
  else if (opts.kind === "bike" && stats.drop < world.catalog.trails.bike.minDrop) issues.push(`Too flat: it only drops ${Math.max(0, Math.round(stats.drop))} m. Bike trails run downhill.`);
  if (issues.length) return { ...empty(issues), trail: draft, stats };
  const cost = summerTrailCost(world, draft, stats);
  const trail: Trail = { ...draft, id: world.newId("t") };
  return {
    cmd: diffCommand(`Build ${opts.kind === "bike" ? "bike" : "hiking"} trail ${trail.name} (${Math.round(stats.length)} m)`, cost, [], { trails: new Map([[trail.id, [undefined, trail]]]) }),
    cost,
    issues: [],
    newWalls: [],
    newFloors: [],
    trail,
    stats,
  };
}

/** Remove a trail. Clearing and snowmaking are refunded in full for now (depreciation comes with the economy in M6). */
export function planSellTrail(world: World, id: string): Plan {
  const t = world.trails.get(id);
  if (!t) return empty(["No trail there."]);
  const st = trailStats(world, t);
  const refund = trailKind(t) !== "ski" ? summerTrailCost(world, t, st) : clearingCost(world, st, t.glade) + (t.snow ? st.guns * world.catalog.trails.costs.snowGun : 0);
  return { cmd: diffCommand(`Close trail ${t.name}`, -refund, [], { trails: new Map([[id, [t, undefined]]]) }), cost: -refund, issues: [], newWalls: [], newFloors: [] };
}

export type TrailChange = Partial<Pick<Trail, "name" | "groom" | "snow" | "closed" | "features">> & { rating?: TrailRating["id"] | null };

/** Rename, re-sign (override the rating, or null for automatic), and switch grooming or snowmaking on and off. */
export function planTrailSettings(world: World, id: string, change: TrailChange): Plan {
  const t = world.trails.get(id);
  if (!t) return empty(["No trail there."]);
  const after: Trail = { ...t, points: t.points };
  if (change.name !== undefined) {
    const nm = change.name.trim().slice(0, 32);
    if (!nm) return empty(["Give the trail a name."]);
    after.name = nm;
  }
  if (change.groom !== undefined) after.groom = change.groom;
  if (change.features !== undefined) {
    if (trailKind(t) !== "bike") return empty(["Only bike trails have features."]);
    const order = ["berms", "jumps", "rocks"] as const;
    const fs = order.filter((f) => change.features!.includes(f));
    if (fs.length) after.features = [...fs];
    else delete after.features;
  }
  if (change.snow !== undefined) after.snow = change.snow;
  if (change.closed !== undefined) {
    if (change.closed) after.closed = true;
    else delete after.closed;
  }
  if (change.rating !== undefined) {
    if (change.rating === null) delete after.rating;
    else after.rating = change.rating;
  }
  if (JSON.stringify(after) === JSON.stringify(t)) return empty(["No change."]);
  let cost = 0;
  if (after.snow !== t.snow) cost = (after.snow ? 1 : -1) * trailStats(world, t).guns * world.catalog.trails.costs.snowGun;
  if (change.features !== undefined) {
    const st = trailStats(world, t);
    cost = summerTrailCost(world, after, st) - summerTrailCost(world, t, st);
  }
  const label =
    change.closed !== undefined ? `${after.closed ? "Close" : "Open"} ${t.name}` : change.features !== undefined ? `Trail features: ${t.name}` : change.snow !== undefined ? `${after.snow ? "Add" : "Remove"} snowmaking: ${t.name}` : change.groom !== undefined ? `${after.groom ? "Groom" : "Stop grooming"} ${t.name}` : change.rating !== undefined ? `Re-sign ${t.name}` : `Rename ${t.name}`;
  return { cmd: diffCommand(label, cost, [], { trails: new Map([[id, [t, after]]]) }), cost, issues: [], newWalls: [], newFloors: [] };
}

/** The trail under a point (within its width), topmost-first by creation order. */
export function trailAt(world: World, p: P2): Trail | undefined {
  let best: Trail | undefined,
    bd = Infinity;
  for (const t of world.trails.values()) {
    const d = distToPolyline(p, t.points);
    if (d <= t.width / 2 + 2 && d < bd) {
      bd = d;
      best = t;
    }
  }
  return best;
}

/** Is a point inside a cleared corridor (a non-glade trail, a lift line or station)? */
export function clearedAt(world: World, p: P2, pad = 1.5): boolean {
  for (const t of world.trails.values()) {
    if (t.glade) continue;
    if (distToPolyline(p, t.points) <= t.width / 2 + pad) return true;
  }
  for (const l of world.lifts.values()) {
    const def = world.catalog.lift(l.def);
    if (distToPolyline(p, [l.base, l.top]) <= Math.max(def.corridor, def.station[0]) / 2 + pad) return true;
  }
  return false;
}

