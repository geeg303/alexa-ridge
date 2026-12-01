import { render } from "preact";
import { validateCatalog, catalog } from "./core/catalog";
import { Game } from "./game/engine";
import { App } from "./ui/App";
import * as plan from "./core/plan";
import * as build2 from "./core/build2";
import { wallKey } from "./core/walls";
import "./style.css";

const problems = validateCatalog(catalog);
if (problems.length) console.error("Catalog problems:\n" + problems.join("\n"));

const canvas = document.getElementById("view") as HTMLCanvasElement;
const game = new Game(canvas);
(window as unknown as { __alexa: unknown }).__alexa = { game, world: game.world };
// debug/test helpers (planners are pure functions; harmless to expose)
(window as unknown as { __alexaPlan: unknown }).__alexaPlan = { ...plan, ...build2, wallKey };
render(<App game={game} />, document.getElementById("ui")!);
