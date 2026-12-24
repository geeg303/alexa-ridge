// Map overlays (M7): translucent colour coding drawn over the mountain and village to show snow depth, snow surface,
// avalanche risk, lift status and crowding. Pure colour helpers (tested in tests/m7-overlays.test.ts) plus OverlayView,
// which owns one unlit mesh and only rebuilds it when what it would draw actually changes.
// M9 summer: a trail wetness overlay for hiking and bike trails, crowds that count hikers and riders, and
// overlaysFor(season) so the menu hides the snow overlays in summer (and wetness in winter).
import * as THREE from "three";
import weatherData from "../../data/weather.json";
import { seasonOf } from "../core/season";
import type { SkiGraph, SkiLift, SkiTrail } from "../core/sim/skiNav";
import type { Guest, LiftOps, SeasonKind, SimState, SnowSurface, TrailSnow, TrailWet } from "../core/sim/types";
import { samplePolyline, trailKind, type Trail } from "../core/trails";

export type OverlayKind = "none" | "snow" | "surface" | "avalanche" | "lifts" | "crowds" | "wet";

/** Neutral colour for anything with no data yet (no sim.snow, a trail the sim hasn't seen, a lift with no ops). */
export const NEUTRAL = "#9aa0a6";
/** Dark stripes over closed trails. */
export const CLOSED = "#222222";

const SNOW = { thin: "#e04646", low: "#f29a38", good: "#7cc4f0", deep: "#1f5fbf" };
const SURFACE: Record<SnowSurface, string> = {
  powder: "#dceeff",
  groomed: "#4caf50",
  packed: "#a8c94a",
  icy: "#8fb3bf",
  slush: "#9a6b3f",
  bare: "#d6453d",
};
const RISK = { low: "#3fae49", moderate: "#a6c93a", considerable: "#f0b429", high: "#d64545" };
const LIFT = { running: "#3fae49", aging: "#f0a020", broken: "#e03c3c", closed: "#8a9099" };
const CROWD = { few: "#5aa9e6", busy: "#f2d03b", crowded: "#f08a24", packed: "#e0352b" };
const WET = { dry: "#3fae49", damp: "#e8d13a", muddy: "#9a6233", soaked: "#5a3a1e" };

const wetData = (weatherData as { summer?: { wet?: { bikeCloseAt?: number; hikeCloseAt?: number } } }).summer?.wet;
/** Wetness at which bike trails / hiking trails close as too muddy (data/weather.json summer.wet). */
export const BIKE_MUD: number = wetData?.bikeCloseAt ?? 60;
export const HIKE_MUD: number = wetData?.hikeCloseAt ?? 95;
/** Below this a trail counts as dry. */
export const DRY_BELOW = 25;

/** Avalanche risk at which the sim closes a trail (data/weather.json avalanche.closeAt). */
export const RISK_CLOSE: number = weatherData.avalanche?.closeAt ?? 0.5;
/** Lift condition below which it shows as slow / aging. */
export const AGING_CONDITION = 40;

