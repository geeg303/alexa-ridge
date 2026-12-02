// The M8 reference scene (DESIGN.md goal: "60 fps for a village of about 30 built lots and about 500 guests"):
// 30 lots each with a furnished starter building, the demo ski area plus two more lifts, and the sim fast-forwarded
// to a busy late morning. No test-framework imports, so the browser perf test can load it through Vite.
import { planPlaceBlueprint, STARTERS } from "../core/blueprints";
import type { History } from "../core/commands";
import { planLift } from "../core/lifts";
import { newSim, Sim } from "../core/sim/sim";
import { planTrail, type P2 } from "../core/trails";
import type { World } from "../core/world";
import { buildDemoResort } from "./demoResort";

export function buildReferenceScene(w: World, h: History, opts: { lots?: number; guests?: number; sim?: Sim } = {}): { built: number; errors: string[]; sim: Sim } {
  const want = opts.lots ?? 30;
  w.money = 1e9;
  const { lx, errors } = buildDemoResort(w, h);
  let built = 4; // the demo resort's café, hotel, rental and tickets
  const run = (what: string, p: { cmd: unknown; issues: string[] }) => {
    if (!p.cmd || !h.exec(w, p.cmd as never)) {
      errors.push(`${what}: ${p.issues.join("; ") || "failed"}`);
      return false;
    }
    return true;
  };
  // more lots, biggest blueprint that fits each
  const free = w.lots.filter((l) => !l.owned).sort((a, b) => a.y - b.y || a.x - b.x);
  const bps = [...STARTERS].sort((a, b) => b.w * b.h - a.w * a.h);
  let i = 0;
  for (const l of free) {
    if (built >= want) break;
    l.owned = true;
    const fits = bps.filter((b) => b.w + 4 <= l.w && b.h + 4 <= l.h);
    if (!fits.length) continue;
    const bp = fits[i++ % fits.length];
    if (run(`lot ${l.id} ${bp.id}`, planPlaceBlueprint(w, l.id, bp, l.x + 2, l.y + 2, 0))) built++;
  }
  // a bigger ski area: a gondola and a T-bar with runs
  run("gondola", planLift(w, "gondola", { x: lx + 150, z: -40 }, { x: lx + 150, z: -560 }));
  run("tbar", planLift(w, "tbar", { x: lx - 120, z: -30 }, { x: lx - 120, z: -260 }));
  const line = (x: number, z0: number, z1: number): P2[] => {
    const out: P2[] = [];
    for (let z = z0; z <= z1; z += 10) out.push({ x, z });
    return out;
  };
  for (const dx of [-30, 30]) run("gondola run", planTrail(w, line(lx + 150 + dx, -550, -50), { width: 20 }));
  run("tbar run", planTrail(w, line(lx - 100, -250, -40), { width: 30 }));
  w.flush();
  // guests: fast-forward a busy day to late morning
  const sim = opts.sim ?? new Sim(w, w.sim ?? newSim(w, 500));
  const target = opts.guests ?? 500;
  sim.run(1); // the morning: weather, today's arrivals
  // top up today's arrivals so the target number is here by late morning (spread over the next ~2 game hours)
  const extra = Math.max(0, target + 40 - sim.state.pending.length);
  for (let k = 0; k < extra; k++) sim.state.pending.push([sim.state.tick + 1 + Math.floor((k / extra) * 1200), "day"]);
  sim.state.pending.sort((a, b) => a[0] - b[0]);
  let guard = 0;
  while (sim.state.guests.filter((g) => g.act.k !== "gone").length < target && guard++ < 3000) sim.run(1);
  sim.run(200);
  return { built, errors, sim };
}
