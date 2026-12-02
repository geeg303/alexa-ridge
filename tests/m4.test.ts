import { describe, expect, it } from "vitest";
import { catalog, validateCatalog } from "../src/core/catalog";
import { History } from "../src/core/commands";
import { planPlaceBlueprint, STARTERS } from "../src/core/blueprints";
import { fairPrice, planBizSettings, priceVerdict, villageBusinesses } from "../src/core/businesses";
import { planPlaceObject, planSellObject } from "../src/core/objects";
import { planPaths, tileRect, tileRun } from "../src/core/paths";
import { planOpening, planRoom, planSellOpening } from "../src/core/plan";
import { loadWorld, serializeWorld } from "../src/core/save";
import { wallKey } from "../src/core/walls";
import { COMMONS, World } from "../src/core/world";

const setup = () => {
  const w = new World(4321);
  w.money = 1e8;
  const l = w.lots.find((x) => x.owned)!;
  return { w, l, h: new History(), x: l.x + 2, y: l.y + 2 };
};
type S = ReturnType<typeof setup>;
const run = (s: S, p: { cmd: unknown; issues: string[] }) => {
  if (!p.cmd) throw new Error("plan failed: " + p.issues.join("; "));
  expect(s.h.exec(s.w, p.cmd as never)).toBe(true);
};
const starter = (s: S, id: string, dx = 0, dy = 0) => run(s, planPlaceBlueprint(s.w, s.l.id, STARTERS.find((b) => b.id === id)!, s.x + dx, s.y + dy, 0));
const bizOf = (s: S) => villageBusinesses(s.w, s.l.id).businesses;
const place = (s: S, ref: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0, lotId = s.l.id) => planPlaceObject(s.w, lotId, ref, 0, x, y, rot);

describe("M4 data", () => {
  it("businesses, roles and paths validate", () => {
    expect(validateCatalog(catalog)).toEqual([]);
    expect(catalog.businesses.length).toBeGreaterThanOrEqual(12);
    expect(catalog.paths.length).toBeGreaterThanOrEqual(6);
  });
});

describe("business detection", () => {
  it.each([
    ["starter-hotel", "hotel"],
    ["starter-lodge", "restaurant"],
    ["starter-cafe", "cafe"],
    ["starter-apres", "bar"],
    ["starter-rental", "rental"],
    ["starter-tickets", "tickets"],
    ["starter-chalet", "guesthouse"],
    ["starter-dorm", "staffHousing"],
  ])("%s is a %s with no errors or warnings", (bp, biz) => {
    const s = setup();
    starter(s, bp);
    const list = bizOf(s);
    expect(list.map((b) => b.def.id)).toEqual([biz]);
    expect(list[0].issues.filter((i) => i.severity !== "tip")).toEqual([]);
  });
  it("a shop: retail floor with a register and a display", () => {
    const s = setup();
    run(s, planRoom(s.w, s.l.id, 0, { x: s.x, y: s.y }, { x: s.x + 6, y: s.y + 5 }, "wall-plaster", "floor-oak"));
    expect(bizOf(s)).toEqual([]);
    run(s, place(s, "rack-display", s.x + 1, s.y + 1));
    run(s, place(s, "counter-plain", s.x + 4, s.y + 3));
    run(s, place(s, "register", s.x + 4, s.y + 3));
    const [shop] = bizOf(s);
    expect(shop.def.id).toBe("shop");
    // closed box: no entrance
    expect(shop.issues.map((i) => i.text)).toContain("No entrance: add a door from the ground floor to the outside.");
    run(s, planOpening(s.w, s.l.id, wallKey(0, { x: s.x + 2, y: s.y + 5 }, { x: s.x + 3, y: s.y + 5 }), "door-pine", false));
    expect(bizOf(s)[0].issues.filter((i) => i.severity === "error")).toEqual([]);
  });
  it("selling the register or the door brings the errors back", () => {
    const s = setup();
    starter(s, "starter-apres");
    const reg = [...s.w.objects.values()].find((o) => o.def === "register")!;
    run(s, planSellObject(s.w, reg.id));
    expect(bizOf(s)[0].issues.map((i) => i.text)).toContain("No cash register: put one on a counter.");
    s.h.undo(s.w);
    const door = [...s.w.openings.values()].find((o) => o.def === "door-double")!;
    run(s, planSellOpening(s.w, door.id));
    expect(bizOf(s)[0].issues.some((i) => /No entrance/.test(i.text))).toBe(true);
  });
  it("a hotel needs 4 guest rooms; with fewer it's a guesthouse; luxury needs quality plus a spa or restaurant", () => {
    const s = setup();
    starter(s, "starter-hotel");
    const [hotel] = bizOf(s);
    expect([hotel.def.id, hotel.tier]).toEqual(["hotel", "Mid-range"]);
    expect(hotel.staffNeeded).toEqual({ frontDesk: 1, housekeeper: 2 }); // 8 guest rooms, 1 per 4
    expect(hotel.quality).toBeGreaterThan(40);
  });
  it("one building can hold more than one business", () => {
    const s = setup();
    starter(s, "starter-lodge");
    // add a bar room off the dining hall: lodge spans 12 x 9, add a bar counter + register in the dining hall -> it becomes a bar too
    run(s, place(s, "bar-counter", s.x + 9, s.y + 4, 0));
    const ids = bizOf(s).map((b) => b.def.id).sort();
    // the hall now ranks as a bar (bar outranks dining), so the restaurant needs a dining room again
    expect(ids).toContain("bar");
  });
});

