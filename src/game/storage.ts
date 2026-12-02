// Browser storage: autosave, a manual save slot, and the player's own blueprints. All JSON in localStorage.
import type { Blueprint } from "../core/blueprints";
import { SAVE_TAG, type SaveFile } from "../core/save";

const KEY = {
  autosave: `${SAVE_TAG}:autosave`,
  slot: `${SAVE_TAG}:save`,
  boot: `${SAVE_TAG}:boot`, // a save to load on the next page load (sessionStorage)
  blueprints: `${SAVE_TAG}:blueprints`,
};

export type SlotId = "autosave" | "slot";

function read<T>(store: Storage, key: string): T | null {
  try {
    const s = store.getItem(key);
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}

function write(store: Storage, key: string, v: unknown): boolean {
  try {
    store.setItem(key, JSON.stringify(v));
    return true;
  } catch {
    return false; // storage full or blocked
  }
}

export const saves = {
  get: (slot: SlotId) => read<SaveFile>(localStorage, KEY[slot]),
  put: (slot: SlotId, s: SaveFile) => write(localStorage, KEY[slot], s),
  clear: (slot: SlotId) => localStorage.removeItem(KEY[slot]),
  /** Ask the next page load to start from this save (or a brand-new game when null). */
  bootWith: (s: SaveFile | "new") => write(sessionStorage, KEY.boot, s),
  takeBoot: (): SaveFile | "new" | null => {
    const v = read<SaveFile | "new">(sessionStorage, KEY.boot);
    sessionStorage.removeItem(KEY.boot);
    return v;
  },
};

export const userBlueprints = {
  list: (): Blueprint[] => read<Blueprint[]>(localStorage, KEY.blueprints) ?? [],
  add(bp: Blueprint): boolean {
    return write(localStorage, KEY.blueprints, [...this.list().filter((b) => b.id !== bp.id), bp]);
  },
  remove(id: string): void {
    write(localStorage, KEY.blueprints, this.list().filter((b) => b.id !== id));
  },
};

export function downloadJson(name: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
