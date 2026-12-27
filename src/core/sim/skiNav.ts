// Ski navigation for guests (DESIGN.md section 10): a lookup-friendly view of the ski network (skiNetwork.ts) plus the
// choices a skier makes on it: which lift to queue for, which run to take from the top, and what to do at the bottom.
// Pure and deterministic: no Three.js, no Math.random (callers pass a `rand`). Rebuild the graph when
// world.placesVersion changes (it is not saved; it carries a height lookup into the world).
import type { Catalog, LiftDef } from "../catalog";
import { cableHeightAt, lineGround, liftStats, liftSupports } from "../lifts";
import { atVillage, skiNetwork, type Edge, type NodeId } from "../skiNetwork";
import { samplePolyline, type P2 } from "../trails";
import type { World } from "../world";
import type { Skill } from "./types";

export interface SkiPoint {
  x: number;
  y: number;
  z: number;
  /** facing direction, radians: atan2(dx, dz) of the direction of travel (0 = toward +z, Three.js rotation.y) */
  heading: number;
}

export interface SkiLift {
  id: string;
  name: string;
  kind: LiftDef["kind"];
  /** sideways offset of the up-line cable from the centreline (riders go up on that side; matches render/mountain.ts) */
  arm: number;
  base: P2;
  top: P2;
  baseY: number; // ground height at the stations
  topY: number;
  length: number; // horizontal m
  slopeLength: number; // m along the cable
  rideTime: number; // s, including loading
  capacity: number; // guests per hour
  /** runs a skier can take from the top station; d = metres down that trail where they join it (0 = its top) */
  trails: { trail: string; d: number }[];
  /** the base is at the village: guests walk from `walkFrom` (village edge, world x,z) straight to `base` */
  walk: boolean;
  walkFrom: P2 | null;
  /** its base can be reached at all from the village (on foot, or by lifts and runs) */
  reachable: boolean;
  /** cable supports (horizontal distance from the base, absolute cable height) */
  supports: { d: number; y: number }[];
}

export interface SkiTrail {
  id: string;
  name: string;
  rating: Skill; // 0 green .. 3 double black (the sign: player override or automatic)
  width: number;
  length: number; // horizontal m along the centreline
  /** centreline samples every ~2 m, top to bottom: position, ground height, cumulative horizontal distance */
  samples: { x: number; z: number; y: number; d: number }[];
  /** where a skier can go at the bottom */
  next: {
    lifts: string[]; // lifts whose base station is at the trail end
    trails: { trail: string; d: number }[]; // runs it flows into (d = where on that run: 0 for a chain, >0 for a merge)
    village: P2 | null; // ends at the base area: the village-edge point to walk back to
  };
  /** runs that branch off part-way down this one: at distance `at` a skier may turn onto `trail` (from its top) */
  branches: { trail: string; at: number }[];
  /** lifts whose top station feeds this run */
  from: string[];
}

export interface SkiGraph {
  version: number; // world.placesVersion it was built from
  nodes: Map<NodeId, { x: number; y: number; z: number }>;
  edges: Edge[];
  lifts: Map<string, SkiLift>;
  trails: Map<string, SkiTrail>;
  /** ground height anywhere (world.heightAt) */
  h: (x: number, z: number) => number;
  /** how close (m) counts as "at" a station/trail end (connectRadius) */
  near: number;
}

export type AfterTrail = { k: "lift"; lift: string } | { k: "trail"; trail: string; d: number } | { k: "village" };

const RATING_INDEX: Record<string, Skill> = { green: 0, blue: 1, black: 2, double: 3 };
const heading = (dx: number, dz: number) => Math.atan2(dx, dz);
const dist = (a: P2, b: P2) => Math.hypot(a.x - b.x, a.z - b.z);

/** Parse "trail:<id>:start" -> ["trail", id, "start"]; "village" -> ["village", "", ""]. */
function parseNode(n: NodeId): [string, string, string] {
  if (n === "village") return ["village", "", ""];
  const parts = n.split(":");
  return [parts[0], parts.slice(1, -1).join(":"), parts[parts.length - 1]];
}

