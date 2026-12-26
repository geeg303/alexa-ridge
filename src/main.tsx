import { render } from "preact";
import { validateCatalog, catalog } from "./core/catalog";
import { Game } from "./game/engine";
import { App } from "./ui/App";
import * as plan from "./core/plan";
import * as build2 from "./core/build2";
import * as objects from "./core/objects";
import * as blueprints from "./core/blueprints";
import * as trails from "./core/trails";
import * as lifts from "./core/lifts";
import * as skiNetwork from "./core/skiNetwork";
import { loadWorld, serializeWorld } from "./core/save";
import { wallKey } from "./core/walls";
import { World as WorldClass, type World } from "./core/world";
import { addStarterLake } from "./core/lake";
import { saves } from "./game/storage";
import { runPreview } from "./preview";
import "./style.css";

const problems = validateCatalog(catalog);
if (problems.length) console.error("Catalog problems:\n" + problems.join("\n"));

if (new URLSearchParams(location.search).get("preview") === "objects") runPreview();
else boot();

/** Start from: a save chosen in the menu (this page load only), else the autosave, else a new game. */
function startingWorld(): { world?: World; note?: string } {
  const pick = saves.takeBoot();
  if (pick === "new") return { note: "New game started." };
  const save = pick ?? saves.get("autosave");
  if (!save) return {};
  try {
    const { world, warnings } = loadWorld(save);
    return { world, note: warnings.length ? `Loaded, but ${warnings.length} item(s) were skipped: ${warnings[0]}` : pick ? "Game loaded." : "Welcome back! Continuing where you left off." };
  } catch (e) {
    return { note: `Couldn't load the save (${(e as Error).message}). Starting a new game.` };
  }
}

function boot(): void {
  const canvas = document.getElementById("view") as HTMLCanvasElement;
  // ?bench=1: a throwaway performance scene. It starts from a fresh world and never autosaves, so a shared
  // ?bench=1 link can't replace the visitor's own game.
  const bench = new URLSearchParams(location.search).has("bench");
  const { world: loaded, note } = bench ? { world: undefined, note: undefined } : startingWorld();
  let world = loaded;
  if (!world) {
    // a brand-new game: the village comes with a small lake (M9)
    world = new WorldClass();
    addStarterLake(world);
    world.flush();
  }
  const game = new Game(canvas, world);
  if (bench) game.autosaveEnabled = false;
  (window as unknown as { __alexa: unknown }).__alexa = { game, world: game.world, serialize: () => serializeWorld(game.world) };
  // debug/test helpers (planners are pure functions; harmless to expose)
  (window as unknown as { __alexaPlan: unknown }).__alexaPlan = { ...plan, ...build2, ...objects, ...blueprints, ...trails, ...lifts, ...skiNetwork, wallKey };
  render(<App game={game} />, document.getElementById("ui")!);
  if (note) setTimeout(() => game.toast(note), 300);
  // ?bench=1: build the performance reference scene (30 built lots, ~500 guests) and show the frame stats
  if (bench) {
    void import("./dev/referenceScene").then(({ buildReferenceScene }) => {
      const r = buildReferenceScene(game.world, game.history, { sim: game.sim });
      game.setStats(true);
      game.setSpeed(1);
      game.toast(`Reference scene: ${r.built} buildings, ${game.sim.state.guests.filter((g) => g.act.k !== "gone").length} guests. Test scene: not autosaved. Press F3 to hide the stats.`);
    });
  }
}
