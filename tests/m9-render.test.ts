// M9 rendering (no WebGL): lakes and their levels, summer colours, trail looks by kind and season, summer guests, rain
// and lightning.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { catalog } from "../src/core/catalog";
import { groundLook } from "../src/core/season";
import type { Guest, WeatherDay } from "../src/core/sim/types";
import { GROUND, Terrain } from "../src/core/terrain";
import { GuestsView, summerGear, trianglesPerGuest, type GuestPose } from "../src/render/guests";
import { mountainColor, summerSnowfield, trailStyle, type MountainSpot } from "../src/render/mountain";
import { lowPineGeometry, pineGeometry, setPineSeason, surroundColor } from "../src/render/scenery";
import { BASIN_DEPTH, buildWaterMesh, drawnHeight, findLakes, SHORE_DIP, WATER_ABOVE_RIM, waterLevels, waterLook } from "../src/render/water";
import { dropCount, flashGap, flashLevel, fogColor, MAX_DROPS, skyColor, WeatherView } from "../src/render/weather";

/** 8 x 8 tiles, a bowl sloping up to the east, with a 3 x 3 lake and a separate 1-tile pond. */
function lakeTerrain(): Terrain {
  const t = new Terrain(8);
  for (let y = 0; y <= 8; y++) for (let x = 0; x <= 8; x++) t.setH(x, y, 10 + x * 0.5);
  const paint = (x: number, y: number) => (t.ground[y * 8 + x] = GROUND.water);
  for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) paint(x, y);
  paint(6, 6);
  return t;
}

describe("lakes", () => {
  it("finds 4-connected lakes and levels each at its lowest shore point", () => {
    const t = lakeTerrain();
    t.ground[4 * 8 + 4] = GROUND.water; // touches the big lake only at a corner: its own lake
    const lakes = findLakes(t).sort((a, b) => b.tiles.length - a.tiles.length);
    expect(lakes.map((l) => l.tiles.length)).toEqual([9, 1, 1]);
    const big = lakes[0];
    expect([big.x0, big.y0, big.x1, big.y1]).toEqual([1, 1, 3, 3]);
    // shore grid points of the 3x3 lake run from x = 1 to 4; the lowest is at x = 1 (height 10.5)
    expect(big.level).toBeCloseTo(10.5 + WATER_ABOVE_RIM, 5);
    const pond = lakes.find((l) => l.x0 === 6)!;
    expect(pond.level).toBeCloseTo(13 + WATER_ABOVE_RIM, 5);
  });

  it("sinks the drawn lake bed, dips the shore, leaves dry ground alone", () => {
    const t = lakeTerrain();
    const lv = waterLevels(t);
    expect(Number.isNaN(lv[0])).toBe(true);
    const level = lv[1 * 8 + 1];
    // (2,2) has water on all four sides: the bed sits BASIN_DEPTH under the water
    expect(drawnHeight(t, lv, 2, 2)).toBeCloseTo(level - BASIN_DEPTH, 5);
    // (1,1) is on the shore: at least SHORE_DIP under the water
    expect(drawnHeight(t, lv, 1, 1)).toBeLessThanOrEqual(level - SHORE_DIP + 1e-6);
    // a high shore point keeps its real height
    expect(drawnHeight(t, lv, 4, 2)).toBe(t.h(4, 2));
    expect(drawnHeight(t, lv, 0, 7)).toBe(t.h(0, 7));
    // real heights are untouched
    expect(t.h(2, 2)).toBe(11);
  });

  it("builds one flat surface per lake: water in summer, ice in winter", () => {
    const t = lakeTerrain();
    expect(buildWaterMesh(new Terrain(4), "summer")).toBeNull();
    const m = buildWaterMesh(t, "summer")!;
    const pos = m.geometry.getAttribute("position");
    const lakes = findLakes(t);
    const levels = new Set(lakes.map((l) => l.level));
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      expect([...levels].some((l) => Math.abs(y - l) < 1e-5 || Math.abs(y - (l - 0.5)) < 1e-5)).toBe(true); // surface or skirt
    }
    expect((m.material as THREE.MeshPhongMaterial).transparent).toBe(true);
    const ice = buildWaterMesh(t, "winter")!;
    expect((ice.material as THREE.MeshPhongMaterial).transparent).toBe(false);
    expect(new THREE.Color(waterLook("winter").deep).b).toBeGreaterThan(0.6);
    expect(new THREE.Color(waterLook("summer").deep).r).toBeLessThan(0.2);
  });
});

