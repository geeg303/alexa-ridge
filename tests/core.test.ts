import { describe, expect, it } from "vitest";
import { validateCatalog, catalog } from "../src/core/catalog";
import { History } from "../src/core/commands";
import { planBuyLot, planFloorFillRoom, planFloorRect, planOpening, planRoom, planSellOpening, planSellWalls, planWalls } from "../src/core/plan";
import { detectRooms } from "../src/core/rooms";
import { floorKey, snapRun, splitRun, wallKey, wallSides } from "../src/core/walls";
import { START_MONEY, World } from "../src/core/world";

const world = () => new World(1234);
const owned = (w: World) => w.lots.find((l) => l.owned)!;

describe("catalog", () => {
  it("data files are valid", () => {
    expect(validateCatalog(catalog)).toEqual([]);
  });
  it("has the M1 content", () => {
    expect(catalog.openings.filter((o) => o.type === "door").length).toBeGreaterThanOrEqual(6);
    expect(catalog.openings.filter((o) => o.type === "window").length).toBeGreaterThanOrEqual(6);
    expect(catalog.floors.length).toBeGreaterThanOrEqual(6);
    expect(new Set(catalog.wallStyles.map((w) => w.kind))).toEqual(new Set(["full", "half", "fence"]));
  });
});

describe("village", () => {
  it("lays out ~40 lots that don't overlap, 2 pre-owned, lots are flat", () => {
    const w = world();
    expect(w.lots.length).toBeGreaterThanOrEqual(30);
    expect(w.lots.length).toBeLessThanOrEqual(55);
    expect(w.lots.filter((l) => l.owned).length).toBe(2);
    for (const a of w.lots)
      for (const b of w.lots)
        if (a !== b) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
    const l = owned(w);
    expect(w.terrain.h(l.x + 3, l.y + 3)).toBeCloseTo(l.height, 5);
  });
  it("is deterministic per seed", () => {
    expect(JSON.stringify(new World(7).lots)).toBe(JSON.stringify(new World(7).lots));
  });
});

describe("wall geometry", () => {
  it("splits straight and 45-degree runs, rejects others", () => {
    expect(splitRun({ x: 0, y: 0 }, { x: 3, y: 0 })!.length).toBe(3);
    expect(splitRun({ x: 0, y: 0 }, { x: 2, y: 2 })!.length).toBe(2);
    expect(splitRun({ x: 0, y: 0 }, { x: 2, y: 1 })).toBeNull();
  });
  it("snaps drags to the nearest legal direction", () => {
    expect(snapRun({ x: 0, y: 0 }, { x: 5, y: 1 })).toEqual({ x: 5, y: 0 });
    expect(snapRun({ x: 0, y: 0 }, { x: 4, y: 5 })).toEqual({ x: 5, y: 5 }); // ~45 deg
  });
  it("keys are order-independent", () => {
    expect(wallKey(0, { x: 1, y: 2 }, { x: 2, y: 2 })).toBe(wallKey(0, { x: 2, y: 2 }, { x: 1, y: 2 }));
  });
  it("wall sides point at the two triangles touching the segment", () => {
    expect(wallSides({ x: 3, y: 4 }, { x: 4, y: 4 })).toEqual({ pos: [3, 3, 2], neg: [3, 4, 0] });
    expect(wallSides({ x: 3, y: 4 }, { x: 3, y: 5 })).toEqual({ pos: [3, 4, 3], neg: [2, 4, 1] });
  });
});

