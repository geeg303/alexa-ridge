import { describe, expect, it } from "vitest";
import { catalog, validateCatalog } from "../src/core/catalog";
import { History } from "../src/core/commands";
import {
  brushHeights, planAutoRoof, planFoundation, planGroundPaint, planPaintRoom, planPaintWalls, planRoof, planSellRoof, planSellStair,
  planStair, planTerrainStroke, terrainLocked, wallCover,
} from "../src/core/build2";
import { planFloorRect, planRoom, planWalls } from "../src/core/plan";
import { rectangles } from "../src/core/roofs";
import { detectRooms } from "../src/core/rooms";
import { stairCutTiles } from "../src/core/stairs";
import { floorKey, wallKey } from "../src/core/walls";
import { levelBase, START_MONEY, World } from "../src/core/world";

const setup = () => {
  const w = new World(4321);
  const l = w.lots.find((x) => x.owned)!;
  return { w, l, h: new History(), x: l.x + 2, y: l.y + 2 };
};
const ok = <T extends { cmd: unknown; issues: string[] }>(p: T): T => {
  if (!p.cmd) throw new Error("plan failed: " + p.issues.join("; "));
  return p;
};

describe("M2 content", () => {
  it("meets the content targets and validates", () => {
    expect(validateCatalog(catalog)).toEqual([]);
    expect(catalog.wallCoverings.length).toBeGreaterThanOrEqual(24);
    expect(catalog.floors.length).toBeGreaterThanOrEqual(24);
    expect(catalog.roofTypes.map((t) => t.id).sort()).toEqual(["aframe", "flat", "gable", "hip", "mansard", "shed"]);
    expect(catalog.wallCoverings.every((c) => c.swatches.length >= 2)).toBe(true);
    expect(catalog.stairs.some((s) => s.kind === "elevator")).toBe(true);
  });
  it("resolves swatch refs and clamps bad swatch numbers", () => {
    expect(catalog.floorLook("floor-pine@1").sw.color).toBe("#e0c9a2");
    expect(catalog.floorLook("floor-pine").sw.color).toBe("#c99a5f");
    expect(catalog.wallLook("wc-plaster@99").sw).toBe(catalog.wallCovering("wc-plaster").swatches.at(-1));
  });
});

describe("levels", () => {
  it("builds a room upstairs only where there are walls below; rooms detected per level", () => {
    const { w, l, h, x, y } = setup();
    expect(planRoom(w, l.id, 1, { x, y }, { x: x + 5, y: y + 4 }, "wall-plaster", "floor-pine").cmd).toBeNull(); // nothing below yet
    h.exec(w, ok(planRoom(w, l.id, 0, { x, y }, { x: x + 5, y: y + 4 }, "wall-plaster", "floor-pine")).cmd!);
    h.exec(w, ok(planRoom(w, l.id, 1, { x, y }, { x: x + 5, y: y + 4 }, "wall-log", "floor-oak")).cmd!);
    expect(detectRooms(w, l, 0).rooms.length).toBe(1);
    expect(detectRooms(w, l, 1).rooms.length).toBe(1);
    expect(levelBase(l, 1) - levelBase(l, 0)).toBe(3);
  });
  it("lets upper floors cantilever 2 m but no further", () => {
    const { w, l, h, x, y } = setup();
    h.exec(w, ok(planRoom(w, l.id, 0, { x, y }, { x: x + 4, y: y + 4 }, "wall-plaster", null)).cmd!);
    expect(planFloorRect(w, l.id, 1, { x: x + 4, y }, { x: x + 5, y: y + 3 }, "floor-deck").cmd).not.toBeNull(); // balcony
    expect(planFloorRect(w, l.id, 1, { x: x + 9, y }, { x: x + 9, y }, "floor-deck").cmd).toBeNull(); // floating
  });
  it("basement rooms can be built anywhere on the lot", () => {
    const { w, l, h, x, y } = setup();
    h.exec(w, ok(planRoom(w, l.id, -1, { x, y }, { x: x + 3, y: y + 3 }, "wall-stone", "floor-concrete")).cmd!);
    expect(detectRooms(w, l, -1).rooms.length).toBe(1);
  });
});

