import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { SkiGraph, SkiLift, SkiTrail } from "../src/core/sim/skiNav";
import type { Guest, SimState, TrailSnow } from "../src/core/sim/types";
import {
  CLOSED,
  crowdAlpha,
  crowdColor,
  heatGrid,
  liftStatusColor,
  NEUTRAL,
  OVERLAYS,
  OverlayView,
  riskColor,
  RISK_CLOSE,
  snowColor,
  surfaceColor,
  trailOverlayColor,
  trailTriangles,
} from "../src/render/overlays";

const hex = /^#[0-9a-f]{6}$/;

const trail = (id: string, len = 100, width = 12): SkiTrail =>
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
const lift = (id: string): SkiLift =>
  ({
    id,
    name: id,
    kind: "chair",
    arm: 2,
    base: { x: 20, z: -10 },
    top: { x: 20, z: -210 },
    baseY: 0,
    topY: 100,
    length: 200,
    slopeLength: 220,
    rideTime: 300,
    capacity: 1200,
    trails: [],
    walk: true,
    walkFrom: null,
    reachable: true,
    supports: [
      { d: 0, y: 6 },
      { d: 100, y: 60 },
      { d: 200, y: 106 },
    ],
  }) as SkiLift;
const graph = (version = 1): SkiGraph => ({
  version,
  nodes: new Map(),
  edges: [],
  lifts: new Map([["L1", lift("L1")]]),
  trails: new Map([
    ["A", trail("A")],
    ["B", trail("B", 200, 30)],
  ]),
  h: () => 0,
  near: 10,
});
const guest = (x: number, z: number, level: number | null, k: Guest["act"]["k"] = "idle"): Guest =>
  ({ id: Math.random(), x, z, level, act: { k } }) as unknown as Guest;
const snowOf = (p: Partial<TrailSnow>): TrailSnow => ({ depth: 80, fresh: 0, surface: "groomed", risk: 0, closed: null, ...p });
const sim = (extra: Partial<SimState> = {}): SimState =>
  ({ guests: [], lifts: { L1: { queue: [], board: 0, riders: 0, rides: 0 } }, ...extra }) as unknown as SimState;

describe("overlay colour helpers", () => {
  it("snow depth thresholds", () => {
    const c = [0, 24.9, 25, 59, 60, 119, 120, 300].map(snowColor);
    expect(c[0]).toBe(c[1]);
    expect(c[1]).not.toBe(c[2]);
    expect(c[2]).toBe(c[3]);
    expect(c[3]).not.toBe(c[4]);
    expect(c[4]).toBe(c[5]);
    expect(c[5]).not.toBe(c[6]);
    expect(c[6]).toBe(c[7]);
    expect(new Set(c).size).toBe(4);
    for (const x of c) expect(x).toMatch(hex);
    expect(snowColor(undefined)).toBe(NEUTRAL);
    expect(snowColor(NaN)).toBe(NEUTRAL);
  });

  it("surfaces are all distinct", () => {
    const s = (["powder", "groomed", "packed", "icy", "slush", "bare"] as const).map(surfaceColor);
    expect(new Set(s).size).toBe(6);
    for (const x of s) expect(x).toMatch(hex);
    expect(surfaceColor(undefined)).toBe(NEUTRAL);
  });

  it("avalanche risk ramps up and closed wins", () => {
    expect(RISK_CLOSE).toBe(0.5);
    const ramp = [0, 0.2, 0.35, 0.5, 1].map((r) => riskColor(r, null));
    expect(ramp[0]).not.toBe(ramp[1]);
    expect(ramp[1]).not.toBe(ramp[2]);
    expect(ramp[2]).not.toBe(ramp[3]);
    expect(ramp[3]).toBe(ramp[4]); // at/after closeAt = high
    expect(riskColor(0.49, null)).not.toBe(riskColor(0.5, null));
    expect(riskColor(0.1, "avalanche risk")).toBe(CLOSED);
    expect(riskColor(undefined)).toBe(NEUTRAL);
  });

  it("lift status priority", () => {
    const ok = liftStatusColor({ condition: 90, broken: null, closed: null });
    const aging = liftStatusColor({ condition: 39, broken: null, closed: null });
    const closed = liftStatusColor({ condition: 20, broken: null, closed: "wind" });
    const broken = liftStatusColor({ condition: 90, broken: { until: 5, why: "x" }, closed: "wind" });
    expect(new Set([ok, aging, closed, broken]).size).toBe(4);
    expect(liftStatusColor({ condition: 40, broken: null, closed: null })).toBe(ok);
    expect(liftStatusColor(undefined)).toBe(NEUTRAL);
  });

  it("crowd ramp and alpha are monotonic", () => {
    expect(new Set([0, 0.4, 0.6, 1].map(crowdColor)).size).toBe(4);
    expect(crowdAlpha(0)).toBeLessThan(crowdAlpha(0.5));
    expect(crowdAlpha(2)).toBe(crowdAlpha(1));
  });

  it("trail colour per kind, stripes when closed, neutral without data", () => {
    expect(trailOverlayColor("snow", undefined)).toEqual({ color: NEUTRAL, stripe: false });
    expect(trailOverlayColor("snow", snowOf({ depth: 10, closed: "thin snow" }))).toEqual({ color: snowColor(10), stripe: true });
    expect(trailOverlayColor("surface", snowOf({ surface: "icy" })).color).toBe(surfaceColor("icy"));
    expect(trailOverlayColor("avalanche", snowOf({ risk: 0.8, closed: "avalanche risk" }))).toEqual({ color: riskColor(0.8, null), stripe: true });
  });

  it("legends exist for every overlay", () => {
    expect(OVERLAYS.map((o) => o.id)).toEqual(["none", "snow", "surface", "avalanche", "lifts", "crowds", "wet"]);
    for (const o of OVERLAYS.slice(1)) {
      expect(o.legend.length).toBeGreaterThan(2);
      for (const l of o.legend) expect(l.color).toMatch(hex);
    }
  });
});

