// M9 content: summer objects (data/objects/summer.json) and the two summer starters.
import { describe, expect, it } from "vitest";
import summer from "../data/objects/summer.json";
import { catalog, validateCatalog } from "../src/core/catalog";
import { planPlaceBlueprint, STARTERS } from "../src/core/blueprints";
import { villageBusinesses } from "../src/core/businesses";
import { History } from "../src/core/commands";
import { World } from "../src/core/world";

const M9_BIZ = ["bikeRental", "beach", "swimDock", "boatRental", "fishing", "minigolf", "alpineSlide"];
const provided = (cap: string) => catalog.objects.filter((o) => (o.provides as string[] | undefined)?.includes(cap));

describe("M9 summer catalog", () => {
  it("validates with no problems", () => {
    expect(validateCatalog(catalog)).toEqual([]);
  });

  it("adds at least 30 summer objects, all in the catalog", () => {
    const ids = summer.objects.map((o) => o.id);
    expect(ids.length).toBeGreaterThanOrEqual(30);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(catalog.hasObject(id), id).toBe(true);
  });

  it("every M9 business has objects that provide what it needs", () => {
    for (const id of M9_BIZ) {
      const def = catalog.businesses.find((b) => b.id === id);
      expect(def, id).toBeTruthy();
      const caps = [...Object.keys(def!.objects ?? {}), ...(def!.caps ?? [])];
      expect(caps.length, id).toBeGreaterThan(0);
      for (const c of caps) expect(provided(c).length, `${id} needs ${c}`).toBeGreaterThan(0);
    }
    for (const c of ["rent-bikes", "bike-repair", "bike-rack", "beach", "swim", "boats", "fishing", "minigolf", "alpine-slide", "shade", "picnic"])
      expect(provided(c).length, c).toBeGreaterThan(0);
  });

  it("outdoor amenities can stand outside and the big ones are big", () => {
    for (const c of ["beach", "swim", "boats", "fishing", "minigolf", "alpine-slide", "bike-rack", "shade", "picnic"])
      expect(provided(c).some((o) => o.outdoor), c).toBe(true);
    const area = (id: string) => catalog.object(id).size[0] * catalog.object(id).size[1];
    expect(area("minigolf-course")).toBeGreaterThanOrEqual(30);
    expect(area("alpine-slide")).toBeGreaterThanOrEqual(20);
    expect(catalog.object("bike-rental-rack").outdoor).toBeFalsy();
  });

  it("existing content targets still hold", () => {
    expect(catalog.objects.length).toBeGreaterThanOrEqual(258 + 30);
    expect(catalog.businesses.length).toBeGreaterThanOrEqual(22);
    expect(catalog.openings.length).toBeGreaterThanOrEqual(20);
    expect(STARTERS.length).toBeGreaterThanOrEqual(14);
  });
});

describe("M9 starter buildings", () => {
  it.each([
    ["starter-bikeshop", "bikeRental"],
    ["starter-boathouse", "cafe"],
  ])("%s is detected as a %s with no errors or warnings", (id, biz) => {
    const w = new World(4321);
    w.money = 1e8;
    const l = w.lots.find((x) => x.owned)!;
    const bp = STARTERS.find((b) => b.id === id);
    expect(bp, `${id} blueprint exists`).toBeTruthy();
    const p = planPlaceBlueprint(w, l.id, bp!, l.x + 2, l.y + 2, 0);
    expect(p.issues).toEqual([]);
    expect(new History().exec(w, p.cmd!)).toBe(true);
    const list = villageBusinesses(w, l.id).businesses;
    expect(list.map((b) => b.def.id)).toEqual([biz]);
    expect(list[0].issues.filter((i) => i.severity !== "tip")).toEqual([]);
  });

  it("the bike shop is a bike rental, not a ski rental", () => {
    const w = new World(4321);
    w.money = 1e8;
    const l = w.lots.find((x) => x.owned)!;
    const bp = STARTERS.find((b) => b.id === "starter-bikeshop")!;
    new History().exec(w, planPlaceBlueprint(w, l.id, bp, l.x + 2, l.y + 2, 0).cmd!);
    const ids = villageBusinesses(w, l.id).businesses.map((b) => b.def.id);
    expect(ids).not.toContain("rental");
  });
});
