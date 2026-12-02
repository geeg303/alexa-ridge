import { describe, expect, it } from "vitest";
import { catalog, validateCatalog } from "../src/core/catalog";
import { History } from "../src/core/commands";
import { liftStats, placeTowers, planLift, planSellLift } from "../src/core/lifts";
import { generateMountain, mountainFrom, MZ0, slopeOf } from "../src/core/mountain";
import { loadWorld, serializeWorld } from "../src/core/save";
import { skiNetwork } from "../src/core/skiNetwork";
import { percentile, planSellTrail, planTrail, planTrailSettings, trailStats, type P2 } from "../src/core/trails";
import { World } from "../src/core/world";

const tan = (deg: number) => Math.tan((deg * Math.PI) / 180);
/** A world whose mountain is a plane rising north at `deg` degrees (plus optional extras). */
function planeWorld(deg: number, extra: (x: number, z: number) => number = () => 0, trees: (x: number, z: number) => number = () => 0) {
  const w = new World(777);
  w.money = 1e9;
  w.setMountain(mountainFrom((x, z) => Math.max(0, -z) * tan(deg) + extra(x, z), trees));
  return { w, h: new History() };
}
const line = (x: number, z0: number, z1: number, step = 10): P2[] => {
  const out: P2[] = [];
  for (let z = z0; z <= z1; z += step) out.push({ x, z });
  return out;
};
const run = (s: { w: World; h: History }, p: { cmd: unknown; issues: string[] }) => {
  if (!p.cmd) throw new Error("plan failed: " + p.issues.join("; "));
  expect(s.h.exec(s.w, p.cmd as never)).toBe(true);
};

describe("M5 data", () => {
  it("lifts and trail rules validate", () => {
    expect(validateCatalog(catalog)).toEqual([]);
    expect(new Set(catalog.lifts.map((l) => l.kind))).toEqual(new Set(["carpet", "surface", "chair", "gondola"]));
    expect(catalog.lifts.length).toBeGreaterThanOrEqual(5);
  });
});

describe("mountain", () => {
  it("is deterministic, meets the village edge exactly, and has terrain for every level of skier", () => {
    const w = new World();
    const a = generateMountain(w.terrain, w.seed),
      b = generateMountain(w.terrain, w.seed);
    expect(a.heights).toEqual(b.heights);
    for (const x of [0, 64, 128, 200, 256]) expect(a.heightAt(x, 0)).toBeCloseTo(w.terrain.heightAt(x, 0), 3);
    const bands = [0, 0, 0, 0];
    for (let z = MZ0 + 8; z < -8; z += 8)
      for (let x = 0; x < 256; x += 8) {
        const s = slopeOf((p, q) => a.heightAt(p, q), x, z);
        bands[s < 15 ? 0 : s < 25 ? 1 : s < 35 ? 2 : 3]++;
      }
    for (const n of bands) expect(n).toBeGreaterThan(0);
    expect(a.heightAt(128, -700) - a.heightAt(128, -10)).toBeGreaterThan(200); // a real vertical drop
  });
});

describe("trail rating (90th-percentile slope)", () => {
  it.each([
    [8, "green"],
    [13, "green"],
    [20, "blue"],
    [30, "black"],
    [40, "double"],
  ])("a %i° slope rates %s", (deg, rating) => {
    const s = planeWorld(deg as number);
    const p = planTrail(s.w, line(128, -500, -100), { width: 20 });
    expect(p.stats!.p90).toBeCloseTo(deg as number, 0);
    expect(p.stats!.auto).toBe(rating);
  });
  it("narrow trails and glades rate harder", () => {
    const s = planeWorld(13, undefined, () => 1);
    expect(planTrail(s.w, line(128, -500, -100), { width: 20 }).stats!.auto).toBe("green");
    expect(planTrail(s.w, line(128, -500, -100), { width: 8 }).stats!.auto).toBe("blue");
    expect(planTrail(s.w, line(128, -500, -100), { width: 20, glade: true }).stats!.auto).toBe("blue");
  });
  it("uses the steep parts, not the average: a short steep pitch on an easy run", () => {
    // gentle 10° run with a steep 34° pitch over the middle 20% of it
    const s = planeWorld(10, (_x, z) => (z < -260 ? Math.min(80, -260 - z) * (tan(34) - tan(10)) : 0));
    const st = planTrail(s.w, line(128, -500, -100), { width: 20 }).stats!;
    expect(st.auto).toBe("black");
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
  });
  it("drawn uphill? it's flipped to run top to bottom; flat or short trails are refused", () => {
    const s = planeWorld(20);
    const p = planTrail(s.w, line(128, -500, -100).reverse(), { width: 20 });
    expect(p.trail!.points[0].z).toBe(-500);
    expect(planTrail(s.w, line(128, -140, -100), { width: 20 }).issues[0]).toMatch(/Too short/);
    const flat = planeWorld(0.5);
    expect(planTrail(flat.w, line(128, -500, -100), { width: 20 }).issues[0]).toMatch(/Too flat/);
  });
  it("can't go through village lots or off the mountain", () => {
    const s = planeWorld(15);
    const lot = s.w.lots[0];
    expect(planTrail(s.w, [{ x: lot.x + 4, z: -200 }, { x: lot.x + 4, z: lot.y + 4 }], { width: 12 }).issues[0]).toMatch(/village lots/);
    expect(planTrail(s.w, [{ x: 128, z: -900 }, { x: 128, z: -300 }], { width: 12 }).issues[0]).toMatch(/edge of the mountain/);
  });
});

