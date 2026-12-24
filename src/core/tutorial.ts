// M8 first-time tutorial: the guided steps, their completion checks and progress persistence. Pure (no DOM): the UI
// (src/ui/tutorial.tsx) shows the current step, and App.tsx feeds it the world, the UI state and the sim each update.
import type { SimState } from "./sim/types";
import { GROUND } from "./terrain";
import { trailKind } from "./trails";
import type { World } from "./world";

/** Counts taken when a step starts, so "build something" steps can check that the player added one. */
export interface TutorialSnapshot {
  walls: number;
  floors: number;
  doors: number;
  windows: number;
  objects: number;
  trails: number;
  lifts: number;
  day: number;
  tick: number;
}

export interface TutorialCtx {
  world: World;
  ui: { mode: string; lotId: number | null; tool: string; panel?: string; resortOpen?: boolean; speed?: number };
  sim: SimState | null;
  /** counts from when the current step started (snapshot(world, sim)); zeros if left out */
  baseline?: TutorialSnapshot;
}

export interface TutorialStep {
  id: string;
  title: string;
  text: string;
  hint?: string;
  /** data-testid of the button to spotlight; "a,b" means the first of these that's on screen */
  target?: string;
  /** information only: nothing to do, Next is always enabled and the step never completes by itself */
  info?: boolean;
  done: (ctx: TutorialCtx) => boolean;
}

export interface TutorialState {
  step: number;
  dismissed: boolean; // the player skipped or closed it
  completed: boolean; // reached the end
}

const EMPTY: TutorialSnapshot = { walls: 0, floors: 0, doors: 0, windows: 0, objects: 0, trails: 0, lifts: 0, day: 0, tick: 0 };

/** Counts of the things the tutorial asks the player to build. */
export function snapshot(world: World, sim: SimState | null = world.sim): TutorialSnapshot {
  let doors = 0,
    windows = 0;
  for (const o of world.openings.values()) {
    const def = world.catalog.openings.find((d) => d.id === o.def);
    if (def?.type === "door") doors++;
    else if (def?.type === "window") windows++;
  }
  return {
    walls: world.walls.size,
    floors: world.floors.size,
    doors,
    windows,
    objects: world.objects.size,
    trails: world.trails.size,
    lifts: world.lifts.size,
    day: sim?.day ?? 0,
    tick: sim?.tick ?? 0,
  };
}

