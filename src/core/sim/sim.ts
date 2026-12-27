// The resort simulation (DESIGN.md section 10): guests arrive, walk the village, buy tickets and rent gear, ski,
// eat, warm up, shop, sleep in lodging and go home; every payment and every day's running costs move the money.
// Pure and deterministic: all state lives in SimState (saved with the game), all randomness comes from its seeded RNG,
// and the caches here (nav graph, flow fields, places, ski graph) are rebuilt from the world when it changes.
import type { NeedId } from "../catalog";
import type { World } from "../world";
import { book, dailyCosts } from "./economy";
import { hasFloor, Nav, nearestWalkable, nodeOf, type NavGraph } from "./nav";
import { buildPlaces, type Place, type Service } from "./places";
import { Rng } from "./rng";
import { afterTrail, buildSkiGraph, chooseBranch, chooseLift, chooseTrail, liftPoint, liftSuits, liftTrailStart, servedTrails, trailPoint, type SkiGraph } from "./skiNav";
import { breakdownChance, defaultOps, emptySeasonReport, filterGraph, finishControl, firstWeather, morningSnow, morningWet, newLiftOps, nightlyLiftCare, passBuyers, rollWeather, seasonCalendar, seasonDate, summerOps, summerPassBuyers, weatherClosures } from "./weather";
import { emptyLedger, type Activity, type ArchetypeId, type Guest, type Intent, type Needs, type SeasonKind, type SimState, type Skill, type SummerArchetypeId } from "./types";
import { buildHikes, hikePoint, hikeWeight, type Hike } from "./hikeNav";
import { bizInSeason, liftCarriesBikes, liftRunsIn } from "../season";
import { polyLength, samplePolyline, trailKind } from "../trails";

export const NEEDS: NeedId[] = ["energy", "hunger", "warmth", "fun", "bathroom", "shopping"];
/** Real-time ticks per second at each speed (1 tick = economy.tickSeconds of game time; 1x = 18 game seconds a second, a day in about 47 minutes). */
export const TICKS_PER_SECOND: Record<SimState["speed"], number> = { 0: 0, 1: 3, 3: 10, 10: 30, 100: 6000 };

/** How long using each service takes (game minutes) and which need it restores, and by how much. */
const USE: Record<Service, { min: [number, number]; need?: NeedId; gain: number; extra?: Partial<Record<NeedId, number>>; income: string }> = {
  ticket: { min: [2, 4], gain: 0, income: "tickets" },
  rental: { min: [5, 9], gain: 0, income: "rentals" },
  food: { min: [25, 45], need: "hunger", gain: 75, extra: { energy: 15, bathroom: -15 }, income: "food" },
  bar: { min: [30, 60], need: "fun", gain: 35, extra: { hunger: 20, energy: 10, bathroom: -20 }, income: "food" },
  shop: { min: [10, 25], need: "shopping", gain: 70, income: "retail" },
  spa: { min: [50, 80], need: "energy", gain: 60, extra: { warmth: 30, fun: 25 }, income: "spa" },
  play: { min: [20, 40], need: "fun", gain: 45, income: "activities" },
  park: { min: [25, 45], need: "fun", gain: 55, income: "activities" },
  warm: { min: [10, 20], need: "warmth", gain: 0, extra: { energy: 8 }, income: "other" },
  toilet: { min: [3, 5], need: "bathroom", gain: 100, income: "other" },
  checkin: { min: [3, 5], gain: 0, income: "rooms" },
  // M9 summer
  bikes: { min: [6, 10], gain: 0, income: "bike rentals" },
  lake: { min: [30, 70], need: "fun", gain: 40, extra: { warmth: 35, energy: -5 }, income: "lake" },
};

const clamp = (v: number, a = 0, b = 100) => Math.max(a, Math.min(b, v));
type Opt = { score: number; run: () => void };
type Want = (svc: Service, score: number, label?: string) => boolean;
/** Ledger categories for running costs (dailyCosts keys -> report categories). */
const COST_LABEL: Record<string, string> = { paths: "buildings", maintenance: "lifts", trailCrew: "trail crew" };

export function newSim(world: World, seed = world.seed): SimState {
  const st: SimState = {
    day: 1,
    tick: 0,
    speed: 0,
    rng: (seed ^ 0x9e3779b9) | 0,
    rating: world.catalog.economy.rating.start,
    nextGuest: 1,
    guests: [],
    lifts: {},
    using: {},
    booked: {},
    pending: [],
    today: emptyLedger(1),
    history: [],
  };
  return st;
}

interface Caches {
  places: Place[];
  byId: Map<string, Place>;
  ski: SkiGraph;
  version: number;
  exit: number;
  /** per nav node: 1 = indoors on the ground floor (a floored tile) */
  inside: Uint8Array;
  /** M9: hiking trails */
  hikes: Map<string, Hike>;
  /** M9: number of lake amenities (they bring summer visitors) */
  lakes: number;
}

export class Sim {
  readonly nav: Nav;
  private c: Caches | null = null;
  private rng: Rng;
  private acc = 0;
  private condV = 0; // bumps when closures change (weather, breakdowns, avalanche control)
  private openG: { key: string; g: SkiGraph } | null = null;
  /** guests by id, rebuilt lazily */
  private index = new Map<number, Guest>();
  constructor(readonly world: World, public state: SimState) {
    this.nav = new Nav(world, 48);
    this.rng = new Rng(state.rng);
    world.sim = state; // saved with the world
  }

  get eco() {
    return this.world.catalog.economy;
  }
  /** how far between the last tick and the next one (0..1), for smooth drawing */
  get frac(): number {
    return Math.max(0, Math.min(1, this.acc));
  }
  /** minute of the day */
  minute(): number {
    return this.eco.day.open + (this.state.tick * this.eco.tickSeconds) / 60;
  }
  graph(): NavGraph {
    return this.nav.graph();
  }
  caches(): Caches {
    const g = this.nav.graph();
    const v = this.world.placesVersion * 1e6 + this.world.navVersion;
    if (!this.c || this.c.version !== v) {
      const places = buildPlaces(this.world, g);
      const inside = new Uint8Array(g.count);
      for (let i = 0; i < g.count; i++) if (g.level[i] !== 0 || hasFloor(this.world, 0, g.x[i], g.y[i])) inside[i] = 1;
      const ski = buildSkiGraph(this.world);
      const lakes = places.filter((p) => p.services.includes("lake") && p.staff > 0).length;
      this.c = { places, byId: new Map(places.map((p) => [p.id, p])), ski, version: v, exit: this.findExit(g), inside, hikes: buildHikes(this.world, ski), lakes };
    }
    return this.c;
  }
  /** The season the resort is in (M9). */
  season(): SeasonKind {
    return this.state.season?.kind ?? "winter";
  }
  /** Today's ski graph for choices: closed runs and stopped lifts left out. In summer: the bike park (bike trails and
   *  lifts that carry bikes). */
  openSki(): SkiGraph {
    const c = this.caches();
    const summer = this.season() === "summer";
    const key = `${c.version}:${this.condV}:${summer ? "s" : "w"}`;
    if (!this.openG || this.openG.key !== key) {
      const s = this.state;
      const ct = new Set(Object.entries((summer ? s.wet : s.snow) ?? {}).filter(([, v]) => v.closed).map(([k]) => k));
      for (const t of this.world.trails.values()) if (t.closed || (summer ? trailKind(t) !== "bike" : trailKind(t) !== "ski")) ct.add(t.id);
      const cl = new Set(Object.entries(s.liftOps ?? {}).filter(([, v]) => v.closed || v.broken).map(([k]) => k));
      if (summer) for (const l of this.world.lifts.values()) if (!liftCarriesBikes(this.world.catalog.lift(l.def))) cl.add(l.id);
      this.openG = { key, g: filterGraph(c.ski, ct, cl) };
    }
    return this.openG.g;
  }
  /** M9: lifts running today for sightseeing (any summer lift that isn't stopped), reachable on foot from the village. */
  sightLifts(): string[] {
    const c = this.caches();
    const s = this.state;
    const out: string[] = [];
    for (const l of c.ski.lifts.values()) {
      const lo = s.liftOps?.[l.id];
      if (!l.walk || lo?.closed || lo?.broken) continue;
      if (!liftRunsIn(this.world.catalog.lift(this.world.lifts.get(l.id)!.def), "summer")) continue;
      out.push(l.id);
    }
    return out;
  }
  /** Lift opening hours today (minutes of the day): summer hours come from Operations. */
  liftHours(): [number, number] {
    if (this.season() !== "summer") return [this.eco.day.liftsOpen, this.eco.day.liftsClose];
    const h = this.state.ops?.summerHours ?? [9, 17];
    return [h[0] * 60, h[1] * 60];
  }
  private alert(kind: NonNullable<SimState["alerts"]>[number]["kind"], text: string, bad: boolean): void {
    const s = this.state;
    (s.alerts ??= []).push({ t: s.day * 1440 + Math.round(this.minute()), kind, text, bad });
    if (s.alerts.length > 40) s.alerts.shift();
  }
  places(): Place[] {
    return this.caches().places;
  }
  ski(): SkiGraph {
    return this.caches().ski;
  }
  guest(id: number): Guest | undefined {
    if (this.index.size !== this.state.guests.length) this.index = new Map(this.state.guests.map((g) => [g.id, g]));
    const g = this.index.get(id);
    if (g && g.id === id) return g;
    this.index = new Map(this.state.guests.map((x) => [x.id, x]));
    return this.index.get(id);
  }