describe("trail settings", () => {
  it("override the sign, groom, snowmaking costs guns, rename; all undoable; selling refunds", () => {
    const s = planeWorld(20);
    const m0 = s.w.money;
    const p = planTrail(s.w, line(128, -500, -100), { width: 20 });
    run(s, p);
    expect(s.w.money).toBe(m0 - p.cost);
    const id = p.trail!.id;
    run(s, planTrailSettings(s.w, id, { rating: "green" }));
    expect(trailStats(s.w, s.w.trails.get(id)!).rating).toBe("green");
    expect(skiNetwork(s.w).issues.some((i) => /signed easy but skis like intermediate/.test(i.text))).toBe(true);
    run(s, planTrailSettings(s.w, id, { rating: null }));
    expect(s.w.trails.get(id)!.rating).toBeUndefined();
    const m1 = s.w.money;
    run(s, planTrailSettings(s.w, id, { snow: true }));
    expect(m1 - s.w.money).toBe(10 * catalog.trails.costs.snowGun); // 400 m, a gun every 40 m
    run(s, planTrailSettings(s.w, id, { groom: false, name: "x" }));
    expect(s.w.trails.get(id)!.groom).toBe(false);
    for (let i = 0; i < 4; i++) s.h.undo(s.w);
    expect(s.w.money).toBe(m0 - p.cost);
    run(s, planSellTrail(s.w, id));
    expect(s.w.money).toBe(m0);
  });
});

describe("lifts", () => {
  it("towers keep the cable clear of a ridge between the stations", () => {
    const bump = (_x: number, z: number) => 25 * Math.exp(-Math.pow((z + 300) / 40, 2));
    const s = planeWorld(18, bump);
    const def = catalog.lift("double");
    const p = planLift(s.w, "double", { x: 128, z: -100 }, { x: 128, z: -500 });
    expect(p.issues).toEqual([]);
    const st = p.stats!;
    expect(st.minClearance).toBeGreaterThanOrEqual(def.clearance - 0.01);
    expect(st.towers).toBeGreaterThanOrEqual(Math.ceil(400 / def.towerSpacing) - 1);
    const flat = placeTowers((d) => d * tan(18), 400, def);
    expect(flat.every((t) => t.h === def.clearance + 2)).toBe(true); // a smooth slope needs only standard towers
  });
  it("capacity and ride time come from the data and the length", () => {
    const s = planeWorld(15);
    const p = planLift(s.w, "quad", { x: 128, z: -100 }, { x: 128, z: -700 });
    const def = catalog.lift("quad");
    const st = liftStats(s.w, def, p.lift!.base, p.lift!.top, p.lift!.towers);
    expect(st.capacity).toBe(def.capacity);
    expect(st.rideTime).toBeCloseTo(st.slopeLength / def.speed + def.loadTime, 5);
    expect(st.slopeLength).toBeCloseTo(600 / Math.cos((15 * Math.PI) / 180), 0);
    // a detachable is faster over the same line
    const fast = planLift(s.w, "detach4", { x: 128, z: -100 }, { x: 128, z: -700 }).stats!;
    expect(fast.rideTime).toBeLessThan(st.rideTime);
  });
  it("refuses lifts that are too long, too steep, cross another lift, or go nowhere", () => {
    const s = planeWorld(15);
    expect(planLift(s.w, "carpet", { x: 128, z: -100 }, { x: 128, z: -400 }).issues[0]).toMatch(/Too long/);
    expect(planLift(s.w, "tbar", { x: 128, z: -100 }, { x: 128, z: -120 }).issues[0]).toMatch(/Too short/);
    const steep = planeWorld(38);
    expect(planLift(steep.w, "tbar", { x: 128, z: -100 }, { x: 128, z: -400 }).issues.join(" ")).toMatch(/Too steep/);
    run(s, planLift(s.w, "quad", { x: 128, z: -100 }, { x: 128, z: -700 }));
    expect(planLift(s.w, "double", { x: 0, z: -400 }, { x: 260, z: -420 }).issues.join(" ")).toMatch(/cross Alpine Chair/);
    // drawn top to bottom: it's flipped
    const p = planLift(s.w, "tbar", { x: 300, z: -500 }, { x: 300, z: -200 });
    expect(p.lift!.base.z).toBe(-200);
  });
  it("selling refunds; undo restores", () => {
    const s = planeWorld(15);
    const m0 = s.w.money;
    run(s, planLift(s.w, "gondola", { x: 128, z: -30 }, { x: 128, z: -700 }));
    const id = [...s.w.lifts.keys()][0];
    run(s, planSellLift(s.w, id));
    expect(s.w.money).toBe(m0);
    s.h.undo(s.w);
    expect(s.w.lifts.size).toBe(1);
  });
});

