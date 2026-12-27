// M9.5 hardening and balance: trail spam doesn't buy guests, an unreadable autosave is kept instead of overwritten,
// saved id counters can't collide, save files have size and range limits, and src/core stays pure.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { History } from "../src/core/commands";
import { loadWorld, serializeWorld, SAVE_TAG } from "../src/core/save";
import { checkSave, LIMITS } from "../src/core/saveCheck";
import { newSim, Sim } from "../src/core/sim/sim";
import { servedTrails } from "../src/core/sim/skiNav";
import { planTrail, type P2 } from "../src/core/trails";
import { World } from "../src/core/world";
import { buildDemoResort } from "../src/dev/demoResort";
import { buildSummerResort } from "../src/dev/summerResort";
import { startingWorld } from "../src/game/boot";
import { CORRUPT_PREFIX, setAside, type KV } from "../src/game/storage";
import { resort, run } from "./resort";

const line = (x: number, z0: number, z1: number): P2[] => {
  const out: P2[] = [];
  for (let z = z0; z <= z1; z += 10) out.push({ x, z });
  return out;
};
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** Days of arrivals and income for the test resort, optionally with extra short trails painted first. */
function play(extra: (s: ReturnType<typeof resort>) => void, days = 3) {
  const s = resort(99);
  extra(s);
  const sim = new Sim(s.w, newSim(s.w, 99));
  sim.runDays(days);
  const h = sim.state.history.slice(-days);
  const sum = (f: (d: (typeof h)[number]) => number) => h.reduce((t, d) => t + f(d), 0);
  return {
    sim,
    arrivals: sum((d) => d.arrivals),
    income: sum((d) => Object.values(d.income).reduce((a, b) => a + b, 0)),
  };
}

describe("trail spam (balance exploit from the Dec 26 review)", () => {
  const base = play(() => {});

  it("40 stacked 60 m trails that no lift reaches add no guests or income", () => {
    const spam = play((s) => {
      for (let i = 0; i < 40; i++) run(s, planTrail(s.w, line(s.lx + 200, -300, -240), { width: 6 }));
      expect(s.w.trails.size).toBe(43);
    });
    expect(base.arrivals).toBeGreaterThan(100);
    // before M9.5 this was ~2.6x the arrivals and ~2x the income
    expect(spam.arrivals).toBeLessThanOrEqual(base.arrivals * 1.03);
    expect(spam.income).toBeLessThanOrEqual(base.income * 1.03);
    expect(spam.sim.trailDraw("winter", 1)).toBeCloseTo(base.sim.trailDraw("winter", 1));
  });

  it("40 short runs stacked at the lift's top count with steep diminishing returns", () => {
    const spam = play((s) => {
      for (let i = 0; i < 40; i++) run(s, planTrail(s.w, line(s.lx, -495, -435), { width: 6 }));
    });
    const served = servedTrails(spam.sim.ski());
    expect(served.size).toBe(43); // they are reachable...
    const draw = spam.sim.trailDraw("winter", 1);
    expect(draw).toBeLessThan(3.5); // ...but they cover the same ground as the middle run, so they add almost nothing
    expect(spam.arrivals).toBeLessThan(base.arrivals * 1.05);
  });

  it("normal resorts keep their balance: every real run counts in full", () => {
    const w = new World(4242);
    w.money = 1e9;
    buildDemoResort(w, new History(), { lifts: true });
    const sim = new Sim(w, newSim(w, 1));
    expect(servedTrails(sim.ski()).size).toBe(3);
    expect(sim.trailDraw("winter", sim.ski().lifts.size)).toBeGreaterThan(2.9); // the fanned-out tops share a little ground
    const sw = new World(4242);
    sw.money = 1e9;
    buildSummerResort(sw, new History());
    const ssim = new Sim(sw, newSim(sw, 1));
    expect(ssim.trailDraw("summer", 3)).toBeGreaterThan(2.9); // two bike trails and a hike
  });
});

