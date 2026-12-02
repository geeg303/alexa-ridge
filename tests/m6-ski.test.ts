import { describe, expect, it } from "vitest";
import { catalog } from "../src/core/catalog";
import { History } from "../src/core/commands";
import { planLift } from "../src/core/lifts";
import { mountainFrom } from "../src/core/mountain";
import { planTrail, planTrailSettings, type P2 } from "../src/core/trails";
import { World } from "../src/core/world";
import {
  afterTrail,
  buildSkiGraph,
  chooseBranch,
  chooseLift,
  chooseTrail,
  liftPoint,
  liftTrailStart,
  trailPoint,
  trailSeconds,
  type SkiGraph,
} from "../src/core/sim/skiNav";
import type { Skill } from "../src/core/sim/types";

/** tiny seeded RNG (mulberry32) */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const tan = (deg: number) => Math.tan((deg * Math.PI) / 180);
type S = { w: World; h: History };
function planeWorld(deg: number, extra: (x: number, z: number) => number = () => 0): S {
  const w = new World(777);
  w.money = 1e9;
  w.setMountain(mountainFrom((x, z) => Math.max(0, -z) * tan(deg) + extra(x, z)));
  return { w, h: new History() };
}
const line = (x: number, z0: number, z1: number, step = 10): P2[] => {
  const out: P2[] = [];
  for (let z = z0; z <= z1; z += step) out.push({ x, z });
  return out;
};
const run = (s: S, p: { cmd: unknown; issues: string[] }) => {
  if (!p.cmd) throw new Error("plan failed: " + p.issues.join("; "));
  expect(s.h.exec(s.w, p.cmd as never)).toBe(true);
};
const trailIds = (s: S) => [...s.w.trails.keys()];

/** One quad from the village edge to the top, and three runs signed green / blue / black from its top back to its base. */
function resort(): { s: S; g: SkiGraph; lift: string; green: string; blue: string; black: string } {
  const s = planeWorld(15);
  run(s, planLift(s.w, "quad", { x: 128, z: -30 }, { x: 128, z: -600 }));
  const ratings = ["green", "blue", "black"] as const;
  [112, 128, 144].forEach((x, i) => {
    run(s, planTrail(s.w, line(x, -590, -50), { width: 20 }));
    run(s, planTrailSettings(s.w, trailIds(s)[i], { rating: ratings[i] }));
  });
  const [green, blue, black] = trailIds(s);
  return { s, g: buildSkiGraph(s.w), lift: [...s.w.lifts.keys()][0], green, blue, black };
}