describe("summer colours", () => {
  const spot = (o: Partial<MountainSpot>): MountainSpot => ({ slope: 10, tree: 0, rel: 100, relMax: 500, north: 0, noise: 0.5, ...o });
  const C = () => new THREE.Color();
  it("mountain: meadow in summer, snow in winter, forest floor under trees, rock on steep faces", () => {
    const w = mountainColor(C(), "winter", spot({})),
      s = mountainColor(C(), "summer", spot({}));
    expect(w.r + w.g + w.b).toBeGreaterThan(2.4); // white
    expect(s.g).toBeGreaterThan(s.r);
    expect(s.g).toBeGreaterThan(s.b);
    const forest = mountainColor(C(), "summer", spot({ tree: 1 }));
    expect(forest.g).toBeLessThan(s.g);
    const rock = mountainColor(C(), "summer", spot({ slope: 45 }));
    expect(Math.abs(rock.r - rock.g)).toBeLessThan(0.08); // grey
  });
  it("snowfields stay only on the highest, steepest north faces", () => {
    const hi = { rel: 480, slope: 38, noise: 0.7 };
    expect(summerSnowfield(spot({ ...hi, north: 0.9 }))).toBe(1);
    expect(summerSnowfield(spot({ ...hi, north: -0.9 }))).toBe(0); // faces the village and the sun
    expect(summerSnowfield(spot({ ...hi, north: 0.9, rel: 200 }))).toBe(0); // too low
    expect(summerSnowfield(spot({ ...hi, north: 0.9, slope: 12 }))).toBe(0); // too gentle
    expect(summerSnowfield(spot({ ...hi, north: 0.9, noise: 0.2 }))).toBe(0); // in patches, not everywhere
  });
  it("valley walls and village ground follow the season", () => {
    expect(surroundColor("winter", 200, 0.2, false, 0)).toBe("#f7f9fd");
    expect(surroundColor("summer", 200, 0.2, false, 0)).not.toBe("#f7f9fd");
    expect(surroundColor("summer", 560, 0.2, false, 0)).toBe("#eef2f6"); // the highest peaks keep some snow
    expect(surroundColor("summer", 380, 0.2, false, 0.9)).not.toBe("#eef2f6");
    expect(surroundColor("summer", 200, 0.8, false, 0)).toBe(surroundColor("winter", 200, 0.8, false, 0)); // rock is rock
    const snow = catalog.ground[GROUND.snow];
    expect(groundLook(snow, "summer").color).not.toBe(groundLook(snow, "winter").color);
  });
  it("pines lose their snow caps in summer and get them back", () => {
    for (const make of [pineGeometry, lowPineGeometry]) {
      const g = make("winter");
      const white = () => {
        const c = g.getAttribute("color");
        let n = 0;
        for (let i = 0; i < c.count; i++) if (c.getX(i) > 0.8 && c.getY(i) > 0.8 && c.getZ(i) > 0.8) n++;
        return n;
      };
      const w = white();
      expect(w).toBeGreaterThan(0);
      setPineSeason(g, "summer");
      expect(white()).toBe(0);
      setPineSeason(g, "winter");
      expect(white()).toBe(w);
    }
  });
});