/** A Map-backed stand-in for localStorage, optionally with a size quota. */
class MemStore implements KV {
  m = new Map<string, string>();
  constructor(private quota = Infinity) {}
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    const used = [...this.m.entries()].reduce((t, [a, b]) => t + (a === k ? 0 : a.length + b.length), 0);
    if (used + k.length + v.length > this.quota) throw new Error("QuotaExceededError");
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

describe("an autosave that fails to load is kept, not overwritten", () => {
  const KEY = `${SAVE_TAG}:autosave`;
  const now = new Date("2026-12-26T10:00:00Z");
  const good = () => JSON.stringify(serializeWorld(new World(7)));

  it("a good autosave loads as before", () => {
    const st = new MemStore();
    st.setItem(KEY, good());
    const r = startingWorld(st, KEY, null, now);
    expect(r.world?.seed).toBe(7);
    expect(r.autosave).toBe(true);
    expect(r.keptAs).toBeUndefined();
    expect(st.length).toBe(1);
  });

  for (const [what, raw] of [
    ["a newer version's save", JSON.stringify({ ...JSON.parse(good()), version: 99 })],
    ["a damaged save", JSON.stringify({ ...JSON.parse(good()), seed: "x" })],
    ["text that isn't JSON", "{not json"],
  ] as const) {
    it(`${what}: copied aside byte for byte and the player is told`, () => {
      const st = new MemStore();
      st.setItem(KEY, raw);
      const r = startingWorld(st, KEY, null, now);
      expect(r.world).toBeUndefined();
      expect(r.autosave).toBe(true);
      expect(r.keptAs).toMatch(new RegExp(`^${CORRUPT_PREFIX}2026-12-26T10-00-00`));
      expect(st.getItem(r.keptAs!)).toBe(raw);
      expect(r.note).toContain("couldn't be loaded");
      expect(r.note).toContain(r.keptAs!);
    });
  }

  it("when there's no room for the copy, autosave is switched off instead", () => {
    const raw = "{not json" + "x".repeat(100);
    const st = new MemStore(KEY.length + raw.length + 10);
    st.setItem(KEY, raw);
    const r = startingWorld(st, KEY, null, now);
    expect(r.autosave).toBe(false);
    expect(r.note).toMatch(/autosave is off/);
    expect(st.getItem(KEY)).toBe(raw);
  });

  it("a partly-loaded autosave (items skipped) is kept too", () => {
    const s = JSON.parse(good());
    s.trails = [{ id: "t1", name: 5 }];
    const st = new MemStore();
    st.setItem(KEY, JSON.stringify(s));
    const r = startingWorld(st, KEY, null, now);
    expect(r.world).toBeDefined();
    expect(r.keptAs).toBeDefined();
    expect(r.note).toContain("skipped");
  });

  it("a menu pick that fails falls back to the autosave instead of a new game", () => {
    const st = new MemStore();
    st.setItem(KEY, good());
    const r = startingWorld(st, KEY, { game: "nope" } as never, now);
    expect(r.world?.seed).toBe(7);
    expect(r.note).toMatch(/^Couldn't load that save/);
  });

  it("only the newest few set-aside copies are kept", () => {
    const st = new MemStore();
    st.setItem(KEY, "x");
    for (let i = 0; i < 6; i++) setAside(st, KEY, new Date(Date.UTC(2026, 11, 1 + i)));
    const kept = [...st.m.keys()].filter((k) => k.startsWith(CORRUPT_PREFIX)).sort();
    expect(kept.length).toBe(3);
    expect(kept[2]).toContain("2026-12-06");
  });
});

describe("id counters after loading", () => {
  it("a save whose nextId is behind its ids gets a counter past them (no collision)", () => {
    const w = new World(11);
    w.money = 1e9;
    buildDemoResort(w, new History(), { lifts: true });
    const s = clone(serializeWorld(w));
    s.objects = s.objects.map((o, i) => ({ ...o, id: `o${100 + i}` }));
    s.nextId = 100;
    const { world } = loadWorld(s);
    const ids = new Set([...world.objects.keys(), ...world.trails.keys(), ...world.lifts.keys(), ...world.roofs.keys(), ...world.openings.keys()]);
    const next = world.newId("o");
    expect(ids.has(next)).toBe(false);
    expect(world.nextId).toBe(100 + s.objects.length + 1);
  });

  it("a normal save keeps its counter as it was", () => {
    const w = new World(11);
    w.money = 1e9;
    buildDemoResort(w, new History(), { lifts: true });
    const s = clone(serializeWorld(w));
    expect(loadWorld(s).world.nextId).toBe(s.nextId);
  });

  it("guest ids too", () => {
    const w = new World(11);
    w.money = 1e9;
    buildDemoResort(w, new History(), { lifts: true });
    new Sim(w, newSim(w, 3)).run(400);
    const s = clone(serializeWorld(w));
    expect(s.sim!.guests.length).toBeGreaterThan(0);
    s.sim!.nextGuest = 0;
    const { world } = loadWorld(s);
    expect(world.sim!.nextGuest).toBe(Math.max(...s.sim!.guests.map((g) => g.id)) + 1);
  });
});

describe("save size and range limits", () => {
  const w = new World(4242);
  w.money = 1e9;
  buildDemoResort(w, new History(), { lifts: true });
  new Sim(w, newSim(w, 7)).runDays(1);
  const good = clone(serializeWorld(w));

  it("a real save with a running sim passes untouched", () => {
    const warnings: string[] = [];
    expect(checkSave(clone(good), warnings)).toEqual(good);
    expect(warnings).toEqual([]);
    expect(Object.keys(good.sim!.lifts).length).toBeGreaterThan(0);
  });

  it("giant lists are skipped without checking each entry", () => {
    const bad = clone(good);
    bad.objects = Array.from({ length: LIMITS.objects + 1 }, () => good.objects[0]);
    bad.trails = [{ ...good.trails![0], id: "t-long", points: Array.from({ length: LIMITS.trailPoints + 1 }, (_, i) => ({ x: 1, z: -i })) }];
    const t0 = performance.now();
    const { world, warnings } = loadWorld(bad);
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(world.objects.size).toBe(0);
    expect(world.trails.size).toBe(0);
    expect(warnings).toContain(`Skipped the object list: it was too long (${LIMITS.objects + 1}, at most ${LIMITS.objects}).`);
    expect(warnings).toContain("Skipped 1 damaged trail.");
  });

  it("a huge crowd, broken lift queues or an out-of-range rating drop the sim", () => {
    for (const patch of [
      (s: typeof good) => (s.sim!.guests = Array.from({ length: LIMITS.guests + 1 }, () => s.sim!.guests[0])),
      (s: typeof good) => (s.sim!.lifts = { l1: { queue: "everyone", board: 0, riders: 0, rides: 0 } as never }),
      (s: typeof good) => (s.sim!.lifts = { l1: null as never }),
      (s: typeof good) => (s.sim!.rating = 1e9),
    ]) {
      const bad = clone(good);
      patch(bad);
      const { world, warnings } = loadWorld(bad);
      expect(world.sim ?? null).toBeNull();
      expect(warnings).toContain("The saved guests and day were damaged, so a fresh day starts.");
    }
  });

  it("out-of-range values are dropped: far-off coordinates, wild prices, unknown wall kinds, huge money", () => {
    const bad = clone(good);
    bad.objects.push({ ...good.objects[0], id: "o-far", x: 1e9 });
    bad.walls.push({ ...good.walls[0], key: "w-odd", kind: "laser" as never });
    bad.walls.push({ ...good.walls[0], key: "w-high", level: 99 });
    bad.biz = [["x", { price: -5, open: 0, close: 24, staff: {} }]];
    bad.trails!.push({ ...good.trails![0], id: "t-name", name: "n".repeat(LIMITS.str + 1) });
    const { world } = loadWorld(bad);
    expect(world.objects.has("o-far")).toBe(false);
    expect(world.walls.has("w-odd")).toBe(false);
    expect(world.walls.has("w-high")).toBe(false);
    expect(world.biz.size).toBe(0);
    expect(world.trails.has("t-name")).toBe(false);
    expect(() => loadWorld({ ...clone(good), money: 1e300 })).toThrow("damaged");
    expect(() => loadWorld({ ...clone(good), nextId: -4 })).toThrow("damaged");
  });
});

describe("src/core stays pure (DESIGN.md section 3)", () => {
  const core = resolve(__dirname, "../src/core");
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(f)) files.push(p);
    }
  };
  walk(core);

  it("imports nothing from the game, UI, renderer, audio, three or preact, and touches no DOM", () => {
    expect(files.length).toBeGreaterThan(20);
    const bad: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/(?:import|export)[^"';]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
        const spec = m[1] ?? m[2];
        const target = spec.startsWith(".") ? relative(resolve(__dirname, "../src"), resolve(f, "..", spec)) : spec;
        if (/^(game|ui|render|audio|dev)(\/|$)/.test(target) || /^(three|preact)(\/|$)/.test(spec) || (target.startsWith("..") && !target.startsWith("../data/"))) bad.push(`${relative(core, f)}: ${spec}`);
      }
      if (/\b(window|document|localStorage)\./.test(src.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ""))) bad.push(`${relative(core, f)}: uses the DOM`);
    }
    expect(bad).toEqual([]);
  });
});