describe("heatGrid", () => {
  it("counts village guests per cell, skipping mountain/gone/asleep and z < 0", () => {
    const gs = [
      guest(1, 1, 0),
      guest(7.9, 7.9, 1),
      guest(8, 1, 0),
      guest(9, 2, 0, "walk"),
      guest(20, 20, 0, "use"),
      guest(1, 1, null, "ski"), // on the mountain
      guest(1, 1, 0, "gone"),
      guest(1, 1, 0, "sleep"),
      guest(1, -5, 0), // outside the village
    ];
    expect(heatGrid(gs, 8)).toEqual([
      { ix: 0, iz: 0, n: 2 },
      { ix: 1, iz: 0, n: 2 },
      { ix: 2, iz: 2, n: 1 },
    ]);
    expect(heatGrid(gs, 4).reduce((s, c) => s + c.n, 0)).toBe(5);
    expect(heatGrid([], 8)).toEqual([]);
  });
});

describe("OverlayView", () => {
  it("draws, caches and rebuilds only on change", () => {
    const scene = new THREE.Scene();
    const v = new OverlayView(scene);
    const g = graph();
    const h = () => 0;
    v.update("none", g, sim(), h);
    expect(v.mesh.visible).toBe(false);

    // no snow data: neutral ribbons for both trails
    v.update("snow", g, sim(), h);
    expect(v.mesh.visible).toBe(true);
    expect(v.triangles).toBe(trailTriangles(trail("A")) + trailTriangles(trail("B", 200, 30)));
    const geo = v.mesh.geometry;
    expect(geo.getAttribute("color").itemSize).toBe(4);

    // same colours -> same geometry object (no rebuild), even if depth moved a little
    const s1 = sim({ snow: { A: snowOf({ depth: 70 }), B: snowOf({ depth: 80 }) } });
    v.update("snow", g, s1, h);
    const g1 = v.mesh.geometry;
    v.update("snow", g, sim({ snow: { A: snowOf({ depth: 75 }), B: snowOf({ depth: 90 }) } }), h);
    expect(v.mesh.geometry).toBe(g1);
    // crossing a threshold rebuilds
    v.update("snow", g, sim({ snow: { A: snowOf({ depth: 20 }), B: snowOf({ depth: 90 }) } }), h);
    expect(v.mesh.geometry).not.toBe(g1);
    // ribbon sits above the trail surface
    const pos = v.mesh.geometry.getAttribute("position");
    expect(Math.min(...Array.from({ length: pos.count }, (_, i) => pos.getY(i)))).toBeGreaterThan(0.55);

    // lifts
    v.update("lifts", g, sim({ liftOps: { L1: { built: 1, condition: 10, broken: null, closed: null, breakdowns: 0, downtime: 0 } } }), h);
    expect(v.triangles).toBe(2 * 8 + 12 + 8);
    // crowds: queue disc + trail tints + heat cells
    const guests = [guest(1, 1, 0), guest(2, 2, 0), guest(30, 30, 0)];
    const cs = sim({ guests, lifts: { L1: { queue: [1, 2, 3], board: 0, riders: 0, rides: 0 } } });
    v.update("crowds", g, cs, h);
    const tri = v.triangles;
    expect(tri).toBe(trailTriangles(trail("A")) + trailTriangles(trail("B", 200, 30)) + 16 + 2 * 8);
    const gc = v.mesh.geometry;
    v.update("crowds", g, cs, h);
    expect(v.mesh.geometry).toBe(gc);
    // a new graph version rebuilds
    v.update("crowds", graph(2), cs, h);
    expect(v.mesh.geometry).not.toBe(gc);

    v.dispose();
    expect(scene.getObjectByName("overlay")).toBeUndefined();
  });
});
