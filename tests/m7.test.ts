// M7: weather, snow, avalanche control, lift breakdowns, season passes, and a full season with its report.
import { describe, expect, it } from "vitest";
import { catalog, validateCatalog, type Catalog } from "../src/core/catalog";
import { History } from "../src/core/commands";
import { planTrailSettings } from "../src/core/trails";
import { Rng } from "../src/core/sim/rng";
import { newSim, Sim } from "../src/core/sim/sim";
import { buildSkiGraph } from "../src/core/sim/skiNav";
import type { TrailSnow, WeatherDay } from "../src/core/sim/types";
import { breakdownChance, defaultOps, finishControl, morningSnow, newLiftOps, passBuyers, rollWeather, seasonDate, weatherClosures } from "../src/core/sim/weather";
import { World } from "../src/core/world";
import { buildDemoResort } from "../src/dev/demoResort";

const W = catalog.weather;
const day = (o: Partial<WeatherDay>): WeatherDay => ({ kind: "cloudy", tempHigh: -4, tempLow: -10, snowfall: 0, wind: 15, ...o });
const demo = (cat: Catalog = catalog) => {
  const w = new World(undefined, undefined, cat);
  const h = new History();
  expect(buildDemoResort(w, h).errors).toEqual([]);
  return { w, h };
};

describe("M7 data", () => {
  it("weather data validates", () => {
    expect(validateCatalog(catalog)).toEqual([]);
  });
});

describe("weather and calendar", () => {
  it("season dates run from Dec 1 through the winter", () => {
    const s = { start: "12-01" };
    expect(seasonDate({ ...s, day: 1 })).toEqual({ month: "Dec", day: 1 });
    expect(seasonDate({ ...s, day: 32 })).toEqual({ month: "Jan", day: 1 });
    expect(seasonDate({ ...s, day: 63 })).toEqual({ month: "Feb", day: 1 });
    expect(seasonDate({ ...s, day: 120 })).toEqual({ month: "Mar", day: 30 });
  });

  it("the Markov model gives every kind of day, snow only when it's cold, and spring is warmer", () => {
    const rng = new Rng(42);
    const kinds = new Set<string>();
    let prev: WeatherDay["kind"] = "cloudy";
    const temps: Record<string, number[]> = { early: [], late: [] };
    for (let i = 0; i < 2000; i++) {
      const dayN = (i % 120) + 1;
      const d = rollWeather(W, rng, prev, { start: "12-01", day: dayN, length: 120 });
      kinds.add(d.kind);
      if (d.snowfall > 0) expect(d.tempLow).toBeLessThan(1);
      if (d.kind === "clear" || d.kind === "warm") expect(d.snowfall).toBe(0);
      if (d.kind === "storm") expect(d.wind).toBeGreaterThanOrEqual(45);
      (dayN <= 60 ? temps.early : dayN > 105 ? temps.late : []).push(d.tempHigh);
      prev = d.kind;
    }
    expect(kinds).toEqual(new Set(["clear", "cloudy", "snow", "storm", "warm"]));
    const avg = (a: number[]) => a.reduce((t, v) => t + v, 0) / a.length;
    expect(avg(temps.late)).toBeGreaterThan(avg(temps.early) + 3);
    // deterministic
    const a = rollWeather(W, new Rng(7), "snow", { start: "12-01", day: 10, length: 120 });
    expect(rollWeather(W, new Rng(7), "snow", { start: "12-01", day: 10, length: 120 })).toEqual(a);
  });
});

