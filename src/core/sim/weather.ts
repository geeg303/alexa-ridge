// Weather, snow and operations (DESIGN.md 9 and 10.1): a daily Markov weather model with temperatures and snowfall,
// a season calendar, snow depth and surface per trail (snowfall, settling, melt, snowmaking, grooming), avalanche risk
// on steep trails after storms, wind/storm lift closures, and lift wear and breakdowns. Pure functions over SimState
// pieces and the world; all randomness comes through the sim's Rng.
import type { WeatherData } from "../catalog";
import { trailStats } from "../trails";
import type { World } from "../world";
import type { Rng } from "./rng";
import type { SkiGraph } from "./skiNav";
import type { LiftOps, Ops, Season, SeasonReport, SnowSurface, TrailSnow, WeatherDay, WeatherKind } from "./types";

const KINDS: WeatherKind[] = ["clear", "cloudy", "snow", "storm", "warm"];
const MONTH_DAYS: Record<string, number> = { Jan: 31, Feb: 28, Mar: 31, Apr: 30, May: 31, Jun: 30, Jul: 31, Aug: 31, Sep: 30, Oct: 31, Nov: 30, Dec: 31 };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Calendar month and day-of-month for a day of the season. */
export function seasonDate(season: Pick<Season, "start" | "day">): { month: string; day: number } {
  const [mm, dd] = season.start.split("-").map(Number);
  let m = mm - 1,
    d = dd + season.day - 1;
  while (d > MONTH_DAYS[MONTHS[m]]) {
    d -= MONTH_DAYS[MONTHS[m]];
    m = (m + 1) % 12;
  }
  return { month: MONTHS[m], day: d };
}

export function defaultOps(w: WeatherData): Ops {
  return { maintenance: 1, avalancheControl: true, seasonPass: w.seasonPass.default, snowmaking: true };
}

/** Tomorrow's weather from today's (Markov step), with temperatures for the month (warming through March). */
export function rollWeather(w: WeatherData, rng: Rng, prev: WeatherKind, season: Pick<Season, "start" | "day" | "length">): WeatherDay {
  const row = w.transitions[prev];
  const kind = KINDS[Math.max(0, rng.weighted(KINDS.map((k) => row[k] ?? 0)))];
  const { month } = seasonDate(season);
  const [lo, hi] = w.monthTemp[month] ?? w.monthTemp[w.season.months[w.season.months.length - 1]];
  // late season warms gradually on top of the monthly range (spring melt)
  const late = Math.max(0, season.day - season.length * 0.7) * w.springWarming;
  let tempHigh = rng.range(lo, hi) + late,
    tempLow = tempHigh - rng.range(5, 10);
  if (kind === "warm") (tempHigh += w.warmBonus), (tempLow += w.warmBonus * 0.6);
  if (kind === "snow" || kind === "storm") tempHigh = Math.min(tempHigh, rng.range(-6, 0));
  tempHigh = Math.round(tempHigh);
  tempLow = Math.round(tempLow);
  const sf = w.snowfall[kind];
  const snowfall = sf && tempLow < 1 ? Math.round(rng.range(sf[0], sf[1])) : 0;
  const [w0, w1] = w.wind[kind];
  return { kind, tempHigh, tempLow, snowfall, wind: Math.round(rng.range(w0, w1)) };
}

export function firstWeather(w: WeatherData, rng: Rng, season: Season): WeatherDay {
  return rollWeather(w, rng, "cloudy", season);
}

/** Trail steepness and gun counts are expensive to compute; cache per trail object. */
const statCache = new WeakMap<object, { p90: number; guns: number; length: number }>();
export function trailInfo(world: World, id: string): { p90: number; guns: number; length: number } {
  const t = world.trails.get(id)!;
  let s = statCache.get(t);
  if (!s) {
    const st = trailStats(world, t);
    s = { p90: st.p90, guns: st.guns, length: st.length };
    statCache.set(t, s);
  }
  return s;
}

export function newTrailSnow(w: WeatherData): TrailSnow {
  return { depth: w.snow.startBase, fresh: 0, surface: "packed", risk: 0, closed: null };
}

