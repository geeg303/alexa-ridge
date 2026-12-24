// M9 summer resort for tests, e2e and dev URLs: the M6 demo resort plus a detachable quad that carries bikes, two bike
// trails and a hiking trail from the village to the top of the quad, and the starter lake. No test-framework imports.
import type { History } from "../core/commands";
import { addStarterLake, starterLakeSpot } from "../core/lake";
import { planPlaceObject } from "../core/objects";
import { planPaths, tileRect } from "../core/paths";
import { COMMONS } from "../core/world";
import { planLift } from "../core/lifts";
import { planTrail, planTrailSettings, type P2 } from "../core/trails";
import type { World } from "../core/world";
import { buildDemoResort } from "./demoResort";

export function buildSummerResort(w: World, h: History): { lx: number; bx: number; errors: string[] } {
  const { lx, errors } = buildDemoResort(w, h);
  const run = (what: string, p: { cmd: unknown; issues: string[] }) => {
    if (!p.cmd || !h.exec(w, p.cmd as never)) errors.push(`${what}: ${p.issues.join("; ") || "failed"}`);
  };
  const newest = (before: Set<string>) => [...w.trails.keys()].find((k) => !before.has(k));
  const bx = lx + 140;
  run("bike lift", planLift(w, "detach4", { x: bx, z: -30 }, { x: bx, z: -420 }));
  const wiggle = (x0: number, amp: number, z0 = -405, z1 = -45): P2[] => {
    const out: P2[] = [{ x: bx, z: -416 }]; // start at the lift's top station
    for (let z = z0; z <= z1; z += 8) out.push({ x: x0 + Math.sin(z / 37) * amp, z });
    return out;
  };
  const path = (x0: number, amp: number, z0: number, z1: number): P2[] => {
    const out: P2[] = [];
    for (let z = z0; z <= z1; z += 8) out.push({ x: x0 + Math.sin(z / 37) * amp, z });
    return out;
  };
  let before = new Set(w.trails.keys());
  run("easy bike trail", planTrail(w, wiggle(bx - 30, 22), { width: 3, kind: "bike" }));
  const easy = newest(before);
  if (easy) run("sign easy", planTrailSettings(w, easy, { features: ["berms"] }));
  before = new Set(w.trails.keys());
  run("jump trail", planTrail(w, wiggle(bx + 30, 12), { width: 3, kind: "bike" }));
  const jumps = newest(before);
  if (jumps) run("sign jumps", planTrailSettings(w, jumps, { features: ["berms", "jumps"] }));
  // a hiking trail from the village up beside the quad's runs to its top station
  run("hike", planTrail(w, path(lx + 70, 15, -395, -20), { width: 2, kind: "hike" }));
  addStarterLake(w);
  // the lake: a beach on the sandy south shore with a path to it, and a swim dock out on the water
  const spot = starterLakeSpot(w, 9, 6, true);
  if (spot) {
    const by = spot.cy + spot.ry; // the sand
    run("beach", planPlaceObject(w, COMMONS, "beach-sand-patch", 0, spot.cx - 2, by, 0));
    run("beach path", planPaths(w, tileRect({ x: spot.cx - 3, y: by }, { x: spot.cx - 3, y: by + 6 }), "path-plaza"));
    run("swim dock", planPlaceObject(w, COMMONS, "swim-dock-floating", 0, spot.cx + 3, spot.cy, 0));
  }
  return { lx, bx, errors };
}