describe("snow on the trails", () => {
  it("snowfall builds the base, warm days melt it, thin snow closes runs, snowmaking and grooming help", () => {
    const { w, h } = demo();
    const ops = defaultOps(W);
    const snow: Record<string, TrailSnow> = {};
    morningSnow(w, W, snow, day({}), null, ops);
    const ids = [...w.trails.keys()].sort();
    const d0 = snow[ids[0]].depth;
    morningSnow(w, W, snow, day({ kind: "snow", snowfall: 20 }), day({}), ops);
    expect(snow[ids[0]].depth).toBeGreaterThan(d0 + 15);
    expect(snow[ids[0]].surface).toBe("groomed"); // groomed runs pack new snow into the base
    // an ungroomed run keeps the powder
    const id1 = ids[1];
    expect(h.exec(w, planTrailSettings(w, id1, { groom: false }).cmd!)).toBe(true);
    morningSnow(w, W, snow, day({ kind: "snow", snowfall: 25 }), day({}), ops);
    expect(snow[id1].surface).toBe("powder");
    // a long warm spell melts everything down to bare ground and closes runs
    for (let i = 0; i < 12; i++) morningSnow(w, W, snow, day({ kind: "warm", tempHigh: 9, tempLow: 2 }), day({ kind: "warm", tempHigh: 9 }), ops);
    expect(snow[ids[0]].surface).toBe("bare");
    expect(snow[ids[0]].closed).toBe("thin snow");
    // snowmaking on a cold night adds depth where guns are installed
    expect(h.exec(w, planTrailSettings(w, ids[0], { snow: true }).cmd!)).toBe(true);
    const before = snow[ids[0]].depth;
    const r = morningSnow(w, W, snow, day({ tempHigh: -6, tempLow: -12 }), day({ tempHigh: -6 }), ops);
    expect(snow[ids[0]].depth).toBeCloseTo(before + W.snow.snowmakingPerGunNight, 5);
    expect(r.snowmakingGuns).toBeGreaterThan(0);
    // ...but not when snowmaking is switched off
    const r2 = morningSnow(w, W, snow, day({ tempHigh: -6, tempLow: -12 }), day({ tempHigh: -6 }), { ...ops, snowmaking: false });
    expect(r2.snowmakingGuns).toBe(0);
  });

  it("steep runs load up with avalanche risk after a storm; patrol control opens them at 11:00", () => {
    const { w } = demo();
    const snow: Record<string, TrailSnow> = {};
    const ops = { ...defaultOps(W), avalancheControl: false };
    morningSnow(w, W, snow, day({}), null, ops);
    // the demo resort's runs are all steep (~30 degrees and up)
    const r = morningSnow(w, W, snow, day({ kind: "storm", snowfall: 50, wind: 70 }), day({}), ops);
    const risky = Object.values(snow).filter((s) => s.closed === "avalanche risk");
    expect(risky.length).toBeGreaterThan(0);
    expect(r.alerts.some((a) => a.kind === "avalanche" && a.bad)).toBe(true);
    // with avalanche control on, they're blasted in the morning and open at 11:00
    const snow2: Record<string, TrailSnow> = {};
    morningSnow(w, W, snow2, day({}), null, defaultOps(W));
    const r2 = morningSnow(w, W, snow2, day({ kind: "storm", snowfall: 50, wind: 70 }), day({}), defaultOps(W));
    expect(r2.controlled).toBeGreaterThan(0);
    expect(finishControl(snow2)).toBe(r2.controlled);
    expect(Object.values(snow2).every((s) => !s.closed || s.closed === "thin snow")).toBe(true);
  });
});

describe("lifts and passes", () => {
  it("storms close the upper lifts and high wind closes chairs, but never the magic carpet", () => {
    const { w } = demo();
    const g = buildSkiGraph(w);
    const storm = weatherClosures(g, W, day({ kind: "storm", wind: 50 }));
    const kinds = (m: Map<string, string>) => [...m.keys()].map((id) => g.lifts.get(id)!.kind);
    expect(kinds(storm)).toContain("chair");
    expect(kinds(storm)).not.toContain("carpet");
    const windy = weatherClosures(g, W, day({ kind: "cloudy", wind: 75 }));
    expect([...windy.values()]).toContain("high wind");
    expect(kinds(windy)).not.toContain("carpet");
    expect(weatherClosures(g, W, day({ kind: "clear", wind: 10 })).size).toBe(0);
  });

  it("breakdowns are likelier with low maintenance, old lifts and worn condition", () => {
    const ops = defaultOps(W);
    const fresh = newLiftOps(1);
    const worn = { ...fresh, condition: 20 };
    const p = (m: 0 | 1 | 2, lo = fresh, age = 0) => breakdownChance(W, { ...ops, maintenance: m }, lo, age, 6);
    expect(p(0)).toBeGreaterThan(p(1));
    expect(p(1)).toBeGreaterThan(p(2));
    expect(p(1, worn)).toBeGreaterThan(p(1));
    expect(p(1, fresh, 4)).toBeGreaterThan(p(1));
  });

  it("season passes sell better with a higher rating and a lower price", () => {
    expect(passBuyers(W, 4, 699)).toBeGreaterThan(passBuyers(W, 2, 699));
    expect(passBuyers(W, 3, 399)).toBeGreaterThan(passBuyers(W, 3, 999));
  });
});