export interface OverlayDef {
  id: OverlayKind;
  name: string;
  legend: { color: string; label: string }[];
  /** only meaningful in this season (absent = both) */
  season?: SeasonKind;
}
export const OVERLAYS: OverlayDef[] = [
  { id: "none", name: "No overlay", legend: [] },
  {
    id: "snow",
    name: "Snow depth",
    season: "winter",
    legend: [
      { color: SNOW.thin, label: "< 25 cm: too thin" },
      { color: SNOW.low, label: "25–60 cm" },
      { color: SNOW.good, label: "60–120 cm" },
      { color: SNOW.deep, label: "> 120 cm" },
      { color: CLOSED, label: "closed (stripes)" },
      { color: NEUTRAL, label: "no data" },
    ],
  },
  {
    id: "surface",
    name: "Snow surface",
    season: "winter",
    legend: [
      { color: SURFACE.powder, label: "powder" },
      { color: SURFACE.groomed, label: "groomed" },
      { color: SURFACE.packed, label: "packed" },
      { color: SURFACE.icy, label: "icy" },
      { color: SURFACE.slush, label: "slush" },
      { color: SURFACE.bare, label: "bare" },
      { color: CLOSED, label: "closed (stripes)" },
    ],
  },
  {
    id: "avalanche",
    name: "Avalanche risk",
    season: "winter",
    legend: [
      { color: RISK.low, label: "low" },
      { color: RISK.moderate, label: "moderate" },
      { color: RISK.considerable, label: "considerable" },
      { color: RISK.high, label: "high: closes the trail" },
      { color: CLOSED, label: "closed (stripes)" },
    ],
  },
  {
    id: "lifts",
    name: "Lift status",
    legend: [
      { color: LIFT.running, label: "running" },
      { color: LIFT.aging, label: `slow / aging (condition < ${AGING_CONDITION})` },
      { color: LIFT.broken, label: "broken down" },
      { color: LIFT.closed, label: "closed (weather)" },
    ],
  },
  {
    id: "crowds",
    name: "Crowds",
    legend: [
      { color: CROWD.few, label: "quiet" },
      { color: CROWD.busy, label: "busy" },
      { color: CROWD.crowded, label: "crowded" },
      { color: CROWD.packed, label: "packed" },
    ],
  },
  {
    id: "wet",
    name: "Trail wetness",
    season: "summer",
    legend: [
      { color: WET.dry, label: "dry" },
      { color: WET.damp, label: "damp" },
      { color: WET.muddy, label: `muddy: bike trails close (${BIKE_MUD}+)` },
      { color: WET.soaked, label: `soaked: hiking trails close (${HIKE_MUD}+)` },
      { color: CLOSED, label: "closed (stripes)" },
      { color: NEUTRAL, label: "no data" },
    ],
  },
];

/** Overlays that make sense in a season, in menu order: summer drops the snow ones, winter drops trail wetness. */
export function overlaysFor(season: SeasonKind | null | undefined): OverlayDef[] {
  const s = season ?? "winter";
  return OVERLAYS.filter((o) => !o.season || o.season === s);
}
/** Is an overlay shown in a season (a picked winter overlay draws nothing in summer, and the other way round). */
export function overlayInSeason(kind: OverlayKind, season: SeasonKind | null | undefined): boolean {
  const o = OVERLAYS.find((x) => x.id === kind);
  return !!o && (!o.season || o.season === (season ?? "winter"));
}

// ------------------------------------------------------------------ pure colour helpers

/** Base depth (cm) -> colour. Thresholds: 25 (data minDepth), 60, 120. */
export function snowColor(depth: number | undefined): string {
  if (depth === undefined || !Number.isFinite(depth)) return NEUTRAL;
  if (depth < 25) return SNOW.thin;
  if (depth < 60) return SNOW.low;
  if (depth < 120) return SNOW.good;
  return SNOW.deep;
}

export function surfaceColor(surface: SnowSurface | undefined): string {
  return (surface && SURFACE[surface]) || NEUTRAL;
}

/** 0..1 risk -> green .. red; closed (any reason) -> CLOSED. */
export function riskColor(risk: number | undefined, closed?: string | null, closeAt = RISK_CLOSE): string {
  if (closed) return CLOSED;
  if (risk === undefined || !Number.isFinite(risk)) return NEUTRAL;
  if (risk >= closeAt) return RISK.high;
  if (risk >= closeAt * 0.6) return RISK.considerable;
  if (risk >= closeAt * 0.3) return RISK.moderate;
  return RISK.low;
}

/** Broken beats closed beats aging; no ops yet -> neutral. */
export function liftStatusColor(ops: Pick<LiftOps, "condition" | "broken" | "closed"> | undefined): string {
  if (!ops) return NEUTRAL;
  if (ops.broken) return LIFT.broken;
  if (ops.closed) return LIFT.closed;
  if (ops.condition < AGING_CONDITION) return LIFT.aging;
  return LIFT.running;
}

/** 0..1 crowding -> quiet blue .. packed red. */
export function crowdColor(t: number): string {
  if (!(t > 0.25)) return CROWD.few;
  if (t <= 0.5) return CROWD.busy;
  if (t <= 0.75) return CROWD.crowded;
  return CROWD.packed;
}
/** Opacity for a crowding level: nearly invisible when quiet, solid when packed. */
export function crowdAlpha(t: number): number {
  return 0.12 + 0.68 * Math.max(0, Math.min(1, t));
}