/** Current counts and the step-start baseline. */
const counts = (ctx: TutorialCtx) => ({ now: snapshot(ctx.world, ctx.sim), base: ctx.baseline ?? EMPTY });

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: "welcome",
    title: "Welcome to Alexa Ridge!",
    text: "You run a small mountain village and its ski hill. This short guide walks you through building your first café, a lift and a trail, then opening for guests. It takes about ten minutes.",
    hint: "Moving around: hold the right mouse button and drag to turn the view, roll the mouse wheel to zoom, and use W A S D or the arrow keys to slide around. Q and E turn the view in quarter steps.",
    info: true,
    done: () => true,
  },
  {
    id: "select-lot",
    title: "Pick your lot",
    text: "The village is split into lots. Gold outlines are yours; white ones are for sale. Click inside a gold outline to select your lot.",
    hint: "Can't see one? Roll the mouse wheel back to zoom out.",
    done: ({ world, ui }) => ui.mode === "lot" || (ui.lotId != null && !!world.lot(ui.lotId)?.owned),
  },
  {
    id: "enter-lot",
    title: "Start building",
    text: "The panel on the right shows your lot. Press “Build on this lot” to start building on it.",
    hint: "The Tab key does the same thing.",
    target: "edit-lot",
    done: ({ ui }) => ui.mode === "lot",
  },
  {
    id: "room",
    title: "Draw a room",
    text: "Pick the Rooms tool in the bottom panel. Then click on the ground, hold the button down and drag out a rectangle. Let go and you get four walls and a floor.",
    hint: "The price shows next to the mouse before you let go. Made a mistake? Ctrl+Z undoes it.",
    target: "tool-room,panel-build",
    done: (ctx) => {
      const { now, base } = counts(ctx);
      return now.walls > base.walls;
    },
  },
  {
    id: "door",
    title: "Add a door",
    text: "Guests need a way in. Pick Doors, choose a door from the cards, then point at one of your walls and click.",
    hint: "Press F before clicking to flip which way the door faces.",
    target: "tool-door,panel-build",
    done: (ctx) => {
      const { now, base } = counts(ctx);
      return now.doors > base.doors;
    },
  },
  {
    id: "window",
    title: "Add a window",
    text: "Now pick Windows, choose one you like and click on a wall to let some light in.",
    hint: "Walls in the way? Press C to cut them away so you can see inside.",
    target: "tool-window,panel-build",
    done: (ctx) => {
      const { now, base } = counts(ctx);
      return now.windows > base.windows;
    },
  },
  {
    id: "blueprint",
    title: "Place a café",
    text: "Building everything by hand takes a while, so let's use a ready-made one. Open the Blueprints tab, pick the café and click an empty spot on your lot.",
    hint: "Press R to turn it before you click. You can also furnish your own room from the Buy tab instead.",
    target: "panel-blueprints",
    done: (ctx) => {
      const { now, base } = counts(ctx);
      return now.objects > base.objects;
    },
  },
  {
    id: "businesses",
    title: "It's a business!",
    text: "Buildings turn into businesses by themselves, based on the rooms and furniture inside. Open the Businesses tab to see your café, its quality and anything it still needs.",
    hint: "✓ means ready, ⚠ is a warning and ⛔ is a problem. Click a business to set its price, hours and staff.",
    target: "panel-business",
    done: ({ ui }) => ui.panel === "business",
  },
  {
    id: "mountain",
    title: "Off to the mountain",
    text: "Guests come here to ski. Press “⛰ Mountain” at the top of the screen to go up the hill.",
    hint: "The M key works too.",
    target: "to-mountain",
    done: ({ ui }) => ui.mode === "mountain",
  },
  {
    id: "lift",
    title: "Build a lift",
    text: "Open the Lifts tab and pick a lift. Click low on the slope, near the village, for the bottom station, then click higher up for the top.",
    hint: "The towers go in by themselves. Esc cancels if you change your mind.",
    target: "lift-cards,mpanel-lifts",
    done: (ctx) => {
      const { now, base } = counts(ctx);
      return now.lifts > base.lifts;
    },
  },
  {
    id: "trail",
    title: "Paint a trail",
    text: "Open the Trails tab and press “Paint a trail”. Start at the top of your lift, hold the mouse button and drag down the hill to the bottom station.",
    hint: "Steeper trails get harder signs (● ■ ◆). The Ski area tab lists anything that doesn't connect.",
    target: "tool-trail,mpanel-trails",
    done: (ctx) => {
      const { now, base } = counts(ctx);
      return now.trails > base.trails;
    },
  },
  {
    id: "clock",
    title: "Open for business",
    text: "The game waits, paused at 8:00, until you're ready. Press ▶ next to the clock under the top bar to start the day. Guests arrive in the morning.",
    hint: "▶▶ and ▶▶▶ are faster. The space bar pauses and restarts.",
    target: "sim-1x",
    done: ({ ui, sim }) => (ui.speed ?? 0) > 0 || (sim?.speed ?? 0) > 0,
  },
  {
    id: "resort",
    title: "Watch your resort",
    text: "Press “📊 Resort” to see how it's going: how many guests came, how happy they are, and the money coming in and going out today.",
    hint: "Click any guest on screen to see what they think.",
    target: "resort-toggle",
    done: ({ ui }) => !!ui.resortOpen,
  },
  {
    id: "done",
    title: "You're all set!",
    text: "That's the basics. Keep adding lifts, trails, a hotel and a ski rental to bring in more guests. ⏩ fast-forwards a whole day in a few seconds.",
    hint: "The 🗺 menu shows map overlays like snow depth and crowds. Each season lasts 120 days and ends with a report card. The game saves by itself, and the ❔ Help button lists every control.",
    target: "sim-ff",
    info: true,
    done: () => true,
  },
];

// ------------------------------------------------------------------ M9: "Your first summer"

/** Is there a bike trail on the mountain? */
export function hasBikeTrail(world: World): boolean {
  for (const t of world.trails.values()) if (trailKind(t) === "bike") return true;
  return false;
}
/** Is there a lift that carries bikes in summer (lifts.json `summer.bikes`)? */
export function hasBikeLift(world: World): boolean {
  for (const l of world.lifts.values()) if (world.catalog.lifts.find((d) => d.id === l.def)?.summer?.bikes) return true;
  return false;
}
/** Is any village tile water? */
export function hasLake(world: World): boolean {
  return world.terrain.ground.includes(GROUND.water);
}
/** Is a placed object providing a capability (e.g. "beach")? */
export function hasObjectProviding(world: World, cap: string): boolean {
  const ids = new Set(world.catalog.objects.filter((o) => (o.provides as string[] | undefined)?.includes(cap)).map((o) => o.id));
  if (!ids.size) return false;
  for (const o of world.objects.values()) if (ids.has(o.def)) return true;
  return false;
}

