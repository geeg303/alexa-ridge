// Shared simulation types (DESIGN.md section 10). This file is the contract between the sim (sim.ts), the ski
// navigation (skiNav.ts), the guest renderer (render/guests.ts) and the UI (ui/resort.tsx). Plain JSON-able data only:
// the whole SimState is saved with the game.
import type { NeedId } from "../catalog";

export type ArchetypeId = "family" | "beginner" | "intermediate" | "expert" | "luxury" | "budget";
export type Skill = 0 | 1 | 2 | 3; // the hardest rating they ski: 0 green, 1 blue, 2 black, 3 double black
export type Needs = Record<NeedId, number>; // each 0..100, 100 = fully satisfied

/** What a guest is doing right now. */
export type Activity =
  /** walking through the village/buildings toward a nav goal (see sim.ts goal keys) */
  | { k: "walk"; goal: string; label: string; then: Intent }
  /** using a place: eating, shopping, sleeping... until tick `until` */
  | { k: "use"; place: string; service: string; until: number }
  /** walking across open snow between the village edge and a lift base / trail end (straight line) */
  | { k: "mwalk"; from: { x: number; z: number }; to: { x: number; z: number }; t: number; then: Intent }
  | { k: "queue"; lift: string; since: number }
  /** riding a lift, t = 0 at the bottom .. 1 at the top */
  | { k: "ride"; lift: string; t: number }
  /** skiing a trail, d = metres along its centreline from the top; lane = -1..1 across the width */
  | { k: "ski"; trail: string; d: number; lane: number }
  /** carpet with no trail: sliding back down the carpet line, t = 1 at the top .. 0 at the bottom */
  | { k: "slide"; lift: string; t: number }
  | { k: "idle"; until: number }
  | { k: "sleep" }
  | { k: "gone" };

/** Why a guest is heading somewhere (resolved when they arrive). */
export type Intent =
  | { k: "use"; place: string; service: string }
  | { k: "lift"; lift: string }
  | { k: "room" }
  | { k: "leave" }
  | { k: "none" };

export interface Thought {
  t: number; // day * 1440 + minute
  text: string;
  mood: -1 | 0 | 1;
}

export interface Guest {
  id: number;
  name: string;
  arch: ArchetypeId;
  skill: Skill;
  budget: 0 | 1 | 2;
  /** day visitors leave in the evening; lodgers sleep in their room and stay `nightsLeft` more nights */
  stay: { kind: "day" } | { kind: "lodging"; place: string; room: string; nightsLeft: number; checkedIn: boolean };
  needs: Needs;
  sat: number; // 0..100 running satisfaction
  spent: number;
  ticket: boolean;
  gear: boolean; // has skis (own or rented)
  arrived: { x: number; y: number }; // where they came in (parking / shuttle / entrance), and leave from
  act: Activity;
  /** position: ground/building nav node when in the village (mountain: -1) */
  node: number;
  /** world position (metres) and level; on the mountain level is null and the renderer follows the lift/trail */
  x: number;
  z: number;
  level: number | null;
  /** position at the start of this tick (the renderer interpolates between px,pz and x,z) */
  px?: number;
  pz?: number;
  /** minute of the day a day visitor heads home */
  leaveAt?: number;
  runs: number;
  thoughts: Thought[]; // newest last, at most 6
  /** things this guest won't try again today (place ids / lift ids they found useless) */
  avoid: string[];
  /** complaint/praise topics already counted for this guest today */
  tallied?: string[];
}

export interface LiftState {
  queue: number[]; // guest ids, front first
  board: number; // fractional boarding credit
  riders: number;
  rides: number; // today
}

export interface DayLedger {
  day: number;
  income: Record<string, number>; // tickets, rentals, food, retail, rooms, spa, activities, parking
  costs: Record<string, number>; // wages, lifts, buildings, snowmaking, grooming, utilities
  arrivals: number; // day visitors who came
  lodgers: number; // lodging guests who stayed the night
  departed: number;
  satSum: number; // sum of departing guests' satisfaction (avg = satSum / departed)
  peak: number; // most guests at once
  rides: number;
  /** M7: the day's weather and snow (copied from SimState.weather at the end of the day) */
  weather?: WeatherKind;
  tempHigh?: number;
  snowfall?: number; // cm of new snow that day
  breakdowns?: number;
  closures?: number; // trails closed for avalanche risk or thin snow
  rooms?: number; // lodging rooms occupied that night
  rating?: number; // resort rating at the end of the day
  complaints: Record<string, number>;
  praise: Record<string, number>;
}

