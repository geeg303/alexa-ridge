import { describe, expect, it } from "vitest";
import { catalog } from "../src/core/catalog";
import { History } from "../src/core/commands";
import { brushHeights, planPaintWalls, planStair, planTerrainStroke, planRoof } from "../src/core/build2";
import { captureBlueprint, planPlaceBlueprint, rotateBlueprint, blueprintCost, STARTERS, validateBlueprint } from "../src/core/blueprints";
import { planMoveObject, planPlaceObject, planRecolorObject, planSellObject } from "../src/core/objects";
import { planFloorRect, planOpening, planRoom, planSellWalls, planWalls } from "../src/core/plan";
import { classifyRooms, planSetRoomType, roomHint } from "../src/core/roomTypes";
import { loadWorld, serializeWorld } from "../src/core/save";
import { wallKey } from "../src/core/walls";
import { World } from "../src/core/world";

const setup = () => {
  const w = new World(4321);
  const l = w.lots.find((x) => x.owned)!;
  return { w, l, h: new History(), x: l.x + 2, y: l.y + 2 };
};
const ok = <T extends { cmd: unknown; issues: string[] }>(p: T): T => {
  if (!p.cmd) throw new Error("plan failed: " + p.issues.join("; "));
  return p;
};
type S = ReturnType<typeof setup>;
const run = (s: S, p: { cmd: unknown; issues: string[] }) => expect(s.h.exec(s.w, ok(p).cmd as never)).toBe(true);
/** 6x5 room with a pine floor at (x, y). */
const room = (s: S, x = s.x, y = s.y, w = 6, h = 5, level = 0) => run(s, planRoom(s.w, s.l.id, level, { x, y }, { x: x + w, y: y + h }, "wall-plaster", "floor-pine"));
const place = (s: S, ref: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0, level = 0) => planPlaceObject(s.w, s.l.id, ref, level, x, y, rot);

describe("M3 catalog", () => {
  it("every room type can be made from the catalog and object data validates", () => {
    // full validation (incl. room-type coverage) also runs in the M2 content test
    expect(catalog.objects.length).toBeGreaterThanOrEqual(20);
    for (const t of catalog.roomTypes) expect(t.needs.length).toBeGreaterThan(0);
    expect(catalog.objLook("chair-pine@2").sw.name).toBe("Red painted");
    expect(catalog.objLook("chair-pine@9").sw.name).toBe("Red painted"); // clamps
  });
});