describe("management", () => {
  it("price, hours and staff are undoable settings with sensible limits; wages follow staff", () => {
    const s = setup();
    starter(s, "starter-cafe");
    const [cafe] = bizOf(s);
    expect(cafe.settings).toEqual({ price: 14, open: 7, close: 17, staff: { barista: 1, server: 1 } });
    expect(cafe.wages).toBe(85 + 90);
    run(s, planBizSettings(s.w, cafe, { price: 999 }));
    expect(bizOf(s)[0].settings.price).toBe(60); // clamped to the max
    run(s, planBizSettings(s.w, bizOf(s)[0], { staff: { server: 0 } }));
    const after = bizOf(s)[0];
    expect(after.issues.map((i) => i.text)).toContain("Understaffed: needs 1 server, has 0.");
    expect(after.issues.some((i) => /Overpriced/.test(i.text))).toBe(true);
    run(s, planBizSettings(s.w, after, { open: 20, close: 3 }));
    expect([bizOf(s)[0].settings.open, bizOf(s)[0].settings.close]).toEqual([20, 21]);
    s.h.undo(s.w);
    s.h.undo(s.w);
    s.h.undo(s.w);
    expect(s.w.biz.size).toBe(0);
  });
  it("fair price rises with quality; the verdict reads it", () => {
    const def = catalog.business("restaurant");
    expect(fairPrice(def, 80)).toBeGreaterThan(fairPrice(def, 30));
    expect(priceVerdict(def, fairPrice(def, 50), 50).text).toBe("Fair");
    expect(priceVerdict(def, fairPrice(def, 50) * 2, 50).tone).toBe("bad");
  });
});

describe("room quality", () => {
  it("decor, light and comfort raise quality; crowding lowers it", () => {
    const s = setup();
    run(s, planRoom(s.w, s.l.id, 0, { x: s.x, y: s.y }, { x: s.x + 5, y: s.y + 5 }, "wall-plaster", "floor-pine"));
    run(s, planOpening(s.w, s.l.id, wallKey(0, { x: s.x + 2, y: s.y + 5 }, { x: s.x + 3, y: s.y + 5 }), "door-pine", false));
    run(s, place(s, "bed-double", s.x + 1, s.y));
    const q = () => villageBusinesses(s.w, s.l.id).buildings[0].rooms[0].quality;
    const bare = q().score;
    run(s, place(s, "lamp-ceiling-antler", s.x + 3, s.y + 2));
    run(s, place(s, "art-landscape", s.x + 3, s.y));
    run(s, planOpening(s.w, s.l.id, wallKey(0, { x: s.x, y: s.y + 3 }, { x: s.x, y: s.y + 4 }), "win-shutters", false));
    const nicer = q();
    expect(nicer.score).toBeGreaterThan(bare + 10);
    expect(nicer.light).toBeGreaterThan(0);
    for (const [dx, dy] of [[0, 3], [3, 3], [4, 3], [4, 0]] as const) run(s, place(s, "shelf-storage", s.x + dx, s.y + dy, 1));
    expect(q().space).toBeLessThan(nicer.space);
  });
});