export const SUMMER_TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: "summer-welcome",
    title: "Your first summer!",
    text: "The snow has melted and Alexa Ridge is open for summer. Guests now come to hike, ride bikes, take the lifts for the view and play at the lake. Four quick steps get you started.",
    hint: "Ski runs are closed until winter, and the rink and tubing hill wait for the snow. Operations has a Summer section for prices and lift hours.",
    info: true,
    done: () => true,
  },
  {
    id: "bike-trail",
    title: "Paint a bike trail",
    text: "Go to the mountain, open Trails and pick “🚵 Bike trail”. Drag from the top of a lift down the hill, just like a ski run.",
    hint: "Hiking trails (🥾) can go up or down and start right in the village. Bike trails can get berms, jumps and rock gardens in their info panel.",
    target: "trail-kind-bike,mpanel-trails,to-mountain",
    done: ({ world }) => hasBikeTrail(world),
  },
  {
    id: "bike-lift",
    title: "Open a lift for bikes",
    text: "Riders need a lift that carries bikes: a detachable chair, six-pack or gondola. Build one from the Lifts tab, with its top station where your bike trail starts.",
    hint: "Lift cards marked “☀️ 🚵” carry bikes. Plain chairs run in summer for sightseeing only; carpets and T-bars stay closed.",
    target: "liftdef-detach4,mpanel-lifts,to-mountain",
    done: ({ world }) => hasBikeLift(world),
  },
  {
    id: "lake",
    title: "Dig a lake",
    text: "Back in the village, build on your lot, open Terrain and pick “Lake”. Drag to paint water. Guests swim, paddle and fish when it's hot.",
    hint: "“Drain” turns water back into grass. Heat waves bring big crowds to the lake.",
    target: "terrain-lake,tool-terrain,edit-lot,to-village",
    done: ({ world }) => hasLake(world),
  },
  {
    id: "beach",
    title: "Place a beach",
    text: "Open Outdoor in the village bar and place a beach right at the water's edge. It becomes a lake business by itself.",
    hint: "Swim docks, boat rentals and fishing piers also need to touch the water. The Businesses tab warns if one doesn't.",
    target: "vpanel-outdoor,to-village",
    done: ({ world }) => hasObjectProviding(world, "beach"),
  },
  {
    id: "summer-done",
    title: "Have a great summer!",
    text: "That's it. Summer lasts until mid-September and ends with its own report card. Then the snow comes back and winter starts again.",
    hint: "Rain makes bike trails muddy, and thunderstorms stop chairs and gondolas in the afternoon. The Conditions tab shows which trails are open.",
    info: true,
    done: () => true,
  },
];

/**
 * The step to show after this update: the next one if the current (non-info) step is done, else the same one.
 * Info steps only move on when the player presses Next. Returns TUTORIAL_STEPS.length when the last step is done.
 */
export function nextStep(index: number, ctx: TutorialCtx, baseline?: TutorialSnapshot, steps: TutorialStep[] = TUTORIAL_STEPS): number {
  const step = steps[index];
  if (!step || step.info) return index;
  return step.done({ ...ctx, baseline: baseline ?? ctx.baseline }) ? index + 1 : index;
}

/** Whether Next can be pressed: info steps always, other steps once they're done. */
export function canAdvance(index: number, ctx: TutorialCtx, baseline?: TutorialSnapshot, steps: TutorialStep[] = TUTORIAL_STEPS): boolean {
  const step = steps[index];
  if (!step) return false;
  return !!step.info || step.done({ ...ctx, baseline: baseline ?? ctx.baseline });
}

// ------------------------------------------------------------------ persistence

export const TUTORIAL_KEY = "alexa-ridge:tutorial";
export type TutorialStorage = Pick<Storage, "getItem" | "setItem">;

/** Saved progress, or null if the tutorial has never been started (or the storage is blocked or holds junk). */
export function loadTutorial(storage: TutorialStorage): TutorialState | null {
  try {
    const raw = storage.getItem(TUTORIAL_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<TutorialState>;
    if (!v || typeof v !== "object") return null;
    const step = Number.isFinite(v.step) ? Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, Math.floor(v.step as number))) : 0;
    return { step, dismissed: !!v.dismissed, completed: !!v.completed };
  } catch {
    return null;
  }
}

export function saveTutorial(storage: TutorialStorage, state: TutorialState): boolean {
  try {
    storage.setItem(TUTORIAL_KEY, JSON.stringify({ step: state.step, dismissed: state.dismissed, completed: state.completed }));
    return true;
  } catch {
    return false; // storage full or blocked
  }
}

/** M9: start the "Your first summer" steps the first time the resort is in summer (summerTutorialDone not set). */
export function shouldStartSummerTutorial(sim: Pick<SimState, "season" | "summerTutorialDone"> | null | undefined): boolean {
  return sim?.season?.kind === "summer" && !sim.summerTutorialDone;
}

/** Start the tutorial by itself only on a true first run: no tutorial progress saved and no autosave to continue. */
export function shouldAutoStart(saved: TutorialState | null, hasAutosave: boolean): boolean {
  if (saved) return !saved.dismissed && !saved.completed; // resume an unfinished tutorial
  return !hasAutosave;
}