describe("the season in the sim", () => {
  it("closed runs are never skied, and a broken lift stops boarding and costs a repair", () => {
    // lifts that break often, so one surely does today
    const cat: Catalog = { ...catalog, weather: { ...W, breakdowns: { ...W.breakdowns, basePerHour: [1, 1, 1] } } };
    const { w } = demo(cat);
    const sim = new Sim(w, newSim(w, 21));
    sim.run(1); // morning set-up
    const ids = [...w.trails.keys()].sort();
    sim.state.snow![ids[1]].closed = "closed for the test";
    sim.state.ops!.maintenance = 0;
    for (const lo of Object.values(sim.state.liftOps!)) lo.condition = 0;
    // invalidate the cached open graph
    (sim as unknown as { condV: number }).condV++;
    let onClosed = 0;
    while (sim.state.day === 1) {
      sim.step();
      for (const g of sim.state.guests) if (g.act.k === "ski" && g.act.trail === ids[1] && g.act.d < 5) onClosed++;
    }
    expect(onClosed).toBe(0);
    const d = sim.state.history[0];
    expect(d.breakdowns ?? 0).toBeGreaterThan(0);
    expect(d.costs.repairs ?? 0).toBeGreaterThan(0);
    expect(sim.state.alerts!.some((a) => a.kind === "lift" && a.bad)).toBe(true);
  });

  it("a full 120-day season plays out with weather, closures and an end-of-season report", () => {
    // fewer guests keep the test quick; everything else is the real data
    const cat: Catalog = { ...catalog, economy: { ...catalog.economy, arrivals: { ...catalog.economy.arrivals, maxGuests: 40 } } };
    const { w } = demo(cat);
    const sim = new Sim(w, newSim(w, 2026));
    sim.runDays(1);
    sim.state.ops!.summer = false; // M9: winter-only resort, so the next season is the next winter
    sim.runDays(W.season.length - 1);
    const s = sim.state;
    expect(s.reports).toHaveLength(1);
    const r = s.reports![0];
    expect(r.year).toBe(1);
    expect(r.days).toBe(W.season.length);
    expect(r.passHolders).toBeGreaterThan(0);
    expect(r.income["season passes"]).toBe(r.passHolders * s.ops!.seasonPass);
    expect(r.income.tickets).toBeGreaterThan(0);
    expect(r.costs.wages).toBeGreaterThan(0);
    expect(r.snowfall).toBeGreaterThan(100);
    expect(r.guests).toBeGreaterThan(1000);
    expect(r.bestDay!.net).toBeGreaterThanOrEqual(r.worstDay!.net);
    expect(s.showReport).toBe(1);
    expect(s.season).toMatchObject({ year: 2, day: 1 });
    const kinds = new Set(s.history.map((d) => d.weather));
    expect(kinds.size).toBeGreaterThanOrEqual(4);
    // the next season opens with new passes and fresh snow
    sim.runDays(1);
    expect(s.seasonSoFar!.year).toBe(2);
    expect(s.alerts!.some((a) => a.kind === "season" && a.text.includes("Season 2"))).toBe(true);
  }, 300_000);
});