/** Wetness 0..100 -> dry green, damp yellow, muddy brown (bike trails close), soaked dark brown (hikes close). */
export function wetColor(wet: number | undefined): string {
  if (wet === undefined || !Number.isFinite(wet)) return NEUTRAL;
  if (wet < DRY_BELOW) return WET.dry;
  if (wet < BIKE_MUD) return WET.damp;
  if (wet < HIKE_MUD) return WET.muddy;
  return WET.soaked;
}
/** Hiking / bike trail colour for the wetness overlay; closed (mud, lightning, by you) gets stripes. */
export function trailWetColor(w: TrailWet | undefined): { color: string; stripe: boolean } {
  if (!w) return { color: NEUTRAL, stripe: false };
  return { color: wetColor(w.wet), stripe: !!w.closed };
}

/** Which trails an overlay draws in a season: ski runs in winter, hiking and bike trails in summer (none for lifts). */
export function overlayTrailKinds(kind: OverlayKind, season: SeasonKind | null | undefined): ("ski" | "hike" | "bike")[] {
  if (!overlayInSeason(kind, season) || kind === "lifts" || kind === "none") return [];
  return (season ?? "winter") === "summer" ? ["hike", "bike"] : ["ski"];
}

/** People on each trail by id: skiers and riders (act "ski") plus hikers (act "hike"). */
export function trailCounts(guests: readonly Pick<Guest, "act">[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const g of guests) if (g.act.k === "ski" || g.act.k === "hike") m.set(g.act.trail, (m.get(g.act.trail) ?? 0) + 1);
  return m;
}

/** Guests in the village (level !== null) who are actually around (not gone / asleep). */
export function inVillage(g: Pick<Guest, "level" | "act">): boolean {
  return g.level !== null && g.act.k !== "gone" && g.act.k !== "sleep";
}

/** Guests per `cell` x `cell` m square of the village (z >= 0), sorted by iz then ix. Cell ix covers [ix*cell, (ix+1)*cell). */
export function heatGrid(guests: readonly Pick<Guest, "x" | "z" | "level" | "act">[], cell = 8): { ix: number; iz: number; n: number }[] {
  const m = new Map<string, { ix: number; iz: number; n: number }>();
  for (const g of guests) {
    if (!inVillage(g) || !(g.z >= 0) || !Number.isFinite(g.x)) continue;
    const ix = Math.floor(g.x / cell),
      iz = Math.floor(g.z / cell);
    const k = `${ix},${iz}`;
    const c = m.get(k);
    if (c) c.n++;
    else m.set(k, { ix, iz, n: 1 });
  }
  return [...m.values()].sort((a, b) => a.iz - b.iz || a.ix - b.ix);
}

/** Trail colour for an overlay kind; `stripe` = draw the closed stripes over it. */
export function trailOverlayColor(kind: OverlayKind, s: TrailSnow | undefined): { color: string; stripe: boolean } {
  if (!s) return { color: NEUTRAL, stripe: false };
  const stripe = !!s.closed;
  if (kind === "snow") return { color: snowColor(s.depth), stripe };
  if (kind === "surface") return { color: surfaceColor(s.surface), stripe };
  if (kind === "avalanche") return { color: riskColor(s.risk, null), stripe };
  return { color: NEUTRAL, stripe: false };
}

// ------------------------------------------------------------------ geometry

/** Above the ground: trail ribbons sit at ground + 0.55 (render/mountain.ts), so overlays go a bit higher. */
const TRAIL_UP = 0.8;
const GROUND_UP = 0.5;
const STRIPE = 6; // m per closed stripe
const SEG = 4; // m per ribbon segment (every 2nd 2 m sample)
const ALPHA = 0.6;
/** guests in one heat cell / in a lift queue that count as "packed" */
const HEAT_FULL = 12;
const QUEUE_FULL = 30;
const SKIERS_PER_M_FULL = 1 / 25;

/** Hiking and bike trails are narrow: overlays draw them at least this wide so they read on the map. */
export const MIN_SUMMER_WIDTH = 4;

/** Triangles a trail ribbon costs (per trail): segments x lanes x 2. */
export function trailTriangles(t: Pick<SkiTrail, "length" | "width">): number {
  return Math.max(1, Math.ceil(t.length / SEG)) * lanesOf(t.width) * 2;
}