export interface MorningResult {
  snowmakingGuns: number; // gun-nights run overnight (cost)
  controlled: number; // trails blasted by ski patrol this morning (cost)
  closures: number; // trails closed today
  alerts: { text: string; bad: boolean; kind: "weather" | "avalanche" | "lift" }[];
}

/** Overnight and morning: new snow, melt, snowmaking, grooming, surface, avalanche risk, closures. Mutates `snow`. */
export function morningSnow(world: World, w: WeatherData, snow: Record<string, TrailSnow>, today: WeatherDay, yesterday: WeatherDay | null, ops: Ops): MorningResult {
  const res: MorningResult = { snowmakingGuns: 0, controlled: 0, closures: 0, alerts: [] };
  const S = w.snow,
    A = w.avalanche;
  const ids = [...world.trails.keys()].sort();
  for (const id of Object.keys(snow)) if (!world.trails.has(id)) delete snow[id];
  let blasted = 0;
  for (const id of ids) {
    const t = world.trails.get(id)!;
    const s = (snow[id] ??= newTrailSnow(w));
    const info = trailInfo(world, id);
    // last night: snowfall, settling of yesterday's fresh snow, melting on warm days
    s.depth = Math.max(0, s.depth - s.fresh * S.settle);
    s.fresh = s.fresh * (1 - S.settle) + today.snowfall;
    s.depth += today.snowfall;
    const thawed = (yesterday?.tempHigh ?? -5) > 0;
    if (yesterday && yesterday.tempHigh > 0) s.depth = Math.max(0, s.depth - yesterday.tempHigh * S.meltPerDegree);
    if (t.snow && ops.snowmaking && today.tempLow <= S.snowmakingMaxTemp) {
      s.depth += S.snowmakingPerGunNight;
      res.snowmakingGuns += info.guns;
    }
    // surface for the day
    let surface: SnowSurface;
    if (t.groom && !t.glade) {
      s.fresh = 0; // groomed into the base
      surface = today.tempHigh > 3 ? "slush" : thawed && today.tempLow < -2 ? "icy" : "groomed";
      if (surface === "icy" && t.groom) surface = "packed"; // snowcats break up the crust
    } else surface = s.fresh >= 10 ? "powder" : today.tempHigh > 3 ? "slush" : thawed && S.icyAfterThaw && today.tempLow < -2 ? "icy" : "packed";
    if (s.depth < S.minDepth) surface = "bare";
    s.surface = surface;
    // avalanche risk: steep trails load up with new snow and slowly stabilise
    const steep = Math.max(0, info.p90 - A.minSlope);
    s.risk = Math.min(1, s.risk * A.decay + today.snowfall * A.perCm * (steep > 0 ? 1 + steep / 10 : 0));
    // closures
    s.closed = null;
    if (surface === "bare") s.closed = "thin snow";
    else if (s.risk >= A.closeAt) {
      if (ops.avalancheControl) {
        s.closed = "avalanche control until 11:00";
        res.controlled++;
        blasted++;
      } else s.closed = "avalanche risk";
    } else if (t.closed) s.closed = "closed by you";
    if (s.closed) res.closures++;
  }
  if (today.snowfall >= w.powderDay) res.alerts.push({ kind: "weather", text: `Powder day! ${today.snowfall} cm of new snow overnight.`, bad: false });
  if (blasted) res.alerts.push({ kind: "avalanche", text: `Ski patrol is doing avalanche control on ${blasted} run${blasted > 1 ? "s" : ""}; they open at 11:00.`, bad: false });
  const risky = ids.filter((id) => snow[id].closed === "avalanche risk").length;
  if (risky) res.alerts.push({ kind: "avalanche", text: `${risky} run${risky > 1 ? "s" : ""} closed for avalanche risk (avalanche control is off).`, bad: true });
  const thin = ids.filter((id) => snow[id].closed === "thin snow").length;
  if (thin) res.alerts.push({ kind: "weather", text: `${thin} run${thin > 1 ? "s" : ""} closed: the snow is too thin.`, bad: true });
  return res;
}

