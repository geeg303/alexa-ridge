// M9: the summer season in the simulation: the year calendar, summer weather, trail wetness, lightning, summer lifts,
// hiking and bike trails, the lake, summer guests and their money, a whole year with both reports, and determinism.
import { describe, expect, it } from "vitest";
import { catalog, type Catalog } from "../src/core/catalog";
import { History } from "../src/core/commands";
import { addStarterLake, starterLakeSpot, waterTiles } from "../src/core/lake";
import { placementIssues } from "../src/core/objects";
import { loadWorld, serializeWorld } from "../src/core/save";
import { skiNetwork } from "../src/core/skiNetwork";
import { buildHikes } from "../src/core/sim/hikeNav";
import { buildNav, walkable, nodeOf } from "../src/core/sim/nav";
import { Rng } from "../src/core/sim/rng";
import { newSim, Sim } from "../src/core/sim/sim";
import { buildSkiGraph } from "../src/core/sim/skiNav";
import { SUMMER_KINDS, type WeatherDay } from "../src/core/sim/types";
import { defaultOps, morningWet, rollSummerWeather, rollWeather, summerPassBuyers, weatherClosures } from "../src/core/sim/weather";
import { GROUND } from "../src/core/terrain";
import { planTrail, planTrailSettings, trailStats, type P2 } from "../src/core/trails";
import { World } from "../src/core/world";
import { buildDemoResort } from "../src/dev/demoResort";
import { buildSummerResort } from "../src/dev/summerResort";

const W = catalog.weather;
const small = (n = 40): Catalog => ({ ...catalog, economy: { ...catalog.economy, arrivals: { ...catalog.economy.arrivals, maxGuests: n } } });
const summerDay = (o: Partial<WeatherDay>): WeatherDay => ({ kind: "clear", tempHigh: 20, tempLow: 9, snowfall: 0, rain: 0, wind: 10, ...o });
const line = (x0: number, z0: number, z1: number, wig = 0): P2[] => {
  const out: P2[] = [];
  for (let z = z0; z <= z1; z += 8) out.push({ x: x0 + Math.sin(z / 37) * wig, z });
  return out;
};
/** Jump a sim straight to day 1 of summer (tests): the calendar normally gets there after 120 winter days. */
function toSummer(sim: Sim): void {
  sim.runDays(1);
  sim.state.season = { kind: "summer", year: 1, day: 1, length: W.summer.season.length, start: W.summer.season.start };
  sim.state.forecast = [];
}

describe("summer weather", () => {
  it("uses its own Markov model: summer kinds only, rain in mm, no snow, warm temperatures", () => {
    const rng = new Rng(9);
    const seen = new Set<string>();
    let prev: WeatherDay["kind"] = "clear";
    for (let d = 1; d <= 1500; d++) {
      const w = rollWeather(W, rng, prev, { kind: "summer", start: "06-15", day: 1 + (d % 93), length: 93 });
      seen.add(w.kind);
      expect(SUMMER_KINDS).toContain(w.kind);
      expect(w.snowfall).toBe(0);
      if (w.kind === "rain" || w.kind === "thunder") expect(w.rain).toBeGreaterThan(0);
      if (w.kind === "clear" || w.kind === "heat") expect(w.rain).toBe(0);
      expect(w.tempHigh).toBeGreaterThan(-5);
      expect(w.tempHigh).toBeLessThan(40);
      prev = w.kind;
    }
    expect(seen.size).toBe(5);
    // July is warmer than mid-September on average
    const avg = (day: number) => {
      const r = new Rng(3);
      let t = 0;
      for (let i = 0; i < 300; i++) t += rollSummerWeather(W, r, "clear", { start: "06-15", day, length: 93 }).tempHigh;
      return t / 300;
    };
    expect(avg(30)).toBeGreaterThan(avg(90) + 3);
  });

  it("summer pass sales fall as the price rises", () => {
    expect(summerPassBuyers(W, 3, 199)).toBeGreaterThan(summerPassBuyers(W, 3, 349));
    expect(summerPassBuyers(W, 3, 349)).toBeGreaterThan(summerPassBuyers(W, 3, 999));
    expect(defaultOps(W)).toMatchObject({ summer: true, summerHours: [9, 17], bikePass: W.summer.prices.bikePass[0] });
  });
});

