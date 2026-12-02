// The World: all mutable game state. Rendering and UI read it; only Commands mutate it.
import { catalog, type Catalog } from "./catalog";
import { generateLots, generateTerrain, type Lot, type Terrain } from "./terrain";
import type { Opening, Wall } from "./walls";
import type { Roof } from "./roofs";
import type { Stair } from "./stairs";
import type { PlacedObject } from "./objects";
import { LEVEL_HEIGHT } from "./types";
import type { GP } from "./types";

export const VILLAGE_SIZE = 256;
export const START_MONEY = 250_000;

export type ChangeKind = "walls" | "floors" | "openings" | "lots" | "money" | "roofs" | "stairs" | "terrain" | "objects" | "rooms";

/** Height (m) of a level's floor on a lot. Level 0 sits on the foundation; -1 is the basement. */
export function levelBase(lot: Lot, level: number): number {
  return lot.height + lot.foundation + level * LEVEL_HEIGHT;
}

export class World {
  readonly seed: number;
  readonly catalog: Catalog;
  readonly terrain: Terrain;
  readonly lots: Lot[];
  money: number;
  readonly walls = new Map<string, Wall>();
  readonly openings = new Map<string, Opening>();
  /** wall key -> opening id */
  readonly openingBySeg = new Map<string, string>();
  /** floor key (level:x:y:q) -> covering ref ("id@swatch") */
  readonly floors = new Map<string, string>();
  readonly roofs = new Map<string, Roof>();
  readonly stairs = new Map<string, Stair>();
  readonly objects = new Map<string, PlacedObject>();
  /** Player-chosen room types: room id (see rooms.ts) -> room type id. Detected types are used otherwise. */
  readonly roomTypes = new Map<string, string>();
  nextId = 1;
  private listeners = new Set<(kinds: Set<ChangeKind>, lots: Set<number>) => void>();
  private pendingKinds = new Set<ChangeKind>();
  private pendingLots = new Set<number>();
  version = 0;

  constructor(seed = 20261130, size = VILLAGE_SIZE, cat: Catalog = catalog) {
    this.seed = seed;
    this.catalog = cat;
    this.lots = generateLots(size, seed);
    this.terrain = generateTerrain(size, seed, this.lots);
    this.money = START_MONEY;
  }

  newId(prefix: string): string {
    return `${prefix}${this.nextId++}`;
  }
  /** The id newId() would return next, without using it up (for previews). */
  peekId(prefix: string): string {
    return `${prefix}${this.nextId}`;
  }

  lot(id: number): Lot | undefined {
    return this.lots.find((l) => l.id === id);
  }

  /** Lot whose closed rectangle contains the grid point (edges included). */
  lotAtPoint(p: GP): Lot | undefined {
    return this.lots.find((l) => p.x >= l.x && p.x <= l.x + l.w && p.y >= l.y && p.y <= l.y + l.h);
  }

  /** Lot containing the tile (x,y). */
  lotAtTile(x: number, y: number): Lot | undefined {
    return this.lots.find((l) => x >= l.x && x < l.x + l.w && y >= l.y && y < l.y + l.h);
  }

  addWall(w: Wall): void {
    this.walls.set(w.key, w);
  }
  removeWall(key: string): void {
    this.walls.delete(key);
  }
  addOpening(o: Opening): void {
    this.openings.set(o.id, o);
    for (const s of o.segs) this.openingBySeg.set(s, o.id);
  }
  removeOpening(id: string): void {
    const o = this.openings.get(id);
    if (!o) return;
    for (const s of o.segs) this.openingBySeg.delete(s);
    this.openings.delete(id);
  }

  /** Mark something changed; listeners are notified in flush() (called once per command). */
  touch(kind: ChangeKind, lotId?: number): void {
    this.pendingKinds.add(kind);
    if (lotId !== undefined) this.pendingLots.add(lotId);
  }
  flush(): void {
    if (!this.pendingKinds.size) return;
    this.version++;
    const k = this.pendingKinds,
      l = this.pendingLots;
    this.pendingKinds = new Set();
    this.pendingLots = new Set();
    for (const fn of this.listeners) fn(k, l);
  }
  onChange(fn: (kinds: Set<ChangeKind>, lots: Set<number>) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