describe("ski graph", () => {
  it("links lift top to its runs, run ends to the lift base, and the base to the village", () => {
    const { s, g, lift, green, blue, black } = resort();
    const l = g.lifts.get(lift)!;
    expect(l.kind).toBe("chair");
    expect(l.capacity).toBe(catalog.lift("quad").capacity);
    expect(l.rideTime).toBeGreaterThan(l.slopeLength / catalog.lift("quad").speed);
    expect(l.trails.map((x) => x.trail).sort()).toEqual([green, blue, black].sort());
    expect(l.walk).toBe(true);
    expect(l.reachable).toBe(true);
    expect(l.walkFrom!.z).toBeGreaterThanOrEqual(0);
    expect(l.walkFrom!.z).toBeLessThan(2);
    expect(liftTrailStart(g, lift, green)).toBe(0);
    expect([green, blue, black].map((id) => g.trails.get(id)!.rating)).toEqual([0, 1, 2]);
    for (const id of [green, blue, black]) {
      const t = g.trails.get(id)!;
      expect(t.next.lifts).toEqual([lift]);
      expect(t.next.village).toBeNull(); // ends at z = -50: the lift, not the village
      expect(t.from).toEqual([lift]);
      expect(t.length).toBeCloseTo(540, 3);
    }
    expect(g.nodes.has(`lift:${lift}:top`)).toBe(true);
    expect(g.version).toBe(s.w.placesVersion);
  });

  it("chains, merges into the village, and branches (the M5 three-run network)", () => {
    const prof = (z: number) => {
      const d = Math.max(0, -z);
      return Math.min(d, 250) * tan(10) + Math.max(0, Math.min(d, 450) - 250) * tan(20) + Math.max(0, d - 450) * tan(30);
    };
    const s: S = { w: new World(5), h: new History() };
    s.w.money = 1e9;
    s.w.setMountain(mountainFrom((_x, z) => prof(z)));
    run(s, planLift(s.w, "quad", { x: 128, z: -30 }, { x: 128, z: -700 }));
    run(s, planTrail(s.w, line(160, -690, -460), { width: 20 }));
    run(s, planTrail(s.w, line(160, -460, -260), { width: 20 }));
    run(s, planTrail(s.w, line(160, -260, -20), { width: 20 }));
    run(s, planTrail(s.w, [{ x: 160, z: -400 }, { x: 240, z: -330 }, { x: 240, z: -30 }], { width: 20 })); // branch off the blue
    const [black, blue, green, branch] = trailIds(s);
    const g = buildSkiGraph(s.w);
    expect(g.trails.get(black)!.rating).toBe(2);
    expect(g.trails.get(black)!.next.trails).toEqual([{ trail: blue, d: 0 }]);
    expect(g.trails.get(green)!.next.village).not.toBeNull();
    const br = g.trails.get(blue)!.branches;
    expect(br.length).toBe(1);
    expect(br[0].trail).toBe(branch);
    expect(br[0].at).toBeCloseTo(60, 0);
    // an expert at the end of the black always carries on down the blue (the only way out)
    const r = mulberry32(3);
    for (let i = 0; i < 50; i++) expect(afterTrail(g, black, 3, r)).toEqual({ k: "trail", trail: blue, d: 0 });
    // the green ends at the village and next to the lift base: both happen
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(afterTrail(g, green, 2, r).k);
    expect(seen).toEqual(new Set(["lift", "village"]));
    // branches are only offered when the skier passes the fork
    expect(chooseBranch(g, blue, 0, 30, 1, () => 0)).toBeNull();
    expect(chooseBranch(g, blue, 50, 70, 1, () => 0)).toEqual({ trail: branch, d: 0 });
    expect(chooseBranch(g, blue, 50, 70, 1, () => 0.99)).toBeNull();
  });
});

describe("choices by skill", () => {
  it("beginners never get a black (or blue); experts prefer the black", () => {
    const { g, lift, green, black } = resort();
    const r = mulberry32(42);
    for (let i = 0; i < 500; i++) expect(chooseTrail(g, lift, 0, r)).toBe(green);
    const counts: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) {
      const t = chooseTrail(g, lift, 1, r)!;
      expect(t).not.toBe(black);
      counts[t] = (counts[t] ?? 0) + 1;
    }
    const ex: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) {
      const t = chooseTrail(g, lift, 2, r)!;
      ex[t] = (ex[t] ?? 0) + 1;
    }
    expect(ex[black]).toBeGreaterThan(600);
    expect(Math.max(...Object.values(ex))).toBe(ex[black]);
    const dbl: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) {
      const t = chooseTrail(g, lift, 3, r)!;
      dbl[t] = (dbl[t] ?? 0) + 1;
    }
    expect(Math.max(...Object.values(dbl))).toBe(dbl[black]);
  });

  it("chooseLift: null with no lifts, avoids, walk access from the village, and the run-end lift", () => {
    const empty = planeWorld(15);
    expect(chooseLift(buildSkiGraph(empty.w), 1, null, mulberry32(1), [])).toBeNull();
    const { g, lift, green, black } = resort();
    expect(chooseLift(g, 0, null, mulberry32(1), [])).toBe(lift);
    expect(chooseLift(g, 3, { x: 128, z: -40 }, mulberry32(1), [])).toBe(lift);
    expect(chooseLift(g, 2, null, mulberry32(1), [lift])).toBeNull();
    expect(afterTrail(g, black, 2, mulberry32(9))).toEqual({ k: "lift", lift });
    expect(afterTrail(g, green, 0, mulberry32(9))).toEqual({ k: "lift", lift });
  });

  it("a carpet with no trail is for beginners only (they slide back down)", () => {
    const s = planeWorld(8);
    run(s, planLift(s.w, "carpet", { x: 128, z: -20 }, { x: 128, z: -120 }));
    const g = buildSkiGraph(s.w);
    const id = [...s.w.lifts.keys()][0];
    expect(g.lifts.get(id)!.kind).toBe("carpet");
    expect(chooseLift(g, 0, null, mulberry32(5), [])).toBe(id);
    expect(chooseLift(g, 2, null, mulberry32(5), [])).toBeNull();
    expect(chooseTrail(g, id, 0, mulberry32(5))).toBeNull();
  });
});