describe("hiking and bike trails", () => {
  const world = () => {
    const w = new World(undefined, undefined, small());
    const h = new History();
    expect(buildDemoResort(w, h).errors).toEqual([]);
    return { w, h };
  };

  it("bike trails rate from slope with their own thresholds, and features make them harder and cost more", () => {
    const { w, h } = world();
    const p = planTrail(w, line(200, -400, -50, 20), { width: 3, kind: "bike" });
    expect(p.issues).toEqual([]);
    expect(p.trail!.kind).toBe("bike");
    expect(p.cost).toBeGreaterThan(0);
    h.exec(w, p.cmd!);
    const t = w.trails.get(p.trail!.id)!;
    const before = trailStats(w, t);
    // the same slope as a ski run rates easier (ski thresholds are steeper)
    const order = ["green", "blue", "black", "double"];
    expect(order.indexOf(before.auto)).toBeGreaterThanOrEqual(order.indexOf(trailStats(w, { ...t, kind: "ski" }).auto));
    const f = planTrailSettings(w, t.id, { features: ["jumps", "rocks"] });
    expect(f.cost).toBeGreaterThan(0);
    h.exec(w, f.cmd!);
    const after = trailStats(w, w.trails.get(t.id)!);
    expect(after.effective).toBeCloseTo(before.effective + catalog.trails.bike.featureBonus.jumps + catalog.trails.bike.featureBonus.rocks, 5);
    // features only on bike trails; too wide is refused
    expect(planTrail(w, line(220, -400, -50), { width: 12, kind: "bike" }).cmd).toBeNull();
  });

  it("hiking trails rate by climb and length, may run uphill from the village, and stay out of the lift network", () => {
    const { w, h } = world();
    const up = line(150, -380, -20).reverse(); // painted from the village uphill
    const p = planTrail(w, up, { width: 2, kind: "hike" });
    expect(p.issues).toEqual([]);
    h.exec(w, p.cmd!);
    const t = w.trails.get(p.trail!.id)!;
    expect(w.heightAt(t.points[0].x, t.points[0].z)).toBeGreaterThan(w.heightAt(t.points[t.points.length - 1].x, t.points[t.points.length - 1].z)); // stored top to bottom
    const st = trailStats(w, t);
    expect(["blue", "black"]).toContain(st.auto); // a few hundred metres of climb
    expect(skiNetwork(w).stats.has(t.id)).toBe(false);
    expect(buildSkiGraph(w).trails.has(t.id)).toBe(false);
    const hikes = buildHikes(w, buildSkiGraph(w));
    expect(hikes.get(t.id)!.trailhead).not.toBeNull(); // its bottom is at the village
    const short = planTrail(w, line(160, -60, -20), { width: 2, kind: "hike" });
    expect(short.cmd).toBeNull();
  });
});

