// M9 UI helpers: summer calendar text, report picking and year totals, ledger labels, trail status by season,
// guest activity wording and the "Your first summer" tutorial checks.
import { describe, expect, it } from "vitest";
import type { Guest, SeasonReport } from "../src/core/sim/types";
import { GROUND } from "../src/core/terrain";
import type { Trail } from "../src/core/trails";
import {
  canAdvance,
  hasBikeLift,
  hasBikeTrail,
  hasLake,
  hasObjectProviding,
  nextStep,
  shouldStartSummerTutorial,
  snapshot,
  SUMMER_TUTORIAL_STEPS,
  TUTORIAL_STEPS,
  type TutorialCtx,
} from "../src/core/tutorial";
import { World } from "../src/core/world";
import {
  bizSeasonNote,
  calendarDay,
  costKeys,
  costLabel,
  incomeKeys,
  incomeLabel,
  liftSummerText,
  markSummerTutorialDone,
  pickReport,
  seasonDateText,
  seasonMonths,
  shortDate,
  summerActivity,
  summerOps,
  summerTutorialDue,
  trailSeasonStatus,
  trailWidths,
  yearTotals,
} from "../src/game/summerApi";

const rep = (year: number, kind: "summer" | undefined, net: number, guests = 100): SeasonReport => ({
  year,
  kind,
  days: 10,
  guests,
  passHolders: 0,
  income: { food: net + 1000 },
  costs: { wages: 1000 },
  net,
  bestDay: null,
  worstDay: null,
  startRating: 2,
  endRating: 2.5,
  avgSatisfaction: 70,
  powderDays: 0,
  stormDays: 0,
  snowfall: 0,
  breakdowns: 0,
  avalancheClosures: 0,
  complaints: {},
  praise: {},
});

describe("M9 summer calendar text", () => {
  const w = new World(11);
  const W = w.catalog.weather;
  it("uses the summer months and start in summer", () => {
    const s = { kind: "summer" as const, year: 2, day: 1, length: 93, start: "06-15" };
    const months = seasonMonths(W, s);
    expect(months[0]).toBe("Jun");
    expect(seasonDateText(s, months)).toBe("Jun 15, Summer 2");
    expect(calendarDay({ ...s, day: 17 }, months)).toEqual({ month: "Jul", day: 1 });
    expect(calendarDay({ ...s, day: 93 }, months)).toEqual({ month: "Sep", day: 15 });
  });
  it("keeps the winter calendar, and a summer without a start date falls back to Jun 15", () => {
    const s = { year: 1, day: 32, length: 120, start: "12-01" };
    expect(seasonDateText(s, seasonMonths(W, s))).toBe("Jan 1, Winter 1");
    expect(seasonDateText({ kind: "summer", year: 1, day: 1, start: "" }, ["Jun", "Jul", "Aug", "Sep"])).toBe("Jun 15, Summer 1");
    // winter month names given for a summer date are ignored (they don't start at June)
    expect(calendarDay({ kind: "summer", day: 1, start: "06-15" }, ["Dec", "Jan", "Feb", "Mar"]).month).toBe("Jun");
    expect(shortDate("Jun 15, Summer 2")).toBe("Jun 15");
    expect(shortDate("Jan 1, Winter 1")).toBe("Jan 1");
  });
});

describe("M9 reports: picking by kind and year totals", () => {
  const reports = [rep(1, undefined, 5000), rep(1, "summer", -2000, 50), rep(2, undefined, 8000)];
  it("picks the report for the year and kind (absent = winter)", () => {
    expect(pickReport(reports, 1)?.kind).toBeUndefined();
    expect(pickReport(reports, 1, "winter")?.net).toBe(5000);
    expect(pickReport(reports, 1, "summer")?.net).toBe(-2000);
    expect(pickReport(reports, 2, "summer")).toBeUndefined();
    expect(pickReport(reports, null)).toBeUndefined();
  });
  it("adds winter and summer of the same year", () => {
    const y = yearTotals(reports);
    expect(y.map((t) => t.year)).toEqual([1, 2]);
    expect(y[0].net).toBe(3000);
    expect(y[0].guests).toBe(150);
    expect(y[0].winter?.net).toBe(5000);
    expect(y[0].summer?.net).toBe(-2000);
    expect(y[1].summer).toBeUndefined();
    expect(y[0].partial).toBe(false);
  });
  it("counts the running season as partial, but a finished report wins", () => {
    const y = yearTotals(reports, rep(2, undefined, 1, 1), "summer");
    expect(y[1].net).toBe(8001);
    expect(y[1].partial).toBe(true);
    const z = yearTotals(reports, rep(2, undefined, 999), "winter");
    expect(z[1].net).toBe(8000);
  });
});