/** A hiking trail (not in the ski graph) as a ribbon: samples every 2 m along its points, top to bottom. */
export function hikeRibbon(t: Pick<Trail, "id" | "points" | "width">, h: H): Pick<SkiTrail, "id" | "width" | "length" | "samples"> {
  const S = t.points.length >= 2 ? samplePolyline(t.points, 2) : [];
  const samples = S.map((p) => ({ x: p.x, z: p.z, y: h(p.x, p.z), d: p.d }));
  return { id: t.id, width: Math.max(MIN_SUMMER_WIDTH, t.width), length: samples.length ? samples[samples.length - 1].d : 0, samples };
}
/** Trails the overlay works with: world trail info by id (kind, and points for hiking trails). */
export type OverlayTrails = ReadonlyMap<string, Pick<Trail, "id" | "points" | "width" | "kind">>;
function lanesOf(width: number): number {
  return Math.max(1, Math.min(4, Math.ceil(width / 8)));
}

class RGBABuilder {
  pos: number[] = [];
  clr: number[] = [];
  private c = new THREE.Color();
  tri(a: number[], b: number[], c: number[], hex: string, alpha: number): void {
    this.c.set(hex);
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.clr.push(this.c.r, this.c.g, this.c.b, alpha);
    }
  }
  quad(a: number[], b: number[], c: number[], d: number[], hex: string, alpha: number): void {
    this.tri(a, b, c, hex, alpha);
    this.tri(a, c, d, hex, alpha);
  }
  get triangles(): number {
    return this.pos.length / 9;
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.clr, 4));
    g.computeBoundingSphere();
    return g;
  }
}

type H = (x: number, z: number) => number;

function ribbon(b: RGBABuilder, t: Pick<SkiTrail, "samples" | "width">, h: H, color: (d: number) => string, alpha: number): void {
  const S0 = t.samples;
  if (S0.length < 2) return;
  const step = Math.max(1, Math.round(SEG / Math.max(0.5, S0[1].d - S0[0].d || 2)));
  const S = S0.filter((_, i) => i % step === 0 || i === S0.length - 1);
  const N = S.map((_, i) => {
    const p = S[Math.max(0, i - 1)],
      q = S[Math.min(S.length - 1, i + 1)];
    const dx = q.x - p.x,
      dz = q.z - p.z;
    const L = Math.hypot(dx, dz) || 1;
    return { x: -dz / L, z: dx / L };
  });
  const lanes = lanesOf(t.width);
  const half = t.width / 2;
  const P = (i: number, o: number) => {
    const x = S[i].x + N[i].x * o,
      z = S[i].z + N[i].z * o;
    return [x, h(x, z) + TRAIL_UP, z];
  };
  for (let i = 1; i < S.length; i++) {
    const c = color((S[i - 1].d + S[i].d) / 2);
    for (let k = 0; k < lanes; k++) {
      const o0 = -half + (t.width * k) / lanes,
        o1 = -half + (t.width * (k + 1)) / lanes;
      b.quad(P(i - 1, o0), P(i, o0), P(i, o1), P(i - 1, o1), c, alpha);
    }
  }
}

/** Flat disc on the ground (seg triangles). */
function groundDisc(b: RGBABuilder, x: number, z: number, r: number, h: H, hex: string, alpha: number, seg = 12): void {
  const y = h(x, z) + GROUND_UP;
  const ring: number[][] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const px = x + Math.cos(a) * r,
      pz = z + Math.sin(a) * r;
    ring.push([px, Math.max(y, h(px, pz) + GROUND_UP), pz]);
  }
  for (let i = 0; i < seg; i++) b.tri([x, y, z], ring[i + 1], ring[i], hex, alpha);
}