describe("room detection", () => {
  it("a closed rectangle is one room with the right area; an open one is none", () => {
    const w = world();
    const l = owned(w);
    const h = new History();
    const a = { x: l.x + 2, y: l.y + 2 },
      b = { x: l.x + 7, y: l.y + 6 };
    expect(h.exec(w, planRoom(w, l.id, 0, a, b, "wall-plaster", null).cmd!)).toBe(true);
    let rm = detectRooms(w, l);
    expect(rm.rooms.length).toBe(1);
    expect(rm.rooms[0].area).toBe(20);
    // remove one wall segment => room opens up
    h.exec(w, planSellWalls(w, l.id, 0, { x: a.x, y: a.y }, { x: a.x + 1, y: a.y }).cmd!);
    rm = detectRooms(w, l);
    expect(rm.rooms.length).toBe(0);
  });
  it("a diagonal wall splits a room into two triangular-edged rooms", () => {
    const w = world();
    const l = owned(w);
    const h = new History();
    const a = { x: l.x + 2, y: l.y + 2 };
    h.exec(w, planRoom(w, l.id, 0, a, { x: a.x + 4, y: a.y + 4 }, "wall-plaster", null).cmd!);
    h.exec(w, planWalls(w, l.id, 0, a, { x: a.x + 4, y: a.y + 4 }, "wall-plaster").cmd!);
    const rm = detectRooms(w, l);
    expect(rm.rooms.length).toBe(2);
    expect(rm.rooms.map((r) => r.area).sort()).toEqual([8, 8]);
  });
  it("a diamond of diagonal walls encloses a room", () => {
    const w = world();
    const l = owned(w);
    const h = new History();
    const c = { x: l.x + 6, y: l.y + 6 };
    const pts = [
      { x: c.x, y: c.y - 3 },
      { x: c.x + 3, y: c.y },
      { x: c.x, y: c.y + 3 },
      { x: c.x - 3, y: c.y },
    ];
    for (let i = 0; i < 4; i++) expect(planWalls(w, l.id, 0, pts[i], pts[(i + 1) % 4], "wall-log").cmd).not.toBeNull(), h.exec(w, planWalls(w, l.id, 0, pts[i], pts[(i + 1) % 4], "wall-log").cmd!);
    const rm = detectRooms(w, l);
    expect(rm.rooms.length).toBe(1);
    expect(rm.rooms[0].area).toBe(18); // diamond with diagonals 6 and 6 => 6*6/2
  });
  it("fences don't make rooms, half walls do", () => {
    const w = world();
    const l = owned(w);
    const h = new History();
    h.exec(w, planRoom(w, l.id, 0, { x: l.x + 1, y: l.y + 1 }, { x: l.x + 4, y: l.y + 4 }, "fence-picket", null).cmd!);
    expect(detectRooms(w, l).rooms.length).toBe(0);
    h.exec(w, planRoom(w, l.id, 0, { x: l.x + 6, y: l.y + 1 }, { x: l.x + 9, y: l.y + 4 }, "half-plaster", null).cmd!);
    expect(detectRooms(w, l).rooms.length).toBe(1);
  });
});

describe("commands, money and undo/redo", () => {
  it("room tool charges walls + floor; undo refunds; redo re-applies", () => {
    const w = world();
    const l = owned(w);
    const h = new History();
    const p = planRoom(w, l.id, 0, { x: l.x + 1, y: l.y + 1 }, { x: l.x + 5, y: l.y + 4 }, "wall-plaster", "floor-pine");
    expect(p.cost).toBe(14 * 70 + 12 * 12);
    h.exec(w, p.cmd!);
    expect(w.money).toBe(START_MONEY - p.cost);
    expect(w.walls.size).toBe(14);
    expect(w.floors.size).toBe(48);
    h.undo(w);
    expect(w.money).toBe(START_MONEY);
    expect(w.walls.size).toBe(0);
    expect(w.floors.size).toBe(0);
    h.redo(w);
    expect(w.walls.size).toBe(14);
  });
  it("doesn't double-charge walls that already exist", () => {
    const w = world();
    const l = owned(w);
    const h = new History();
    h.exec(w, planWalls(w, l.id, 0, { x: l.x + 1, y: l.y + 1 }, { x: l.x + 5, y: l.y + 1 }, "wall-plaster").cmd!);
    const p = planWalls(w, l.id, 0, { x: l.x + 1, y: l.y + 1 }, { x: l.x + 7, y: l.y + 1 }, "wall-plaster");
    expect(p.newWalls.length).toBe(2);
  });
  it("rejects building off-lot, on unowned lots, and crossing diagonals", () => {
    const w = world();
    const l = owned(w);
    expect(planWalls(w, l.id, 0, { x: l.x - 2, y: l.y }, { x: l.x + 2, y: l.y }, "wall-plaster").cmd).toBeNull();
    const notMine = w.lots.find((x) => !x.owned)!;
    expect(planWalls(w, notMine.id, 0, { x: notMine.x, y: notMine.y }, { x: notMine.x + 2, y: notMine.y }, "wall-plaster").issues[0]).toMatch(/buy/);
    const h = new History();
    h.exec(w, planWalls(w, l.id, 0, { x: l.x + 1, y: l.y + 1 }, { x: l.x + 2, y: l.y + 2 }, "wall-plaster").cmd!);
    expect(planWalls(w, l.id, 0, { x: l.x + 2, y: l.y + 1 }, { x: l.x + 1, y: l.y + 2 }, "wall-plaster").issues[0]).toMatch(/cross/);
  });
  it("can't spend money it doesn't have", () => {
    const w = world();
    const l = owned(w);
    w.money = 50;
    const h = new History();
    expect(h.exec(w, planWalls(w, l.id, 0, { x: l.x + 1, y: l.y + 1 }, { x: l.x + 3, y: l.y + 1 }, "wall-plaster").cmd!)).toBe(false);
    expect(w.walls.size).toBe(0);
  });
  it("buying a lot costs its price and can be undone", () => {
    const w = world();
    const h = new History();
    const lot = w.lots.find((x) => !x.owned)!;
    h.exec(w, planBuyLot(w, lot.id).cmd!);
    expect(lot.owned).toBe(true);
    expect(w.money).toBe(START_MONEY - lot.price);
    h.undo(w);
    expect(lot.owned).toBe(false);
  });
});