  /** Village entrance: a street tile on the south edge (the road in), else the middle of the south edge. */
  private findExit(g: NavGraph): number {
    const n = g.n;
    for (let d = 0; d < n / 2; d++)
      for (const x of [Math.floor(n / 2) + d, Math.floor(n / 2) - d]) {
        const nd = nearestWalkable(g, 0, x, n - 1, 2);
        if (nd >= 0 && this.world.terrain.groundAt(x, n - 1) === 2) return nd;
      }
    return nearestWalkable(g, 0, n / 2, n - 1, 20);
  }

  /** Advance by real seconds at the current speed. Returns ticks run. */
  advance(dtSec: number, maxTicks = 200, budgetMs = 30): number {
    const per = TICKS_PER_SECOND[this.state.speed];
    if (!per) return 0;
    if (this.state.speed === 100) maxTicks = 4000; // fast-forward: as many as fit in the frame budget
    this.acc += dtSec * per;
    let n = 0;
    const t0 = Date.now();
    while (this.acc >= 1 && n < maxTicks) {
      this.step();
      this.acc -= 1;
      n++;
      if ((n & 63) === 0 && Date.now() - t0 > budgetMs) break; // keep the game responsive (doesn't change the outcome)
    }
    if (n >= maxTicks || this.acc > 2 * per) this.acc = Math.min(this.acc, 1);
    return n;
  }