/** A square-section bar along the lift line at cable height (8 triangles per support span). */
function liftBar(b: RGBABuilder, l: SkiLift, hex: string, alpha: number): void {
  const L = Math.hypot(l.top.x - l.base.x, l.top.z - l.base.z) || 1;
  const dx = (l.top.x - l.base.x) / L,
    dz = (l.top.z - l.base.z) / L;
  const px = -dz,
    pz = dx;
  const w = 0.9;
  const sup = l.supports.length >= 2 ? l.supports : [{ d: 0, y: l.baseY + 4 }, { d: L, y: l.topY + 4 }];
  const at = (d: number, side: number, y: number) => [l.base.x + dx * d + px * side, y, l.base.z + dz * d + pz * side];
  for (let i = 1; i < sup.length; i++) {
    const a = sup[i - 1],
      c = sup[i];
    const aL = at(a.d, -w, a.y - w),
      aR = at(a.d, w, a.y - w),
      aRt = at(a.d, w, a.y + w),
      aLt = at(a.d, -w, a.y + w);
    const cL = at(c.d, -w, c.y - w),
      cR = at(c.d, w, c.y - w),
      cRt = at(c.d, w, c.y + w),
      cLt = at(c.d, -w, c.y + w);
    b.quad(aLt, cLt, cRt, aRt, hex, alpha); // top
    b.quad(aL, aR, cR, cL, hex, alpha); // bottom
    b.quad(aL, cL, cLt, aLt, hex, alpha); // sides
    b.quad(aR, aRt, cRt, cR, hex, alpha);
  }
}

/**
 * One mesh of translucent overlay geometry under `parent`. Call update() a few times a second; it rebuilds only when
 * the overlay kind, the graph, or the colours/sizes it would draw change.
 */
export class OverlayView {
  readonly mesh: THREE.Mesh;
  private mat: THREE.MeshBasicMaterial;
  private key = "";
  private graph: SkiGraph | null = null;
  /** triangles in the current geometry (for tests / perf HUD) */
  triangles = 0;

