// Seasons (DESIGN.md 15): which season the resort is in, and what runs in it. A year is winter (Dec..Mar) then summer
// (Jun..Sep); the closed weeks in between are skipped. Pure helpers shared by the sim, renderers and UI.
import type { BusinessDef, GroundDef, LiftDef } from "./catalog";
import type { SeasonKind, SimState } from "./sim/types";
import { trailKind, type Trail } from "./trails";
import type { World } from "./world";

export type { SeasonKind };

/** The season the game is in (no sim yet, or an old save: winter). */
export function seasonOf(state: Pick<SimState, "season"> | null | undefined): SeasonKind {
  return state?.season?.kind ?? "winter";
}
export function isSummer(world: Pick<World, "sim">): boolean {
  return seasonOf(world.sim) === "summer";
}

/** Is a trail of this kind used in the season? Ski runs in winter; hiking and bike trails in summer. */
export function trailInSeason(t: Pick<Trail, "kind">, season: SeasonKind): boolean {
  const k = trailKind(t);
  return season === "winter" ? k === "ski" : k !== "ski";
}

/** Does a lift run in the season (summer: chairs and gondolas only; data/lifts.json `summer`). */
export function liftRunsIn(def: Pick<LiftDef, "summer">, season: SeasonKind): boolean {
  return season === "winter" || !!def.summer?.runs;
}
/** Does a lift carry bikes (summer bike park). */
export function liftCarriesBikes(def: Pick<LiftDef, "summer">): boolean {
  return !!def.summer?.bikes;
}

/** Does a business operate in the season (data/businesses.json `season`; absent = all year). */
export function bizInSeason(def: Pick<BusinessDef, "season">, season: SeasonKind): boolean {
  return !def.season || def.season === season;
}

/** Colours of a ground cover in the season. */
export function groundLook(def: GroundDef, season: SeasonKind): { color: string; alt: string; name: string } {
  if (season === "summer" && def.summer) return { color: def.summer.color, alt: def.summer.alt, name: def.summer.name ?? def.name };
  return { color: def.color, alt: def.alt, name: def.name };
}

/** Display name of the "warmth" need: Comfort in summer. */
export function warmthLabel(season: SeasonKind): string {
  return season === "summer" ? "Comfort" : "Warmth";
}

/** "Winter 2" / "Summer 2". */
export function seasonLabel(s: { kind?: SeasonKind; year: number } | null | undefined): string {
  if (!s) return "Winter 1";
  return `${s.kind === "summer" ? "Summer" : "Winter"} ${s.year ?? 1}`;
}