describe("trail looks", () => {
  it("ski runs: snow in winter, mown grass in summer, both signed", () => {
    const w = trailStyle("ski", "winter", "blue", { groom: true });
    const s = trailStyle("ski", "summer", "blue", { groom: true });
    expect(w.body).toBe("#f2f5f9");
    expect(w.edge).toBe("#3b82d6");
    expect(s.lanes).not.toBeNull(); // mown stripes
    expect(new THREE.Color(s.body).g).toBeGreaterThan(new THREE.Color(s.body).r);
    expect(w.sign && s.sign).toBe(true);
  });
  it("hiking: dirt path with marker posts; bike: singletrack with rating posts and features", () => {
    const h = trailStyle("hike", "summer", "green");
    expect(h.posts).toBe("marker");
    expect(h.features).toBe(false);
    const b = trailStyle("bike", "summer", "black");
    expect(b.posts).toBe("rating");
    expect(b.features).toBe(true);
    expect(new THREE.Color(b.edge).r).toBeGreaterThan(new THREE.Color(b.edge).b); // dirt edges; the rating shows on the posts
    expect(trailStyle("ski", "winter", "green").edge).toBe("#4bb36a");
    // summer trails draw over ski runs that share their ground
    expect(b.up).toBeGreaterThan(trailStyle("ski", "summer", "green").up);
  });
  it("hiking and bike trails in winter: plain snowy lines, no posts or sign", () => {
    for (const k of ["hike", "bike"] as const) {
      const st = trailStyle(k, "winter", "blue");
      expect(st.posts).toBe("none");
      expect(st.sign).toBe(false);
      expect(st.features).toBe(false);
      expect(new THREE.Color(st.body).r).toBeGreaterThan(0.7); // snow white (linear)
    }
  });
});

describe("summer guests", () => {
  const guest = (id: number, arch: string, act: Guest["act"], gear = true): Guest =>
    ({ id, name: "T", arch, skill: 1, gear, act, x: id * 3, z: 5, level: null }) as unknown as Guest;
  it("triangle budget holds and riders carry their bikes", () => {
    for (const p of ["stand", "walk", "ski", "sit", "ride"] as GuestPose[]) expect(trianglesPerGuest(p, "summer")).toBeLessThanOrEqual(82);
    expect(trianglesPerGuest("bike", "summer")).toBeLessThanOrEqual(130); // only riders on a trail
    expect(summerGear(guest(1, "hiker", { k: "walk", goal: "", label: "", then: { k: "none" } }), "walk").pack).toBe(true);
    expect(summerGear(guest(2, "sfamily", { k: "hike", trail: "t1", d: 0, dir: 1, out: true }), "walk").pack).toBe(true);
    expect(summerGear(guest(3, "rider", { k: "queue", lift: "l1", since: 0 }), "stand").bike).toBe(true);
    expect(summerGear(guest(4, "rider", { k: "queue", lift: "l1", since: 0 }, false), "stand").bike).toBe(false);
    expect(summerGear(guest(5, "rider", { k: "ski", trail: "t2", d: 0, lane: 0 }), "bike").helmet).toBe(true);
  });
  it("summer: shirts and bare skin, bikes under riders, packs on hikers, no skis", () => {
    const scene = new THREE.Scene();
    const v = new GuestsView(scene, { catalog });
    v.setSeason("summer");
    const gs = [
      guest(1, "hiker", { k: "hike", trail: "t1", d: 0, dir: 1, out: true }),
      guest(2, "rider", { k: "ski", trail: "t2", d: 0, lane: 0 }),
      guest(3, "sightseer", { k: "ride", lift: "l1", t: 0.5 }),
    ];
    const pose = (g: Guest): GuestPose => (g.id === 1 ? "walk" : g.id === 2 ? "bike" : "ride");
    v.update(gs, (g) => ({ x: g.x, y: 0, z: g.z, heading: 0 }), pose, 1);
    const count = (n: string) => (scene.getObjectByName(n) as THREE.InstancedMesh).count;
    expect(count("guest-skis")).toBe(0);
    expect(count("guest-bikes")).toBe(1);
    expect(count("guest-packs")).toBe(1);
    expect(count("guest-helmets")).toBe(1);
    expect(count("guest-skin-0") + count("guest-skin-1") + count("guest-skin-2")).toBe(3);
    // summer shirt colours from data/guests.json summer archetypes
    const body = scene.getObjectByName("guest-bodies") as THREE.InstancedMesh;
    const c = new THREE.Color();
    body.getColorAt(0, c);
    expect("#" + c.getHexString()).toBe(new THREE.Color(catalog.guests.summer.archetypes.find((a) => a.id === "hiker")!.jacket).getHexString().replace(/^/, "#"));
    // back to winter: skis again for a skier, no bare skin
    v.setSeason("winter");
    v.update([guest(9, "beginner", { k: "ski", trail: "t", d: 0, lane: 0 })], (g) => ({ x: g.x, y: 0, z: g.z, heading: 0 }), () => "ski", 1);
    expect(count("guest-skis")).toBe(1);
    expect(count("guest-skin-1")).toBe(0);
    v.dispose();
    expect(scene.children.length).toBe(0);
  });
});