describe("trail wetness and summer lifts", () => {
  it("rain soaks the trails, bike trails close when muddy, sun dries them out", () => {
    const w = new World(undefined, undefined, small());
    buildSummerResort(w, new History());
    const wet = {};
    const bike = [...w.trails.values()].find((t) => t.kind === "bike")!;
    const hike = [...w.trails.values()].find((t) => t.kind === "hike")!;
    let r = morningWet(w, W, wet, summerDay({ kind: "rain", rain: 25, tempHigh: 12 }));
    expect((wet as Record<string, { closed: string | null }>)[bike.id].closed).toBe("too muddy");
    expect((wet as Record<string, { closed: string | null }>)[hike.id].closed).toBeNull();
    expect(r.muddy).toBeGreaterThan(0);
    for (let i = 0; i < 4; i++) r = morningWet(w, W, wet, summerDay({ tempHigh: 24 }));
    expect((wet as Record<string, { wet: number; closed: string | null }>)[bike.id]).toMatchObject({ wet: 0, closed: null });
    expect(Object.keys(wet).every((id) => w.trails.get(id)!.kind !== "ski")).toBe(true);
  });

  it("in summer only chairs and gondolas run; lightning stops them on thunderstorm afternoons", () => {
    const w = new World(undefined, undefined, small());
    const h = new History();
    buildSummerResort(w, h);
    const g = buildSkiGraph(w);
    const runs = (id: string) => !!catalog.lift(w.lifts.get(id)!.def).summer?.runs;
    const closed = weatherClosures(g, W, summerDay({}), "summer", runs);
    const byDef = (d: string) => [...w.lifts.values()].find((l) => l.def === d)!.id;
    expect(closed.get(byDef("carpet"))).toBe("closed for summer");
    expect(closed.has(byDef("quad"))).toBe(false);
    const sim = new Sim(w, newSim(w, 5));
    toSummer(sim);
    sim.state.forecast = [summerDay({ kind: "thunder", rain: 10 })];
    // stop just after the lightning window opens
    const eco = catalog.economy;
    const ticks = Math.ceil(((W.summer.lightning.from + 5 - eco.day.open) * 60) / eco.tickSeconds);
    sim.run(ticks);
    expect(sim.state.weather!.kind).toBe("thunder");
    expect(sim.state.liftOps![byDef("quad")].closed).toBe("lightning");
    expect(sim.state.liftOps![byDef("detach4")].closed).toBe("lightning");
    sim.run(Math.ceil(((W.summer.lightning.to - W.summer.lightning.from) * 60) / eco.tickSeconds));
    expect(sim.state.liftOps![byDef("quad")].closed).toBeNull();
  });
});

describe("the lake", () => {
  it("new games get a lake in the base area; guests can't walk on water; only docks go on it", () => {
    const w = new World();
    expect(starterLakeSpot(w)).not.toBeNull();
    expect(addStarterLake(w)).toBe(true);
    expect(waterTiles(w)).toBeGreaterThan(100);
    const n = w.terrain.size;
    const i = w.terrain.ground.findIndex((g) => g === GROUND.water);
    const x = i % n,
      y = Math.floor(i / n);
    expect(w.lotAtTile(x, y)).toBeUndefined();
    const nav = buildNav(w);
    expect(walkable(nav, nodeOf(nav, 0, x, y))).toBe(false);
    const bench = catalog.objects.find((o) => o.outdoor && o.place === "floor" && !(o.provides ?? []).some((c) => ["swim", "boats", "fishing"].includes(c)))!;
    const issues = placementIssues(w, w.commons, { id: "o-test", def: bench.id, x, y, level: 0, rot: 0 } as never, bench);
    expect(issues.join(" ")).toMatch(/water/);
  });
});

describe("summer guests", () => {
  it("hike, ride the bike park, sightsee and pay for it; nobody skis in summer", () => {
    const w = new World(undefined, undefined, small(120));
    const h = new History();
    expect(buildSummerResort(w, h).errors).toEqual([]);
    const sim = new Sim(w, newSim(w, 11));
    toSummer(sim);
    let skiedSnow = 0;
    for (let d = 0; d < 4; d++) {
      for (let t = 0; t < 14 * 600; t += 50) {
        sim.run(50);
        for (const g of sim.state.guests) if (g.act.k === "ski" && w.trails.get(g.act.trail)?.kind !== "bike") skiedSnow++;
      }
      sim.runDays(1);
    }
    expect(skiedSnow).toBe(0);
    const days = sim.state.history.filter((d) => d.season === "summer");
    expect(days.length).toBeGreaterThanOrEqual(4);
    const sum = (k: "hikes" | "bikeLaps" | "sightseeing") => days.reduce((t, d) => t + (d[k] ?? 0), 0);
    expect(sum("hikes")).toBeGreaterThan(0);
    expect(sum("bikeLaps")).toBeGreaterThan(0);
    expect(sum("sightseeing")).toBeGreaterThan(0);
    const inc = (k: string) => days.reduce((t, d) => t + (d.income[k] ?? 0), 0);
    expect(inc("sightseeing")).toBeGreaterThan(0);
    expect(days.reduce((t, d) => t + (d.lakeVisits ?? 0), 0)).toBeGreaterThan(0);
    expect(inc("lake")).toBeGreaterThan(0);
    expect(inc("bike park")).toBeGreaterThan(0);
    expect(days.reduce((t, d) => t + (d.costs["trail crew"] ?? 0), 0)).toBeGreaterThan(0);
    expect(days.every((d) => !d.costs.snowmaking && !d.costs.grooming)).toBe(true);
    const archs = new Set(catalog.guests.summer.archetypes.map((a) => a.id));
    expect(sim.state.guests.every((g) => archs.has(g.arch as never))).toBe(true);
  }, 120_000);
});