describe("doors and windows", () => {
  const setup = () => {
    const w = world();
    const l = owned(w);
    const h = new History();
    h.exec(w, planRoom(w, l.id, 0, { x: l.x + 2, y: l.y + 2 }, { x: l.x + 8, y: l.y + 6 }, "wall-plaster", null).cmd!);
    return { w, l, h };
  };
  it("places a 1-wide door and a 2-wide window; blocks overlaps; sell refunds", () => {
    const { w, l, h } = setup();
    const doorWall = wallKey(0, { x: l.x + 4, y: l.y + 2 }, { x: l.x + 5, y: l.y + 2 });
    const p = planOpening(w, l.id, doorWall, "door-pine", false);
    expect(h.exec(w, p.cmd!)).toBe(true);
    expect(planOpening(w, l.id, doorWall, "win-small", false).issues[0]).toMatch(/already/);
    const winWall = wallKey(0, { x: l.x + 8, y: l.y + 3 }, { x: l.x + 8, y: l.y + 4 });
    const pw = planOpening(w, l.id, winWall, "win-picture", false);
    h.exec(w, pw.cmd!);
    expect(w.openings.size).toBe(2);
    const pic = [...w.openings.values()].find((o) => o.def === "win-picture")!;
    expect(pic.segs.length).toBe(2);
    const before = w.money;
    h.exec(w, planSellOpening(w, pic.id).cmd!);
    expect(w.money).toBe(before + catalog.opening("win-picture").price);
    h.undo(w);
    expect(w.openings.size).toBe(2);
  });
  it("removing a wall removes its door, and undo restores both", () => {
    const { w, l, h } = setup();
    const k = wallKey(0, { x: l.x + 4, y: l.y + 2 }, { x: l.x + 5, y: l.y + 2 });
    h.exec(w, planOpening(w, l.id, k, "door-pine", false).cmd!);
    h.exec(w, planSellWalls(w, l.id, 0, { x: l.x + 4, y: l.y + 2 }, { x: l.x + 5, y: l.y + 2 }).cmd!);
    expect(w.openings.size).toBe(0);
    h.undo(w);
    expect(w.openings.size).toBe(1);
    expect(w.walls.has(k)).toBe(true);
  });
  it("doors need full walls", () => {
    const w = world();
    const l = owned(w);
    const h = new History();
    h.exec(w, planWalls(w, l.id, 0, { x: l.x + 1, y: l.y + 1 }, { x: l.x + 4, y: l.y + 1 }, "half-plaster").cmd!);
    const k = wallKey(0, { x: l.x + 2, y: l.y + 1 }, { x: l.x + 3, y: l.y + 1 });
    expect(planOpening(w, l.id, k, "door-pine", false).issues[0]).toMatch(/full-height/);
  });
});

describe("floors", () => {
  it("paints a rect, replacing refunds the old covering, fill-room paints only the room", () => {
    const w = world();
    const l = owned(w);
    const h = new History();
    const p = planFloorRect(w, l.id, 0, { x: l.x, y: l.y }, { x: l.x + 1, y: l.y + 1 }, "floor-oak");
    expect(p.cost).toBe(4 * 18);
    h.exec(w, p.cmd!);
    const p2 = planFloorRect(w, l.id, 0, { x: l.x, y: l.y }, { x: l.x + 1, y: l.y + 1 }, "floor-pine");
    expect(p2.cost).toBe(4 * 12 - 4 * 18);
    h.exec(w, planRoom(w, l.id, 0, { x: l.x + 4, y: l.y + 4 }, { x: l.x + 7, y: l.y + 6 }, "wall-plaster", null).cmd!);
    const f = planFloorFillRoom(w, l.id, 0, l.x + 5, l.y + 5, 0, "floor-slate");
    expect(f.newFloors.length).toBe(6 * 4);
    expect(f.newFloors).toContain(floorKey(0, l.x + 4, l.y + 4, 0));
  });
});
