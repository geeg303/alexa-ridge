// M9 UI helpers for the summer season: calendar text, report picking and year totals, ledger labels, trail and lift
// facts by season, and the "Your first summer" tutorial flag. Pure functions over public data; the only Game use is
// through its public members (type import only, so tests can load this file without Three.js).
import type { BusinessDef, TrailData, WeatherData } from "../core/catalog";
import { bizInSeason, liftCarriesBikes, liftRunsIn, seasonLabel, seasonOf } from "../core/season";
import type { Guest, Season, SeasonKind, SeasonReport, SimState, TrailWet } from "../core/sim/types";
import { trailKind, type Trail, type TrailKind } from "../core/trails";
import type { World } from "../core/world";
import type { Game } from "./engine";

// ------------------------------------------------------------------ calendar
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The calendar (start "MM-DD", length, month names) of the season a state is in. */
export function seasonCalendar(weather: Pick<WeatherData, "season" | "summer">, season?: { kind?: SeasonKind; year?: number; day?: number } | null): { start: string; length: number; months: string[] } {
  return season?.kind === "summer" && weather.summer?.season ? weather.summer.season : weather.season;
}
/** Month names for the season a state is in (winter: Dec..Mar, summer: Jun..Sep). */
export function seasonMonths(weather: Pick<WeatherData, "season" | "summer">, season?: { kind?: SeasonKind; year?: number; day?: number } | null): string[] {
  return seasonCalendar(weather, season).months;
}

/** Month and day of a season day. Real month lengths, no leap years. `months` names the months from the opening month on. */
export function calendarDay(season: Pick<Season, "kind" | "start" | "day">, months?: string[]): { month: string; day: number } {
  const fallback = season.kind === "summer" ? "06-15" : "12-01";
  const [mm, dd] = (season.start || fallback).split("-").map((x) => parseInt(x, 10));
  const startM = clamp((mm || 12) - 1, 0, 11);
  let m = startM;
  let d = clamp(dd || 1, 1, MONTH_DAYS[m]) + Math.max(0, (season.day || 1) - 1);
  while (d > MONTH_DAYS[m]) {
    d -= MONTH_DAYS[m];
    m = (m + 1) % 12;
  }
  const idx = (m - startM + 12) % 12;
  // the month list must start at the opening month; otherwise use the standard names
  const ok = months && months.length && months[0] === MONTHS[startM];
  return { month: (ok ? months![idx] : undefined) ?? MONTHS[m], day: d };
}

/** "Jun 20, Summer 2" / "Dec 1, Winter 1". */
export function seasonDateText(season: Pick<Season, "kind" | "start" | "day" | "year">, months?: string[]): string {
  const c = calendarDay(season, months);
  return `${c.month} ${c.day}, ${seasonLabel({ kind: season.kind, year: season.year || 1 })}`;
}
/** Strip the ", Winter 2" part. */
export const shortDate = (text: string) => text.replace(/, (Winter|Summer|Season) \d+$/, "");

// ------------------------------------------------------------------ reports
export const reportKind = (r: Pick<SeasonReport, "kind">): SeasonKind => r.kind ?? "winter";

/** The report the end-of-season card shows: `year` and kind (absent = winter). */
export function pickReport(reports: SeasonReport[] | undefined, year: number | null | undefined, kind?: SeasonKind): SeasonReport | undefined {
  if (year == null || !reports) return undefined;
  const k = kind ?? "winter";
  for (let i = reports.length - 1; i >= 0; i--) if (reports[i].year === year && reportKind(reports[i]) === k) return reports[i];
  return undefined;
}

/** Stable key / testid part for a report: "2-summer". */
export const reportKey = (r: Pick<SeasonReport, "year" | "kind">) => `${r.year}-${reportKind(r)}`;

export interface YearTotal {
  year: number;
  winter?: SeasonReport;
  summer?: SeasonReport;
  net: number;
  guests: number;
  income: number;
  costs: number;
  /** includes the running season (not finished yet) */
  partial: boolean;
}
const sumRec = (r: Record<string, number> | undefined) => (r ? Object.values(r).reduce((t, v) => t + (v || 0), 0) : 0);

