// M9 hiking for guests (DESIGN.md 15.4): hiking trails aren't part of the lift network, so they get their own small
// lookup: centreline samples, rating, and where a hike can start (a trailhead at the village, or a summer lift's top).
// Pure and deterministic; rebuilt with the sim's caches.
import { atVillage } from "../skiNetwork";
import { samplePolyline, trailKind, trailStats, type P2 } from "../trails";
import type { World } from "../world";
import type { SkiGraph } from "./skiNav";
import type { Skill } from "./types";

export interface Hike {
  id: string;
  name: string;
  rating: Skill; // 0 easy, 1 moderate, 2 strenuous
  length: number; // horizontal m
  samples: { x: number; z: number; y: number; d: number }[]; // top (d = 0) to bottom
  /** village-edge point to walk from/to when an end is at the village; which end (0 = top, length = bottom) */
  trailhead: { d: number; village: P2; at: P2 } | null;
  /** lifts whose top station is at this trail's top (ride up, hike down) */
  fromLifts: string[];
}

const RATING: Record<string, Skill> = { green: 0, blue: 1, black: 2, double: 2 };

export function buildHikes(world: World, ski: SkiGraph): Map<string, Hike> {
  const out = new Map<string, Hike>();
  const n = world.terrain.size;
  const R = world.catalog.trails.rules;
  const h = (x: number, z: number) => world.heightAt(x, z);
  for (const t of [...world.trails.values()].filter((x) => trailKind(x) === "hike").sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const st = trailStats(world, t);
    const samples = samplePolyline(t.points, 2).map((s) => ({ x: s.x, z: s.z, y: h(s.x, s.z), d: s.d }));
    const length = samples[samples.length - 1].d;
    const top = t.points[0],
      bottom = t.points[t.points.length - 1];
    const edge = (p: P2): P2 => ({ x: Math.max(0.5, Math.min(n - 0.5, p.x)), z: Math.max(0.5, Math.min(n - 0.5, p.z)) });
    let trailhead: Hike["trailhead"] = null;
    if (atVillage(world, bottom)) trailhead = { d: length, village: edge(bottom), at: { x: bottom.x, z: bottom.z } };
    else if (atVillage(world, top)) trailhead = { d: 0, village: edge(top), at: { x: top.x, z: top.z } };
    const fromLifts = [...ski.lifts.values()].filter((l) => Math.hypot(l.top.x - top.x, l.top.z - top.z) <= R.connectRadius + 10).map((l) => l.id);
    out.set(t.id, { id: t.id, name: t.name, rating: RATING[st.rating] ?? 1, length, samples, trailhead, fromLifts });
  }
  return out;
}

/** Position d metres from the top of a hike (clamped), a little to the side `lane` (-1..1) of the centreline. */
export function hikePoint(h: Hike, d: number, lane = 0): { x: number; y: number; z: number } {
  const s = h.samples;
  if (s.length === 1) return { x: s[0].x, y: s[0].y, z: s[0].z };
  const dd = Math.max(0, Math.min(h.length, d));
  let lo = 0,
    hi = s.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid].d <= dd) lo = mid;
    else hi = mid;
  }
  const a = s[lo],
    b = s[hi];
  const f = b.d - a.d > 1e-6 ? (dd - a.d) / (b.d - a.d) : 0;
  const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const off = lane * 0.6;
  return { x: a.x + (b.x - a.x) * f - ((b.z - a.z) / L) * off, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f + ((b.x - a.x) / L) * off };
}

/** A hiker's preference for a trail: their own fitness level is best, easier ones count 1/3, harder ones not at all. */
export function hikeWeight(rating: number, fitness: number): number {
  return rating > fitness ? 0 : Math.pow(1 / 3, fitness - rating);
}