  /** Run whole ticks (tests and fast-forward). */
  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.step();
  }

  /** Run until the given day starts (tests). */
  runDays(days: number): void {
    const target = this.state.day + days;
    let guard = 0;
    while (this.state.day < target && guard++ < 2e4 * days + 1e5) this.step();
  }

  // ---------------------------------------------------------------- one tick
  step(): void {
    const s = this.state;
    const eco = this.eco;
    if (s.tick === 0) this.startDay();
    const c = this.caches();
    const minute = this.minute();
    // arrivals
    while (s.pending.length && s.pending[0][0] <= s.tick) {
      const [, kind] = s.pending.shift()!;
      this.spawn(kind, c);
    }
    const hourly = s.tick % Math.round(3600 / eco.tickSeconds) === 0;
    for (const g of s.guests) {
      if (g.act.k === "gone") continue;
      if (hourly && g.avoid.length) g.avoid = []; // give places another chance every hour
      g.px = g.x;
      g.pz = g.z;
      this.decay(g, c);
      this.act(g, c, minute);
    }
    const [liftsOpen, liftsClose] = this.liftHours();
    if (s.weather?.kind === "thunder" && this.season() === "summer") this.lightning(minute, c);
    // lift boarding
    for (const [id, ls] of Object.entries(s.lifts)) {
      const lift = c.ski.lifts.get(id);
      if (!lift) {
        for (const gid of ls.queue) {
          const g = this.guest(gid);
          if (g) this.toVillage(g, c, g.x, g.z);
        }
        delete s.lifts[id];
        continue;
      }
      const lo = s.liftOps?.[id];
      if (lo?.broken && s.tick >= lo.broken.until) {
        lo.downtime += Math.round(((s.tick - (lo.broken.since ?? s.tick)) * eco.tickSeconds) / 60);
        lo.broken = null;
        this.condV++;
        this.alert("lift", `${lift.name} is running again.`, false);
      }
      if (lo?.closed || lo?.broken) {
        if (ls.queue.length)
          for (const gid of ls.queue.splice(0)) {
            const g = this.guest(gid);
            if (g) (this.think(g, `${lift.name} stopped (${lo.closed ?? "broken down"})`, -1, "lift breakdowns", lo.broken ? -5 : -2), (g.act = { k: "idle", until: s.tick }), this.toVillage(g, c, g.x, g.z));
          }
        continue;
      }
      const open = minute >= liftsOpen && minute < liftsClose;
      if (open && lo && ls.rides > 0) {
        const age = Math.max(0, (s.season?.year ?? 1) - lo.built);
        if (this.rng.chance(breakdownChance(this.world.catalog.weather, s.ops!, lo, age, eco.tickSeconds))) this.breakDown(id, lift.name, lo);
      }
      if (!open) {
        if (ls.queue.length && minute >= liftsClose)
          for (const gid of ls.queue.splice(0)) {
            const g = this.guest(gid);
            if (g) (this.think(g, `${lift.name} closed for the day`, 0), this.toVillage(g, c, g.x, g.z));
          }
        continue;
      }
      ls.board += (lift.capacity * eco.tickSeconds) / 3600;
      while (ls.board >= 1 && ls.queue.length) {
        ls.board -= 1;
        const g = this.guest(ls.queue.shift()!);
        if (!g || g.act.k !== "queue") continue;
        const waited = ((s.tick - g.act.since) * eco.tickSeconds) / 60;
        if (waited > 15) this.think(g, `Waited ${Math.round(waited)} minutes for ${lift.name}`, -1, "long lift lines", -6);
        g.act = { k: "ride", lift: id, t: 0 };
        ls.riders++;
        ls.rides++;
        s.today.rides++;
      }
      if (!ls.queue.length) ls.board = Math.min(ls.board, 1);
    }
    const W = this.world.catalog.weather;
    if (s.snow && minute < W.avalanche.openAt && this.minute() + (eco.tickSeconds / 60) >= W.avalanche.openAt) {
      const n = finishControl(s.snow);
      if (n) (this.condV++, this.alert("avalanche", `Avalanche control done: ${n} run${n > 1 ? "s" : ""} open.`, false));
    }
    // running costs are paid as the day goes (wages, lift power, upkeep), so the money ticks down between sales
    const dayTicks = ((eco.day.close - eco.day.open) * 60) / eco.tickSeconds;
    for (const [k, v] of Object.entries(s.dayCosts ?? {})) this.spend(COST_LABEL[k] ?? k, (v ?? 0) / dayTicks);
    const onSite = s.guests.reduce((t, g) => t + (g.act.k !== "gone" ? 1 : 0), 0);
    s.today.peak = Math.max(s.today.peak, onSite);
    s.tick++;
    if (this.minute() >= eco.day.close) this.endDay();
    s.rng = this.rng.state;
  }

  // ---------------------------------------------------------------- days
  private startDay(): void {
    const s = this.state;
    const eco = this.eco;
    const c = this.caches();
    s.today = emptyLedger(s.day);
    this.state.dayCosts = { ...dailyCosts(this.world, this.season()) } as Record<string, number>;
    s.using = {};
    for (const ls of Object.values(s.lifts)) (ls.queue = []), (ls.riders = 0), (ls.rides = 0), (ls.board = 0);
    const ticksAt = (min: number) => Math.round(((min - eco.day.open) * 60) / eco.tickSeconds);
    // lodgers wake up
    for (const g of s.guests) {
      if (g.stay.kind !== "lodging" || g.act.k !== "sleep") continue;
      g.stay.nightsLeft--;
      for (const k of NEEDS) if (k !== "fun" && k !== "shopping") g.needs[k] = clamp(this.rng.range(80, 100));
      g.runs = 0;
      g.avoid = [];
      g.tallied = [];
      g.act = { k: "idle", until: ticksAt(this.rng.range(eco.day.open, eco.day.open + 90)) };
      if (g.stay.nightsLeft <= 0) {
        // last day: free the room, ski the morning, leave after checkout
        delete s.booked[g.stay.room];
        g.stay = { kind: "day" };
        g.leaveAt = eco.lodging.checkout + this.rng.range(0, 300);
      }
    }
    const mult = this.morning();
    // day visitors
    const ar = eco.arrivals;
    let n: number;
    if (this.season() === "summer") {
      const A = eco.summer.arrivals;
      const lifts = [...this.world.lifts.values()].filter((l) => liftRunsIn(this.world.catalog.lift(l.def), "summer")).length;
      const trails = this.trailDraw("summer", lifts);
      n = (A.base + A.perStar * s.rating + A.perLift * lifts + A.perTrail * trails + A.perLake * Math.min(2, c.lakes)) * A.mult;
    } else {
      const lifts = c.ski.lifts.size,
        trails = this.trailDraw("winter", lifts);
      n = ar.base + ar.perStar * s.rating + (lifts ? ar.perLift * lifts + ar.perTrail * trails : ar.noSkiing);
    }
    n *= (1 + this.rng.range(-ar.jitter, ar.jitter)) * mult;
    n = Math.min(ar.maxGuests - s.guests.length, Math.round(n));
    const pend: [number, "day" | "lodging"][] = [];
    for (let i = 0; i < n; i++) pend.push([ticksAt(this.rng.range(ar.window[0], ar.window[1])), "day"]);
    // season pass holders (they don't buy tickets)
    const passVisits = Math.round((s.passHolders ?? 0) * this.world.catalog.weather.seasonPass.visitsPerDay * mult);
    for (let i = 0; i < passVisits && pend.length < ar.maxGuests; i++) pend.push([ticksAt(this.rng.range(ar.window[0], ar.window[1])), "pass" as never]);
    // lodging bookings
    const occ = Math.min(eco.lodging.maxOccupancy, eco.lodging.baseOccupancy + eco.lodging.perStar * s.rating);
    for (const p of c.places)
      for (const r of p.rooms) {
        if (s.booked[r.id]?.length || p.staff <= 0 || !this.rng.chance(occ)) continue;
        s.booked[r.id] = [];
        const people = Math.min(r.beds, this.rng.int(eco.lodging.guestsPerRoom[0], eco.lodging.guestsPerRoom[1]));
        for (let i = 0; i < people; i++) pend.push([ticksAt(this.rng.range(ar.window[0], ar.window[1] + 120)), `lodging|${p.id}|${r.id}` as never]);
      }
    pend.sort((a, b) => a[0] - b[0]);
    s.pending = pend;
  }

  /**
   * How many trails' worth of visitors the trail network draws (M9.5, against trail spam). Only runs a lift leads to
   * count (hiking trails always do); a run counts only for the ground no earlier run (by id) already covers, so
   * stacked copies add nothing; a run shorter than arrivals.trailFullLength counts in proportion; and past
   * trailSoftBase + trailSoftPerLift x lifts each extra trail adds less (square root). A normal resort (a handful of
   * separate real runs per lift) counts every run about in full.
   */
  trailDraw(season: SeasonKind, lifts: number): number {
    const ar = this.world.catalog.economy.arrivals;
    const ski = this.caches().ski;
    const served = servedTrails(ski);
    const CELL = 8; // m: centreline cells for the "new ground" share
    const covered = new Set<number>();
    let x = 0;
    for (const t of [...this.world.trails.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const k = trailKind(t);
      if (season === "summer" ? k === "ski" : k !== "ski") continue;
      if (k !== "hike" && !served.has(t.id)) continue;
      const len = ski.trails.get(t.id)?.length ?? polyLength(t.points);
      const own = new Set<number>();
      for (const p of ski.trails.get(t.id)?.samples ?? samplePolyline(t.points, 2)) own.add(Math.floor(p.x / CELL) * 4096 + Math.floor(p.z / CELL));
      let fresh = 0;
      for (const c of own) if (!covered.has(c)) (fresh++, covered.add(c));
      x += (own.size ? fresh / own.size : 0) * Math.min(1, len / ar.trailFullLength);
    }
    const soft = ar.trailSoftBase + ar.trailSoftPerLift * lifts;
    return x <= soft ? x : soft + Math.sqrt(x - soft);
  }

  private endDay(): void {
    const s = this.state;
    const c = this.caches();
    // everyone still out goes home or to bed
    for (const g of s.guests) {
      if (g.act.k === "gone" || g.act.k === "sleep") continue;
      if (g.stay.kind === "lodging") this.sleep(g, c);
      else this.depart(g);
    }
    // rooms: one night's price per occupied room
    const roomPrice = new Map<string, number>();
    for (const p of c.places) for (const r of p.rooms) roomPrice.set(r.id, p.price);
    let occupied = 0;
    for (const [room, ids] of Object.entries(s.booked)) {
      if (!ids.some((id) => this.guest(id)?.act.k === "sleep")) continue;
      occupied++;
      this.earn("rooms", roomPrice.get(room) ?? 0);
    }
    s.today.lodgers = s.guests.filter((g) => g.act.k === "sleep").length;
    s.today.rooms = occupied;
    s.today.rating = s.rating;
    this.closeDayM7();
    s.history.push(s.today);
    if (s.history.length > 130) s.history.shift();
    s.guests = s.guests.filter((g) => g.act.k !== "gone");
    for (const p of Object.keys(s.booked)) if (!s.booked[p].some((id) => this.guest(id))) delete s.booked[p];
    this.index.clear();
    s.day++;
    s.tick = 0;
    this.nextSeasonDay();
    this.world.touch("sim");
  }

  // ---------------------------------------------------------------- money
  private earn(cat: string, amount: number, g?: Guest): void {
    if (amount <= 0) return;
    book(this.state.today, "income", cat, amount);
    this.world.money += amount;
    if (g) g.spent += amount;
    this.world.touch("money");
  }
  private spend(cat: string, amount: number): void {
    if (amount <= 0) return;
    book(this.state.today, "costs", cat, amount);
    this.world.money -= amount;
    this.world.touch("money");
  }

  // ---------------------------------------------------------------- guests
  private spawn(kind: string, c: Caches): void {
    const s = this.state;
    const data = this.world.catalog.guests;
    const r = this.rng;
    const pool: { id: string; share: number; skill: number[]; budget: 0 | 1 | 2; gear: number }[] = this.season() === "summer" ? data.summer.archetypes : data.archetypes;
    const arch = pool[r.weighted(pool.map((a) => a.share))];
    const skill = Math.max(0, r.weighted(arch.skill)) as Skill;
    const needs = {} as Needs;
    for (const k of NEEDS) needs[k] = r.range(data.needs.start[k][0], data.needs.start[k][1]);
    const exit = c.exit;
    const g0 = this.graph();
    const id = s.nextGuest++;
    const lodging = kind.startsWith("lodging|") ? kind.split("|") : null;
    const pass = kind === "pass";
    const g: Guest = {
      id,
      name: `${r.pick(data.names)} ${r.pick(data.surnames)}`,
      arch: arch.id as ArchetypeId | SummerArchetypeId,
      skill,
      budget: arch.budget,
      stay: lodging ? { kind: "lodging", place: lodging[1], room: lodging[2], nightsLeft: r.int(this.eco.lodging.nights[0], this.eco.lodging.nights[1]), checkedIn: false } : { kind: "day" },
      needs,
      sat: 60,
      spent: 0,
      ticket: pass,
      gear: !r.chance(arch.gear),
      arrived: { x: g0.x[exit], y: g0.y[exit] },
      act: { k: "idle", until: s.tick },
      node: exit,
      x: g0.x[exit] + 0.5,
      z: g0.y[exit] + 0.5,
      px: g0.x[exit] + 0.5,
      pz: g0.y[exit] + 0.5,
      level: 0,
      runs: 0,
      thoughts: [],
      avoid: [],
      leaveAt: this.rng.range(this.eco.day.dayVisitorsLeave[0], this.eco.day.dayVisitorsLeave[1]),
    };
    if (g.stay.kind === "lodging") {
      (s.booked[g.stay.room] ??= []).push(id);
      s.today.lodgers++;
    } else s.today.arrivals++;
    if (this.season() === "summer") {
      const does = this.does(g);
      if (!does.includes("bike")) g.gear = true; // only riders need a bike
      this.think(g, g.stay.kind === "lodging" ? "Checking in for a few nights!" : pass ? "Summer pass day!" : does.includes("bike") ? "Here to ride the bike park" : does.includes("hike") ? "Here for a hike in the mountains" : "Here for a summer day out", 1);
    } else this.think(g, g.stay.kind === "lodging" ? "Checking in for a few nights!" : pass ? "Season pass day!" : "Here for a day on the mountain", 1);
    s.guests.push(g);
    this.index.set(id, g);
    if (exit < 0) this.depart(g);
  }

  private think(g: Guest, text: string, mood: -1 | 0 | 1, tally?: string, satDelta = 0): void {
    const t = this.state.day * 1440 + Math.round(this.minute());
    const last = g.thoughts[g.thoughts.length - 1];
    if (last && last.text === text && t - last.t < 120) return;
    g.thoughts.push({ t, text, mood });
    if (g.thoughts.length > 6) g.thoughts.shift();
    if (satDelta) g.sat = clamp(g.sat + satDelta);
    if (tally && !(g.tallied ??= []).includes(tally)) {
      // counted once per guest per day: the panels show how many guests felt this, not how often they said it
      g.tallied.push(tally);
      const book = mood < 0 ? this.state.today.complaints : this.state.today.praise;
      book[tally] = (book[tally] ?? 0) + 1;
    }
  }

  /** Per-tick need changes for each activity class and place (built once per weather kind; decay tables are data). */
  private rates: { key: string; table: Map<string, Float64Array> } | null = null;
  private rateTable(): Map<string, Float64Array> {
    const summer = this.season() === "summer";
    const kind = (this.state.weather?.kind ?? "none") + (summer ? ":s" : "");
    if (this.rates?.key === kind) return this.rates.table;
    const G = this.world.catalog.guests;
    const d = summer ? { ...G.needs.decayPerMinute, ...G.summer.decayPerMinute } : G.needs.decayPerMinute;
    const m = this.eco.tickSeconds / 60;
    const W = this.world.catalog.weather;
    // winter: cold outdoors (warmth); summer: heat, rain and storms wear on comfort (stored as warmth)
    const wd = !this.state.weather ? 1 : summer ? W.summer.comfortDecay[this.state.weather.kind] ?? 1 : W.kinds[this.state.weather.kind].warmthDecay;
    const table = new Map<string, Float64Array>();
    for (const cls of ["walk", "ski", "ride", "queue", "use", "idle"])
      for (const where of ["mountain", "inside", "village"]) {
        const a = new Float64Array(NEEDS.length);
        NEEDS.forEach((k, i) => {
          const r = d[k];
          let v = r!.all ?? (k === "warmth" ? r![where] : r![cls]) ?? 0;
          if (k === "warmth" && where !== "inside") v *= wd;
          a[i] = v * m;
        });
        table.set(cls + where, a);
      }
    this.rates = { key: kind, table };
    return table;
  }

  private decay(g: Guest, c: Caches): void {
    const a = g.act.k;
    if (a === "sleep") return;
    const cls = a === "walk" || a === "mwalk" ? "walk" : a === "ski" || a === "slide" || a === "hike" ? "ski" : a === "ride" ? "ride" : a === "queue" ? "queue" : a === "use" ? "use" : "idle";
    let where: string;
    if (g.level === null) where = "mountain";
    else if (a === "use") where = c.byId.get((g.act as { place: string }).place)?.biz.building ? "inside" : "village";
    else where = g.level !== 0 || (g.node >= 0 && c.inside[g.node] === 1) ? "inside" : "village";
    const r = this.rateTable().get(cls + where)!;
    const N = g.needs;
    let sum = 0,
      min = 100;
    for (let i = 0; i < NEEDS.length; i++) {
      const k = NEEDS[i];
      const v = Math.max(0, Math.min(100, N[k] - r[i]));
      N[k] = v;
      const met = Math.min(100, v * 1.25);
      sum += met;
      if (met < min) min = met;
    }
    // satisfaction drifts toward how well needs are met; the worst-met need weighs heavily
    const met = 0.6 * (sum / NEEDS.length) + 0.4 * min;
    g.sat = clamp(g.sat + (met - g.sat) * 0.002 * this.eco.tickSeconds);
  }

  // ---------------------------------------------------------------- acting
  private act(g: Guest, c: Caches, minute: number): void {
    const a = g.act;
    const eco = this.eco;
    const gd = this.world.catalog.guests;
    switch (a.k) {
      case "idle":
        if (this.state.tick >= a.until) this.decide(g, c, minute);
        return;
      case "use": {
        if (this.state.tick < a.until) return;
        this.finishUse(g, c, a.place, a.service as Service);
        this.decide(g, c, minute);
        return;
      }
      case "walk": {
        const gr = this.graph();
        const f = this.fieldFor(a.goal, c);
        if (!f || g.node < 0 || !isFinite(f.dist(g.node))) {
          this.think(g, `Can't find a way to ${a.label}`, -1, "can't get there", -5);
          g.avoid.push(a.goal);
          g.act = { k: "idle", until: this.state.tick + 2 };
          return;
        }
        let budget = gd.walkSpeed * eco.tickSeconds;
        let nx: number;
        while (budget > 0 && (nx = f.next(g.node)) >= 0) {
          budget -= f.dist(g.node) - f.dist(nx) || 1;
          g.node = nx;
        }
        g.x = gr.x[g.node] + 0.5;
        g.z = gr.y[g.node] + 0.5;
        g.level = gr.level[g.node];
        if (f.next(g.node) < 0) this.arrive(g, c, a.then, minute);
        return;
      }
      case "mwalk": {
        const len = Math.max(1, Math.hypot(a.to.x - a.from.x, a.to.z - a.from.z));
        a.t = Math.min(1, a.t + (gd.walkSpeed * eco.tickSeconds) / (len * (this.season() === "summer" ? gd.summer.grassPace : gd.pace.snow)));
        g.x = a.from.x + (a.to.x - a.from.x) * a.t;
        g.z = a.from.z + (a.to.z - a.from.z) * a.t;
        g.level = null;
        if (a.t >= 1) this.arrive(g, c, a.then, minute);
        return;
      }
      case "queue":
        return;
      case "ride": {
        const lift = c.ski.lifts.get(a.lift);
        if (!lift) return this.toVillage(g, c, g.x, g.z);
        a.t = Math.min(1, a.t + eco.tickSeconds / Math.max(10, lift.rideTime));
        const p = liftPoint(c.ski, a.lift, a.t);
        g.x = p.x;
        g.z = p.z;
        g.level = null;
        if (a.t >= 1) {
          const ls = this.state.lifts[a.lift];
          if (ls) ls.riders--;
          if (this.season() === "summer" && !this.does(g).includes("bike")) return this.summitSummer(g, c, a.lift, lift.name);
          const tr = chooseTrail(this.openSki(), a.lift, g.skill, () => this.rng.next());
          if (tr) {
            g.act = { k: "ski", trail: tr, d: liftTrailStart(c.ski, a.lift, tr), lane: this.rng.range(-0.8, 0.8) };
            const t = c.ski.trails.get(tr)!;
            this.surfaceThought(g, tr, t.name);
            if (t.rating === g.skill && this.rng.chance(0.25)) this.think(g, `Love ${t.name}, just my level`, 1, "great runs", 3);
            else if (t.rating < g.skill - 1 && this.rng.chance(0.2)) this.think(g, `Wish there were harder runs off ${lift.name}`, -1, "no runs for their level", -2);
          } else if (lift.kind === "carpet") g.act = { k: "slide", lift: a.lift, t: 1 };
          else {
            this.think(g, `No run I can ski from the top of ${lift.name}!`, -1, "no runs for their level", -8);
            g.avoid.push(a.lift);
            g.act = { k: "slide", lift: a.lift, t: 1 }; // download on the lift
          }
        }
        return;
      }
      case "slide": {
        const lift = c.ski.lifts.get(a.lift);
        if (!lift) return this.toVillage(g, c, g.x, g.z);
        a.t = Math.max(0, a.t - (gd.skiSpeed[0] * eco.tickSeconds) / Math.max(10, lift.length));
        const p = liftPoint(c.ski, a.lift, a.t);
        g.x = p.x + 3;
        g.z = p.z;
        if (a.t <= 0) {
          g.runs++;
          g.needs.fun = clamp(g.needs.fun + 6);
          if (this.season() === "summer") {
            // sightseers (and anyone downloading) ride once, then head back into the village
            this.state.today.sightseeing = (this.state.today.sightseeing ?? 0) + (lift.kind === "carpet" ? 0 : 1);
            return this.toVillage(g, c, g.x, g.z, lift.walkFrom ?? undefined);
          }
          this.afterRun(g, c, minute, { k: "lift", lift: a.lift }, lift.walkFrom ?? null);
        }
        return;
      }
      case "hike":
        return this.hikeStep(g, c, a);
      case "ski": {
        const t = c.ski.trails.get(a.trail);
        if (!t) return this.toVillage(g, c, g.x, g.z);
        const d0 = a.d;
        const speeds = this.season() === "summer" ? gd.summer.bikeSpeed : gd.skiSpeed;
        a.d = Math.min(t.length, a.d + speeds[g.skill] * eco.tickSeconds * this.rng.range(0.85, 1.15));
        a.lane = Math.max(-1, Math.min(1, a.lane + this.rng.range(-0.25, 0.25)));
        const br = chooseBranch(this.openSki(), a.trail, d0, a.d, g.skill, () => this.rng.next());
        if (br) {
          a.trail = br.trail;
          a.d = br.d;
        }
        const p = trailPoint(c.ski, a.trail, a.d, a.lane);
        g.x = p.x;
        g.z = p.z;
        g.level = null;
        const cur = c.ski.trails.get(a.trail)!;
        if (a.d >= cur.length) {
          g.runs++;
          if (this.season() === "summer") this.bikeLap(g, a.trail, cur.name);
          else if (g.runs === 1) this.think(g, "First run of the day!", 1);
          const nxt = afterTrail(this.openSki(), a.trail, g.skill, () => this.rng.next());
          this.afterRun(g, c, minute, nxt, cur.next.village);
        }
        return;
      }
      case "sleep":
      case "gone":
        return;
    }
  }

  // ---------------------------------------------------------------- M9: summer activities
  /** What a guest came for (summer archetypes' `does`; winter guests ski). */
  private does(g: Guest): string[] {
    const a = this.world.catalog.guests.summer.archetypes.find((x) => x.id === g.arch);
    return a ? a.does : ["ski"];
  }

  /** At the top of a summer lift (not riding a bike): hike down a trail from here, or enjoy the view and ride back down. */
  private summitSummer(g: Guest, c: Caches, liftId: string, liftName: string): void {
    if (this.does(g).includes("hike")) {
      const items = [...c.hikes.values()].filter((h) => h.fromLifts.includes(liftId) && !this.state.wet?.[h.id]?.closed && hikeWeight(h.rating, g.skill) > 0);
      if (items.length) {
        const h = items[Math.min(items.length - 1, Math.floor(this.rng.next() * items.length))];
        this.think(g, `Hiking down ${h.name} from the top of ${liftName}`, 1);
        g.act = { k: "hike", trail: h.id, d: 0, dir: 1, out: false };
        return;
      }
    }
    this.thinkOnce(g, `What a view from the top of ${liftName}!`, "great views", 3, 1);
    g.needs.fun = clamp(g.needs.fun + 15);
    g.act = { k: "slide", lift: liftId, t: 1 }; // ride back down
  }

  private hikeStep(g: Guest, c: Caches, a: Extract<Activity, { k: "hike" }>): void {
    const h = c.hikes.get(a.trail);
    if (!h) return this.toVillage(g, c, g.x, g.z);
    const speed = this.world.catalog.guests.summer.hikeSpeed * (a.dir < 0 ? 0.7 : 1.1) * (0.85 + 0.1 * g.skill);
    a.d = Math.max(0, Math.min(h.length, a.d + a.dir * speed * this.eco.tickSeconds * this.rng.range(0.9, 1.1)));
    const p = hikePoint(h, a.d, ((g.id % 7) - 3) / 3);
    g.x = p.x;
    g.z = p.z;
    g.level = null;
    const atEnd = a.dir < 0 ? a.d <= 0 : a.d >= h.length;
    if (!atEnd) return;
    if (a.out) {
      // the far end: a view, then back the way they came
      if (a.d <= 0) this.think(g, `Made it to the top of ${h.name}!`, 1, "great views", 4);
      else this.think(g, `Reached the end of ${h.name}`, 1);
      g.needs.fun = clamp(g.needs.fun + 12);
      a.out = false;
      a.dir = a.dir < 0 ? 1 : -1;
      return;
    }
    g.runs++;
    this.state.today.hikes = (this.state.today.hikes ?? 0) + 1;
    if (h.rating === g.skill && this.rng.chance(0.3)) this.think(g, `${h.name} was a great hike`, 1, "great trails", 3);
    const end = a.d <= 0 ? h.samples[0] : h.samples[h.samples.length - 1];
    const village = h.trailhead && Math.abs(h.trailhead.d - a.d) < 1 ? h.trailhead.village : undefined;
    this.toVillage(g, c, end.x, end.z, village);
  }

  /** End of a bike lap: count it, and the trail's features and mud make an impression. */
  private bikeLap(g: Guest, trailId: string, name: string): void {
    const s = this.state;
    s.today.bikeLaps = (s.today.bikeLaps ?? 0) + 1;
    const t = this.world.trails.get(trailId);
    const B = this.world.catalog.trails.bike;
    const fun = (t?.features ?? []).reduce((v, f) => v + (B.featureFun[f] ?? 0), 0);
    if (fun) g.needs.fun = clamp(g.needs.fun + fun);
    const wet = s.wet?.[trailId]?.wet ?? 0;
    if (wet >= 35 && this.rng.chance(0.4)) this.think(g, `${name} is a mud bath`, -1, "muddy trails", -2);
    else if (t?.features?.includes("jumps") && this.rng.chance(0.25)) this.think(g, `The jumps on ${name} are awesome!`, 1, "trail features", 3);
    else if (fun && this.rng.chance(0.15)) this.think(g, `Great flow on ${name}`, 1, "trail features", 2);
    else if (g.runs === 1) this.think(g, "First lap of the day!", 1);
  }

  /** At the bottom of a run: keep skiing, or head in when tired/hungry/cold or the lifts are closing. */
  private afterRun(g: Guest, c: Caches, minute: number, nxt: ReturnType<typeof afterTrail>, village: { x: number; z: number } | null): void {
    const tired = g.needs.energy < 25 || g.needs.hunger < 25 || g.needs.warmth < 25 || g.needs.bathroom < 20;
    const closing = minute >= this.liftHours()[1] - 10;
    const goIn = tired || closing || (g.stay.kind === "day" && minute >= (g.leaveAt ?? 1e9));
    if (nxt.k === "trail" && (!goIn || !village)) {
      g.act = { k: "ski", trail: nxt.trail, d: nxt.d, lane: this.rng.range(-0.8, 0.8) };
      return;
    }
    if (nxt.k === "lift" && !(goIn && village) && !closing) {
      this.queueAt(g, nxt.lift);
      return;
    }
    if (village) return this.toVillage(g, c, g.x, g.z, village);
    if (nxt.k === "lift" && !closing) return this.queueAt(g, nxt.lift);
    this.toVillage(g, c, g.x, g.z);
  }

  private queueAt(g: Guest, lift: string): void {
    const ls = (this.state.lifts[lift] ??= { queue: [], board: 0, riders: 0, rides: 0 });
    ls.queue.push(g.id);
    g.act = { k: "queue", lift, since: this.state.tick };
    const sk = this.ski().lifts.get(lift);
    if (sk) {
      g.x = sk.base.x + this.rng.range(-3, 3);
      g.z = sk.base.z + 4 + Math.min(30, ls.queue.length * 0.4);
    }
    g.level = null;
  }

  /** Walk off the mountain to the village edge (default: straight toward z = 0 at the same x), then decide again. */
  private toVillage(g: Guest, _c: Caches, x: number, z: number, to?: { x: number; z: number }): void {
    const n = this.graph().n;
    const dest = to ?? { x: Math.max(1, Math.min(n - 2, x)), z: 0.5 };
    if (g.act.k === "queue") {
      const ls = this.state.lifts[g.act.lift];
      if (ls) ls.queue = ls.queue.filter((id) => id !== g.id);
    }
    g.act = { k: "mwalk", from: { x, z }, to: dest, t: 0, then: { k: "none" } };
    g.level = null;
  }

  private fieldFor(goal: string, c: Caches) {
    const [kind, a, b] = goal.split("|");
    return this.nav.field(goal, () => {
      if (kind === "s") return c.byId.get(a)?.goals[b as Service] ?? [];
      if (kind === "r") {
        for (const p of c.places) for (const r of p.rooms) if (r.id === a) return r.goals;
        return [];
      }
      if (kind === "n") return [Number(a)];
      return [];
    });
  }

  private go(g: Guest, goal: string, label: string, then: Intent): void {
    g.act = { k: "walk", goal, label, then };
  }

  private arrive(g: Guest, c: Caches, then: Intent, minute: number): void {
    switch (then.k) {
      case "use":
        return this.startUse(g, c, then.place, then.service as Service, minute);
      case "lift": {
        const lift = c.ski.lifts.get(then.lift);
        if (!lift) return this.decide(g, c, minute);
        if (g.level !== null) {
          // at the village edge: cross the snow to the base station
          g.act = { k: "mwalk", from: { x: g.x, z: g.z }, to: { x: lift.base.x, z: lift.base.z + 4 }, t: 0, then };
          g.level = null;
          return;
        }
        return this.queueAt(g, then.lift);
      }
      case "hike": {
        const h = c.hikes.get(then.trail);
        if (!h?.trailhead || this.state.wet?.[h.id]?.closed) {
          if (h) this.think(g, `${h.name} is closed`, -1, "closed trails", -2);
          return this.decide(g, c, minute);
        }
        if (g.level !== null) {
          // at the village edge: walk out to the trailhead
          g.act = { k: "mwalk", from: { x: g.x, z: g.z }, to: { ...h.trailhead.at }, t: 0, then };
          g.level = null;
          return;
        }
        g.act = { k: "hike", trail: h.id, d: h.trailhead.d, dir: h.trailhead.d > 0 ? -1 : 1, out: true };
        return;
      }
      case "room":
        return this.sleep(g, c);
      case "leave":
        return this.depart(g);
      case "none": {
        if (g.level === null) {
          // just walked off the mountain: step onto the village grid
          const nd = nearestWalkable(this.graph(), 0, g.x, g.z, 20);
          if (nd >= 0) {
            g.node = nd;
            g.level = 0;
            g.x = this.graph().x[nd] + 0.5;
            g.z = this.graph().y[nd] + 0.5;
          }
        }
        g.act = { k: "idle", until: this.state.tick + 1 };
        return;
      }
    }
  }

  private open(p: Place, minute: number): boolean {
    return p.staff > 0 && minute >= p.open && minute < p.close && bizInSeason(p.biz.def, this.season());
  }

  private startUse(g: Guest, c: Caches, placeId: string, svc: Service, minute: number): void {
    const p = c.byId.get(placeId);
    if (!p || !this.open(p, minute)) {
      this.think(g, `${p?.name ?? "It"} is closed`, -1, "closed businesses", -4);
      g.avoid.push(placeId);
      g.act = { k: "idle", until: this.state.tick + 1 };
      return;
    }
    const busy = this.state.using[placeId] ?? 0;
    if (busy >= p.capacity) {
      this.thinkOnce(g, `${p.name} is packed`, "crowded", -3);
      g.avoid.push(placeId);
      g.act = { k: "idle", until: this.state.tick + 2 };
      return;
    }
    // pay (rooms are paid per night at the end of the day)
    let price = svc === "checkin" || svc === "warm" || svc === "toilet" ? 0 : p.price;
    let fair = p.fair;
    let income = USE[svc].income;
    if (svc === "ticket" && this.season() === "summer") {
      // summer tickets: the bike park day ticket for riders, a sightseeing ride for everyone else (prices in Operations)
      const bike = this.does(g).includes("bike");
      const P = this.world.catalog.weather.summer.prices;
      const ops = this.state.ops;
      price = (bike ? ops?.bikePass : ops?.sightseeing) ?? (bike ? P.bikePass[0] : P.sightseeing[0]);
      fair = Math.round((bike ? P.bikePass[0] : P.sightseeing[0]) * (0.55 + (p.quality / 100) * 0.9));
      income = bike ? "bike park" : "sightseeing";
    }
    if (price > 0) {
      const willing = (fair || price) * [0.95, 1.25, 1.8][g.budget];
      if (price > willing * 1.25) {
        this.think(g, `${p.name} is way too expensive`, -1, "prices", -6);
        g.avoid.push(placeId);
        g.act = { k: "idle", until: this.state.tick + 1 };
        return;
      }
      if (price > willing) this.think(g, `${p.name} is pricey`, -1, "prices", -2);
      else if (fair && price < fair * 0.8) this.think(g, `Good value at ${p.name}`, 1, "good value", 2);
      this.earn(income, price, g);
    }
    this.state.using[placeId] = busy + 1;
    const u = USE[svc];
    const mins = this.rng.range(u.min[0], u.min[1]) / Math.max(0.4, p.staff);
    g.act = { k: "use", place: placeId, service: svc, until: this.state.tick + Math.max(1, Math.round((mins * 60) / this.eco.tickSeconds)) };
  }

  private finishUse(g: Guest, c: Caches, placeId: string, svc: Service): void {
    this.state.using[placeId] = Math.max(0, (this.state.using[placeId] ?? 1) - 1);
    const p = c.byId.get(placeId);
    const u = USE[svc];
    const q = p ? p.quality / 100 : 0.5;
    if (u.need) g.needs[u.need] = clamp(g.needs[u.need] + u.gain * (0.7 + 0.5 * q));
    for (const [k, v] of Object.entries(u.extra ?? {})) g.needs[k as NeedId] = clamp(g.needs[k as NeedId] + v);
    if (svc === "warm") g.needs.warmth = clamp(g.needs.warmth + 40);
    if (svc === "ticket") g.ticket = true;
    if (svc === "rental" || svc === "bikes") g.gear = true;
    if (svc === "lake") this.state.today.lakeVisits = (this.state.today.lakeVisits ?? 0) + 1;
    if (svc === "checkin" && g.stay.kind === "lodging") g.stay.checkedIn = true;
    if (p && u.need && svc !== "toilet") {
      if (q >= 0.75 && this.rng.chance(0.4)) this.think(g, `${p.name} was lovely`, 1, "nice places", 3);
      else if (q < 0.35 && this.rng.chance(0.4)) this.think(g, `${p.name} was a bit shabby`, -1, "shabby places", -3);
    }
  }

  private sleep(g: Guest, c: Caches): void {
    if (g.stay.kind !== "lodging") return this.depart(g);
    const st = g.stay;
    const room = c.places.find((p) => p.id === st.place)?.rooms.find((r) => r.id === st.room);
    if (room?.goals.length) {
      const gr = this.graph();
      const nd = room.goals[0];
      g.node = nd;
      g.x = gr.x[nd] + 0.5;
      g.z = gr.y[nd] + 0.5;
      g.level = gr.level[nd];
    }
    g.needs.energy = 100;
    g.act = { k: "sleep" };
  }

  private depart(g: Guest): void {
    if (g.act.k === "gone") return;
    if (g.act.k === "use") this.state.using[g.act.place] = Math.max(0, (this.state.using[g.act.place] ?? 1) - 1);
    if (g.act.k === "queue") {
      const ls = this.state.lifts[g.act.lift];
      if (ls) ls.queue = ls.queue.filter((id) => id !== g.id);
    }
    g.act = { k: "gone" };
    const s = this.state;
    s.today.departed++;
    s.today.satSum += g.sat;
    const r = this.eco.rating;
    s.rating = Math.max(0, Math.min(5, s.rating + (g.sat / 20 - s.rating) * r.ema));
  }

  // ---------------------------------------------------------------- M7: weather, snow, lifts, seasons
  /** Morning: season start, today's weather, snow (winter) or trail wetness (summer) and closures, lift care. Returns
   *  the arrivals multiplier. */
  private morning(): number {
    const s = this.state;
    const W = this.world.catalog.weather;
    const c = this.caches();
    s.ops ??= defaultOps(W);
    const so = summerOps(W) as Record<string, unknown>;
    for (const k of Object.keys(so)) if ((s.ops as unknown as Record<string, unknown>)[k] === undefined) (s.ops as unknown as Record<string, unknown>)[k] = so[k];
    s.season ??= { year: 1, day: 1, length: W.season.length, start: W.season.start };
    s.alerts ??= [];
    s.liftOps ??= {};
    s.reports ??= [];
    const kind = this.season();
    const summer = kind === "summer";
    const prev = s.seasonSoFar ?? null;
    const newSeason = !prev || prev.year !== s.season.year || (prev.kind ?? "winter") !== kind;
    if (newSeason) {
      const prevKind = prev ? prev.kind ?? "winter" : null;
      s.snow = {};
      if (summer) s.wet = {};
      const care = this.eco.summer.offSeasonLiftCare[s.ops.maintenance];
      for (const lo of Object.values(s.liftOps)) {
        // a whole year off (summer closed) restores lifts fully, as before M9; a few weeks between seasons only partly
        lo.condition = prevKind === null || prevKind === kind ? 100 : Math.min(100, lo.condition + care);
        lo.breakdowns = 0;
        lo.downtime = 0;
      }
      const off = prev ? this.offSeasonCost(prevKind!, kind) : 0;
      if (summer) {
        s.passHolders = summerPassBuyers(W, s.rating, s.ops.summerPass ?? W.summer.prices.summerPass[0]);
        s.seasonSoFar = emptySeasonReport(s.season.year, s.rating, s.passHolders, "summer");
        this.earn("summer passes", s.passHolders * (s.ops.summerPass ?? 0));
        this.alert("season", `Summer ${s.season.year} opens! ${s.passHolders} summer passes sold.`, false);
      } else {
        s.passHolders = passBuyers(W, s.rating, s.ops.seasonPass);
        s.seasonSoFar = emptySeasonReport(s.season.year, s.rating, s.passHolders);
        this.earn("season passes", s.passHolders * s.ops.seasonPass);
        this.alert("season", `Season ${s.season.year} opens! ${s.passHolders} season passes sold.`, false);
      }
      if (off > 0) {
        this.spend("off-season", off);
        s.seasonSoFar.offSeasonCost = Math.round(off);
      }
    }
    // weather: today comes off the forecast, and one more day is drawn onto its end
    const yesterday = newSeason ? null : s.weather ?? null;
    if (!s.forecast?.length) s.forecast = [firstWeather(W, this.rng, s.season)];
    s.weather = s.forecast.shift()!;
    while (s.forecast.length < 3) {
      const last = s.forecast[s.forecast.length - 1] ?? s.weather;
      s.forecast.push(rollWeather(W, this.rng, last.kind, { ...s.season, day: s.season.day + s.forecast.length + 1 }));
    }
    const today = s.weather;
    let closures = 0,
      guns = 0,
      controlled = 0;
    if (summer) {
      const m = morningWet(this.world, W, (s.wet ??= {}), today);
      for (const a of m.alerts) this.alert(a.kind, a.text, a.bad);
      closures = m.closures;
    } else {
      const m = morningSnow(this.world, W, (s.snow ??= {}), today, yesterday, s.ops);
      for (const a of m.alerts) this.alert(a.kind, a.text, a.bad);
      closures = m.closures;
      guns = m.snowmakingGuns;
      controlled = m.controlled;
    }
    // lifts: overnight care, repaired, weather closures (summer: lifts that don't run in summer stay closed)
    const runs = (id: string) => liftRunsIn(this.world.catalog.lift(this.world.lifts.get(id)?.def ?? "double"), "summer");
    const closed = weatherClosures(c.ski, W, today, kind, runs);
    let shut = 0;
    for (const id of [...this.world.lifts.keys()].sort()) {
      const lo = (s.liftOps[id] ??= newLiftOps(s.season.year));
      if (!newSeason) nightlyLiftCare(W, s.ops, lo);
      lo.broken = null;
      lo.closed = closed.get(id) ?? null;
      if (lo.closed && lo.closed !== "closed for summer") shut++;
    }
    for (const id of Object.keys(s.liftOps)) if (!this.world.lifts.has(id)) delete s.liftOps[id];
    if (shut) this.alert("weather", `${shut} lift${shut > 1 ? "s" : ""} closed today: ${today.kind === "storm" ? "storm on the upper mountain" : "high wind"}.`, true);
    else if (today.kind === "storm") this.alert("weather", "Storm today: expect fewer guests.", true);
    else if (today.kind === "thunder") this.alert("weather", `Thunderstorms forecast: chairs and gondolas stop from ${Math.floor(W.summer.lightning.from / 60)}:00.`, true);
    else if (today.kind === "heat") this.alert("weather", "Heat wave today: the lake will be busy.", false);
    this.condV++;
    // today's operating costs on top of the M6 running costs
    const running = [...this.world.lifts.values()].filter((l) => liftRunsIn(this.world.catalog.lift(l.def), kind)).length;
    const dc = (s.dayCosts ??= {});
    dc.maintenance = running * W.breakdowns.maintenancePerLiftDay[s.ops.maintenance];
    dc.snowmaking = guns * W.snow.snowmakingCostPerGunNight;
    dc.patrol = controlled * W.avalanche.controlCostPerTrail;
    s.today.weather = today.kind;
    if (summer) s.today.season = "summer";
    s.today.tempHigh = today.tempHigh;
    s.today.snowfall = today.snowfall;
    s.today.closures = closures;
    s.today.breakdowns = 0;
    let mult: number;
    let trailCount: number;
    if (summer) {
      mult = W.summer.arrivals[today.kind] ?? 1;
      trailCount = [...this.world.trails.values()].filter((t) => trailKind(t) !== "ski").length;
    } else {
      mult = W.kinds[today.kind].arrivals;
      if (today.snowfall >= W.powderDay) mult *= W.powderArrivals;
      trailCount = c.ski.trails.size - [...this.world.trails.values()].filter((t) => trailKind(t) === "bike").length;
    }
    if (trailCount > 0) {
      const openShare = Math.max(0, 1 - closures / trailCount);
      mult *= 0.6 + 0.4 * openShare; // word gets around when half the mountain is closed
    }
    return mult;
  }

  /** M9: upkeep for the closed weeks between two seasons (buildings and lifts at a share of a normal day's cost). */
  private offSeasonCost(from: SeasonKind, to: SeasonKind): number {
    const W = this.world.catalog.weather;
    const O = this.eco.summer.offSeason;
    const dayOf = (mmdd: string) => {
      const [m, d] = mmdd.split("-").map(Number);
      return [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334][m - 1] + d;
    };
    const cal = (k: SeasonKind) => seasonCalendar(W, k);
    const end = (dayOf(cal(from).start) + cal(from).length) % 365;
    const gap = (((dayOf(cal(to).start) - end) % 365) + 365) % 365 || (from === to ? 365 - cal(from).length : 0);
    const dc = dailyCosts(this.world, to);
    return gap * (dc.buildings * O.buildings + dc.lifts * O.lifts);
  }

  private breakDown(id: string, name: string, lo: NonNullable<SimState["liftOps"]>[string]): void {
    const s = this.state;
    const W = this.world.catalog.weather;
    const [a, b] = W.breakdowns.repairMinutes[s.ops!.maintenance];
    const mins = this.rng.range(a, b);
    const why = this.rng.pick(["drive motor fault", "bullwheel bearing", "cable alignment", "power trip", "chair grip check", "brake sensor"]);
    lo.broken = { until: s.tick + Math.round((mins * 60) / this.world.catalog.economy.tickSeconds), why, since: s.tick };
    lo.breakdowns++;
    s.today.breakdowns = (s.today.breakdowns ?? 0) + 1;
    this.spend("repairs", W.breakdowns.repairCost[s.ops!.maintenance]);
    this.condV++;
    this.alert("lift", `${name} broke down (${why}). Back in about ${Math.round(mins / 10) * 10} minutes.`, true);
    void id;
  }

  /** M9: on thunderstorm days chairs and gondolas stop for the afternoon (data/weather.json summer.lightning), and
   *  hikers out on the trails turn back. */
  private lightning(minute: number, c: Caches): void {
    const s = this.state;
    const L = this.world.catalog.weather.summer.lightning;
    const next = minute + this.eco.tickSeconds / 60;
    const start = minute <= L.from && next > L.from,
      end = minute <= L.to && next > L.to;
    if (!start && !end) return;
    let n = 0;
    for (const id of [...this.world.lifts.keys()].sort()) {
      const lo = s.liftOps?.[id];
      const l = c.ski.lifts.get(id);
      if (!lo || !l || (l.kind !== "chair" && l.kind !== "gondola")) continue;
      if (start && !lo.closed) (lo.closed = "lightning"), n++;
      if (end && lo.closed === "lightning") (lo.closed = null), n++;
    }
    if (start) {
      for (const g of s.guests)
        if (g.act.k === "hike" && g.act.out) {
          const h = c.hikes.get(g.act.trail);
          g.act.out = false;
          if (h?.trailhead) g.act.dir = h.trailhead.d === 0 ? -1 : 1;
          this.think(g, "Thunder! Time to head down", -1, "thunderstorms", -2);
        }
      this.alert("weather", n ? `Lightning: ${n} lift${n > 1 ? "s" : ""} stopped until ${Math.floor(L.to / 60)}:00.` : "Thunderstorms this afternoon.", true);
    } else if (n) this.alert("weather", "The storm has passed: lifts are running again.", false);
    if (n) this.condV++;
  }

  /** A comment on the snow at the top of a run. */
  private surfaceThought(g: Guest, trail: string, name: string): void {
    const sn = this.state.snow?.[trail];
    if (!sn) return;
    const r = this.rng.next();
    if (sn.surface === "powder" && r < 0.5) this.think(g, `Fresh powder on ${name}!`, 1, "powder", 4);
    else if (sn.surface === "icy" && r < 0.4) this.think(g, `${name} is icy`, -1, "icy runs", -3);
    else if (sn.surface === "slush" && r < 0.3) this.think(g, `Slushy snow on ${name}`, -1, "slushy snow", -1);
    else if (sn.surface === "groomed" && r < 0.012) this.thinkOnce(g, `Perfect corduroy on ${name}`, "grooming", 1, 1);
  }

  /** End of day: fold the day into the season's totals; bank warnings. */
  private closeDayM7(): void {
    const s = this.state;
    const W = this.world.catalog.weather;
    const r = s.seasonSoFar;
    const d = s.today;
    if (r) {
      r.days++;
      r.guests += d.arrivals + d.lodgers;
      const sum = (o: Record<string, number>) => Object.values(o).reduce((t, v) => t + v, 0);
      for (const [k, v] of Object.entries(d.income)) r.income[k] = (r.income[k] ?? 0) + v;
      for (const [k, v] of Object.entries(d.costs)) r.costs[k] = (r.costs[k] ?? 0) + v;
      const dn = sum(d.income) - sum(d.costs);
      r.net += dn;
      if (!r.bestDay || dn > r.bestDay.net) r.bestDay = { day: s.season?.day ?? 1, net: Math.round(dn) };
      if (!r.worstDay || dn < r.worstDay.net) r.worstDay = { day: s.season?.day ?? 1, net: Math.round(dn) };
      r.endRating = s.rating;
      r.satSum = (r.satSum ?? 0) + d.satSum;
      r.departed = (r.departed ?? 0) + d.departed;
      r.avgSatisfaction = r.departed ? r.satSum / r.departed : 0;
      if ((d.snowfall ?? 0) >= W.powderDay) r.powderDays++;
      if (d.weather === "storm") r.stormDays++;
      r.snowfall += d.snowfall ?? 0;
      r.breakdowns += d.breakdowns ?? 0;
      r.avalancheClosures += Object.values(s.snow ?? {}).filter((x) => x.closed?.startsWith("avalanche")).length;
      if (r.kind === "summer") {
        r.hikes = (r.hikes ?? 0) + (d.hikes ?? 0);
        r.bikeLaps = (r.bikeLaps ?? 0) + (d.bikeLaps ?? 0);
        r.sightseeing = (r.sightseeing ?? 0) + (d.sightseeing ?? 0);
        r.lakeVisits = (r.lakeVisits ?? 0) + (d.lakeVisits ?? 0);
        if (d.weather === "rain") r.rainDays = (r.rainDays ?? 0) + 1;
        if (d.weather === "thunder") r.thunderDays = (r.thunderDays ?? 0) + 1;
        r.mudClosures = (r.mudClosures ?? 0) + Object.values(s.wet ?? {}).filter((x) => x.closed === "too muddy").length;
      }
      for (const [k, v] of Object.entries(d.complaints)) r.complaints[k] = (r.complaints[k] ?? 0) + v;
      for (const [k, v] of Object.entries(d.praise)) r.praise[k] = (r.praise[k] ?? 0) + v;
    }
    if (this.world.money < W.bankruptcy.debtLimit) {
      s.debtDays = (s.debtDays ?? 0) + 1;
      const left = W.bankruptcy.graceDays - s.debtDays;
      this.alert("money", left > 0 ? `The bank is worried: you're over your debt limit. ${left} day${left > 1 ? "s" : ""} to get back above it.` : "The bank has frozen your credit until you're back above the debt limit.", true);
    } else s.debtDays = 0;
  }

  /** Advance the season calendar; at the end of the season file its report and roll over to the next one. */
  private nextSeasonDay(): void {
    const s = this.state;
    if (!s.season) return;
    s.season.day++;
    if (s.season.day > s.season.length) {
      if (s.seasonSoFar) {
        s.seasonSoFar.passHolders = s.passHolders ?? 0;
        (s.reports ??= []).push(s.seasonSoFar);
        if (s.reports.length > 40) s.reports.shift();
        s.showReport = s.season.year;
        const summer = s.season.kind === "summer";
        if (summer) s.showReportKind = "summer";
        else delete s.showReportKind;
        this.alert("season", `${summer ? "Summer" : "Season"} ${s.season.year} is over: ${Math.round(s.seasonSoFar.net) >= 0 ? "profit" : "loss"} of $${Math.abs(Math.round(s.seasonSoFar.net)).toLocaleString("en-US")}.`, s.seasonSoFar.net < 0);
      }
      // the off-season passes in a blink; lodgers go home
      for (const g of s.guests) if (g.act.k !== "gone") g.act = { k: "gone" };
      s.guests = [];
      s.booked = {};
      for (const ls of Object.values(s.lifts)) (ls.queue = []), (ls.riders = 0);
      const W = this.world.catalog.weather;
      // a year is winter then (if the resort opens for it) summer; the next winter is the next season number
      if (s.season.kind !== "summer" && s.ops?.summer !== false) s.season = { kind: "summer", year: s.season.year, day: 1, length: W.summer.season.length, start: W.summer.season.start };
      else s.season = { year: s.season.year + 1, day: 1, length: W.season.length, start: W.season.start };
      s.forecast = [];
    }
  }

  /** Today's date for display. */
  dateText(): string {
    const s = this.state.season;
    if (!s) return `Day ${this.state.day}`;
    const d = seasonDate(s);
    return `${d.month} ${d.day}`;
  }

  // ---------------------------------------------------------------- the utility AI
  /** Pick what to do next: score each need-driven option, skip what's closed, unreachable or avoided. */
  private decide(g: Guest, c: Caches, minute: number): void {
    const eco = this.eco;
    if (g.level === null) return this.toVillage(g, c, g.x, g.z);
    const arch = (this.world.catalog.guests.archetypes.find((a) => a.id === g.arch) ?? this.world.catalog.guests.summer.archetypes.find((a) => a.id === g.arch))!;
    const summer = this.season() === "summer";
    const lodger = g.stay.kind === "lodging";
    // going home / to bed
    if (!lodger && (minute >= (g.leaveAt ?? 1e9) || g.sat < 12)) {
      if (g.sat < 12) this.think(g, "I've had enough of this place", -1, "unhappy guests");
      return this.go(g, `n|${c.exit}`, "the car park", { k: "leave" });
    }
    if (lodger && (minute >= 1260 || (minute >= 1140 && g.needs.energy < 20))) {
      const st = g.stay as Extract<Guest["stay"], { kind: "lodging" }>;
      return this.go(g, `r|${st.room}`, "my room", { k: "room" });
    }
    if (lodger && !(g.stay as { checkedIn: boolean }).checkedIn) {
      const st = g.stay as Extract<Guest["stay"], { kind: "lodging" }>;
      const p = c.byId.get(st.place);
      if (p?.services.includes("checkin") && !g.avoid.includes(p.id)) return this.go(g, `s|${p.id}|checkin`, p.name, { k: "use", place: p.id, service: "checkin" });
      st.checkedIn = true;
    }
    const opts: Opt[] = [];
    const want = (svc: Service, score: number, label?: string) => {
      const best = this.bestPlace(g, c, svc, minute);
      if (best) opts.push({ score: score * best.mult, run: () => this.go(g, `s|${best.p.id}|${svc}`, label ?? best.p.name, { k: "use", place: best.p.id, service: svc }) });
      return !!best;
    };
    const N = g.needs;
    const likes = (k: string) => (arch.likes.includes(k) ? 1.3 : 1);
    const urgency = (v: number, at: number) => Math.max(0, (at - v) / at);
    if (urgency(N.bathroom, 45) > 0) want("toilet", 3 * urgency(N.bathroom, 45));
    if (urgency(N.hunger, 50) > 0 && !want("food", 2.4 * urgency(N.hunger, 50) * likes("eat")) && N.hunger < 25) this.think(g, "I'm starving and there's nowhere to eat", -1, "nowhere to eat", -2);
    if (summer) {
      // comfort: the lake when it's hot, else somewhere indoors or in the shade
      if (urgency(N.warmth, 50) > 0 && !want("lake", 2.0 * urgency(N.warmth, 50) * (this.state.weather?.kind === "heat" ? 1.4 : 1)) && !want("warm", 1.8 * urgency(N.warmth, 50)) && N.warmth < 25)
        this.think(g, this.state.weather?.kind === "rain" || this.state.weather?.kind === "thunder" ? "Soaked, and nowhere to shelter" : "Too hot, and nowhere to cool off", -1, "nowhere to cool off", -2);
    } else if (urgency(N.warmth, 50) > 0 && !want("warm", 2.2 * urgency(N.warmth, 50) * likes("warm")) && N.warmth < 25) this.think(g, "Freezing, and nowhere to warm up", -1, "nowhere to warm up", -2);
    if (urgency(N.energy, 40) > 0) {
      if (!want("spa", 1.6 * urgency(N.energy, 40) * likes("spa"))) want("warm", 1.2 * urgency(N.energy, 40));
    }
    if (urgency(N.shopping, 45) > 0) want("shop", 1.0 * urgency(N.shopping, 45) * likes("shop"));
    if (minute >= 900) want("bar", 0.9 * (urgency(N.fun, 80) + 0.3) * likes("bar"));
    const funU = urgency(N.fun, 100) + 0.35;
    let skiing = false;
    if (summer) skiing = this.decideSummer(g, c, minute, opts, want, funU, likes);
    else {
      // skiing
      const [lOpen, lClose] = this.liftHours();
      const liftsOpen = minute >= lOpen && minute < lClose - 20;
      if (liftsOpen && c.ski.lifts.size) {
        if (!g.gear) {
          if (!want("rental", 2.2 * funU)) this.thinkOnce(g, "Nowhere to rent skis!", "no ski rental", -4);
        } else if (!g.ticket) {
          if (!want("ticket", 2.4 * funU) && !c.places.some((p) => p.services.includes("ticket") && p.staff > 0)) {
            // no working ticket office at all: ski for free (you earn nothing from lift tickets)
            g.ticket = true;
            this.thinkOnce(g, "Free skiing? There's no ticket office!", "no ticket office", 2, 1);
          }
        }
        if (g.gear && g.ticket) {
          const lift = chooseLift(this.openSki(), g.skill, null, () => this.rng.next(), g.avoid);
          if (lift && liftSuits(this.openSki(), lift, g.skill)) {
            const sk = c.ski.lifts.get(lift)!;
            const from = sk.walkFrom ?? { x: sk.base.x, z: 0.5 };
            const nd = nearestWalkable(this.graph(), 0, from.x, from.z, 20);
            if (nd >= 0) {
              skiing = true;
              opts.push({ score: 2.0 * funU, run: () => this.go(g, `n|${nd}`, sk.name, { k: "lift", lift }) });
            }
          } else if (!this.openSki().lifts.size) this.thinkOnce(g, "Every lift is closed today", "lifts closed", -5);
          else this.thinkOnce(g, "No lift with runs for my level", "no runs for their level", -3);
        }
      } else if (!c.ski.lifts.size) this.thinkOnce(g, "A ski resort with no lifts?", "no lifts", -3);
      // other fun
      want("play", 1.1 * funU * likes("play"));
      if (g.skill >= 1 && g.gear) want("park", 1.0 * funU);
    }
    if (!opts.length) {
      // wander or loiter; day visitors with nothing to do go home early
      if (!lodger && !skiing && minute > eco.day.open + 120 && this.rng.chance(0.08)) {
        if (minute >= this.liftHours()[1] - 20 || (this.season() === "summer" && g.runs > 0)) this.think(g, g.runs > 0 && this.season() === "summer" ? "Great day out. Heading home" : "Good day. Heading home", 0);
        else this.think(g, "Nothing to do here", -1, "nothing to do", -4);
        return this.go(g, `n|${c.exit}`, "the car park", { k: "leave" });
      }
      g.act = { k: "idle", until: this.state.tick + Math.round((this.rng.range(3, 10) * 60) / eco.tickSeconds) };
      return;
    }
    let best = opts[0];
    for (const o of opts) if (o.score + this.rng.range(0, 0.15) > best.score) best = o;
    best.run();
  }

  /** M9 summer choices: the bike park, hiking, sightseeing rides, the lake and other fun. Returns true when a mountain
   *  activity was on offer (so a guest with nothing else to do doesn't count it as "nothing to do"). */
  private decideSummer(g: Guest, c: Caches, minute: number, opts: Opt[], want: Want, funU: number, likes: (k: string) => number): boolean {
    const does = this.does(g);
    const [lOpen, lClose] = this.liftHours();
    const liftsOpen = minute >= lOpen && minute < lClose - 20;
    const rand = () => this.rng.next();
    let busy = false;
    const toLift = (lift: string, score: number) => {
      const sk = c.ski.lifts.get(lift)!;
      const from = sk.walkFrom ?? { x: sk.base.x, z: 0.5 };
      const nd = nearestWalkable(this.graph(), 0, from.x, from.z, 20);
      if (nd < 0) return false;
      opts.push({ score, run: () => this.go(g, `n|${nd}`, sk.name, { k: "lift", lift }) });
      return true;
    };
    const ticket = () => {
      if (g.ticket) return true;
      if (!want("ticket", 2.4 * funU) && !c.places.some((p) => p.services.includes("ticket") && p.staff > 0 && bizInSeason(p.biz.def, "summer"))) {
        g.ticket = true; // no ticket office: the lifts are free
        this.thinkOnce(g, "Free lift rides? There's no ticket office!", "no ticket office", 2, 1);
      }
      return g.ticket;
    };
    if (does.includes("bike") && liftsOpen) {
      const bg = this.openSki();
      if (!bg.lifts.size) this.thinkOnce(g, c.ski.lifts.size ? "No lift is carrying bikes today" : "A bike park with no lifts?", "no bike park", -4);
      else if (!g.gear) {
        if (!want("bikes", 2.2 * funU)) this.thinkOnce(g, "Nowhere to rent a bike!", "no bike rental", -4);
      } else if (ticket()) {
        const lift = chooseLift(bg, g.skill, null, rand, g.avoid);
        if (lift && liftSuits(bg, lift, g.skill)) busy = toLift(lift, 2.0 * funU) || busy;
        else this.thinkOnce(g, "No bike trail for my level", "no trails for their level", -3);
      }
    }
    if (does.includes("hike") && g.runs < 2) {
      // a hike or two a day (they take a while)
      const h = this.chooseHike(g, c);
      if (h?.trailhead) {
        const nd = nearestWalkable(this.graph(), 0, h.trailhead.village.x, h.trailhead.village.z, 20);
        if (nd >= 0) {
          opts.push({ score: 2.0 * funU, run: () => this.go(g, `n|${nd}`, h.name, { k: "hike", trail: h.id }) });
          busy = true;
        }
      } else if (!c.hikes.size) this.thinkOnce(g, "No hiking trails here?", "no hiking trails", -3);
    }
    if ((does.includes("sightsee") || does.includes("hike")) && liftsOpen && g.runs < 3) {
      const lifts = this.sightLifts().filter((id) => !g.avoid.includes(id));
      if (lifts.length && ticket()) {
        // hikers prefer lifts with a trail down from the top
        const w = lifts.map((id) => ({ id, w: does.includes("hike") ? ([...c.hikes.values()].some((h) => h.fromLifts.includes(id) && hikeWeight(h.rating, g.skill) > 0) ? 3 : 0.3) : 1 }));
        let r = rand() * w.reduce((t, x) => t + x.w, 0);
        const pick = w.find((x) => (r -= x.w) < 0) ?? w[w.length - 1];
        busy = toLift(pick.id, (does.includes("sightsee") ? 2.0 : 1.4) * funU) || busy;
      } else if (!lifts.length && does.includes("sightsee")) this.thinkOnce(g, "Every lift is closed today", "lifts closed", -4);
    }
    const heat = this.state.weather?.kind === "heat" ? 1.4 : 1;
    if (does.includes("lake")) want("lake", 1.5 * funU * heat);
    else want("lake", 0.5 * funU * heat);
    want("play", (does.includes("play") ? 1.2 : 0.6) * funU * likes("play"));
    return busy;
  }

  /** A hiking trail for this guest: open, starts at the village, not harder than their fitness, own level preferred. */
  private chooseHike(g: Guest, c: Caches): Hike | null {
    const items = [...c.hikes.values()]
      .filter((h) => h.trailhead && !this.state.wet?.[h.id]?.closed && !g.avoid.includes(h.id))
      .map((h) => ({ h, w: hikeWeight(h.rating, g.skill) }))
      .filter((x) => x.w > 0);
    if (!items.length) return null;
    let r = this.rng.next() * items.reduce((t, x) => t + x.w, 0);
    return (items.find((x) => (r -= x.w) < 0) ?? items[items.length - 1]).h;
  }

  private thinkOnce(g: Guest, text: string, tally: string, satDelta: number, mood: -1 | 0 | 1 = -1): void {
    if (g.thoughts.some((t) => t.text === text)) return;
    this.think(g, text, mood, tally, satDelta);
  }

  /** Best open, reachable, affordable place for a service; mult in 0.4..1.3 from quality and distance. */
  private bestPlace(g: Guest, c: Caches, svc: Service, minute: number): { p: Place; mult: number } | null {
    let best: { p: Place; mult: number } | null = null;
    for (const p of c.places) {
      if (!p.services.includes(svc) || !this.open(p, minute) || g.avoid.includes(p.id) || !p.goals[svc]?.length) continue;
      if (!p.public && !(g.stay.kind === "lodging" && g.stay.place === p.id)) continue;
      const f = this.fieldFor(`s|${p.id}|${svc}`, c);
      const d = f.dist(g.node);
      if (!isFinite(d)) continue;
      const mult = (0.6 + 0.5 * (p.quality / 100)) * Math.max(0.4, 1 - d / 500);
      if (!best || mult > best.mult) best = { p, mult };
    }
    return best;
  }
}

/** Where to draw a guest: nav position in the village, the sim's x/z on the mountain (null when hidden). */
export function guestVisible(g: Guest): boolean {
  if (g.act.k === "gone" || g.act.k === "sleep") return false;
  return true;
}

export { nodeOf };
export type { Activity };