describe("stairs and elevators", () => {
  const twoStory = () => {
    const s = setup();
    s.h.exec(s.w, ok(planRoom(s.w, s.l.id, 0, { x: s.x, y: s.y }, { x: s.x + 6, y: s.y + 6 }, "wall-plaster", "floor-pine")).cmd!);
    s.h.exec(s.w, ok(planRoom(s.w, s.l.id, 1, { x: s.x, y: s.y }, { x: s.x + 6, y: s.y + 6 }, "wall-plaster", "floor-pine")).cmd!);
    return s;
  };
  it("places a staircase, cuts a stairwell (refunding that floor) and can be sold", () => {
    const { w, l, h, x, y } = twoStory();
    const money0 = w.money;
    // climbs north from (x+1, y+5) to (x+1, y+2); landing at (x+1, y+1)
    const p = ok(planStair(w, l.id, 0, x + 1, y + 5, 0, "stairs-pine"));
    h.exec(w, p.cmd!);
    const st = [...w.stairs.values()][0];
    for (const t of stairCutTiles(st, catalog.stair(st.def))) expect(w.floors.has(floorKey(1, t.x, t.y, 0))).toBe(false);
    expect(w.money).toBe(money0 - p.cost);
    expect(p.cost).toBeLessThan(catalog.stair("stairs-pine").price); // refund of the cut floor
    // can't paint floor back over the stairwell
    expect(planFloorRect(w, l.id, 1, { x: x + 1, y: y + 3 }, { x: x + 1, y: y + 4 }, "floor-oak").cmd).toBeNull();
    // overlap is rejected
    expect(planStair(w, l.id, 0, x + 1, y + 5, 0, "stairs-stone").cmd).toBeNull();
    h.exec(w, ok(planSellStair(w, l.id, st.id)).cmd!);
    expect(w.stairs.size).toBe(0);
    h.undo(w);
    expect(w.stairs.size).toBe(1);
  });
  it("needs a landing at the top and no walls through it", () => {
    const { w, l, h, x, y } = twoStory();
    expect(planStair(w, l.id, 0, x + 1, y + 3, 0, "stairs-pine").issues[0]).toMatch(/top of the stairs|fit|wall/i); // runs into the north wall
    h.exec(w, ok(planWalls(w, l.id, 0, { x: x + 4, y: y + 2 }, { x: x + 4, y: y + 6 }, "wall-plaster")).cmd!);
    expect(planStair(w, l.id, 0, x + 3, y + 5, 0, "stairs-wide").issues[0]).toMatch(/wall/);
  });
  it("elevators connect two levels without a landing", () => {
    const { w, l, h, x, y } = twoStory();
    h.exec(w, ok(planStair(w, l.id, 0, x + 4, y + 5, 0, "elevator-glass")).cmd!);
    expect(w.stairs.size).toBe(1);
  });
});

describe("wall coverings", () => {
  it("paints one side, a whole room, refunds replaced custom coverings, and undo restores", () => {
    const { w, l, h, x, y } = setup();
    h.exec(w, ok(planRoom(w, l.id, 0, { x, y }, { x: x + 4, y: y + 3 }, "wall-plaster", "floor-pine")).cmd!);
    const k = wallKey(0, { x, y }, { x: x + 1, y });
    // the south side of the north wall (neg side) faces into the room
    h.exec(w, ok(planPaintWalls(w, l.id, [[k, "neg"]], "wc-damask@1")).cmd!);
    expect(wallCover(w, w.walls.get(k)!, "neg")).toBe("wc-damask@1");
    expect(wallCover(w, w.walls.get(k)!, "pos")).toBe("wc-plaster@0");
    const p = ok(planPaintRoom(w, l.id, 0, x + 1, y + 1, 0, "wc-log@2"));
    expect(p.cost).toBe(14 * 10 - 8); // 14 inside faces, refund the one damask side
    h.exec(w, p.cmd!);
    const inside = [...w.walls.values()].filter((wl) => wallCover(w, wl, "pos") === "wc-log@2" || wallCover(w, wl, "neg") === "wc-log@2");
    expect(inside.length).toBe(14);
    h.undo(w);
    expect(wallCover(w, w.walls.get(k)!, "neg")).toBe("wc-damask@1");
  });
});