describe("M9 ledger labels", () => {
  it("names the summer income and cost lines", () => {
    expect(incomeLabel("bike park")).toBe("Bike park tickets");
    expect(incomeLabel("sightseeing")).toBe("Sightseeing rides");
    expect(incomeLabel("bike rentals")).toBe("Bike rentals");
    expect(incomeLabel("summer passes")).toBe("Summer passes");
    expect(incomeLabel("lake")).toMatch(/^Lake/);
    expect(costLabel("trail crew")).toBe("Trail crew");
    expect(costLabel("lake")).toBe("Lake upkeep");
    expect(costLabel("off-season")).toBe("Off-season upkeep");
    expect(costLabel("mystery")).toBe("Mystery");
  });
  it("lists season lines: no snowmaking in summer, no bike park in winter", () => {
    expect(costKeys("summer")).not.toContain("snowmaking");
    expect(costKeys("summer")).toContain("trail crew");
    expect(incomeKeys("winter")).not.toContain("bike park");
    expect(incomeKeys("summer")).toContain("bike park");
  });
});

describe("M9 trails, lifts, businesses and ops by season", () => {
  const w = new World(12);
  it("offers each kind's widths", () => {
    expect(trailWidths(w.catalog.trails, "ski")).toEqual(w.catalog.trails.widths);
    expect(trailWidths(w.catalog.trails, "bike")).toEqual(w.catalog.trails.bike.widths);
    expect(Math.max(...trailWidths(w.catalog.trails, "hike"))).toBeLessThanOrEqual(5);
  });
  it("shows the right trail status in each season", () => {
    expect(trailSeasonStatus({ kind: "ski" }, "summer").text).toBe("Closed for summer");
    expect(trailSeasonStatus({ kind: "bike" }, "winter").text).toBe("Closed for winter");
    expect(trailSeasonStatus({ kind: "hike" }, "winter").text).toBe("Closed for winter");
    expect(trailSeasonStatus({ kind: "bike" }, "summer", { wet: 72, closed: "too muddy" })).toEqual({ cls: "closed", text: "Too muddy", wet: 72 });
    expect(trailSeasonStatus({ kind: "hike", closed: true }, "summer", { wet: 10, closed: null }).text).toBe("Closed by you");
    expect(trailSeasonStatus({ kind: "hike" }, "summer", { wet: 10, closed: null })).toEqual({ cls: "run", text: "Open", wet: 10 });
    expect(trailSeasonStatus({}, "winter").text).toBe("Open");
  });
  it("labels lifts and seasonal businesses", () => {
    const L = (id: string) => w.catalog.lifts.find((d) => d.id === id)!;
    expect(liftSummerText(L("carpet")).runs).toBe(false);
    expect(liftSummerText(L("gondola"))).toMatchObject({ runs: true, bikes: true });
    expect(liftSummerText(L("double"))).toMatchObject({ runs: true, bikes: false });
    expect(bizSeasonNote({ season: "summer" }, "winter")).toEqual({ label: "Summer only", closed: true });
    expect(bizSeasonNote({ season: "winter" }, "winter")).toEqual({ label: "Winter only", closed: false });
    expect(bizSeasonNote({}, "summer")).toEqual({ label: null, closed: false });
  });
  it("fills summer ops defaults from weather.json", () => {
    const o = summerOps(undefined, w.catalog.weather);
    expect(o.summer).toBe(true);
    expect(o.summerHours).toEqual([9, 17]);
    expect(o.bikePass).toBe(w.catalog.weather.summer.prices.bikePass[0]);
    expect(summerOps({ summer: false, bikePass: 70 }, w.catalog.weather)).toMatchObject({ summer: false, bikePass: 70 });
  });
});

describe("M9 guest activity wording", () => {
  const g = (act: Guest["act"]) => ({ act }) as Pick<Guest, "act">;
  const tn = (id: string) => `T-${id}`;
  const ln = (id: string) => `L-${id}`;
  it("says which way a hiker walks and when a rider is on a bike trail", () => {
    expect(summerActivity(g({ k: "hike", trail: "a", d: 0, dir: -1, out: true }), tn, ln)).toBe("Hiking up T-a");
    expect(summerActivity(g({ k: "hike", trail: "a", d: 0, dir: 1, out: true }), tn, ln)).toBe("Hiking down T-a");
    expect(summerActivity(g({ k: "ski", trail: "b", d: 0, lane: 0 }), tn, ln, { trailKind: () => "bike" })).toBe("Riding T-b");
    expect(summerActivity(g({ k: "ski", trail: "b", d: 0, lane: 0 }), tn, ln, { trailKind: () => "ski" })).toBeNull();
  });
  it("sightseers ride lifts back down in summer (not the carpet)", () => {
    expect(summerActivity(g({ k: "slide", lift: "x", t: 1 }), tn, ln, { season: "summer", carpet: () => false })).toBe("Riding down L-x");
    expect(summerActivity(g({ k: "slide", lift: "x", t: 1 }), tn, ln, { season: "summer", carpet: () => true })).toBeNull();
    expect(summerActivity(g({ k: "slide", lift: "x", t: 1 }), tn, ln, { season: "winter" })).toBeNull();
  });
});