describe("a whole year", () => {
  it("winter, then summer, then the next winter, with a report card for each season", () => {
    const w = new World(undefined, undefined, small(30));
    const h = new History();
    expect(buildSummerResort(w, h).errors).toEqual([]);
    const sim = new Sim(w, newSim(w, 2026));
    sim.runDays(W.season.length);
    const s = sim.state;
    expect(s.reports).toHaveLength(1);
    expect(s.reports![0].kind).toBeUndefined();
    expect(s.showReport).toBe(1);
    expect(s.showReportKind).toBeUndefined();
    expect(s.season).toMatchObject({ kind: "summer", year: 1, day: 1 });
    sim.runDays(1);
    expect(s.seasonSoFar).toMatchObject({ kind: "summer", year: 1 });
    expect(s.seasonSoFar!.offSeasonCost).toBeGreaterThan(0);
    expect(s.history[s.history.length - 1].costs["off-season"]).toBeGreaterThan(0);
    expect(s.alerts!.some((a) => a.text.startsWith("Summer 1 opens"))).toBe(true);
    sim.runDays(W.summer.season.length - 1);
    expect(s.reports).toHaveLength(2);
    const r = s.reports![1];
    expect(r).toMatchObject({ kind: "summer", year: 1, days: W.summer.season.length });
    expect(r.hikes! + r.bikeLaps! + r.sightseeing!).toBeGreaterThan(0);
    expect(r.rainDays! + r.thunderDays!).toBeGreaterThan(0);
    expect(r.snowfall).toBe(0);
    expect(s.showReportKind).toBe("summer");
    expect(s.season).toMatchObject({ year: 2, day: 1 });
    expect(s.season!.kind).toBeUndefined();
    sim.runDays(1);
    expect(s.seasonSoFar!.year).toBe(2);
    expect(s.seasonSoFar!.kind).toBeUndefined();
  }, 300_000);

  it("closing for summer skips straight to the next winter", () => {
    const w = new World(undefined, undefined, small(20));
    const h = new History();
    buildDemoResort(w, h);
    const sim = new Sim(w, newSim(w, 4));
    sim.runDays(1);
    sim.state.ops!.summer = false;
    sim.runDays(W.season.length);
    expect(sim.state.reports).toHaveLength(1);
    expect(sim.state.seasonSoFar).toMatchObject({ year: 2 });
    expect(sim.state.seasonSoFar!.kind).toBeUndefined();
  }, 120_000);
});

describe("determinism in summer", () => {
  it("same seed, same summer; save, load and carry on identically", () => {
    const make = () => {
      const w = new World(undefined, undefined, small(60));
      const h = new History();
      buildSummerResort(w, h);
      const sim = new Sim(w, newSim(w, 77));
      toSummer(sim);
      sim.runDays(2);
      return { w, sim };
    };
    const a = make(),
      b = make();
    expect(JSON.stringify(a.sim.state)).toBe(JSON.stringify(b.sim.state));
    // save mid-day, load, and carry on
    a.sim.run(3000);
    const saved = JSON.parse(JSON.stringify(serializeWorld(a.w)));
    const { world } = loadWorld(saved, small(60));
    const c = new Sim(world, world.sim!);
    a.sim.run(2000);
    c.run(2000);
    expect(JSON.stringify(c.state)).toBe(JSON.stringify(a.sim.state));
    expect([...world.trails.values()].filter((t) => t.kind === "bike")).toHaveLength(2);
    expect(waterTiles(world)).toBe(waterTiles(a.w));
  }, 120_000);
});