describe("roofs", () => {
  it("decomposes an L-shape into 2 rectangles", () => {
    const tiles = new Set<string>();
    for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) tiles.add(`${x},${y}`);
    for (let y = 4; y < 8; y++) for (let x = 0; x < 2; x++) tiles.add(`${x},${y}`);
    const r = rectangles(tiles);
    expect(r.length).toBe(2);
    expect(r.reduce((s, q) => s + (q.x1 - q.x0) * (q.y1 - q.y0), 0)).toBe(32);
  });
  it("auto-roof covers the top floor of a 2-storey + 1-storey building and replaces old roofs", () => {
    const { w, l, h, x, y } = setup();
    h.exec(w, ok(planRoom(w, l.id, 0, { x, y }, { x: x + 8, y: y + 5 }, "wall-plaster", "floor-pine")).cmd!);
    h.exec(w, ok(planRoom(w, l.id, 1, { x, y }, { x: x + 4, y: y + 5 }, "wall-plaster", "floor-pine")).cmd!);
    h.exec(w, ok(planRoof(w, l.id, 0, { x, y }, { x: x + 2, y: y + 2 }, { type: "flat", pitch: 0, material: "roof-tarpaper", eave: 0, ridge: "x" })).cmd!);
    const p = ok(planAutoRoof(w, l.id, { type: "gable", pitch: 35, material: "roof-slate", eave: 0.4 }));
    h.exec(w, p.cmd!);
    const roofs = [...w.roofs.values()];
    expect(roofs.length).toBe(2);
    expect(roofs.find((r) => r.level === 1)).toMatchObject({ x0: x, x1: x + 4 });
    expect(roofs.find((r) => r.level === 0)).toMatchObject({ x0: x + 4, x1: x + 8 });
    h.exec(w, ok(planSellRoof(w, l.id, roofs[0].id)).cmd!);
    expect(w.roofs.size).toBe(1);
  });
});

describe("foundation and terrain", () => {
  it("foundation raises the ground floor and is undoable", () => {
    const { w, l, h } = setup();
    const b0 = levelBase(l, 0);
    h.exec(w, ok(planFoundation(w, l.id, 1.0)).cmd!);
    expect(levelBase(l, 0)).toBe(b0 + 1);
    h.undo(w);
    expect(levelBase(l, 0)).toBe(b0);
  });
  it("terrain brush raises ground, never under buildings or on other lots, and undoes", () => {
    const { w, l, h, x, y } = setup();
    h.exec(w, ok(planRoom(w, l.id, 0, { x, y }, { x: x + 3, y: y + 3 }, "wall-plaster", "floor-pine")).cmd!);
    const locked = terrainLocked(w, l);
    expect(locked(x + 1, y + 1)).toBe(true);
    expect(locked(l.x + l.w - 2, l.y + l.h - 2)).toBe(false);
    const other = w.lots.find((o) => o.id !== l.id)!;
    expect(locked(other.x + 2, other.y + 2)).toBe(true);
    const n = w.terrain.size + 1;
    const cx = l.x + l.w - 4,
      cy = l.y + l.h - 4;
    const before = w.terrain.h(cx, cy);
    let acc = new Map<number, number>();
    for (let i = 0; i < 4; i++) acc = brushHeights(w, l, cx, cy, 2, "raise", acc, 0);
    expect(acc.get(cy * n + cx)!).toBeCloseTo(before + 1, 5);
    const p = ok(planTerrainStroke(w, l.id, new Map(), acc, "Raise ground"));
    h.exec(w, p.cmd!);
    expect(w.terrain.h(cx, cy)).toBeCloseTo(before + 1, 5);
    expect(w.money).toBeLessThan(START_MONEY);
    h.undo(w);
    expect(w.terrain.h(cx, cy)).toBeCloseTo(before, 5);
  });
  it("paints ground cover", () => {
    const { w, l, h } = setup();
    const cx = l.x + l.w - 4,
      cy = l.y + l.h - 4;
    h.exec(w, ok(planGroundPaint(w, l.id, cx, cy, 2, 5)).cmd!);
    expect(w.terrain.groundAt(cx, cy)).toBe(5);
  });
});
