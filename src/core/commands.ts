// Commands: every edit to the World is a Command with apply/revert and a cost. Undo/redo + cost preview.
import type { Lot } from "./terrain";
import type { Opening, Wall } from "./walls";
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
  /** floor key -> [before, after] covering id (undefined = no floor) */
  floors?: Map<string, [string | undefined, string | undefined]>;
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
  return {
    label,
    cost,
    lots,
    apply(w) {
      for (const o of d.removeOpenings ?? []) w.removeOpening(o.id);
      for (const x of d.removeWalls ?? []) w.removeWall(x.key);
      for (const x of d.addWalls ?? []) w.addWall(x);
      for (const o of d.addOpenings ?? []) w.addOpening(o);
      setFloors(w, 1);
      w.touch("walls");
      w.touch("openings");
    },
    revert(w) {
      for (const o of d.addOpenings ?? []) w.removeOpening(o.id);
      for (const x of d.addWalls ?? []) w.removeWall(x.key);
      for (const x of d.removeWalls ?? []) w.addWall(x);
      for (const o of d.removeOpenings ?? []) w.addOpening(o);
      setFloors(w, 0);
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