/** Horizontal distance along sampled centreline nearest to p. */
function projectD(samples: SkiTrail["samples"], p: P2): number {
  let best = Infinity,
    bd = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1],
      b = samples[i];
    const vx = b.x - a.x,
      vz = b.z - a.z;
    const L2 = vx * vx + vz * vz;
    const t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.z - a.z) * vz) / L2)) : 0;
    const dd = Math.hypot(p.x - (a.x + vx * t), p.z - (a.z + vz * t));
    if (dd < best) {
      best = dd;
      bd = a.d + (b.d - a.d) * t;
    }
  }
  return bd;
}

/** The point on the village edge closest to a mountain-side point (just inside the village square). */
function villageEdge(world: World, p: P2): P2 {
  const n = world.terrain.size;
  return { x: Math.max(0.5, Math.min(n - 0.5, p.x)), z: 0.5 };
}

/** Weighted pick: one rand() call; null when nothing has weight. Order of `items` decides ties (deterministic). */
function pick<T>(items: { v: T; w: number }[], rand: () => number): T | null {
  const total = items.reduce((s, i) => s + Math.max(0, i.w), 0);
  if (!(total > 0)) return null;
  let r = rand() * total;
  for (const i of items) {
    if (i.w <= 0) continue;
    r -= i.w;
    if (r < 0) return i.v;
  }
  for (let k = items.length - 1; k >= 0; k--) if (items[k].w > 0) return items[k].v;
  return null;
}

/** Preference for a run of `rating` by a skier of `skill`: their own level is best, each level easier counts 1/4. */
function runWeight(rating: number, skill: number): number {
  return rating > skill ? 0 : Math.pow(0.25, skill - rating);
}