/** Totals per year (winter + summer of the same year), oldest first. `running` (seasonSoFar) counts if given. */
export function yearTotals(reports: SeasonReport[] | undefined, running?: SeasonReport | null, runningKind?: SeasonKind): YearTotal[] {
  const by = new Map<number, YearTotal>();
  const add = (r: SeasonReport, kind: SeasonKind, partial: boolean) => {
    const y = by.get(r.year) ?? { year: r.year, net: 0, guests: 0, income: 0, costs: 0, partial: false };
    if (y[kind]) return; // a finished report wins over the running copy
    y[kind] = r;
    const inc = sumRec(r.income);
    const cost = sumRec(r.costs);
    y.income += inc;
    y.costs += cost;
    y.net += typeof r.net === "number" ? r.net : inc - cost;
    y.guests += r.guests || 0;
    y.partial ||= partial;
    by.set(r.year, y);
  };
  for (const r of reports ?? []) add(r, reportKind(r), false);
  if (running) add(running, running.kind ?? runningKind ?? "winter", true);
  return [...by.values()].sort((a, b) => a.year - b.year);
}

// ------------------------------------------------------------------ ledger labels
export const INCOME_LABELS: Record<string, string> = {
  tickets: "Lift tickets",
  passes: "Season passes",
  "bike park": "Bike park tickets",
  sightseeing: "Sightseeing rides",
  "summer passes": "Summer passes",
  rentals: "Rentals",
  "bike rentals": "Bike rentals",
  lake: "Lake (boats, swim, fishing)",
  food: "Food & drink",
  retail: "Retail",
  rooms: "Rooms",
  spa: "Spa",
  activities: "Activities",
  parking: "Parking",
};
export const COST_LABELS: Record<string, string> = {
  wages: "Wages",
  lifts: "Lift operation",
  maintenance: "Lift maintenance",
  repairs: "Repairs",
  buildings: "Building upkeep",
  snowmaking: "Snowmaking",
  grooming: "Grooming",
  avalanche: "Avalanche control",
  "trail crew": "Trail crew",
  lake: "Lake upkeep",
  utilities: "Utilities",
  "off-season": "Off-season upkeep",
};
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const incomeLabel = (k: string) => INCOME_LABELS[k] ?? cap(k);
export const costLabel = (k: string) => COST_LABELS[k] ?? cap(k);

/** The usual ledger lines of a season (shown even when zero on the Money tab). */
export function incomeKeys(season: SeasonKind): string[] {
  return season === "summer"
    ? ["bike park", "sightseeing", "summer passes", "bike rentals", "lake", "food", "retail", "rooms", "spa", "activities", "parking"]
    : ["tickets", "rentals", "food", "retail", "rooms", "spa", "activities", "parking"];
}
export function costKeys(season: SeasonKind): string[] {
  return season === "summer" ? ["wages", "lifts", "buildings", "trail crew", "lake", "utilities"] : ["wages", "lifts", "buildings", "snowmaking", "grooming", "utilities"];
}

// ------------------------------------------------------------------ trails and lifts
export const KIND_ICON: Record<TrailKind, string> = { ski: "🎿", hike: "🥾", bike: "🚵" };
export const KIND_NAME: Record<TrailKind, string> = { ski: "Ski run", hike: "Hiking trail", bike: "Bike trail" };

/** Widths the trail tool offers for a kind. */
export function trailWidths(trails: Pick<TrailData, "widths" | "bike" | "hike">, kind: TrailKind): number[] {
  return kind === "ski" ? trails.widths : trails[kind]?.widths ?? trails.widths;
}

/** Conditions-board status of a trail in a season. */
export function trailSeasonStatus(
  t: Pick<Trail, "kind" | "closed">,
  season: SeasonKind,
  wet?: TrailWet,
): { cls: "run" | "slow" | "closed"; text: string; wet: number | null } {
  const k = trailKind(t);
  if (season === "summer" && k === "ski") return { cls: "closed", text: "Closed for summer", wet: null };
  if (season === "winter" && k !== "ski") return { cls: "closed", text: "Closed for winter", wet: null };
  const w = wet ? Math.round(wet.wet) : null;
  if (k === "ski") return { cls: t.closed ? "closed" : "run", text: t.closed ? "Closed by you" : "Open", wet: null };
  const why = wet?.closed ?? (t.closed ? "closed by you" : null);
  if (why) return { cls: "closed", text: why === "too muddy" ? "Too muddy" : why === "closed by you" ? "Closed by you" : `Closed: ${why}`, wet: w };
  if (w !== null && w >= 40) return { cls: "slow", text: "Open · wet", wet: w };
  return { cls: "run", text: "Open", wet: w };
}