describe("rain and lightning", () => {
  const day = (kind: WeatherDay["kind"], rain = 0): WeatherDay => ({ kind, tempHigh: 18, tempLow: 9, snowfall: 0, rain, wind: 15 });
  it("rain streak counts, flash timing", () => {
    expect(dropCount(null)).toBe(0);
    expect(dropCount(day("clear"))).toBe(0);
    expect(dropCount(day("heat"))).toBe(0);
    expect(dropCount(day("rain", 5))).toBeGreaterThan(1000);
    expect(dropCount(day("thunder", 30))).toBeGreaterThan(dropCount(day("rain", 30)));
    expect(dropCount(day("thunder", 999))).toBeLessThanOrEqual(MAX_DROPS);
    for (let i = 0; i < 50; i++) {
      expect(flashGap(i)).toBeGreaterThanOrEqual(8);
      expect(flashGap(i)).toBeLessThanOrEqual(20);
    }
    expect(flashGap(3)).toBe(flashGap(3));
    expect(flashLevel(0.02)).toBe(1);
    expect(flashLevel(1)).toBe(0);
  });
  it("summer clear sky is bluer, heat haze is warm, winter defaults unchanged", () => {
    expect(skyColor("clear", 600)).toBe("#bcd6ee");
    const s = new THREE.Color(skyColor("clear", 720, "summer")),
      w = new THREE.Color(skyColor("clear", 720));
    expect(s.b - s.r).toBeGreaterThan(w.b - w.r);
    const heat = new THREE.Color(fogColor("heat", 720, "summer"));
    expect(heat.r).toBeGreaterThan(heat.b);
  });
  it("rains, flashes on demand, and stays calm when paused", () => {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#bcd6ee");
    scene.fog = new THREE.Fog("#cfe0f0", 380, 1500);
    const hemi = new THREE.HemisphereLight("#dcecff", "#f3e6d4", 1.7);
    const sun = new THREE.DirectionalLight("#ffe3bd", 2.2);
    scene.add(hemi, sun);
    const v = new WeatherView(scene, { sun, hemi });
    v.setWeather(day("thunder", 20), 720, "summer");
    for (let i = 0; i < 300; i++) v.update(1 / 30, new THREE.PerspectiveCamera(), new THREE.Vector3(), 200);
    expect(v.rain.visible).toBe(true);
    expect(v.points.visible).toBe(false);
    const calm = hemi.intensity;
    v.flash();
    v.update(0.01, new THREE.PerspectiveCamera(), new THREE.Vector3(), 200);
    expect(hemi.intensity).toBeGreaterThan(calm * 1.5);
    for (let i = 0; i < 30; i++) v.update(0.05, new THREE.PerspectiveCamera(), new THREE.Vector3(), 200);
    expect(hemi.intensity).toBeLessThan(calm * 1.6);
    // paused: no new flashes start
    v.paused = true;
    let peak = 0;
    for (let i = 0; i < 900; i++) {
      v.update(1 / 30, new THREE.PerspectiveCamera(), new THREE.Vector3(), 200);
      peak = Math.max(peak, hemi.intensity);
    }
    expect(peak).toBeLessThan(calm * 1.05);
    v.dispose();
    expect(scene.children.includes(v.rain)).toBe(false);
  });
});
