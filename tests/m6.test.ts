// M6: the simulation. A seeded resort (hotel, café, rental, tickets, a chairlift and three runs) runs whole days:
// guests arrive, ski, eat and sleep; money moves; the same seed replays exactly.
import { describe, expect, it } from "vitest";
import { catalog, validateCatalog } from "../src/core/catalog";
import { planWalls } from "../src/core/plan";
import { buildNav, flowField, nearestWalkable, nodeOf } from "../src/core/sim/nav";
import { buildPlaces } from "../src/core/sim/places";
import { newSim, Sim } from "../src/core/sim/sim";
import { planBizSettings, villageBusinesses } from "../src/core/businesses";
import { loadWorld, serializeWorld } from "../src/core/save";
import { resort, run } from "./resort";
import { buildDemoResort } from "../src/dev/demoResort";
import { World } from "../src/core/world";
import { History } from "../src/core/commands";

describe("M6 data", () => {
  it("guest and economy data validate", () => {
    expect(validateCatalog(catalog)).toEqual([]);
    expect(catalog.guests.archetypes.length).toBe(6);
  });
});

describe("navigation", () => {
  it("walls block, doors let guests through, and a flow field reaches inside a building", () => {
    const s = resort(4321, { lifts: false });
    const g = buildNav(s.w);
    const places = buildPlaces(s.w, g);
    const cafe = places.find((p) => p.defId === "cafe")!;
    expect(cafe.goals.food!.length).toBeGreaterThan(0);
    const f = flowField(g, cafe.goals.food!);
    const start = nearestWalkable(g, 0, g.n / 2, g.n - 1);
    expect(isFinite(f.dist(start))).toBe(true);
    // a closed box with no door: inside is unreachable
    const l = s.w.lots.find((x) => x.owned && ![...s.w.walls.values()].some((wl) => wl.a.x >= x.x && wl.a.x <= x.x + x.w && wl.a.y >= x.y && wl.a.y <= x.y + x.h))!;
    if (l) {
      const x0 = l.x + 2,
        y0 = l.y + 2;
      for (const [a, b] of [
        [{ x: x0, y: y0 }, { x: x0 + 3, y: y0 }],
        [{ x: x0 + 3, y: y0 }, { x: x0 + 3, y: y0 + 3 }],
        [{ x: x0 + 3, y: y0 + 3 }, { x: x0, y: y0 + 3 }],
        [{ x: x0, y: y0 + 3 }, { x: x0, y: y0 }],
      ])
        run(s, planWalls(s.w, l.id, 0, a, b, "wall-plaster"));
      const g2 = buildNav(s.w);
      const f2 = flowField(g2, [nodeOf(g2, 0, x0 + 1, y0 + 1)]);
      expect(f2.dist(nearestWalkable(g2, 0, g2.n / 2, g2.n - 1))).toBe(Infinity);
    }
  });
});

describe("simulation", () => {
  it("guests arrive, ski, eat and sleep; money moves; days roll over", () => {
    const s = resort();
    const sim = new Sim(s.w, newSim(s.w, 99));
    const money0 = s.w.money;
    let skied = 0,
      ate = 0,
      queued = 0;
    const seen = new Set<string>();
    while (sim.state.day === 1) {
      sim.step();
      for (const g of sim.state.guests) {
        seen.add(g.act.k);
        if (g.act.k === "ski") skied++;
        if (g.act.k === "queue") queued++;
        if (g.act.k === "use" && g.act.service === "food") ate++;
      }
    }
    const d1 = sim.state.history[0];
    console.log(JSON.stringify({ d1, seen: [...seen], skied, ate, queued, rating: sim.state.rating, money: s.w.money - money0 }));
    expect(d1.arrivals).toBeGreaterThan(20);
    expect(skied).toBeGreaterThan(0);
    expect(ate).toBeGreaterThan(0);
    expect(d1.rides).toBeGreaterThan(20);
    expect(d1.income.tickets ?? 0).toBeGreaterThan(0);
    expect(d1.costs.wages ?? 0).toBeGreaterThan(0);
    expect(s.w.money).not.toBe(money0);
    // lodgers slept the night and are still here on day 2
    expect(sim.state.guests.some((g) => g.act.k === "sleep")).toBe(true);
    expect(d1.income.rooms ?? 0).toBeGreaterThan(0);
  });

  it("is deterministic: the same seed gives the same two days", () => {
    const go = () => {
      const s = resort();
      const sim = new Sim(s.w, newSim(s.w, 7));
      sim.runDays(2);
      return JSON.stringify({ st: sim.state, money: s.w.money });
    };
    const a = go();
    expect(go()).toBe(a);
  }, 30_000); // two simulated days, twice: ~3 s locally, over 5 s on a busy CI runner

  it("is saved with the game and carries on identically after loading", () => {
    // the default map (a custom test mountain isn't saved, so use the demo resort on the real one)
    const s = { w: new World(), h: new History() };
    expect(buildDemoResort(s.w, s.h).errors).toEqual([]);
    const sim = new Sim(s.w, newSim(s.w, 11));
    sim.run(1200); // mid-morning, guests everywhere
    const { world } = loadWorld(JSON.parse(JSON.stringify(serializeWorld(s.w))));
    expect(world.sim!.guests.length).toBe(sim.state.guests.length);
    const sim2 = new Sim(world, world.sim!);
    sim.run(600);
    sim2.run(600);
    expect(JSON.stringify(sim2.state)).toBe(JSON.stringify(sim.state));
    expect(world.money).toBeCloseTo(s.w.money, 6);
  });

  it("an unstaffed café earns nothing and guests say they can't eat; overpriced tickets drive complaints", () => {
    const s = resort();
    const biz = villageBusinesses(s.w).businesses;
    const cafe = biz.find((b) => b.def.id === "cafe")!;
    run(s, planBizSettings(s.w, cafe, { staff: Object.fromEntries(Object.keys(cafe.settings.staff).map((r) => [r, 0])) }));
    const tickets = biz.find((b) => b.def.id === "tickets")!;
    run(s, planBizSettings(s.w, tickets, { price: 290 }));
    const sim = new Sim(s.w, newSim(s.w, 5));
    sim.runDays(1);
    const d = sim.state.history[0];
    expect(d.income.food ?? 0).toBe(0);
    expect((d.complaints["nowhere to eat"] ?? 0) + (d.complaints["closed businesses"] ?? 0)).toBeGreaterThan(0);
    expect(d.complaints["prices"] ?? 0).toBeGreaterThan(10);
  });

  it("with no lifts nobody skis, nobody buys a ticket, and fewer guests come", () => {
    const s = resort(4321, { lifts: false });
    const sim = new Sim(s.w, newSim(s.w, 3));
    sim.runDays(1);
    const d = sim.state.history[0];
    expect(d.rides).toBe(0);
    expect(d.income.tickets ?? 0).toBe(0);
    expect(d.arrivals).toBeLessThan(120);
  });
});
