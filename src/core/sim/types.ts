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
  rooms?: number; // lodging rooms occupied that night
  rating?: number; // resort rating at the end of the day
  complaints: Record<string, number>;
  praise: Record<string, number>;
}

export interface SimState {
  day: number; // 1-based
  tick: number; // ticks since the day opened (tickSeconds each)
  speed: 0 | 1 | 3 | 10;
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
}

/** Minute of the day (0..1440) for a sim state. */
export function minuteOf(s: Pick<SimState, "tick">, open: number, tickSeconds: number): number {
  return open + (s.tick * tickSeconds) / 60;
}

export function emptyLedger(day: number): DayLedger {
  return { day, income: {}, costs: {}, arrivals: 0, lodgers: 0, departed: 0, satSum: 0, peak: 0, rides: 0, complaints: {}, praise: {} };
}