describe("M9 'Your first summer' tutorial", () => {
  const setup = () => {
    const w = new World(4321);
    const ui: TutorialCtx["ui"] = { mode: "mountain", lotId: null, tool: "select", panel: "build", resortOpen: false, speed: 0 };
    return { w, ui, ctx: (): TutorialCtx => ({ world: w, ui, sim: null, baseline: snapshot(w, null) }) };
  };
  it("starts only in summer and until it's marked done", () => {
    expect(shouldStartSummerTutorial(null)).toBe(false);
    expect(shouldStartSummerTutorial({ season: { year: 1, day: 1, length: 120, start: "12-01" } })).toBe(false);
    const sim = { season: { kind: "summer" as const, year: 1, day: 1, length: 93, start: "06-15" }, summerTutorialDone: false };
    expect(shouldStartSummerTutorial(sim)).toBe(true);
    expect(summerTutorialDue(sim)).toBe(true);
    const w = new World(1);
    w.sim = sim as never;
    markSummerTutorialDone({ world: w } as never);
    expect(shouldStartSummerTutorial(sim)).toBe(false);
  });
  it("has the four task steps between two info steps, and the winter steps are unchanged", () => {
    expect(SUMMER_TUTORIAL_STEPS.map((s) => s.id)).toEqual(["summer-welcome", "bike-trail", "bike-lift", "lake", "beach", "summer-done"]);
    expect(SUMMER_TUTORIAL_STEPS[0].info && SUMMER_TUTORIAL_STEPS[5].info).toBe(true);
    expect(TUTORIAL_STEPS[0].id).toBe("welcome");
  });
  it("checks what the player did: bike trail, bike lift, a lake and a beach", () => {
    const { w, ctx } = setup();
    const S = SUMMER_TUTORIAL_STEPS;
    expect(nextStep(0, ctx(), undefined, S)).toBe(0); // info: waits for Next
    expect(canAdvance(0, ctx(), undefined, S)).toBe(true);
    expect(nextStep(1, ctx(), undefined, S)).toBe(1);
    expect(hasBikeTrail(w)).toBe(false);
    const trail: Trail = { id: "t1", name: "Flow", points: [{ x: 0, z: -400 }, { x: 0, z: -100 }], width: 3, glade: true, groom: false, snow: false, kind: "bike" };
    w.trails.set("t1", trail);
    expect(nextStep(1, ctx(), undefined, S)).toBe(2);

    w.lifts.set("l1", { id: "l1", def: "double", name: "Double", base: { x: 0, z: 0 }, top: { x: 0, z: -400 }, towers: [] });
    expect(hasBikeLift(w)).toBe(false); // a plain double chair doesn't carry bikes
    expect(canAdvance(2, ctx(), undefined, S)).toBe(false);
    w.lifts.set("l2", { id: "l2", def: "gondola", name: "Gondola", base: { x: 0, z: 0 }, top: { x: 0, z: -400 }, towers: [] });
    expect(nextStep(2, ctx(), undefined, S)).toBe(3);

    const had = hasLake(w);
    w.terrain.ground.fill(GROUND.grass);
    expect(nextStep(3, ctx(), undefined, S)).toBe(3);
    w.terrain.ground[5] = GROUND.water;
    expect(nextStep(3, ctx(), undefined, S)).toBe(4);
    void had;

    // a beach: any placed object providing "beach" (a stand-in def if the content isn't in yet)
    let beach = w.catalog.objects.find((o) => (o.provides as string[] | undefined)?.includes("beach"));
    let added = false;
    if (!beach) {
      beach = { ...w.catalog.objects[0], id: "test-beach", provides: ["beach" as never] };
      w.catalog.objects.push(beach);
      added = true;
    }
    expect(nextStep(4, ctx(), undefined, S)).toBe(4);
    w.objects.set("o1", { id: "o1", def: beach.id, sw: 0, level: 0, x: 1, y: 1, rot: 0 });
    expect(hasObjectProviding(w, "beach")).toBe(true);
    expect(nextStep(4, ctx(), undefined, S)).toBe(5);
    expect(nextStep(5, ctx(), undefined, S)).toBe(5); // info: Next finishes
    if (added) w.catalog.objects.splice(w.catalog.objects.indexOf(beach), 1);
  });
});