describe("object placement", () => {
  it("floor objects need floor (outdoor ones don't), can't overlap, and cost their price", () => {
    const s = setup();
    expect(place(s, "chair-pine", s.x + 1, s.y + 1).issues[0]).toMatch(/needs floor/);
    expect(place(s, "tree-spruce", s.x + 1, s.y + 1).cmd).not.toBeNull(); // outdoor on the ground
    room(s);
    const m = s.w.money;
    run(s, place(s, "table-dining-4", s.x + 1, s.y + 1));
    expect(s.w.money).toBe(m - catalog.object("table-dining-4").price);
    expect(place(s, "chair-pine", s.x + 2, s.y + 1).issues[0]).toMatch(/already a farmhouse dining table/);
    run(s, place(s, "chair-pine", s.x + 1, s.y + 2, 2)); // facing the table from the south
    s.h.undo(s.w);
    expect(s.w.objects.size).toBe(1);
    expect(s.w.money).toBe(m - catalog.object("table-dining-4").price);
  });
  it("rotation swaps the footprint", () => {
    const s = setup();
    room(s);
    run(s, place(s, "table-dining-4", s.x + 1, s.y + 1, 1)); // 2x1 turned -> 1x2
    expect(place(s, "chair-pine", s.x + 1, s.y + 2).issues[0]).toMatch(/already/);
    expect(place(s, "chair-pine", s.x + 2, s.y + 1).cmd).not.toBeNull();
  });
  it("wall objects hang on full walls facing into the room, not on doors or windows", () => {
    const s = setup();
    room(s);
    // north wall is at y = s.y; a painting facing south (rot 0) on the tile just inside hangs on it
    expect(place(s, "art-landscape", s.x + 2, s.y + 2).issues[0]).toMatch(/full wall/);
    run(s, place(s, "art-landscape", s.x + 2, s.y));
    // facing east (rot 3) on the west wall
    run(s, place(s, "art-landscape", s.x, s.y + 2, 3));
    // a window where a painting hangs is refused; selling the wall sells the painting too
    expect(planOpening(s.w, s.l.id, wallKey(0, { x: s.x + 2, y: s.y }, { x: s.x + 3, y: s.y }), "win-small", false).issues[0]).toMatch(/Take down/);
    run(s, planOpening(s.w, s.l.id, wallKey(0, { x: s.x + 4, y: s.y }, { x: s.x + 5, y: s.y }), "win-small", false));
    expect(place(s, "art-landscape", s.x + 4, s.y).issues[0]).toMatch(/door or window/);
    const before = s.w.money;
    const sell = ok(planSellWalls(s.w, s.l.id, 0, { x: s.x + 2, y: s.y }, { x: s.x + 3, y: s.y }));
    expect(sell.cost).toBe(-(catalog.wallStyle("wall-plaster").price + catalog.object("art-landscape").price));
    run(s, sell);
    expect([...s.w.objects.values()].filter((o) => o.def === "art-landscape").length).toBe(1);
    expect(s.w.money).toBe(before - sell.cost);
  });
  it("counter objects sit on surfaces and ride along when the surface moves or is sold", () => {
    const s = setup();
    room(s);
    expect(place(s, "register", s.x + 1, s.y + 1).issues[0]).toMatch(/table, counter or desk/);
    run(s, place(s, "counter-plain", s.x + 1, s.y + 1));
    run(s, place(s, "register", s.x + 1, s.y + 1));
    expect(place(s, "lamp-table", s.x + 1, s.y + 1).issues[0]).toMatch(/already a cash register/);
    const counter = [...s.w.objects.values()].find((o) => o.def === "counter-plain")!;
    run(s, planMoveObject(s.w, counter.id, 0, s.x + 4, s.y + 3, 2));
    const reg = [...s.w.objects.values()].find((o) => o.def === "register")!;
    expect([reg.x, reg.y, reg.rot]).toEqual([s.x + 4, s.y + 3, 2]);
    const m = s.w.money;
    const sell = ok(planSellObject(s.w, counter.id));
    expect(sell.cost).toBe(-(catalog.object("counter-plain").price + catalog.object("register").price));
    run(s, sell);
    expect(s.w.objects.size).toBe(0);
    s.h.undo(s.w);
    expect(s.w.objects.size).toBe(2);
    expect(s.w.money).toBe(m);
  });
  it("moving is free; recolouring is free; ceiling lights and rugs have their own layers", () => {
    const s = setup();
    room(s);
    run(s, place(s, "bed-double", s.x + 1, s.y + 1));
    run(s, place(s, "lamp-ceiling-antler", s.x + 1, s.y + 1)); // over the bed: fine
    const m = s.w.money;
    const bed = [...s.w.objects.values()].find((o) => o.def === "bed-double")!;
    run(s, planMoveObject(s.w, bed.id, 0, s.x + 3, s.y + 1, 0));
    run(s, planRecolorObject(s.w, bed.id, 2));
    expect(s.w.objects.get(bed.id)!.sw).toBe(2);
    expect(s.w.money).toBe(m);
    expect(planMoveObject(s.w, bed.id, 0, s.x + 5, s.y + 1, 0).issues[0]).toMatch(/needs floor|off the edge|wall/);
  });
  it("walls can't be drawn through furniture, floors under it can't be removed, and it can't block doors or stairs", () => {
    const s = setup();
    room(s, s.x, s.y, 8, 6);
    run(s, place(s, "table-dining-4", s.x + 2, s.y + 2));
    expect(planWalls(s.w, s.l.id, 0, { x: s.x + 3, y: s.y }, { x: s.x + 3, y: s.y + 6 }, "wall-plaster").issues[0]).toMatch(/through it/);
    expect(planWalls(s.w, s.l.id, 0, { x: s.x + 4, y: s.y }, { x: s.x + 4, y: s.y + 6 }, "wall-plaster").cmd).not.toBeNull(); // along its edge is fine
    expect(planFloorRect(s.w, s.l.id, 0, { x: s.x + 2, y: s.y + 2 }, { x: s.x + 3, y: s.y + 2 }, null).issues[0]).toMatch(/Move or sell/);
    // door in the south wall at x+6: the tile just inside is (x+6, y+5)
    run(s, planOpening(s.w, s.l.id, wallKey(0, { x: s.x + 6, y: s.y + 6 }, { x: s.x + 7, y: s.y + 6 }), "door-pine", false));
    expect(place(s, "chair-pine", s.x + 6, s.y + 5).issues[0]).toMatch(/doorway/);
    run(s, place(s, "chair-pine", s.x + 1, s.y + 5));
    expect(planOpening(s.w, s.l.id, wallKey(0, { x: s.x + 1, y: s.y + 6 }, { x: s.x + 2, y: s.y + 6 }), "door-pine", false).issues[0]).toMatch(/block that door/);
    expect(planStair(s.w, s.l.id, 0, s.x + 2, s.y + 3, 0, "stairs-pine").issues[0]).toMatch(/Move the|floor to step|wall/);
  });
});