// ---------------------------------------------------------------- M7: weather, snow, operations, seasons
export type WeatherKind = "clear" | "cloudy" | "snow" | "storm" | "warm";
export interface WeatherDay {
  kind: WeatherKind;
  tempHigh: number; // deg C
  tempLow: number; // overnight before this day
  snowfall: number; // cm falling during the night before + the day
  wind: number; // km/h, gusts close exposed lifts above data/weather.json windClose
}
/** Snow surface on a trail, best to worst for skiing. */
export type SnowSurface = "powder" | "groomed" | "packed" | "icy" | "slush" | "bare";
export interface TrailSnow {
  depth: number; // cm base
  fresh: number; // cm of ungroomed new snow on top
  surface: SnowSurface;
  /** 0..1 avalanche risk (steep trails after heavy snow); >= weather.avalanche.closeAt closes the trail until controlled */
  risk: number;
  /** why it's closed today (null = open); set each morning: "thin snow", "avalanche risk", "storm", or the player closed it */
  closed: string | null;
}
export interface LiftOps {
  built: number; // season (year) it was first seen; age = seasons since
  condition: number; // 0..100, falls with use, maintenance budget restores it
  /** broken down: back in service at this tick (same day), with the reason shown */
  broken: { until: number; why: string; since?: number } | null;
  /** closed today by weather (wind / storm on upper lifts), null = running */
  closed: string | null;
  breakdowns: number; // this season
  downtime: number; // minutes out of service this season
}
export interface Ops {
  maintenance: 0 | 1 | 2; // low / normal / high: lift breakdown chance and repair speed, daily cost
  avalancheControl: boolean; // ski patrol blasts risky slopes each morning (costs per trail, opens by 11:00)
  seasonPass: number; // price; passes are sold before the season starts
  snowmaking: boolean; // run the guns overnight when it's cold enough
}
export interface SeasonReport {
  year: number;
  days: number;
  guests: number; // day visits + lodger nights
  passHolders: number;
  income: Record<string, number>;
  costs: Record<string, number>;
  net: number;
  bestDay: { day: number; net: number } | null;
  worstDay: { day: number; net: number } | null;
  startRating: number;
  endRating: number;
  avgSatisfaction: number; // 0..100
  powderDays: number;
  stormDays: number;
  snowfall: number; // cm total
  breakdowns: number;
  avalancheClosures: number; // trail-days
  complaints: Record<string, number>; // season totals
  praise: Record<string, number>;
  satSum?: number; // internal: for avgSatisfaction
  departed?: number;
}
/** Something worth telling the player (shown as a toast and in the report feed). */
export interface Alert {
  t: number; // day * 1440 + minute
  kind: "weather" | "lift" | "avalanche" | "money" | "season" | "info";
  text: string;
  bad: boolean;
}
export interface Season {
  year: number; // 1-based season number
  day: number; // 1-based day of the season (SimState.day keeps counting across seasons)
  length: number; // days (data/weather.json season.length)
  start: string; // "MM-DD" opening date
}

export interface SimState {
  day: number; // 1-based
  tick: number; // ticks since the day opened (tickSeconds each)
  speed: 0 | 1 | 3 | 10 | 100; // 100 = fast-forward (as fast as the computer can go)
  rng: number; // RNG state (see rng.ts)
  rating: number; // 0..5 stars
  nextGuest: number;
  guests: Guest[];
  lifts: Record<string, LiftState>;
  /** occupants per place id (people using it right now) */
  using: Record<string, number>;
  /** booked lodging rooms: room id -> guest ids */
  booked: Record<string, number[]>;
  /** arrivals still to come today: [tick, kind] sorted by tick */
  pending: [number, "day" | "lodging"][];
  today: DayLedger;
  history: DayLedger[]; // finished days, newest last, at most 60
  // ---- M7 (optional so older saves load; sim.ts fills them in)
  season?: Season;
  weather?: WeatherDay; // today
  forecast?: WeatherDay[]; // the next 3 days (the RNG for them is already drawn, so the forecast is exact)
  snow?: Record<string, TrailSnow>; // by trail id
  liftOps?: Record<string, LiftOps>; // by lift id
  ops?: Ops;
  passHolders?: number; // season pass holders this season (they ski without buying tickets)
  reports?: SeasonReport[]; // finished seasons, newest last
  alerts?: Alert[]; // newest last, at most 40
  /** set when a season just ended: the UI shows its report until the player dismisses it */
  showReport?: number | null; // season year
  seasonSoFar?: SeasonReport; // the running season's totals (finalised into reports[] at its end)
  debtDays?: number;
  /** today's running costs per category, paid a slice per tick (saved so a loaded game pays the same) */
  dayCosts?: Record<string, number>; // days in a row below the bank's debt limit
}

/** Minute of the day (0..1440) for a sim state. */
export function minuteOf(s: Pick<SimState, "tick">, open: number, tickSeconds: number): number {
  return open + (s.tick * tickSeconds) / 60;
}

export function emptyLedger(day: number): DayLedger {
  return { day, income: {}, costs: {}, arrivals: 0, lodgers: 0, departed: 0, satSum: 0, peak: 0, rides: 0, complaints: {}, praise: {} };
}
