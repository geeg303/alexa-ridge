// Which world a page load starts from: a save picked in the menu (this load only), else the autosave, else a new game.
// An autosave that can't be loaded (damaged, or written by a newer version of the game) is never silently replaced:
// it is copied aside first (storage.ts setAside), and if even that fails, autosaving stays off for the session.
import { loadWorld, type SaveFile } from "../core/save";
import type { World } from "../core/world";
import { readSlot, setAside, type KV } from "./storage";

export interface Start {
  world?: World;
  /** a message for the player (shown as a toast) */
  note?: string;
  /** false: don't autosave this session (the unreadable autosave couldn't be copied aside) */
  autosave: boolean;
  /** where the unreadable or partly-loaded autosave was copied to */
  keptAs?: string;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function startingWorld(store: KV, autosaveKey: string, pick: SaveFile | "new" | null, now = new Date()): Start {
  if (pick === "new") return { note: "New game started.", autosave: true };
  let pickProblem = "";
  if (pick) {
    try {
      const { world, warnings } = loadWorld(pick);
      return { world, note: warnings.length ? `Loaded, but ${warnings.length} item(s) were skipped: ${warnings[0]}` : "Game loaded.", autosave: true };
    } catch (e) {
      pickProblem = `Couldn't load that save (${msg(e)}). `;
    }
  }
  const { raw, save } = readSlot(store, autosaveKey);
  if (raw === null) return pickProblem ? { note: pickProblem + "Starting a new game.", autosave: true } : { autosave: true };
  let problem: string;
  try {
    if (!save) throw new Error("it isn't readable");
    const { world, warnings } = loadWorld(save);
    if (!warnings.length) return { world, note: pickProblem + "Welcome back! Continuing where you left off.", autosave: true };
    // it loads, but some items are dropped: keep the original too before the next autosave replaces it
    const keptAs = setAside(store, autosaveKey, now) ?? undefined;
    const kept = keptAs ? ` The original autosave was kept as "${keptAs}".` : "";
    return { world, note: `${pickProblem}Loaded, but ${warnings.length} item(s) were skipped: ${warnings[0]}${kept}`, autosave: true, keptAs };
  } catch (e) {
    problem = msg(e);
  }
  const keptAs = setAside(store, autosaveKey, now);
  if (!keptAs)
    return {
      note: `${pickProblem}Your autosave couldn't be loaded (${problem}) and there's no room to keep a copy, so autosave is off for now to avoid replacing it. Starting a new game.`,
      autosave: false,
    };
  return {
    note: `${pickProblem}Your autosave couldn't be loaded (${problem}). It was kept as "${keptAs}" in this browser's storage. Starting a new game.`,
    autosave: true,
    keptAs,
  };
}