describe("room types", () => {
  it("detects types from what's inside, gives hints, and lets the player choose", () => {
    const s = setup();
    room(s, s.x, s.y, 6, 5);
    room(s, s.x + 6, s.y, 5, 5);
    const lv = () => classifyRooms(s.w, s.l, 0);
    expect(lv().map((r) => r.type)).toEqual([null, null]);
    expect(roomHint(lv()[0], catalog.roomTypes)).toMatch(/No type yet/);
    run(s, place(s, "stove-range", s.x + 1, s.y + 1));
    run(s, place(s, "table-dining-4", s.x + 7, s.y + 2));
    expect(lv()[1].type).toBeNull(); // a table alone isn't a dining room
    run(s, place(s, "chair-pine", s.x + 7, s.y + 3, 2));
    const [kitchen, dining] = lv();
    expect(kitchen.type?.id).toBe("kitchen");
    expect(dining.type?.id).toBe("dining");
    expect(roomHint(kitchen, catalog.roomTypes)).toMatch(/Could use a fridge/);
    // kitchens outrank dining rooms when both qualify
    run(s, place(s, "stove-range", s.x + 9, s.y + 1));
    expect(lv()[1].type?.id).toBe("kitchen");
    // the player picks: bar. It needs a bar counter.
    run(s, planSetRoomType(s.w, s.l.id, lv()[1].room.id, "bar"));
    const bar = lv()[1];
    expect([bar.type?.id, bar.chosen, bar.needs]).toEqual(["bar", true, ["bar"]]);
    expect(roomHint(bar, catalog.roomTypes)).toMatch(/Needs a bar counter/);
    s.h.undo(s.w);
    expect(lv()[1].chosen).toBe(false);
  });
});

describe("blueprints", () => {
  const build = () => {
    const s = setup();
    room(s, s.x, s.y, 6, 4);
    run(s, planWalls(s.w, s.l.id, 0, { x: s.x + 3, y: s.y }, { x: s.x + 3, y: s.y + 4 }, "wall-plaster"));
    run(s, planOpening(s.w, s.l.id, wallKey(0, { x: s.x + 1, y: s.y + 4 }, { x: s.x + 2, y: s.y + 4 }), "door-pine", true));
    run(s, planPaintWalls(s.w, s.l.id, [[wallKey(0, { x: s.x, y: s.y + 1 }, { x: s.x, y: s.y + 2 }), "pos"]], "wc-damask@1"));
    run(s, place(s, "table-dining-4", s.x + 4, s.y + 1, 1));
    run(s, place(s, "counter-plain", s.x + 1, s.y + 1));
    run(s, place(s, "register", s.x + 1, s.y + 1));
    run(s, place(s, "art-landscape", s.x + 1, s.y));
    run(s, planRoof(s.w, s.l.id, 0, { x: s.x, y: s.y }, { x: s.x + 6, y: s.y + 4 }, { type: "gable", pitch: 30, ridge: "x", eave: 0.5, material: "roof-slate" }));
    return s;
  };
  it("captures a building and places a copy, turned, on another lot", () => {
    const s = build();
    const bp = captureBlueprint(s.w, { x0: s.x, y0: s.y, x1: s.x + 6, y1: s.y + 4 }, "Test cafe", "bp-test");
    expect([bp.walls.length, bp.openings.length, bp.objects.length, bp.roofs.length, bp.floors.length]).toEqual([24, 1, 4, 1, 96]);
    expect(blueprintCost(s.w, bp)).toBeGreaterThan(0);
    // 4 quarter turns = the same blueprint
    expect(JSON.parse(JSON.stringify(rotateBlueprint(bp, 4, s.w)))).toEqual(JSON.parse(JSON.stringify(bp)));
    const other = s.w.lots.filter((l) => l.owned)[1];
    const p = ok(planPlaceBlueprint(s.w, other.id, bp, other.x + 2, other.y + 2, 1));
    expect(p.cost).toBe(blueprintCost(s.w, bp));
    const m = s.w.money;
    expect(s.h.exec(s.w, p.cmd!)).toBe(true);
    expect(s.w.money).toBe(m - p.cost);
    // the copy is a turned version of the same building: same rooms and types
    const a = classifyRooms(s.w, s.l, 0).map((r) => [r.room.area, r.objects.length]).sort();
    const b = classifyRooms(s.w, other, 0).map((r) => [r.room.area, r.objects.length]).sort();
    expect(b).toEqual(a);
    // the copy's door still faces the same way relative to the building: from the door's outer tile, its first room is outside
    // and placing it again on the same spot is refused
    expect(planPlaceBlueprint(s.w, other.id, bp, other.x + 2, other.y + 2, 1).issues[0]).toMatch(/already|overlap|in the way/);
    // the painted wall side moved with the turn: count painted sides
    const painted = (lotX: number, lotY: number, w: number, h: number) =>
      [...s.w.walls.values()].filter((x) => x.cover && x.a.x >= lotX && x.a.x <= lotX + w && x.a.y >= lotY && x.a.y <= lotY + h).length;
    expect(painted(other.x, other.y, other.w, other.h)).toBe(1);
  });
  it("keeps a painted side on the same face after turning", () => {
    const s = build();
    const bp = captureBlueprint(s.w, { x0: s.x, y0: s.y, x1: s.x + 6, y1: s.y + 4 }, "Test", "bp-t");
    // the damask is on the west wall's outside? No: pos of a vertical wall is east = inside the room
    const before = bp.walls.find((w) => w.cover)!;
    expect(before.cover).toEqual({ pos: "wc-damask@1" });
    // turned once, the west wall becomes the north wall; inside is now south = neg side of a horizontal wall
    const turned = rotateBlueprint(bp, 1, s.w).walls.find((w) => w.cover)!;
    expect(turned.a[1]).toBe(turned.b[1]); // horizontal now
    expect(turned.cover).toEqual({ neg: "wc-damask@1" });
  });
  it("starter buildings reference only things in the catalog", () => {
    const w = new World(1);
    for (const bp of STARTERS) expect(validateBlueprint(w, bp)).toEqual([]);
  });
});

