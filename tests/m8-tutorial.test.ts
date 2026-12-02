import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { planPlaceBlueprint, STARTERS } from "../src/core/blueprints";
import { History } from "../src/core/commands";
import { planLift } from "../src/core/lifts";
import { mountainFrom } from "../src/core/mountain";
import { planOpening, planRoom } from "../src/core/plan";
import { planTrail, type P2 } from "../src/core/trails";
import { wallKey } from "../src/core/walls";
import { World } from "../src/core/world";
import {
  canAdvance,
  loadTutorial,
  nextStep,
  saveTutorial,
  shouldAutoStart,
  snapshot,
  TUTORIAL_KEY,
  TUTORIAL_STEPS,
  type TutorialCtx,
  type TutorialSnapshot,
  type TutorialStorage,
} from "../src/core/tutorial";

const tan = (d: number) => Math.tan((d * Math.PI) / 180);
const line = (x: number, z0: number, z1: number, step = 10): P2[] => {
  const out: P2[] = [];
  for (let z = z0; z <= z1; z += step) out.push({ x, z });
  return out;
};

function setup() {
  const w = new World(4321);
  w.money = 10_000_000;
  w.setMountain(mountainFrom((_x, z) => Math.max(0, -z) * tan(15)));
  const l = w.lots.find((x) => x.owned)!;
  const h = new History();
  const run = (p: { cmd: unknown; issues: string[] }) => {
    if (!p.cmd) throw new Error("plan failed: " + p.issues.join("; "));
    expect(h.exec(w, p.cmd as never)).toBe(true);
  };
  const ui: TutorialCtx["ui"] = { mode: "village", lotId: null, tool: "select", panel: "build", resortOpen: false, speed: 0 };
  return { w, l, run, ui };
}

/** Plays the tutorial like the App does: the baseline is taken whenever the step changes; info steps need Next. */
class Driver {
  index = 0;
  base: TutorialSnapshot;
  constructor(readonly s: ReturnType<typeof setup>) {
    this.base = snapshot(s.w, null);
  }
  ctx(): TutorialCtx {
    return { world: this.s.w, ui: this.s.ui, sim: null, baseline: this.base };
  }
  get id() {
    return TUTORIAL_STEPS[this.index]?.id ?? "end";
  }
  update() {
    const n = nextStep(this.index, this.ctx(), this.base);
    if (n !== this.index) {
      this.index = n;
      this.base = snapshot(this.s.w, null);
    }
    return this.id;
  }
  next() {
    expect(canAdvance(this.index, this.ctx(), this.base)).toBe(true);
    this.index++;
    this.base = snapshot(this.s.w, null);
  }
}

describe("M8 tutorial steps", () => {
  it("has 12-14 friendly steps with unique ids, text and a done check", () => {
    expect(TUTORIAL_STEPS.length).toBeGreaterThanOrEqual(12);
    expect(TUTORIAL_STEPS.length).toBeLessThanOrEqual(14);
    expect(new Set(TUTORIAL_STEPS.map((s) => s.id)).size).toBe(TUTORIAL_STEPS.length);
    for (const s of TUTORIAL_STEPS) {
      expect(s.title.trim().length).toBeGreaterThan(0);
      expect(s.text.trim().length).toBeGreaterThan(20);
      expect(s.text.length).toBeLessThan(300);
      if (s.hint !== undefined) expect(s.hint.trim().length).toBeGreaterThan(0);
      expect(typeof s.done).toBe("function");
    }
    expect(TUTORIAL_STEPS[0].info).toBe(true);
    expect(TUTORIAL_STEPS[TUTORIAL_STEPS.length - 1].info).toBe(true);
  });

  it("completes in order as the player really builds", () => {
    const s = setup();
    const { w, l, run, ui } = s;
    const d = new Driver(s);
    const x = l.x + 2,
      y = l.y + 2;

    expect(d.update()).toBe("welcome"); // info: waits for Next
    d.next();
    expect(d.update()).toBe("select-lot");
    expect(canAdvance(d.index, d.ctx())).toBe(false);
    ui.lotId = w.lots.find((q) => !q.owned)!.id; // a lot for sale doesn't count
    expect(d.update()).toBe("select-lot");
    ui.lotId = l.id;
    expect(d.update()).toBe("enter-lot");
    ui.mode = "lot";
    ui.tool = "room";
    expect(d.update()).toBe("room");

    run(planRoom(w, l.id, 0, { x, y }, { x: x + 6, y: y + 5 }, "wall-plaster", "floor-oak"));
    expect(d.update()).toBe("door");
    expect(d.update()).toBe("door"); // building walls doesn't count as a door
    run(planOpening(w, l.id, wallKey(0, { x: x + 2, y: y + 5 }, { x: x + 3, y: y + 5 }), "door-pine", false));
    expect(d.update()).toBe("window");
    run(planOpening(w, l.id, wallKey(0, { x: x + 4, y }, { x: x + 5, y }), "win-small", false));
    expect(d.update()).toBe("blueprint");

    ui.panel = "blueprints";
    expect(d.update()).toBe("blueprint");
    run(planPlaceBlueprint(w, l.id, STARTERS.find((b) => b.id === "starter-cafe")!, x + 14, y, 0));
    expect(d.update()).toBe("businesses");
    ui.panel = "business";
    expect(d.update()).toBe("mountain");

    ui.mode = "mountain";
    expect(d.update()).toBe("lift");
    const lx = Math.round(l.x + l.w / 2);
    run(planLift(w, "quad", { x: lx, z: -30 }, { x: lx, z: -500 }));
    expect(d.update()).toBe("trail");
    run(planTrail(w, line(lx, -490, -40), { width: 20 }));
    expect(d.update()).toBe("clock");

    ui.speed = 1;
    expect(d.update()).toBe("resort");
    ui.resortOpen = true;
    expect(d.update()).toBe("done");
    expect(d.update()).toBe("done"); // info: waits for Finish
    d.next();
    expect(d.id).toBe("end");
  });

  it("build steps compare against the step-start baseline, not the whole world", () => {
    const s = setup();
    const { w, l, run, ui } = s;
    ui.mode = "lot";
    ui.lotId = l.id;
    // a café placed before the tutorial reaches the Rooms step doesn't complete Rooms/Doors/Windows on its own
    run(planPlaceBlueprint(w, l.id, STARTERS.find((b) => b.id === "starter-cafe")!, l.x + 2, l.y + 2, 0));
    const base = snapshot(w, null);
    expect(base.walls).toBeGreaterThan(0);
    expect(base.doors).toBeGreaterThan(0);
    for (const id of ["room", "door", "window", "blueprint"]) {
      const i = TUTORIAL_STEPS.findIndex((t) => t.id === id);
      expect(nextStep(i, { world: w, ui, sim: null }, base)).toBe(i);
      // without a baseline the counts start at zero, so the existing building counts
      expect(nextStep(i, { world: w, ui, sim: null })).toBe(i + 1);
    }
  });

  it("the clock step also completes from the sim's own speed", () => {
    const s = setup();
    const i = TUTORIAL_STEPS.findIndex((t) => t.id === "clock");
    const sim = { speed: 0, day: 1, tick: 0 } as never;
    expect(nextStep(i, { world: s.w, ui: { ...s.ui, speed: undefined }, sim })).toBe(i);
    expect(nextStep(i, { world: s.w, ui: { ...s.ui, speed: undefined }, sim: { speed: 3, day: 1, tick: 0 } as never })).toBe(i + 1);
  });

  it("out-of-range indexes are left alone", () => {
    const s = setup();
    const ctx = { world: s.w, ui: s.ui, sim: null };
    expect(nextStep(TUTORIAL_STEPS.length, ctx)).toBe(TUTORIAL_STEPS.length);
    expect(canAdvance(TUTORIAL_STEPS.length, ctx)).toBe(false);
  });
});

