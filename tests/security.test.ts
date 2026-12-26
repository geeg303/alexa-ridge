// Security fixes from the Dec 25 hermes-security scan: crafted save files are checked entry by entry before use
// (finding 3), and a ?bench=1 test scene never autosaves (finding 4, browser test in e2e/security.spec.ts).
import { describe, expect, it } from "vitest";
import { History } from "../src/core/commands";
import { loadWorld, serializeWorld } from "../src/core/save";
import { checkSave } from "../src/core/saveCheck";
import { newSim, Sim } from "../src/core/sim/sim";
import { planTrail, type P2 } from "../src/core/trails";
import { World } from "../src/core/world";
import { buildDemoResort } from "../src/dev/demoResort";

const line = (x: number, z0: number, z1: number): P2[] => {
  const out: P2[] = [];
  for (let z = z0; z <= z1; z += 10) out.push({ x, z });
  return out;
};
/** A real save with buildings, a trail, a lift and a running simulation. */
function richSave() {
  const w = new World(4242);
  w.money = 1e9;
  const h = new History();
  buildDemoResort(w, h, { lifts: true });
  const p = planTrail(w, line(150, -600, -40), { width: 20 });
  if (p.cmd) h.exec(w, p.cmd);
  const sim = new Sim(w, newSim(w, 7));
  sim.runDays(1);
  return JSON.parse(JSON.stringify(serializeWorld(w)));
}
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

describe("save file checks", () => {
  const good = richSave();

  it("a valid save still round-trips unchanged, with no warnings", () => {
    expect(good.trails.length).toBeGreaterThan(0);
    expect(good.walls.length).toBeGreaterThan(0);
    expect(good.sim?.guests.length).toBeGreaterThan(0);
    const { world, warnings } = loadWorld(clone(good));
    expect(warnings).toEqual([]);
    expect({ ...serializeWorld(world), savedAt: 0 }).toEqual({ ...good, savedAt: 0 });
  });

  it("the original attack: a trail with a numeric name or no points is skipped with a warning, not loaded", () => {
    const bad = clone(good);
    const n = bad.trails.length;
    bad.trails.push({ ...bad.trails[0], id: "t-evil1", name: 1337 });
    bad.trails.push({ ...bad.trails[0], id: "t-evil2", points: [] });
    const { world, warnings } = loadWorld(bad);
    expect(world.trails.size).toBe(n);
    expect(world.trails.has("t-evil1")).toBe(false);
    expect(world.trails.has("t-evil2")).toBe(false);
    expect(warnings).toContain("Skipped 2 damaged trails.");
    // what the renderer relies on now holds for every trail
    for (const t of world.trails.values()) {
      expect(typeof t.name).toBe("string");
      expect(t.points.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("other malicious shapes: wrong types, nulls, NaN-like values and non-arrays are dropped", () => {
    const bad = clone(good);
    bad.trails.push({ ...bad.trails[0], id: "t-obj", name: { toString: "x" } });
    bad.trails.push({ ...bad.trails[0], id: "t-pt", points: [{ x: "1", z: 2 }, null] });
    bad.walls.push(null, "wall", { ...bad.walls[0], key: "w-evil", a: null });
    bad.objects.push({ ...bad.objects[0], id: "o-evil", rot: 7 });
    bad.biz = [["x", { price: "free", open: 0, close: 24, staff: {} }]];
    bad.lifts = { not: "an array" };
    bad.terrain.heights.push([-1, 3], [5, null], ["9", 1], [1e12, 2]);
    const { world, warnings } = loadWorld(bad);
    expect(world.trails.has("t-obj")).toBe(false);
    expect(world.trails.has("t-pt")).toBe(false);
    expect(world.walls.has("w-evil")).toBe(false);
    expect(world.objects.has("o-evil")).toBe(false);
    expect(world.biz.size).toBe(0);
    expect(world.lifts.size).toBe(0);
    expect(warnings).toContain("Skipped 2 damaged trails.");
    expect(warnings).toContain("Skipped 3 damaged walls.");
    expect(warnings).toContain("Skipped 3 damaged terrain heights.");
    expect(warnings).toContain("Skipped the lift list: it was damaged.");
    // out-of-range terrain indexes are ignored instead of growing the array
    expect(world.terrain.heights.length).toBe(new World(good.seed).terrain.heights.length);
  });

  it("a damaged simulation is replaced by a fresh day instead of crashing later", () => {
    const bad = clone(good);
    bad.sim.guests[0].x = "far away";
    const { world, warnings } = loadWorld(bad);
    expect(world.sim ?? null).toBeNull();
    expect(warnings).toContain("The saved guests and day were damaged, so a fresh day starts.");
  });

  it("files with broken core fields are refused with a clear message", () => {
    for (const patch of [{ seed: "1" }, { money: null }, { nextId: 1.5 }, { lots: "all" }]) {
      expect(() => loadWorld({ ...clone(good), ...patch })).toThrow("That save file is damaged and can't be loaded.");
    }
    expect(() => loadWorld([good])).toThrow("That file isn't an Alexa Ridge save.");
    expect(() => loadWorld({ ...clone(good), version: Infinity })).toThrow(/newer version/);
  });

  it("checkSave does not change the caller's object", () => {
    const bad = clone(good);
    bad.trails.push({ ...bad.trails[0], id: "t-evil", name: 1 });
    const before = JSON.stringify(bad);
    checkSave(bad, []);
    expect(JSON.stringify(bad)).toBe(before);
  });
});