describe("positions and timing", () => {
  it("trailPoint runs from the top to the end; lanes stay inside the width", () => {
    const { s, g, blue } = resort();
    const t = s.w.trails.get(blue)!;
    const top = t.points[0],
      end = t.points[t.points.length - 1];
    const L = g.trails.get(blue)!.length;
    const p0 = trailPoint(g, blue, 0, 0);
    expect(p0.x).toBeCloseTo(top.x, 5);
    expect(p0.z).toBeCloseTo(top.z, 5);
    expect(p0.y).toBeCloseTo(s.w.heightAt(top.x, top.z), 3);
    expect(p0.heading).toBeCloseTo(0, 5); // heading down the trail toward +z
    const p1 = trailPoint(g, blue, L, 0);
    expect(p1.x).toBeCloseTo(end.x, 5);
    expect(p1.z).toBeCloseTo(end.z, 5);
    expect(p1.y).toBeCloseTo(s.w.heightAt(end.x, end.z), 3);
    expect(trailPoint(g, blue, L + 100, 0)).toEqual(p1); // clamped
    const mid = trailPoint(g, blue, L / 2, 0);
    expect(mid.y).toBeLessThan(p0.y);
    expect(mid.y).toBeGreaterThan(p1.y);
    const side = trailPoint(g, blue, L / 2, 1);
    expect(Math.abs(side.x - mid.x)).toBeGreaterThan(5);
    expect(Math.abs(side.x - mid.x)).toBeLessThanOrEqual(t.width / 2);
    expect(side.y).toBeCloseTo(s.w.heightAt(side.x, side.z), 3);
  });

  it("liftPoint t=0/1 are the base and top stations, riding above the snow", () => {
    const { s, g, lift } = resort();
    const l = s.w.lifts.get(lift)!;
    const a = liftPoint(g, lift, 0),
      b = liftPoint(g, lift, 1);
    // riders are on the up-line cable, g.lifts.get(lift).arm metres to the side of the centreline
    const arm = g.lifts.get(lift)!.arm;
    expect(Math.hypot(a.x - l.base.x, a.z - l.base.z)).toBeCloseTo(arm, 5);
    expect(Math.hypot(b.x - l.top.x, b.z - l.top.z)).toBeCloseTo(arm, 5);
    expect(a.y).toBeGreaterThanOrEqual(s.w.heightAt(l.base.x, l.base.z));
    expect(a.y - s.w.heightAt(l.base.x, l.base.z)).toBeLessThan(5);
    expect(b.y).toBeGreaterThan(a.y);
    expect(Math.abs(Math.abs(a.heading) - Math.PI)).toBeLessThan(1e-6); // riding uphill = toward -z
    for (let t = 0.05; t < 1; t += 0.05) {
      const p = liftPoint(g, lift, t);
      expect(p.y).toBeGreaterThan(s.w.heightAt(p.x, p.z));
    }
  });

  it("trailSeconds uses the skier's speed", () => {
    const { g, green } = resort();
    const L = g.trails.get(green)!.length;
    for (const k of [0, 1, 2, 3] as Skill[]) expect(trailSeconds(g, green, k, catalog)).toBeCloseTo(L / catalog.guests.skiSpeed[k], 6);
    expect(trailSeconds(g, green, 3, catalog)).toBeLessThan(trailSeconds(g, green, 0, catalog));
  });
});

describe("determinism", () => {
  it("the same seed gives the same day on the mountain", () => {
    const { g } = resort();
    const day = (seed: number) => {
      const r = mulberry32(seed);
      const out: string[] = [];
      for (let i = 0; i < 40; i++) {
        const skill = (i % 4) as Skill;
        const lift = chooseLift(g, skill, i % 2 ? null : { x: 128, z: -40 }, r, []);
        if (!lift) continue;
        const trail = chooseTrail(g, lift, skill, r);
        out.push(`${lift}/${trail}/${trail ? JSON.stringify(afterTrail(g, trail, skill, r)) : "-"}`);
      }
      return out;
    };
    expect(day(7)).toEqual(day(7));
    expect(day(7)).not.toEqual(day(8));
    expect(JSON.stringify([...buildSkiGraph(resort().s.w).trails.values()].map((t) => t.samples.length))).toBe(
      JSON.stringify([...g.trails.values()].map((t) => t.samples.length)),
    );
  });
});
