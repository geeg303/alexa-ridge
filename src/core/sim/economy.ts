// Economy (DESIGN.md 10.4): daily running costs and the ledger helpers. Income is booked by the sim as guests pay.
import { villageBusinesses } from "../businesses";
import { liftRunsIn, type SeasonKind } from "../season";
import { GROUND } from "../terrain";
import { trailKind, trailStats } from "../trails";
import type { World } from "../world";
import type { DayLedger } from "./types";

export function book(l: DayLedger, side: "income" | "costs", cat: string, amount: number): void {
  if (!amount) return;
  l[side][cat] = (l[side][cat] ?? 0) + amount;
}

export function net(l: DayLedger): number {
  const sum = (r: Record<string, number>) => Object.values(r).reduce((t, v) => t + v, 0);
  return sum(l.income) - sum(l.costs);
}

export interface DailyCosts {
  wages: number;
  lifts: number;
  buildings: number;
  snowmaking: number;
  grooming: number;
  paths: number;
  /** M9 summer */
  trailCrew?: number;
  lake?: number;
}

/** What one operating day costs: staff wages for the hours each business is open, lift operating cost, floor upkeep,
 *  snowmaking and grooming per trail, heated-path upkeep. */
export function dailyCosts(world: World, season: SeasonKind = "winter"): DailyCosts {
  const eco = world.catalog.economy;
  const out: DailyCosts = { wages: 0, lifts: 0, buildings: 0, snowmaking: 0, grooming: 0, paths: 0 };
  if (season === "summer") {
    out.trailCrew = 0;
    out.lake = 0;
  }
  for (const b of villageBusinesses(world).businesses) {
    if (b.def.season && b.def.season !== season) continue; // closed for the season: no staff on the payroll
    const hours = Math.max(0, b.settings.close - b.settings.open);
    for (const [role, n] of Object.entries(b.settings.staff)) out.wages += n * world.catalog.role(role).wage * (hours / 8);
  }
  for (const l of world.lifts.values()) if (liftRunsIn(world.catalog.lift(l.def), season)) out.lifts += world.catalog.lift(l.def).upkeep;
  let floor = 0;
  for (const _ of world.floors.keys()) floor++;
  out.buildings = Math.round((floor / 4) * eco.upkeep.perFloorM2);
  for (const t of world.trails.values()) {
    const kind = trailKind(t);
    if (season === "summer") {
      if (kind !== "ski") out.trailCrew! += trailStats(world, t).length * eco.summer.trailCrewPerM;
      continue;
    }
    if (kind !== "ski") continue;
    const st = trailStats(world, t);
    if (t.snow) out.snowmaking += st.guns * eco.upkeep.snowGunPerDay;
    if (t.groom) out.grooming += st.area * world.catalog.trails.costs.groomPerM2;
  }
  if (season === "summer") {
    let water = 0;
    for (const g of world.terrain.ground) if (g === GROUND.water) water++;
    out.lake = water * eco.summer.lakeUpkeepPerTile;
  }
  for (const id of world.paths.values()) out.paths += world.catalog.path(id).upkeep ?? 0;
  for (const k of Object.keys(out) as (keyof DailyCosts)[]) out[k] = Math.round(out[k] ?? 0);
  return out;
}
