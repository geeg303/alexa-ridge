// M9 overlays: trail wetness colours, the season's overlay list, summer crowds (hikers and riders) and the view
// drawing hiking trails from world trails (they aren't in the ski graph).
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { SkiGraph, SkiTrail } from "../src/core/sim/skiNav";
import type { Guest, SimState, TrailWet } from "../src/core/sim/types";
import type { Trail } from "../src/core/trails";
import {
  BIKE_MUD,
  CLOSED,
  HIKE_MUD,
  hikeRibbon,
  MIN_SUMMER_WIDTH,
  NEUTRAL,
  OVERLAYS,
  overlayInSeason,
  overlaysFor,
  overlayTrailKinds,
  OverlayView,
  trailCounts,
  trailTriangles,
  trailWetColor,
  wetColor,
} from "../src/render/overlays";

const hex = /^#[0-9a-f]{6}$/;
const skiTrail = (id: string, len = 100, width = 12): SkiTrail =>
  ({
    id,
    name: id,
    rating: 1,
    width,
    length: len,
    samples: Array.from({ length: len / 2 + 1 }, (_, i) => ({ x: 0, z: -200 + i * 2, y: 100 - i, d: i * 2 })),
    next: { lifts: [], trails: [], village: null },
    branches: [],
    from: [],
  }) as SkiTrail;
// ski graph: a ski run S and a bike trail B (hiking trails never are in it)
const graph = (): SkiGraph => ({
  version: 1,
  nodes: new Map(),
  edges: [],
  lifts: new Map(),
  trails: new Map([
    ["S", skiTrail("S", 100, 20)],
    ["B", skiTrail("B", 120, 3)],
  ]),
  h: () => 0,
  near: 10,
});
const world = (hikeLen = 80): Map<string, Pick<Trail, "id" | "points" | "width" | "kind">> =>
  new Map([
    ["S", { id: "S", points: [{ x: 0, z: -200 }, { x: 0, z: -100 }], width: 20 }],
    ["B", { id: "B", points: [{ x: 0, z: -200 }, { x: 0, z: -80 }], width: 3, kind: "bike" as const }],
    ["H", { id: "H", points: [{ x: 50, z: 0 }, { x: 50, z: -hikeLen }], width: 2, kind: "hike" as const }],
  ]);
const wet = (w: number, closed: string | null = null): TrailWet => ({ wet: w, closed });
const sim = (summer: boolean, extra: Partial<SimState> = {}): SimState =>
  ({ guests: [], lifts: {}, season: summer ? { kind: "summer", year: 1, day: 1, length: 93, start: "06-15" } : { year: 1, day: 1, length: 120, start: "12-01" }, ...extra }) as unknown as SimState;
const g = (act: Guest["act"]): Guest => ({ id: Math.random(), x: 0, z: 0, level: null, act }) as unknown as Guest;

describe("wetness colours", () => {
  it("dry green -> damp -> muddy (bikes close) -> soaked (hikes close)", () => {
    expect(BIKE_MUD).toBe(60);
    expect(HIKE_MUD).toBe(95);
    const c = [0, 24, 25, 59, 60, 94, 95, 100].map(wetColor);
    expect(c[0]).toBe(c[1]);
    expect(c[1]).not.toBe(c[2]);
    expect(c[2]).toBe(c[3]);
    expect(c[3]).not.toBe(c[4]);
    expect(c[4]).toBe(c[5]);
    expect(c[5]).not.toBe(c[6]);
    expect(new Set(c).size).toBe(4);
    for (const x of c) expect(x).toMatch(hex);
    expect(wetColor(undefined)).toBe(NEUTRAL);
    expect(wetColor(NaN)).toBe(NEUTRAL);
  });
  it("closed trails get stripes, missing data is neutral", () => {
    expect(trailWetColor(undefined)).toEqual({ color: NEUTRAL, stripe: false });
    expect(trailWetColor(wet(10))).toEqual({ color: wetColor(10), stripe: false });
    expect(trailWetColor(wet(70, "too muddy"))).toEqual({ color: wetColor(70), stripe: true });
    expect(trailWetColor(wet(5, "lightning")).stripe).toBe(true);
  });
});