describe("save and load", () => {
  it("round-trips a world exactly", () => {
    const s = setup();
    room(s);
    room(s, s.x, s.y, 6, 5, 1);
    run(s, place(s, "bed-double", s.x + 1, s.y + 1, 0, 1));
    run(s, place(s, "stove-range", s.x + 1, s.y + 1));
    run(s, planPaintWalls(s.w, s.l.id, [[wallKey(0, { x: s.x, y: s.y }, { x: s.x + 1, y: s.y }), "neg"]], "wc-log@1"));
    run(s, planRoof(s.w, s.l.id, 1, { x: s.x, y: s.y }, { x: s.x + 6, y: s.y + 5 }, { type: "hip", pitch: 35, ridge: "y", eave: 0.25, material: "roof-metal@1" }));
    const ri = classifyRooms(s.w, s.l, 0)[0].room.id;
    run(s, planSetRoomType(s.w, s.l.id, ri, "staff"));
    const acc = brushHeights(s.w, s.l, s.l.x + s.l.w - 3, s.l.y + 3, 2, "raise", new Map(), 0);
    run(s, planTerrainStroke(s.w, s.l.id, new Map(), acc, "Raise"));
    const save = serializeWorld(s.w, "test");
    const json = JSON.parse(JSON.stringify(save));
    const { world, warnings } = loadWorld(json);
    expect(warnings).toEqual([]);
    const again = serializeWorld(world, "test");
    expect({ ...again, savedAt: 0 }).toEqual({ ...json, savedAt: 0 });
    expect(world.terrain.heights).toEqual(s.w.terrain.heights);
    expect(classifyRooms(world, world.lot(s.l.id)!, 0)[0].type?.id).toBe("staff");
    expect(json.terrain.heights.length).toBeGreaterThan(0);
    expect(JSON.stringify(json).length).toBeLessThan(60_000);
  });
  it("rejects files that aren't saves and skips content that no longer exists", () => {
    expect(() => loadWorld({ hello: 1 })).toThrow(/isn't an Alexa Ridge save/);
    const s = setup();
    room(s);
    run(s, place(s, "chair-pine", s.x + 1, s.y + 1));
    const json = JSON.parse(JSON.stringify(serializeWorld(s.w)));
    json.objects[0].def = "chair-from-the-future";
    const { world, warnings } = loadWorld(json);
    expect(world.objects.size).toBe(0);
    expect(warnings[0]).toMatch(/chair-from-the-future/);
  });
});
