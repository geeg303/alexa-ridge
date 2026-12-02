// Commands: every edit to the World is a Command with apply/revert and a cost. Undo/redo + cost preview.
import type { Lot } from "./terrain";
import type { Opening, Wall } from "./walls";
import type { Roof } from "./roofs";
import type { Stair } from "./stairs";
import type { PlacedObject } from "./objects";
import type { BizSettings } from "./world";
import type { Trail } from "./trails";
import type { Lift } from "./lifts";
import type { World } from "./world";

export interface Command {
  label: string;
  /** Money taken by apply (negative = refund). */
  cost: number;
  /** Lots whose geometry this command touches (for redraw). */
  lots: number[];
  apply(w: World): void;
  revert(w: World): void;
}

export class History {
  private done: Command[] = [];
  private undone: Command[] = [];
  constructor(private readonly limit = 200) {}

  get canUndo(): boolean {
    return this.done.length > 0;
  }
  get canRedo(): boolean {
    return this.undone.length > 0;
  }
  peekUndo(): Command | undefined {
    return this.done[this.done.length - 1];
  }
  peekRedo(): Command | undefined {
    return this.undone[this.undone.length - 1];
  }

  /** Runs a command. Returns false (and changes nothing) if the player can't afford it. */
  exec(w: World, c: Command): boolean {
    if (c.cost > 0 && c.cost > w.money) return false;
    run(w, c, true);
    this.done.push(c);
    if (this.done.length > this.limit) this.done.shift();
    this.undone = [];
    return true;
  }
  undo(w: World): boolean {
    const c = this.done.pop();
    if (!c) return false;
    run(w, c, false);
    this.undone.push(c);
    return true;
  }
  redo(w: World): boolean {
    const c = this.undone[this.undone.length - 1];
    if (!c) return false;
    if (c.cost > 0 && c.cost > w.money) return false;
    this.undone.pop();
    run(w, c, true);
    this.done.push(c);
    return true;
  }
  clear(): void {
    this.done = [];
    this.undone = [];
  }
}

function run(w: World, c: Command, forward: boolean): void {
  if (forward) {
    c.apply(w);
    w.money -= c.cost;
  } else {
    c.revert(w);
    w.money += c.cost;
  }
  if (c.cost !== 0) w.touch("money");
  for (const l of c.lots) w.touch("lots", l);
  w.flush();
}

/** Generic structural diff: walls/openings/floors added and removed. */
export interface Diff {
  addWalls?: Wall[];
  removeWalls?: Wall[];
  addOpenings?: Opening[];
  removeOpenings?: Opening[];
  /** floor key -> [before, after] covering ref (undefined = no floor) */
  floors?: Map<string, [string | undefined, string | undefined]>;
  /** wall key -> [before, after] per-side covers */
  covers?: Map<string, [Wall["cover"], Wall["cover"]]>;
  addRoofs?: Roof[];
  removeRoofs?: Roof[];
  addStairs?: Stair[];
  removeStairs?: Stair[];
  addObjects?: PlacedObject[];
  removeObjects?: PlacedObject[];
  /** room id -> [before, after] player-chosen room type */
  roomTypes?: Map<string, [string | undefined, string | undefined]>;
  foundation?: { lotId: number; before: number; after: number };
  /** tile index -> [before, after] path id */
  paths?: Map<number, [string | undefined, string | undefined]>;
  /** business key -> [before, after] settings */
  biz?: Map<string, [BizSettings | undefined, BizSettings | undefined]>;
  /** terrain grid-point index -> [before, after] height; tile index -> [before, after] ground */
  heights?: Map<number, [number, number]>;
  ground?: Map<number, [number, number]>;
  /** trail / lift id -> [before, after] (undefined = none) */
  trails?: Map<string, [Trail | undefined, Trail | undefined]>;
  lifts?: Map<string, [Lift | undefined, Lift | undefined]>;
}