/** Summer facts of a lift def for the panels. */
export function liftSummerText(def: Parameters<typeof liftRunsIn>[0]): { runs: boolean; bikes: boolean; text: string } {
  const runs = liftRunsIn(def, "summer");
  const bikes = liftCarriesBikes(def);
  return { runs, bikes, text: !runs ? "Closed in summer" : bikes ? "Runs in summer · Carries bikes" : "Runs in summer (sightseeing, no bikes)" };
}

// ------------------------------------------------------------------ businesses
/** "Summer only" / "Winter only" (null = all year), and whether it's closed right now for the season. */
export function bizSeasonNote(def: Pick<BusinessDef, "season">, season: SeasonKind): { label: string | null; closed: boolean } {
  return { label: def.season === "summer" ? "Summer only" : def.season === "winter" ? "Winter only" : null, closed: !bizInSeason(def, season) };
}

// ------------------------------------------------------------------ guest text context
export interface ActivityCtx {
  season?: SeasonKind;
  trailKind?: (id: string) => TrailKind;
  /** is the lift a magic carpet (sliding down it is the beginner loop, not sightseeing) */
  carpet?: (id: string) => boolean;
}
/** Activity-text context from a world. */
export function activityCtx(world: Pick<World, "sim" | "trails" | "lifts" | "catalog">): ActivityCtx {
  return {
    season: seasonOf(world.sim),
    trailKind: (id) => {
      const t = world.trails.get(id);
      return t ? trailKind(t) : "ski";
    },
    carpet: (id) => {
      const l = world.lifts.get(id);
      return !!l && world.catalog.lifts.find((d) => d.id === l.def)?.kind === "carpet";
    },
  };
}
/** Summer wording for a guest's activity, or null to use the winter text. */
export function summerActivity(g: Pick<Guest, "act">, trailName: (id: string) => string, liftName: (id: string) => string, ctx?: ActivityCtx): string | null {
  const a = g.act;
  if (a.k === "hike") return `${a.dir < 0 ? "Hiking up" : "Hiking down"} ${trailName(a.trail)}`;
  if (a.k === "ski" && ctx?.trailKind?.(a.trail) === "bike") return `Riding ${trailName(a.trail)}`;
  if (a.k === "slide" && ctx?.season === "summer" && !ctx.carpet?.(a.lift)) return `Riding down ${liftName(a.lift)}`;
  if (a.k === "ride" && ctx?.season === "summer") return `Riding up ${liftName(a.lift)}`;
  return null;
}

// ------------------------------------------------------------------ ops defaults
export interface SummerOps {
  summer: boolean;
  summerHours: [number, number];
  bikePass: number;
  sightseeing: number;
  summerPass: number;
}
export function summerOps(ops: Partial<SummerOps> | undefined, weather: Pick<WeatherData, "summer">): SummerOps {
  const p = weather.summer.prices;
  return {
    summer: ops?.summer ?? true,
    summerHours: ops?.summerHours ?? [9, 17],
    bikePass: ops?.bikePass ?? p.bikePass[0],
    sightseeing: ops?.sightseeing ?? p.sightseeing[0],
    summerPass: ops?.summerPass ?? p.summerPass[0],
  };
}

// ------------------------------------------------------------------ tutorial flag
/** Should the "Your first summer" tips start (summer is open and they haven't been shown yet)? */
export function summerTutorialDue(sim: Pick<SimState, "season" | "summerTutorialDone"> | null | undefined): boolean {
  return seasonOf(sim) === "summer" && !sim?.summerTutorialDone;
}
/** Remember that the summer tips were shown (saved with the game). */
export function markSummerTutorialDone(game: Pick<Game, "world">): void {
  if (game.world.sim) game.world.sim.summerTutorialDone = true;
}

/** Does any placed object provide a capability (e.g. "beach")? */
export { hasObjectProviding as hasCapability } from "../core/tutorial";
