// A small working resort on the default map (used by the M6 browser test, importable through Vite, and by unit tests):
// café + hotel on the first starter lot, rental + ticket office on the second, a quad chair with three runs signed
// green / blue / black, and a magic carpet for beginners. No test-framework imports here.
import { planPlaceBlueprint, STARTERS } from "../core/blueprints";
import type { History } from "../core/commands";
import { planLift } from "../core/lifts";
import { planTrail, planTrailSettings, type P2 } from "../core/trails";
import type { World } from "../core/world";

export function buildDemoResort(w: World, h: History, opts: { lifts?: boolean } = {}): { lx: number; errors: string[] } {
  const errors: string[] = [];
  const run = (what: string, p: { cmd: unknown; issues: string[] }) => {
    if (!p.cmd || !h.exec(w, p.cmd as never)) errors.push(`${what}: ${p.issues.join("; ") || "failed"}`);
  };
  const [a, b] = w.lots.filter((l) => l.owned).sort((p, q) => p.id - q.id);
  const bp = (id: string) => STARTERS.find((s) => s.id === id)!;
  run("café", planPlaceBlueprint(w, a.id, bp("starter-cafe"), a.x + 2, a.y + 2, 0));
  run("hotel", planPlaceBlueprint(w, a.id, bp("starter-hotel"), a.x + 15, a.y + 2, 0));
  run("rental", planPlaceBlueprint(w, b.id, bp("starter-rental"), b.x + 3, b.y + 2, 0));
  run("tickets", planPlaceBlueprint(w, b.id, bp("starter-tickets"), b.x + 5, b.y + 14, 0));
  const lx = Math.round(a.x + 10);
  if (opts.lifts !== false) {
    run("chair", planLift(w, "quad", { x: lx, z: -30 }, { x: lx, z: -400 }));
    // every run starts at the chair's top station (M9.5: the side runs used to start 40 m away, unconnected), then
    // fans out to its own line down
    const line = (x: number): P2[] => {
      const out: P2[] = [{ x: lx + Math.sign(x - lx) * 6, z: -390 }];
      for (let z = x === lx ? -380 : -360; z <= -40; z += 10) out.push({ x, z });
      return out;
    };
    (["green", "blue", "black"] as const).forEach((rating, i) => {
      const before = new Set(w.trails.keys());
      run(`${rating} run`, planTrail(w, line(lx - 40 + i * 40), { width: 20 }));
      const id = [...w.trails.keys()].find((k) => !before.has(k));
      if (id) run(`sign ${rating}`, planTrailSettings(w, id, { rating }));
    });
    run("carpet", planLift(w, "carpet", { x: lx + 80, z: -20 }, { x: lx + 80, z: -110 }));
  }
  return { lx, errors };
}