export function diffCommand(label: string, cost: number, lots: number[], d: Diff): Command {
  const setFloors = (w: World, which: 0 | 1) => {
    if (!d.floors) return;
    for (const [k, v] of d.floors) {
      const val = v[which];
      if (val === undefined) w.floors.delete(k);
      else w.floors.set(k, val);
    }
    w.touch("floors");
  };
  const setCovers = (w: World, which: 0 | 1) => {
    if (!d.covers) return;
    for (const [k, v] of d.covers) {
      const wall = w.walls.get(k);
      if (wall) w.walls.set(k, { ...wall, cover: v[which] });
    }
  };
  const setTerrain = (w: World, which: 0 | 1) => {
    if (d.heights) {
      for (const [i, v] of d.heights) w.terrain.heights[i] = v[which];
      w.touch("terrain");
    }
    if (d.ground) {
      for (const [i, v] of d.ground) w.terrain.ground[i] = v[which];
      w.touch("terrain");
    }
  };
  const setRoomTypes = (w: World, which: 0 | 1) => {
    if (!d.roomTypes) return;
    for (const [k, v] of d.roomTypes) {
      if (v[which] === undefined) w.roomTypes.delete(k);
      else w.roomTypes.set(k, v[which]!);
    }
    w.touch("rooms");
  };
  const setMaps = (w: World, which: 0 | 1) => {
    if (d.paths) {
      for (const [k, v] of d.paths) {
        if (v[which] === undefined) w.paths.delete(k);
        else w.paths.set(k, v[which]!);
      }
      w.touch("paths");
    }
    if (d.biz) {
      for (const [k, v] of d.biz) {
        if (v[which] === undefined) w.biz.delete(k);
        else w.biz.set(k, v[which]!);
      }
      w.touch("business");
    }
    if (d.trails) {
      for (const [k, v] of d.trails) {
        if (v[which] === undefined) w.trails.delete(k);
        else w.trails.set(k, v[which]!);
      }
      w.touch("trails");
    }
    if (d.lifts) {
      for (const [k, v] of d.lifts) {
        if (v[which] === undefined) w.lifts.delete(k);
        else w.lifts.set(k, v[which]!);
      }
      w.touch("lifts");
    }
  };
  const setFoundation = (w: World, which: 0 | 1) => {
    if (!d.foundation) return;
    const l = w.lot(d.foundation.lotId);
    if (l) l.foundation = which ? d.foundation.after : d.foundation.before;
  };
  return {
    label,
    cost,
    lots,
    apply(w) {
      for (const o of d.removeOpenings ?? []) w.removeOpening(o.id);
      for (const x of d.removeWalls ?? []) w.removeWall(x.key);
      for (const r of d.removeRoofs ?? []) w.roofs.delete(r.id);
      for (const st of d.removeStairs ?? []) w.stairs.delete(st.id);
      for (const o of d.removeObjects ?? []) w.objects.delete(o.id);
      for (const x of d.addWalls ?? []) w.addWall(x);
      for (const o of d.addObjects ?? []) w.objects.set(o.id, o);
      for (const o of d.addOpenings ?? []) w.addOpening(o);
      for (const r of d.addRoofs ?? []) w.roofs.set(r.id, r);
      for (const st of d.addStairs ?? []) w.stairs.set(st.id, st);
      setCovers(w, 1);
      setFloors(w, 1);
      setTerrain(w, 1);
      setFoundation(w, 1);
      setRoomTypes(w, 1);
      setMaps(w, 1);
      if (d.addObjects || d.removeObjects) w.touch("objects");
      w.touch("walls");
      w.touch("openings");
    },
    revert(w) {
      for (const o of d.addObjects ?? []) w.objects.delete(o.id);
      for (const o of d.removeObjects ?? []) w.objects.set(o.id, o);
      for (const st of d.addStairs ?? []) w.stairs.delete(st.id);
      for (const r of d.addRoofs ?? []) w.roofs.delete(r.id);
      for (const o of d.addOpenings ?? []) w.removeOpening(o.id);
      for (const x of d.addWalls ?? []) w.removeWall(x.key);
      for (const x of d.removeWalls ?? []) w.addWall(x);
      for (const o of d.removeOpenings ?? []) w.addOpening(o);
      for (const r of d.removeRoofs ?? []) w.roofs.set(r.id, r);
      for (const st of d.removeStairs ?? []) w.stairs.set(st.id, st);
      setCovers(w, 0);
      setFloors(w, 0);
      setTerrain(w, 0);
      setFoundation(w, 0);
      setRoomTypes(w, 0);
      setMaps(w, 0);
      if (d.addObjects || d.removeObjects) w.touch("objects");
      w.touch("walls");
      w.touch("openings");
    },
  };
}

export function buyLotCommand(lot: Lot): Command {
  return {
    label: `Buy lot ${lot.name}`,
    cost: lot.price,
    lots: [lot.id],
    apply(w) {
      const l = w.lot(lot.id);
      if (l) l.owned = true;
    },
    revert(w) {
      const l = w.lot(lot.id);
      if (l) l.owned = false;
    },
  };
}
