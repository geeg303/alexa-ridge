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

/** The bits of the Web Storage API used here (so the boot logic can be unit-tested with a plain Map). */
export type KV = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export const CORRUPT_PREFIX = `${SAVE_TAG}:autosave-corrupt-`;
const KEEP_CORRUPT = 3; // older set-aside copies beyond this are deleted so they can't fill the storage

/**
 * Copy a stored save that couldn't be loaded to `alexa-ridge:autosave-corrupt-<time>` before the game replaces it,
 * so it can still be exported or loaded by a newer version. Returns the key it was kept under, or null when there was
 * nothing to keep or the storage is full (then the caller must not overwrite the original either).
 */
export function setAside(store: KV, key: string, now = new Date()): string | null {
  let raw: string | null;
  try {
    raw = store.getItem(key);
  } catch {
    return null;
  }
  if (raw === null) return null;
  const old: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k?.startsWith(CORRUPT_PREFIX)) old.push(k);
  }
  old.sort();
  while (old.length >= KEEP_CORRUPT) store.removeItem(old.shift()!);
  const dest = CORRUPT_PREFIX + now.toISOString().replace(/[:.]/g, "-");
  try {
    store.setItem(dest, raw);
    return dest;
  } catch {
    return null;
  }
}

/** The raw stored text of a slot, and the parsed save (null when it's missing or not even JSON). */
export function readSlot(store: KV, key: string): { raw: string | null; save: SaveFile | null } {
  let raw: string | null = null;
  try {
    raw = store.getItem(key);
    return { raw, save: raw ? (JSON.parse(raw) as SaveFile) : null };
  } catch {
    return { raw, save: null };
  }
}

export const saves = {
  /** the raw autosave key, for set-aside copies */
  key: (slot: SlotId) => KEY[slot],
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