export function buildSkiGraph(world: World): SkiGraph {
  const net = skiNetwork(world);
  const h = (x: number, z: number) => world.heightAt(x, z);
  const R = world.catalog.trails.rules;
  const lifts = new Map<string, SkiLift>();
  const trails = new Map<string, SkiTrail>();
  const nodes = new Map<NodeId, { x: number; y: number; z: number }>();

  for (const l of [...world.lifts.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const def = world.catalog.lift(l.def);
    const st = liftStats(world, def, l.base, l.top, l.towers);
    const { ground, length } = lineGround(world, l.base, l.top);
    lifts.set(l.id, {
      id: l.id,
      name: l.name,
      kind: def.kind,
      arm: liftArm(def),
      base: { x: l.base.x, z: l.base.z },
      top: { x: l.top.x, z: l.top.z },
      baseY: h(l.base.x, l.base.z),
      topY: h(l.top.x, l.top.z),
      length: st.length,
      slopeLength: st.slopeLength,
      rideTime: st.rideTime,
      capacity: st.capacity,
      trails: [],
      walk: false,
      walkFrom: null,
      reachable: net.reachable.has(`lift:${l.id}:base`),
      supports: liftSupports(ground, length, l.towers, def),
    });
    nodes.set(`lift:${l.id}:base`, { x: l.base.x, y: h(l.base.x, l.base.z), z: l.base.z });
    nodes.set(`lift:${l.id}:top`, { x: l.top.x, y: h(l.top.x, l.top.z), z: l.top.z });
  }
  for (const t of [...world.trails.values()].filter((x) => x.kind !== "hike").sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const st = net.stats.get(t.id)!;
    const samples = samplePolyline(t.points, 2).map((s) => ({ x: s.x, z: s.z, y: h(s.x, s.z), d: s.d }));
    const end = t.points[t.points.length - 1];
    trails.set(t.id, {
      id: t.id,
      name: t.name,
      rating: RATING_INDEX[st.rating] ?? 3,
      width: t.width,
      length: samples[samples.length - 1].d,
      samples,
      next: { lifts: [], trails: [], village: atVillage(world, end) ? villageEdge(world, end) : null },
      branches: [],
      from: [],
    });
    nodes.set(`trail:${t.id}:start`, { x: t.points[0].x, y: h(t.points[0].x, t.points[0].z), z: t.points[0].z });
    nodes.set(`trail:${t.id}:end`, { x: end.x, y: h(end.x, end.z), z: end.z });
  }

  for (const e of net.edges) {
    if (e.kind !== "link") continue;
    const [fk, fid, fr] = parseNode(e.from);
    const [tk, tid, tr] = parseNode(e.to);
    if (fk === "lift" && fr === "top" && tk === "trail") {
      const l = lifts.get(fid)!,
        t = trails.get(tid)!;
      const s0 = t.samples[0];
      const d = dist(l.top, s0) <= R.connectRadius + 10 ? 0 : projectD(t.samples, l.top);
      if (!l.trails.some((x) => x.trail === tid)) l.trails.push({ trail: tid, d });
      if (!t.from.includes(fid)) t.from.push(fid);
    } else if (fk === "trail" && fr === "end" && tk === "lift") {
      const t = trails.get(fid)!;
      if (!t.next.lifts.includes(tid)) t.next.lifts.push(tid);
    } else if (fk === "trail" && fr === "end" && tk === "trail") {
      const t = trails.get(fid)!,
        o = trails.get(tid)!;
      const d = tr === "start" ? 0 : projectD(o.samples, t.samples[t.samples.length - 1]);
      t.next.trails.push({ trail: tid, d });
    } else if (fk === "trail" && fr === "start" && tk === "trail" && tr === "start") {
      // tid branches off fid part-way down
      const o = trails.get(fid)!,
        t = trails.get(tid)!;
      o.branches.push({ trail: tid, at: projectD(o.samples, t.samples[0]) });
    } else if (fk === "village" && tk === "lift") {
      const l = lifts.get(tid)!;
      l.walk = true;
      l.walkFrom = villageEdge(world, l.base);
    }
  }
  for (const t of trails.values()) t.branches.sort((a, b) => a.at - b.at);
  return { version: world.placesVersion, nodes, edges: net.edges, lifts, trails, h, near: R.connectRadius };
}

/**
 * Runs a guest can actually reach: from the top of any lift, down chained, merging and branching runs, and on via the
 * lifts at their ends. Runs that no lift leads to (painted but unconnected) aren't served.
 */
export function servedTrails(graph: SkiGraph): Set<string> {
  const seen = new Set<string>();
  const liftsSeen = new Set<string>();
  const todo: string[] = [];
  const visitLift = (id: string) => {
    if (liftsSeen.has(id)) return;
    liftsSeen.add(id);
    for (const x of graph.lifts.get(id)?.trails ?? []) todo.push(x.trail);
  };
  for (const id of graph.lifts.keys()) visitLift(id);
  while (todo.length) {
    const id = todo.pop()!;
    const t = graph.trails.get(id);
    if (!t || seen.has(id)) continue;
    seen.add(id);
    for (const n of t.next.trails) todo.push(n.trail);
    for (const b of t.branches) todo.push(b.trail);
    for (const l of t.next.lifts) visitLift(l);
  }
  return seen;
}

/** Can a skier of this level use the lift: a run they can ski from the top, or (beginners) a carpet to slide back down. */
export function liftSuits(graph: SkiGraph, liftId: string, skill: Skill): boolean {
  const l = graph.lifts.get(liftId);
  if (!l) return false;
  if (l.trails.some((x) => (graph.trails.get(x.trail)?.rating ?? 9) <= skill)) return true;
  return l.kind === "carpet" && skill === 0;
}

/**
 * Pick a lift to ride. `fromPoint` null = the guest is in the village (only lifts with walk access are candidates);
 * otherwise lifts with their base near that point are strongly preferred, others fall off with distance.
 */
export function chooseLift(graph: SkiGraph, skill: Skill, fromPoint: P2 | null, rand: () => number, avoid: string[]): string | null {
  const items: { v: string; w: number }[] = [];
  for (const l of graph.lifts.values()) {
    if (avoid.includes(l.id) || !liftSuits(graph, l.id, skill)) continue;
    let w: number;
    if (fromPoint === null) {
      if (!l.walk) continue;
      w = 1;
    } else {
      const dd = dist(fromPoint, l.base);
      w = dd <= graph.near + 15 ? 10 : 1 / (1 + dd / 100);
    }
    // the best run from its top for this skier (own level = 1)
    const best = Math.max(0, ...l.trails.map((x) => runWeight(graph.trails.get(x.trail)!.rating, skill)));
    if (l.kind === "carpet") w *= skill === 0 ? Math.max(best, 0.5) : 0.1 * best;
    else w *= best;
    items.push({ v: l.id, w });
  }
  return pick(items, rand);
}

/** Pick a run from a lift's top station: rating <= skill, preferring their own level. Null = none (carpet: slide down). */
export function chooseTrail(graph: SkiGraph, liftId: string, skill: Skill, rand: () => number): string | null {
  const l = graph.lifts.get(liftId);
  if (!l) return null;
  return pick(
    l.trails.map((x) => ({ v: x.trail, w: runWeight(graph.trails.get(x.trail)!.rating, skill) })),
    rand,
  );
}

/** Where a skier joins `trailId` when coming off `liftId` (metres down from its top; 0 normally). */
export function liftTrailStart(graph: SkiGraph, liftId: string, trailId: string): number {
  return graph.lifts.get(liftId)?.trails.find((x) => x.trail === trailId)?.d ?? 0;
}

/**
 * At the bottom of a run: carry on down a linked run (preferred: it's the way down), queue a lift at the trail end, or
 * walk back to the village. Runs harder than the skier and lifts with nothing for them are only used when there's no
 * other way out (a run that ends nowhere sends them to the village).
 */
export function afterTrail(graph: SkiGraph, trailId: string, skill: Skill, rand: () => number): AfterTrail {
  const t = graph.trails.get(trailId);
  if (!t) return { k: "village" };
  const items: { v: AfterTrail; w: number }[] = [];
  for (const n of t.next.trails) {
    const o = graph.trails.get(n.trail)!;
    items.push({ v: { k: "trail", trail: n.trail, d: n.d }, w: 3 * runWeight(o.rating, skill) });
  }
  for (const id of t.next.lifts) if (liftSuits(graph, id, skill)) items.push({ v: { k: "lift", lift: id }, w: 2 });
  if (t.next.village) items.push({ v: { k: "village" }, w: 1 });
  const choice = pick(items, rand);
  if (choice) return choice;
  // no good option: any lift (it may at least lead somewhere), else the easiest run onward, else walk out
  if (t.next.lifts.length) return { k: "lift", lift: t.next.lifts[0] };
  if (t.next.trails.length) {
    const easiest = [...t.next.trails].sort((a, b) => graph.trails.get(a.trail)!.rating - graph.trails.get(b.trail)!.rating)[0];
    return { k: "trail", trail: easiest.trail, d: easiest.d };
  }
  return { k: "village" };
}

/**
 * Should a skier passing from d0 to d1 (metres) down `trailId` turn onto a branching run? Returns that run (join it at
 * d = 0) or null. Call once per sim step with the distance covered in it.
 */
export function chooseBranch(graph: SkiGraph, trailId: string, d0: number, d1: number, skill: Skill, rand: () => number): { trail: string; d: number } | null {
  const t = graph.trails.get(trailId);
  if (!t) return null;
  for (const b of t.branches) {
    if (b.at < d0 || b.at >= d1) continue;
    const o = graph.trails.get(b.trail)!;
    const w = runWeight(o.rating, skill); // 1 at their own level, 1/4 per level easier, 0 if too hard
    if (w > 0 && rand() < 0.5 * w) return { trail: b.trail, d: 0 };
  }
  return null;
}

/** World position d metres down a trail (clamped), lane -1..1 across its width (+1 = skier's right). */
export function trailPoint(graph: SkiGraph, trailId: string, d: number, lane: number): SkiPoint {
  const t = graph.trails.get(trailId);
  if (!t) return { x: 0, y: 0, z: 0, heading: 0 };
  const s = t.samples;
  if (s.length === 1) return { x: s[0].x, y: s[0].y, z: s[0].z, heading: 0 };
  const dd = Math.max(0, Math.min(t.length, d));
  let lo = 0,
    hi = s.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid].d <= dd) lo = mid;
    else hi = mid;
  }
  const a = s[lo],
    b = s[hi];
  const span = b.d - a.d;
  const f = span > 1e-6 ? (dd - a.d) / span : 0;
  const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const dx = (b.x - a.x) / L,
    dz = (b.z - a.z) / L;
  const cx = a.x + (b.x - a.x) * f,
    cz = a.z + (b.z - a.z) * f;
  const off = Math.max(-1, Math.min(1, lane)) * (t.width / 2) * 0.85;
  if (off === 0) return { x: cx, y: a.y + (b.y - a.y) * f, z: cz, heading: heading(dx, dz) };
  // right of the direction of travel (dx, dz) is (-dz, dx) in x/z (y up)
  const x = cx - dz * off,
    z = cz + dx * off;
  return { x, y: graph.h(x, z), z, heading: heading(dx, dz) };
}