/** Reopen trails after avalanche control (call when the clock passes avalanche.openAt). */
export function finishControl(snow: Record<string, TrailSnow>): number {
  let n = 0;
  for (const s of Object.values(snow))
    if (s.closed?.startsWith("avalanche control")) {
      s.closed = null;
      s.risk = Math.min(s.risk, 0.1);
      n++;
    }
  return n;
}

/** Which lifts weather closes today: storms close the upper mountain, high wind closes exposed chairs and gondolas. */
export function weatherClosures(graph: SkiGraph, w: WeatherData, today: WeatherDay): Map<string, string> {
  const out = new Map<string, string>();
  const tops = [...graph.lifts.values()].map((l) => l.topY);
  const lo = Math.min(0, ...graph.lifts.size ? [Math.min(...[...graph.lifts.values()].map((l) => l.baseY))] : [0]);
  const hi = Math.max(lo + 1, ...tops);
  for (const l of graph.lifts.values()) {
    const upper = (l.topY - lo) / (hi - lo) >= w.stormUpperLifts && l.kind !== "carpet";
    if (today.kind === "storm" && upper) out.set(l.id, "storm");
    else if (today.wind >= w.windClose && (l.kind === "chair" || l.kind === "gondola")) out.set(l.id, "high wind");
  }
  return out;
}

export function newLiftOps(year: number): LiftOps {
  return { built: year, condition: 100, broken: null, closed: null, breakdowns: 0, downtime: 0 };
}

/** Chance that a running lift breaks down during one tick. */
export function breakdownChance(w: WeatherData, ops: Ops, lo: LiftOps, ageSeasons: number, tickSeconds: number): number {
  const B = w.breakdowns;
  const perHour = B.basePerHour[ops.maintenance] * (1 + B.ageFactorPerSeason * ageSeasons) * (1 + (100 - lo.condition) / 50);
  return (perHour * tickSeconds) / 3600;
}

/** Overnight wear and maintenance. */
export function nightlyLiftCare(w: WeatherData, ops: Ops, lo: LiftOps): void {
  const B = w.breakdowns;
  lo.condition = Math.max(0, Math.min(100, lo.condition - B.conditionLossPerDay[ops.maintenance] + B.conditionGainPerNight[ops.maintenance]));
}

/** How many season passes sell before a season, from the star rating and the price. */
export function passBuyers(w: WeatherData, rating: number, price: number): number {
  const P = w.seasonPass;
  return Math.max(0, Math.round((P.baseBuyers + P.perStar * rating) * Math.pow(P.fairAt / Math.max(1, price), P.elasticity)));
}

export function emptySeasonReport(year: number, rating: number, passHolders: number): SeasonReport {
  return {
    year,
    days: 0,
    guests: 0,
    passHolders,
    income: {},
    costs: {},
    net: 0,
    bestDay: null,
    worstDay: null,
    startRating: rating,
    endRating: rating,
    avgSatisfaction: 0,
    powderDays: 0,
    stormDays: 0,
    snowfall: 0,
    breakdowns: 0,
    avalancheClosures: 0,
    complaints: {},
    praise: {},
  };
}

/** The ski graph guests choose from today: closed runs and stopped lifts removed (geometry still comes from the full graph). */
export function filterGraph(g: SkiGraph, closedTrails: Set<string>, closedLifts: Set<string>): SkiGraph {
  if (!closedTrails.size && !closedLifts.size) return g;
  const okT = (id: string) => g.trails.has(id) && !closedTrails.has(id);
  const okL = (id: string) => g.lifts.has(id) && !closedLifts.has(id);
  const lifts = new Map([...g.lifts].filter(([id]) => okL(id)).map(([id, l]) => [id, { ...l, trails: l.trails.filter((t) => okT(t.trail)) }]));
  const trails = new Map(
    [...g.trails]
      .filter(([id]) => okT(id))
      .map(([id, t]) => [
        id,
        {
          ...t,
          next: { lifts: t.next.lifts.filter(okL), trails: t.next.trails.filter((x) => okT(x.trail)), village: t.next.village },
          branches: t.branches.filter((b) => okT(b.trail)),
          from: t.from.filter(okL),
        },
      ]),
  );
  return { ...g, lifts, trails };
}