  constructor(private parent: THREE.Object3D) {
    this.mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 1, // per-vertex alpha carries the opacity (ALPHA, or crowding)
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.mesh.name = "overlay";
    this.mesh.renderOrder = 5;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /** `trails` = world.trails (M9: needed for hiking trails, which aren't in the ski graph, and to tell trail kinds apart). */
  update(kind: OverlayKind, graph: SkiGraph, sim: SimState, h: H, trails?: OverlayTrails): void {
    if (kind === "none") {
      this.mesh.visible = false;
      this.key = "none";
      return;
    }
    const plan = this.plan(kind, graph, sim, trails);
    const key = `${kind}|${graph.version}|${plan.key}`;
    if (key === this.key && graph === this.graph) {
      this.mesh.visible = this.triangles > 0;
      return;
    }
    this.key = key;
    this.graph = graph;
    const b = new RGBABuilder();
    plan.draw(b, h);
    this.mesh.geometry.dispose();
    this.mesh.geometry = b.geometry();
    this.triangles = b.triangles;
    this.mesh.visible = this.triangles > 0;
  }

  /** What to draw (cheap: no geometry) plus a key that changes only when the drawing would. */
  private plan(kind: OverlayKind, graph: SkiGraph, sim: SimState, trails?: OverlayTrails): { key: string; draw: (b: RGBABuilder, h: H) => void } {
    const parts: string[] = [];
    const ops: ((b: RGBABuilder, h: H) => void)[] = [];
    const season = seasonOf(sim);
    parts.push(season);
    const kinds = overlayTrailKinds(kind, season);
    // trails in the ski graph of the kinds this overlay draws (without world trails: every graph trail counts as a ski run)
    const kindOf = (id: string) => {
      const t = trails?.get(id);
      return t ? trailKind(t) : "ski";
    };
    const graphTrails = [...graph.trails.values()].filter((t) => kinds.includes(kindOf(t.id)));
    // hiking trails come from the world (the ski graph leaves them out); bike trails drawn at least MIN_SUMMER_WIDTH wide
    const summerTrails: { id: string; geo: (h: H) => Pick<SkiTrail, "samples" | "width" | "length">; length: number }[] = [];
    if (season === "summer") {
      for (const t of graphTrails) summerTrails.push({ id: t.id, length: t.length, geo: () => ({ samples: t.samples, length: t.length, width: Math.max(MIN_SUMMER_WIDTH, t.width) }) });
      if (kinds.includes("hike") && trails)
        for (const t of [...trails.values()].filter((x) => trailKind(x) === "hike").sort((a, b) => (a.id < b.id ? -1 : 1))) {
          const p0 = t.points[0],
            p1 = t.points[t.points.length - 1];
          parts.push(`h${t.id}:${t.points.length},${p0?.x},${p0?.z},${p1?.x},${p1?.z},${t.width}`); // redraw when the trail is repainted
          let len = 0;
          for (let i = 1; i < t.points.length; i++) len += Math.hypot(t.points[i].x - t.points[i - 1].x, t.points[i].z - t.points[i - 1].z);
          summerTrails.push({ id: t.id, length: len, geo: (h) => hikeRibbon(t, h) });
        }
    }
    if (kind === "wet") {
      for (const t of summerTrails) {
        const { color, stripe } = trailWetColor(sim.wet?.[t.id]);
        parts.push(`${t.id}:${color}${stripe ? "x" : ""}`);
        ops.push((b, h) => ribbon(b, t.geo(h), h, stripe ? (d) => (Math.floor(d / STRIPE) % 2 ? CLOSED : color) : () => color, ALPHA));
      }
    } else if (kind === "snow" || kind === "surface" || kind === "avalanche") {
      for (const t of graphTrails) {
        const { color, stripe } = trailOverlayColor(kind, sim.snow?.[t.id]);
        parts.push(`${t.id}:${color}${stripe ? "x" : ""}`);
        ops.push((b, h) => ribbon(b, t, h, stripe ? (d) => (Math.floor(d / STRIPE) % 2 ? CLOSED : color) : () => color, ALPHA));
      }
    } else if (kind === "lifts") {
      for (const l of graph.lifts.values()) {
        const color = liftStatusColor(sim.liftOps?.[l.id]);
        parts.push(`${l.id}:${color}`);
        ops.push((b, h) => {
          liftBar(b, l, color, 0.75);
          groundDisc(b, l.base.x, l.base.z, 7, h, color, ALPHA);
          groundDisc(b, l.top.x, l.top.z, 4, h, color, ALPHA, 8);
        });
      }
    } else if (kind === "crowds") {
      // skiers, riders and hikers on each trail (per metre) tint the trails of the season
      const people = trailCounts(sim.guests);
      const tint = season === "summer" ? summerTrails : graphTrails.map((t) => ({ id: t.id, length: t.length, geo: () => t }));
      for (const t of tint) {
        const tt = Math.min(1, (people.get(t.id) ?? 0) / Math.max(1, t.length * SKIERS_PER_M_FULL));
        const q = Math.round(tt * 8) / 8;
        parts.push(`${t.id}:${q}`);
        ops.push((b, h) => ribbon(b, t.geo(h), h, () => crowdColor(q), crowdAlpha(q) * 0.7));
      }
      for (const l of graph.lifts.values()) {
        const n = sim.lifts[l.id]?.queue.length ?? 0;
        const nq = n <= 10 ? n : Math.round(n / 5) * 5; // coarse steps once it's long
        const tq = Math.min(1, nq / QUEUE_FULL);
        parts.push(`${l.id}:${nq}`);
        ops.push((b, h) => groundDisc(b, l.base.x, l.base.z, Math.min(20, 3 + Math.sqrt(nq) * 2), h, crowdColor(tq), crowdAlpha(tq), 16));
      }
      const CELL = 8;
      for (const c of heatGrid(sim.guests, CELL)) {
        const n = Math.min(HEAT_FULL, c.n);
        const tq = n / HEAT_FULL;
        parts.push(`${c.ix},${c.iz}:${n}`);
        ops.push((b, h) => {
          // 2 x 2 sub-quads so the cell follows the ground a little
          const x0 = c.ix * CELL,
            z0 = c.iz * CELL,
            s = CELL / 2;
          const P = (x: number, z: number) => [x, h(x, z) + GROUND_UP, z];
          for (let i = 0; i < 2; i++)
            for (let j = 0; j < 2; j++) {
              const x = x0 + i * s,
                z = z0 + j * s;
              b.quad(P(x, z), P(x + s, z), P(x + s, z + s), P(x, z + s), crowdColor(tq), crowdAlpha(tq));
            }
        });
      }
    }
    return { key: parts.join(";"), draw: (b, h) => ops.forEach((f) => f(b, h)) };
  }

  dispose(): void {
    this.parent.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
