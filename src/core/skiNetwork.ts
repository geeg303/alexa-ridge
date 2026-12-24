// The ski network (DESIGN.md section 9): trails and lifts as a directed graph. Finds which runs connect to which lifts,
// what can be reached from the village, and flags dead ends. Guests path-find on this graph in M6.
import type { Issue } from "./businesses";
import type { Lift } from "./lifts";
import { distToPolyline, trailStats, type P2, type Trail, type TrailStats } from "./trails";
import type { World } from "./world";

export type NodeId = string; // "village" | "lift:<id>:base" | "lift:<id>:top" | "trail:<id>:start" | "trail:<id>:end"
export interface Edge {
  from: NodeId;
  to: NodeId;
  kind: "lift" | "trail" | "link";
  id?: string;
}
export interface SkiNetwork {
  edges: Edge[];
  /** trail id -> what its top and bottom connect to */
  trailLinks: Map<string, { from: string[]; to: string[] }>;
  liftLinks: Map<string, { down: string[]; up: string[] }>;
  reachable: Set<NodeId>;
  stats: Map<string, TrailStats>;
  issues: (Issue & { trailId?: string; liftId?: string })[];
}

/** Is a point at the village (where skiers can walk to and from)? */
export function atVillage(world: World, p: P2): boolean {
  const n = world.terrain.size;
  return p.z >= -40 && p.x >= -20 && p.x <= n + 20;
}

export function skiNetwork(world: World): SkiNetwork {
  const R = world.catalog.trails.rules;
  const edges: Edge[] = [];
  const trails = [...world.trails.values()].filter((t) => t.kind !== "hike"); // M9: hiking trails aren't part of the lift network
  const lifts = [...world.lifts.values()];
  const stats = new Map(trails.map((t) => [t.id, trailStats(world, t)]));
  const trailLinks = new Map<string, { from: string[]; to: string[] }>();
  const liftLinks = new Map<string, { down: string[]; up: string[] }>();
  const near = (a: P2, b: P2, extra = 0) => Math.hypot(a.x - b.x, a.z - b.z) <= R.connectRadius + extra;
  const station = (l: Lift) => world.catalog.lift(l.def).station[1] / 2;
  /** does point p join trail t somewhere along it (not just at its far end)? */
  const onTrail = (p: P2, t: Trail) => distToPolyline(p, t.points) <= t.width / 2 + 6;

  for (const l of lifts) {
    edges.push({ from: `lift:${l.id}:base`, to: `lift:${l.id}:top`, kind: "lift", id: l.id });
    liftLinks.set(l.id, { down: [], up: [] });
  }
  for (const t of trails) {
    edges.push({ from: `trail:${t.id}:start`, to: `trail:${t.id}:end`, kind: "trail", id: t.id });
    trailLinks.set(t.id, { from: [], to: [] });
  }
  for (const t of trails) {
    const s = t.points[0],
      e = t.points[t.points.length - 1];
    const links = trailLinks.get(t.id)!;
    for (const l of lifts) {
      if (near(s, l.top, station(l)) || onTrail(l.top, t)) {
        edges.push({ from: `lift:${l.id}:top`, to: `trail:${t.id}:start`, kind: "link" });
        links.from.push(l.name);
        liftLinks.get(l.id)!.down.push(t.name);
      }
      if (near(e, l.base, station(l)) || onTrail(l.base, t)) {
        edges.push({ from: `trail:${t.id}:end`, to: `lift:${l.id}:base`, kind: "link" });
        links.to.push(l.name);
        liftLinks.get(l.id)!.up.push(t.name);
      }
    }
    for (const o of trails) {
      if (o === t) continue;
      const oStart = o.points[0],
        oEnd = o.points[o.points.length - 1];
      // t branches off o part-way down (not two runs leaving the same spot, and not o's bottom: that's a chain, below)
      if (onTrail(s, o) && !near(s, oStart) && !near(s, oEnd)) {
        edges.push({ from: `trail:${o.id}:start`, to: `trail:${t.id}:start`, kind: "link" });
        links.from.push(o.name);
      }
      if (near(e, oStart)) {
        // a chain: t's bottom is o's top
        edges.push({ from: `trail:${t.id}:end`, to: `trail:${o.id}:start`, kind: "link" });
        links.to.push(o.name);
        trailLinks.get(o.id)!.from.push(t.name);
      } else if (onTrail(e, o) && !near(e, oEnd)) {
        // a merge part-way down o (not two runs finishing at the same spot)
        edges.push({ from: `trail:${t.id}:end`, to: `trail:${o.id}:end`, kind: "link" });
        links.to.push(o.name);
      }
    }
    if (atVillage(world, e)) {
      edges.push({ from: `trail:${t.id}:end`, to: "village", kind: "link" });
      links.to.push("the village");
    }
  }
  for (const l of lifts) if (atVillage(world, l.base)) edges.push({ from: "village", to: `lift:${l.id}:base`, kind: "link" });

  // reachability from the village
  const out = new Map<NodeId, NodeId[]>();
  for (const e of edges) {
    if (!out.has(e.from)) out.set(e.from, []);
    out.get(e.from)!.push(e.to);
  }
  const reachable = new Set<NodeId>(["village"]);
  const queue: NodeId[] = ["village"];
  while (queue.length) {
    const n = queue.shift()!;
    for (const m of out.get(n) ?? []) if (!reachable.has(m)) (reachable.add(m), queue.push(m));
  }

  const issues: SkiNetwork["issues"] = [];
  for (const t of trails) {
    const st = stats.get(t.id)!;
    const links = trailLinks.get(t.id)!;
    if (!links.from.length) issues.push({ severity: "error", text: `${t.name}: no way up. Start it at a lift's top station or on another trail.`, trailId: t.id });
    if (!links.to.length) issues.push({ severity: "error", text: `${t.name}: ends nowhere. Lead it to a lift, another trail or the village.`, trailId: t.id });
    if (st.climb > R.climbTolerance) issues.push({ severity: "warn", text: `${t.name}: climbs ${Math.round(st.climb)} m on the way down; skiers will have to walk.`, trailId: t.id });
    if (links.from.length && !reachable.has(`trail:${t.id}:start`)) issues.push({ severity: "warn", text: `${t.name}: can't be reached from the village.`, trailId: t.id });
    if (t.rating && t.rating !== st.auto) {
      const order = world.catalog.trails.ratings.map((r) => r.id);
      if (order.indexOf(t.rating) < order.indexOf(st.auto))
        issues.push({ severity: "warn", text: `${t.name}: signed ${world.catalog.rating(t.rating).name.toLowerCase()} but ${t.kind === "bike" ? "rides" : "skis"} like ${world.catalog.rating(st.auto).name.toLowerCase()}. Guests trust the sign.`, trailId: t.id });
    }
  }
  for (const l of lifts) {
    const links = liftLinks.get(l.id)!;
    if (!links.down.length) issues.push({ severity: "error", text: `${l.name}: nothing to ski down from the top. Start a trail at its top station.`, liftId: l.id });
    if (!links.up.length && !atVillage(world, l.base)) issues.push({ severity: "warn", text: `${l.name}: no trail leads to its bottom station.`, liftId: l.id });
    if (!reachable.has(`lift:${l.id}:base`)) issues.push({ severity: "warn", text: `${l.name}: can't be reached from the village.`, liftId: l.id });
  }
  return { edges, trailLinks, liftLinks, reachable, stats, issues };
}