describe("overlays per season", () => {
  it("summer hides the snow overlays, winter hides wetness", () => {
    expect(overlaysFor("summer").map((o) => o.id)).toEqual(["none", "lifts", "crowds", "wet"]);
    expect(overlaysFor("winter").map((o) => o.id)).toEqual(["none", "snow", "surface", "avalanche", "lifts", "crowds"]);
    expect(overlaysFor(undefined)).toEqual(overlaysFor("winter"));
    expect(overlayInSeason("snow", "summer")).toBe(false);
    expect(overlayInSeason("wet", "winter")).toBe(false);
    expect(overlayInSeason("crowds", "summer")).toBe(true);
    const w = OVERLAYS.find((o) => o.id === "wet")!;
    expect(w.name).toBe("Trail wetness");
    expect(w.legend.length).toBeGreaterThan(3);
    for (const l of w.legend) expect(l.color).toMatch(hex);
    expect(w.legend.map((l) => l.color)).toContain(CLOSED);
  });
  it("which trail kinds each overlay draws", () => {
    expect(overlayTrailKinds("wet", "summer")).toEqual(["hike", "bike"]);
    expect(overlayTrailKinds("wet", "winter")).toEqual([]);
    expect(overlayTrailKinds("crowds", "summer")).toEqual(["hike", "bike"]);
    expect(overlayTrailKinds("crowds", "winter")).toEqual(["ski"]);
    expect(overlayTrailKinds("snow", "summer")).toEqual([]);
    expect(overlayTrailKinds("snow", "winter")).toEqual(["ski"]);
    expect(overlayTrailKinds("lifts", "summer")).toEqual([]);
  });
  it("trailCounts: skiers, riders and hikers by trail", () => {
    const m = trailCounts([
      g({ k: "ski", trail: "B", d: 0, lane: 0 }),
      g({ k: "ski", trail: "B", d: 5, lane: 0 }),
      g({ k: "hike", trail: "H", d: 3, dir: 1, out: true }),
      g({ k: "walk" } as unknown as Guest["act"]),
    ]);
    expect(m.get("B")).toBe(2);
    expect(m.get("H")).toBe(1);
    expect(m.size).toBe(2);
  });
  it("hikeRibbon samples a hiking trail every 2 m, at least MIN_SUMMER_WIDTH wide", () => {
    const r = hikeRibbon({ id: "H", points: [{ x: 0, z: 0 }, { x: 0, z: -40 }], width: 2 }, () => 5);
    expect(r.width).toBe(MIN_SUMMER_WIDTH);
    expect(r.length).toBeCloseTo(40);
    expect(r.samples.length).toBeGreaterThanOrEqual(20);
    expect(r.samples[0].y).toBe(5);
    expect(hikeRibbon({ id: "x", points: [{ x: 0, z: 0 }], width: 3 }, () => 0).samples).toEqual([]);
  });
});

describe("OverlayView in summer", () => {
  const h = () => 0;
  const G = graph();
  const bikeTri = trailTriangles({ length: 120, width: MIN_SUMMER_WIDTH });
  const hikeTri = (len: number) => trailTriangles({ length: len, width: MIN_SUMMER_WIDTH });

  it("wetness draws bike trails (graph) and hiking trails (world), never ski runs", () => {
    const v = new OverlayView(new THREE.Scene());
    v.update("wet", G, sim(true, { wet: { B: wet(10), H: wet(80) } }), h, world());
    expect(v.mesh.visible).toBe(true);
    expect(v.triangles).toBe(bikeTri + hikeTri(80));
    // same colours: no rebuild; a closure: rebuild
    const g1 = v.mesh.geometry;
    v.update("wet", G, sim(true, { wet: { B: wet(12), H: wet(85) } }), h, world());
    expect(v.mesh.geometry).toBe(g1);
    v.update("wet", G, sim(true, { wet: { B: wet(70, "too muddy"), H: wet(85) } }), h, world());
    expect(v.mesh.geometry).not.toBe(g1);
    // repainting the hiking trail redraws it
    v.update("wet", G, sim(true, { wet: { B: wet(70, "too muddy"), H: wet(85) } }), h, world(120));
    expect(v.triangles).toBe(bikeTri + hikeTri(120));
    // without world trails only the graph's trails can be drawn (and they count as ski runs)
    v.update("wet", G, sim(true), h);
    expect(v.triangles).toBe(0);
    expect(v.mesh.visible).toBe(false);
  });

  it("wetness shows nothing in winter; snow overlays show nothing in summer", () => {
    const v = new OverlayView(new THREE.Scene());
    v.update("wet", G, sim(false, { wet: { B: wet(10) } }), h, world());
    expect(v.mesh.visible).toBe(false);
    v.update("snow", G, sim(true), h, world());
    expect(v.mesh.visible).toBe(false);
    // winter snow overlay: ski runs only (the bike trail is skipped)
    v.update("snow", G, sim(false), h, world());
    expect(v.triangles).toBe(trailTriangles({ length: 100, width: 20 }));
  });

  it("summer crowds tint bike and hiking trails by riders and hikers", () => {
    const v = new OverlayView(new THREE.Scene());
    const guests = [g({ k: "ski", trail: "B", d: 0, lane: 0 }), g({ k: "hike", trail: "H", d: 3, dir: 1, out: true })];
    v.update("crowds", G, sim(true, { guests }), h, world());
    expect(v.triangles).toBe(bikeTri + hikeTri(80));
    const g1 = v.mesh.geometry;
    // many more hikers on H changes its tint and rebuilds
    const more = [...guests, ...Array.from({ length: 6 }, () => g({ k: "hike", trail: "H", d: 1, dir: 1, out: true }))];
    v.update("crowds", G, sim(true, { guests: more }), h, world());
    expect(v.mesh.geometry).not.toBe(g1);
    // winter crowds: the ski run only
    v.update("crowds", G, sim(false), h, world());
    expect(v.triangles).toBe(trailTriangles({ length: 100, width: 20 }));
  });
});