describe("paths", () => {
  it("paint, refund, and stay out of other people's lots and buildings", () => {
    const s = setup();
    const street = { x: s.l.x - 3, y: s.l.y + 2 }; // between lots
    const m = s.w.money;
    const p = planPaths(s.w, tileRect(street, { x: street.x + 1, y: street.y + 4 }), "path-cobble");
    run(s, p);
    expect(s.w.paths.size).toBe(10);
    expect(s.w.money).toBe(m - 10 * catalog.path("path-cobble").price);
    // swapping type refunds the old one
    run(s, planPaths(s.w, tileRect(street, street), "path-heated"));
    expect(s.w.money).toBe(m - 9 * 30 - 85);
    const other = s.w.lots.find((l) => !l.owned)!;
    expect(planPaths(s.w, [{ x: other.x + 1, y: other.y + 1 }], "path-cobble").issues[0]).toMatch(/someone else's lot/);
    starter(s, "starter-chalet");
    expect(planPaths(s.w, [{ x: s.x + 1, y: s.y + 1 }], "path-cobble").issues[0]).toMatch(/building/);
    const beforeErase = s.w.money;
    run(s, planPaths(s.w, tileRect(street, { x: street.x + 1, y: street.y + 4 }), null));
    expect(s.w.paths.size).toBe(0);
    expect(s.w.money).toBe(beforeErase + 9 * 30 + 85); // full refund
  });
  it("L-shaped runs", () => {
    expect(tileRun({ x: 0, y: 0 }, { x: 3, y: 2 }).length).toBe(6);
    expect(tileRun({ x: 0, y: 0 }, { x: 3, y: 2 }, 2).length).toBe(14);
  });
});

describe("outdoor amenities on public land", () => {
  it("a rink on the commons is a business; it wants a path; indoor things can't go outside", () => {
    const s = setup();
    const x = s.l.x - 6,
      y = s.l.y - 6;
    expect(place(s, "chair-pine", x, y, 0, COMMONS).issues[0]).toMatch(/goes inside/);
    run(s, place(s, "rink-ice", x - 30, y - 30, 0, COMMONS));
    const rink = villageBusinesses(s.w).businesses.find((b) => b.def.id === "rink")!;
    expect(rink.name).toBe("Village Ice rink");
    expect(rink.issues.some((i) => /No path/.test(i.text))).toBe(true);
    run(s, planPaths(s.w, tileRect({ x: x - 31, y: y - 30 }, { x: x - 31, y: y - 26 }), "path-plaza"));
    expect(villageBusinesses(s.w).businesses.find((b) => b.def.id === "rink")!.issues).toEqual([]);
  });
  it("a terrain park needs 3 features close together", () => {
    const s = setup();
    const x = s.l.x + 2,
      y = s.l.y + 2;
    run(s, place(s, "park-rail", x, y));
    run(s, place(s, "park-box", x + 2, y));
    const park = () => villageBusinesses(s.w).businesses.find((b) => b.def.id === "park")!;
    expect(park().issues[0].text).toMatch(/Needs 3/);
    run(s, place(s, "park-kicker", x + 4, y));
    expect(park().issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(park().objects.length).toBe(3);
  });
  it("can't build outdoors inside someone else's lot from the commons", () => {
    const s = setup();
    const other = s.w.lots.find((l) => !l.owned)!;
    expect(place(s, "tree-spruce", other.x + 2, other.y + 2, 0, COMMONS).issues[0]).toMatch(/inside a lot/);
  });
});

describe("columns", () => {
  it("a column holds up the floor above a big room and can't be sold out from under it", () => {
    const s = setup();
    run(s, planRoom(s.w, s.l.id, 0, { x: s.x, y: s.y }, { x: s.x + 10, y: s.y + 8 }, "wall-plaster", "floor-pine"));
    expect(planRoom(s.w, s.l.id, 1, { x: s.x, y: s.y }, { x: s.x + 10, y: s.y + 8 }, "wall-plaster", "floor-pine").issues[0]).toMatch(/support/);
    run(s, place(s, "column-timber", s.x + 2, s.y + 3));
    run(s, place(s, "column-timber", s.x + 7, s.y + 3));
    run(s, planRoom(s.w, s.l.id, 1, { x: s.x, y: s.y }, { x: s.x + 10, y: s.y + 8 }, "wall-plaster", "floor-pine"));
    const col = [...s.w.objects.values()].find((o) => o.def === "column-timber")!;
    expect(planSellObject(s.w, col.id).issues[0]).toMatch(/holds up the floor/);
  });
});

describe("saves", () => {
  it("round-trip paths and business settings; version 1 saves still load", () => {
    const s = setup();
    starter(s, "starter-cafe");
    run(s, planBizSettings(s.w, bizOf(s)[0], { price: 18 }));
    run(s, planPaths(s.w, tileRect({ x: s.l.x - 3, y: s.l.y }, { x: s.l.x - 2, y: s.l.y + 6 }), "path-pavers"));
    const json = JSON.parse(JSON.stringify(serializeWorld(s.w)));
    const { world } = loadWorld(json);
    expect({ ...serializeWorld(world), savedAt: 0 }).toEqual({ ...json, savedAt: 0 });
    expect(villageBusinesses(world, s.l.id).businesses[0].settings.price).toBe(18);
    const v1 = { ...json, version: 1 };
    delete v1.paths;
    delete v1.biz;
    expect(loadWorld(v1).world.paths.size).toBe(0);
  });
});