describe("M8 tutorial persistence", () => {
  const fake = () => {
    const m = new Map<string, string>();
    const st: TutorialStorage & { m: Map<string, string> } = { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
    return st;
  };
  it("round-trips and starts empty", () => {
    const st = fake();
    expect(loadTutorial(st)).toBeNull();
    expect(saveTutorial(st, { step: 5, dismissed: false, completed: false })).toBe(true);
    expect(st.m.has(TUTORIAL_KEY)).toBe(true);
    expect(loadTutorial(st)).toEqual({ step: 5, dismissed: false, completed: false });
    saveTutorial(st, { step: 13, dismissed: true, completed: true });
    expect(loadTutorial(st)).toEqual({ step: 13, dismissed: true, completed: true });
  });
  it("survives junk and blocked storage", () => {
    const st = fake();
    st.m.set(TUTORIAL_KEY, "{nope");
    expect(loadTutorial(st)).toBeNull();
    st.m.set(TUTORIAL_KEY, JSON.stringify({ step: 999 }));
    expect(loadTutorial(st)).toEqual({ step: TUTORIAL_STEPS.length - 1, dismissed: false, completed: false });
    const blocked: TutorialStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(loadTutorial(blocked)).toBeNull();
    expect(saveTutorial(blocked, { step: 0, dismissed: false, completed: false })).toBe(false);
  });
  it("auto-starts only on a true first run, and resumes an unfinished one", () => {
    expect(shouldAutoStart(null, false)).toBe(true);
    expect(shouldAutoStart(null, true)).toBe(false);
    expect(shouldAutoStart({ step: 3, dismissed: false, completed: false }, true)).toBe(true);
    expect(shouldAutoStart({ step: 3, dismissed: true, completed: false }, false)).toBe(false);
    expect(shouldAutoStart({ step: 13, dismissed: false, completed: true }, false)).toBe(false);
  });
});

describe("M8 tutorial targets", () => {
  const dir = join(__dirname, "../src/ui");
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".tsx") && f !== "tutorial.tsx")
    .map((f) => readFileSync(join(dir, f), "utf8"));
  /** A testid exists if it's written literally, or made by a `prefix-${...}` template whose suffix appears as a string
   * in the same file, or by data-testid={expr} where the id appears as a string in that file. */
  const exists = (id: string) =>
    files.some((src) => {
      if (src.includes(`data-testid="${id}"`)) return true;
      for (const m of src.matchAll(/data-testid=\{`([^`$]*)\$\{/g)) {
        const pre = m[1];
        if (pre && id.startsWith(pre) && src.includes(`"${id.slice(pre.length)}"`)) return true;
      }
      return /data-testid=\{[a-zA-Z_.]+\}/.test(src) && src.includes(`"${id}"`);
    });
  it("every spotlight target is a real button in the game UI", () => {
    const ids = TUTORIAL_STEPS.flatMap((s) => (s.target ? s.target.split(",").map((t) => t.trim()) : []));
    expect(ids.length).toBeGreaterThan(8);
    for (const id of ids) expect(exists(id), id).toBe(true);
    expect(exists("definitely-not-a-testid")).toBe(false);
  });
});