/** Rider position on a lift, t = 0 at the bottom station .. 1 at the top: chairs/gondolas hang below the cable. */
export function liftPoint(graph: SkiGraph, liftId: string, t: number): SkiPoint {
  const l = graph.lifts.get(liftId);
  if (!l) return { x: 0, y: 0, z: 0, heading: 0 };
  const u = Math.max(0, Math.min(1, t));
  const dx = (l.top.x - l.base.x) / (l.length || 1),
    dz = (l.top.z - l.base.z) / (l.length || 1);
  const d = u * l.length;
  const x = l.base.x + dx * d,
    z = l.base.z + dz * d;
  const ground = graph.h(x, z);
  let y: number;
  if (l.kind === "carpet") y = ground + 0.3;
  else if (l.kind === "surface") y = ground;
  else {
    // cable between supports, sagging a little mid-span; the seat/cabin floor hangs below it
    const sup = l.supports;
    let i = 1;
    while (i < sup.length - 1 && sup[i].d < d) i++;
    const a = sup[i - 1],
      b = sup[i];
    const span = Math.max(1e-6, b.d - a.d);
    const s = Math.max(0, Math.min(1, (d - a.d) / span));
    const sag = 0.015 * span * 4 * s * (1 - s);
    const hang = l.kind === "gondola" ? 3 : 2;
    y = Math.max(ground + 0.5, cableHeightAt(sup, d) - sag - hang);
  }
  // up line: at(d, -arm) in render/mountain.ts, i.e. across = (-dz, dx) * -arm
  return { x: x + dz * l.arm, y, z: z - dx * l.arm, heading: heading(dx, dz) };
}

/** Distance of each cable line from the lift's centreline (same rule as the renderer). */
export function liftArm(def: LiftDef): number {
  if (def.kind === "carpet") return 0;
  return def.kind === "surface" ? 1.2 : Math.min(def.station[0] * 0.35, 2.6);
}

/** Seconds a skier of this level takes to ski the whole run (data/guests.json skiSpeed, m/s along the centreline). */
export function trailSeconds(graph: SkiGraph, trailId: string, skill: Skill, catalog: Pick<Catalog, "guests">): number {
  const t = graph.trails.get(trailId);
  if (!t) return 0;
  const v = catalog.guests.skiSpeed[skill] ?? catalog.guests.skiSpeed[0];
  return t.length / Math.max(0.1, v);
}
