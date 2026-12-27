// Shared test setup for M6: a small working resort on the default village.
import { expect } from "vitest";
import { planPlaceBlueprint, STARTERS } from "../src/core/blueprints";
import { History } from "../src/core/commands";
import { planLift } from "../src/core/lifts";
import { mountainFrom } from "../src/core/mountain";
import { planTrail, planTrailSettings, type P2 } from "../src/core/trails";
import { World } from "../src/core/world";

const tan = (d: number) => Math.tan((d * Math.PI) / 180);
const line = (x: number, z0: number, z1: number, step = 10): P2[] => {
  const out: P2[] = [];
  for (let z = z0; z <= z1; z += step) out.push({ x, z });
  return out;
};
/** A run from a lift's top station (top.x, z0) that fans out to its own line at x. */
const fan = (top: number, x: number, z0: number, z1: number): P2[] =>
  x === top ? line(x, z0, z1) : [{ x: top + Math.sign(x - top) * 6, z: z0 }, ...line(x, z0 + 30, z1)];

export type S = { w: World; h: History };
export const run = (s: S, p: { cmd: unknown; issues: string[] }) => {
  if (!p.cmd) throw new Error("plan failed: " + p.issues.join("; "));
  expect(s.h.exec(s.w, p.cmd as never)).toBe(true);
};

/** A small working resort on the default village with a 15-degree mountain. */
export function resort(seed = 4321, opts: { lifts?: boolean } = {}): S & { lx: number } {
  const w = new World(seed);
  w.money = 10_000_000;
  w.setMountain(mountainFrom((_x, z) => Math.max(0, -z) * tan(15)));
  const s = { w, h: new History() };
  const lots = w.lots.filter((l) => l.owned);
  // buy two more neighbouring lots so four starters fit
  for (const l of [...w.lots].sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (lots.length >= 4) break;
    if (!l.owned) {
      l.owned = true;
      lots.push(l);
    }
  }
  const bps = ["starter-hotel", "starter-cafe", "starter-rental", "starter-tickets"];
  bps.forEach((id, i) => {
    const l = lots[i];
    run(s, planPlaceBlueprint(w, l.id, STARTERS.find((b) => b.id === id)!, l.x + 2, l.y + 2, 0));
  });
  const lx = Math.round(lots[0].x + lots[0].w / 2);
  if (opts.lifts !== false) {
    run(s, planLift(w, "quad", { x: lx, z: -30 }, { x: lx, z: -500 }));
    const ratings = ["green", "blue", "black"] as const;
    [-40, 0, 40].forEach((dx, i) => {
      run(s, planTrail(w, fan(lx, lx + dx, -490, -40), { width: 20 }));
      const id = [...w.trails.keys()][i];
      run(s, planTrailSettings(w, id, { rating: ratings[i] }));
    });
  }
  return { ...s, lx };
}