describe("ski network", () => {
  it("connects a lift and 3 trails, each rated correctly, all reachable from the village", () => {
    // gentle at the bottom, steeper higher up: 10° below z=-250, 20° to -450, 30° above
    const prof = (z: number) => {
      const d = Math.max(0, -z);
      return Math.min(d, 250) * tan(10) + Math.max(0, Math.min(d, 450) - 250) * tan(20) + Math.max(0, d - 450) * tan(30);
    };
    const s = { w: new World(5), h: new History() };
    s.w.money = 1e9;
    s.w.setMountain(mountainFrom((_x, z) => prof(z)));
    run(s, planLift(s.w, "quad", { x: 128, z: -30 }, { x: 128, z: -700 }));
    // black from the top down to z=-460, blue from there to z=-260, green to the village; the green also branches to the base
    run(s, planTrail(s.w, line(160, -690, -460), { width: 20 }));
    run(s, planTrail(s.w, line(160, -460, -260), { width: 20 }));
    run(s, planTrail(s.w, line(160, -260, -20), { width: 20 }));
    const n = skiNetwork(s.w);
    const ratings = [...s.w.trails.values()].map((t) => n.stats.get(t.id)!.auto);
    expect(ratings).toEqual(["black", "blue", "green"]);
    expect(n.issues).toEqual([]);
    for (const t of s.w.trails.values()) expect(n.reachable.has(`trail:${t.id}:end`)).toBe(true);
    // remove the middle run: the black now ends nowhere, and the green has no way up
    run(s, planSellTrail(s.w, [...s.w.trails.keys()][1]));
    const texts = skiNetwork(s.w).issues.map((i) => i.text);
    expect(texts.some((t) => /ends nowhere/.test(t))).toBe(true);
    expect(texts.some((t) => /no way up/.test(t))).toBe(true);
  });
  it("branches and siblings: a run leaving part-way down another links to it; runs sharing a start don't", () => {
    const s = planeWorld(15);
    run(s, planLift(s.w, "quad", { x: 128, z: -30 }, { x: 128, z: -600 }));
    run(s, planTrail(s.w, line(150, -590, -30), { width: 20 })); // main run
    run(s, planTrail(s.w, line(110, -590, -40).map((p, i) => ({ x: p.x - (i > 10 ? 30 : 0), z: p.z })), { width: 20 })); // sibling from the same top
    run(s, planTrail(s.w, [{ x: 150, z: -300 }, { x: 240, z: -200 }, { x: 240, z: -30 }], { width: 20 })); // branch off the main run
    const n = skiNetwork(s.w);
    const [main, sib, branch] = [...s.w.trails.values()].map((t) => n.trailLinks.get(t.id)!);
    expect(main.from).toEqual(["Alpine Chair"]);
    expect(sib.from).toEqual(["Alpine Chair"]);
    expect(branch.from).toContain([...s.w.trails.values()][0].name);
    expect(branch.to).toContain("the village");
  });
  it("a lift with no trail from its top is flagged", () => {
    const s = planeWorld(15);
    run(s, planLift(s.w, "tbar", { x: 128, z: -30 }, { x: 128, z: -400 }));
    expect(skiNetwork(s.w).issues.map((i) => i.text).join(" ")).toMatch(/nothing to ski down/);
  });
});

describe("saves", () => {
  it("round-trip trails and lifts; older saves still load", () => {
    const w = new World();
    w.money = 1e9;
    const h = new History();
    h.exec(w, planLift(w, "quad", { x: 128, z: -24 }, { x: 128, z: -620 }).cmd!);
    h.exec(w, planTrail(w, line(170, -610, -30), { width: 20 }).cmd!);
    h.exec(w, planTrailSettings(w, [...w.trails.keys()][0], { snow: true, rating: "blue" }).cmd!);
    const json = JSON.parse(JSON.stringify(serializeWorld(w)));
    const { world } = loadWorld(json);
    expect({ ...serializeWorld(world), savedAt: 0 }).toEqual({ ...json, savedAt: 0 });
    expect(world.lifts.size).toBe(1);
    const v2 = { ...json, version: 2 };
    delete v2.trails;
    delete v2.lifts;
    expect(loadWorld(v2).world.trails.size).toBe(0);
    // older saves get the bigger starting budget's difference; new ones don't
    expect(loadWorld(v2).world.money).toBe(json.money + 9_750_000);
    expect(world.money).toBe(json.money);
  });
});
