// Builds the starter buildings with the same planners the player uses, then saves each as a blueprint in
// data/blueprints/. Run:  GEN_STARTERS=1 npx vitest run tests/gen-starters.test.ts
// Every placement goes through the normal rules, so a starter can never contain something a player couldn't build.
import { writeFileSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { planAutoRoof, planPaintRoom, planPaintWalls, planRoof, planStair } from "../src/core/build2";
import { captureBlueprint, type Blueprint } from "../src/core/blueprints";
import { History } from "../src/core/commands";
import { planPlaceObject } from "../src/core/objects";
import { planFloorRect, planOpening, planRoom, planWalls, type Plan } from "../src/core/plan";
import { detectRooms, roomAt } from "../src/core/rooms";
import type { RoofTypeId } from "../src/core/catalog";
import type { Dir } from "../src/core/stairs";
import type { Lot } from "../src/core/terrain";
import type { Quarter } from "../src/core/types";
import { wallKey, wallSides, type Side } from "../src/core/walls";
import { World } from "../src/core/world";
import { planPlaceBlueprint, STARTERS } from "../src/core/blueprints";
import { villageBusinesses } from "../src/core/businesses";

type Rot = 0 | 1 | 2 | 3;

class B {
  h = new History();
  constructor(
    readonly w: World,
    readonly lot: Lot,
    readonly ox: number,
    readonly oy: number,
    readonly name: string,
  ) {}
  errors: string[] = [];
  private run(p: Plan, what: string): void {
    if (!p.cmd) {
      this.errors.push(`${this.name}: ${what}: ${p.issues.join("; ")}`);
      return;
    }
    this.w.money = 1e9;
    this.h.exec(this.w, p.cmd);
  }
  P = (x: number, y: number) => ({ x: this.ox + x, y: this.oy + y });
  room(x: number, y: number, w: number, h: number, opt: { level?: number; wall?: string; floor?: string | null } = {}) {
    this.run(planRoom(this.w, this.lot.id, opt.level ?? 0, this.P(x, y), this.P(x + w, y + h), opt.wall ?? "wall-plaster", opt.floor === undefined ? "floor-pine" : opt.floor), `room ${x},${y}`);
  }
  wall(ax: number, ay: number, bx: number, by: number, opt: { level?: number; style?: string } = {}) {
    this.run(planWalls(this.w, this.lot.id, opt.level ?? 0, this.P(ax, ay), this.P(bx, by), opt.style ?? "wall-plaster"), `wall ${ax},${ay}-${bx},${by}`);
  }
  floor(x0: number, y0: number, x1: number, y1: number, ref: string, level = 0) {
    this.run(planFloorRect(this.w, this.lot.id, level, this.P(x0, y0), this.P(x1, y1), ref), `floor ${x0},${y0}`);
  }
  /** door/window in the wall segment starting at (x, y) going east (h) or south (v) */
  open(def: string, x: number, y: number, dir: "h" | "v", opt: { level?: number; flip?: boolean } = {}) {
    const a = this.P(x, y),
      b = dir === "h" ? this.P(x + 1, y) : this.P(x, y + 1);
    this.run(planOpening(this.w, this.lot.id, wallKey(opt.level ?? 0, a, b), def, !!opt.flip), `${def} at ${x},${y}`);
  }
  /** covering on every wall side inside the room containing tile (x, y) */
  paintIn(x: number, y: number, ref: string, level = 0) {
    this.run(planPaintRoom(this.w, this.lot.id, level, this.ox + x, this.oy + y, 0 as Quarter, ref), `paint room ${x},${y}`);
  }
  /** covering on every outside wall side of a level */
  paintOut(ref: string, level = 0) {
    const rm = detectRooms(this.w, this.lot, level);
    const sides: [string, Side][] = [];
    for (const wl of this.w.walls.values()) {
      if (wl.level !== level || wl.kind === "fence") continue;
      const s = wallSides(wl.a, wl.b);
      for (const side of ["pos", "neg"] as const) {
        const [tx, ty, q] = s[side];
        if (roomAt(rm, tx, ty, q) < 0) sides.push([wl.key, side]);
      }
    }
    this.run(planPaintWalls(this.w, this.lot.id, sides, ref), `paint outside L${level}`);
  }
  obj(ids: string | string[], x: number, y: number, rot: Rot = 0, opt: { level?: number; sw?: number } = {}) {
    const list = Array.isArray(ids) ? ids : [ids];
    const id = list.find((i) => this.w.catalog.hasObject(i));
    if (!id) {
      this.errors.push(`${this.name}: none of ${list.join(", ")} exist`);
      return;
    }
    const ref = opt.sw ? `${id}@${opt.sw}` : id;
    this.run(planPlaceObject(this.w, this.lot.id, ref, opt.level ?? 0, this.ox + x, this.oy + y, rot), `${id} at ${x},${y}`);
  }
  stairs(def: string, x: number, y: number, dir: Dir, level = 0) {
    this.run(planStair(this.w, this.lot.id, level, this.ox + x, this.oy + y, dir, def), `stairs at ${x},${y}`);
  }
  autoRoof(type: RoofTypeId, material: string, pitch = 35, eave = 0.5) {
    this.run(planAutoRoof(this.w, this.lot.id, { type, pitch, material, eave }), "auto-roof");
  }
  roof(level: number, x0: number, y0: number, x1: number, y1: number, type: RoofTypeId, material: string, opt: { pitch?: number; eave?: number; ridge?: "x" | "y" } = {}) {
    this.run(
      planRoof(this.w, this.lot.id, level, this.P(x0, y0), this.P(x1, y1), { type, material, pitch: opt.pitch ?? 35, eave: opt.eave ?? 0.5, ridge: opt.ridge ?? "x" }),
      `roof ${x0},${y0}`,
    );
  }
  capture(id: string, w: number, h: number, desc: string): Blueprint {
    const bp = captureBlueprint(this.w, { x0: this.ox, y0: this.oy, x1: this.ox + w, y1: this.oy + h }, this.name, id);
    return { ...bp, desc };
  }
}

/** A fresh world + an owned lot, with the building's corner at (3, 3) on it. */
function site(name: string): B {
  const w = new World(777);
  const lot = w.lots.find((l) => l.owned && l.w >= 20 && l.h >= 18) ?? w.lots.find((l) => l.owned)!;
  return new B(w, lot, lot.x + 3, lot.y + 3, name);
}

// Object id candidates (first one that exists in the catalog is used)
const O = {
  sofa: ["sofa-lodge-3", "sofa-wool-3", "sofa-leather-3", "sofa-plaid-2", "sofa-leather-2", "bench-outdoor"],
  armchair: ["armchair-leather", "armchair-wingback", "armchair-wool", "armchair-leather", "chair-pine"],
  coffeeTable: ["table-coffee-log", "coffee-table-log", "coffee-table-slab", "coffee-table", "table-end"],
  fireplace: ["fireplace-stone", "fireplace-stone", "fireplace-stone-big", "stove-wood-iron", "wood-stove"],
  stove: ["stove-wood-iron", "stove-wood-iron", "wood-stove", "fireplace-stone"],
  rug: ["rug-braided-round", "rug-plaid", "rug-runner"],
  bed: ["bed-double"],
  bedQueen: ["bed-queen-log", "bed-queen", "bed-double"],
  bunk: ["bed-bunk", "bed-bunk", "bunk-bed", "bed-single"],
  bedSingle: ["bed-single", "bed-bunk"],
  nightstand: ["nightstand-pine", "nightstand-pine", "nightstand", "nightstand-log"],
  wardrobe: ["wardrobe-carved", "wardrobe-pine", "wardrobe-painted", "wardrobe"],
  dresser: ["dresser-low", "dresser-pine", "dresser-painted", "dresser"],
  lampTable: ["lamp-table"],
  lampFloor: ["lamp-floor-reading", "lamp-floor-iron", "lamp-floor", "lamp-floor-antler"],
  chandelier: ["lamp-ceiling-antler"],
  pendant: ["pendant-lantern", "pendant-lantern", "lamp-pendant-iron", "pendant-light", "lamp-ceiling-antler"],
  wheel: ["chandelier-wagon-wheel", "chandelier-wagon-wheel", "lamp-ceiling-antler"],
  sconce: ["sconce-lantern", "sconce-iron", "wall-sconce", "sconce-candle"],
  art: ["art-landscape"],
  poster: ["poster-ski-vintage", "poster-vintage-ski", "art-ski-poster", "art-landscape"],
  antlers: ["mount-antlers", "antler-mount", "art-antlers", "art-landscape"],
  mirror: ["mirror-oval", "mirror-wall", "mirror-framed"],
  plant: ["plant-fern", "plant-fiddle-leaf", "plant-potted-fern", "plant-cactus"],
  bookcase: ["bookcase-tall", "bookcase-pine", "bookcase"],
  clock: ["clock-grandfather", "clock-grandfather", "grandfather-clock"],
  luggage: ["cart-luggage", "luggage-cart", "cart-luggage"],
  info: ["stand-concierge", "info-stand", "concierge-stand", "stand-info"],
  tv: ["tv-flat", "tv-cabinet", "tv-retro"],
  bathtub: ["bathtub-clawfoot", "tub-clawfoot"],
  shower: ["shower-stall", "shower-stall", "shower-tiled"],
  vanity: ["vanity-sink", "vanity-sink", "sink-vanity", "counter-sink"],
  toilet: ["toilet"],
  // service
  chair: ["chair-pine"],
  tableDining: ["table-dining-4"],
  tableCafe: ["table-cafe-bistro", "table-cafe-round", "cafe-table-round", "table-round-2", "table-dining-4"],
  tableLong: ["table-communal-long", "table-communal", "table-long-communal", "table-dining-4"],
  booth: ["booth-seat-double", "booth-seating", "booth-bench", "booth"],
  highTop: ["table-hightop", "table-high-top", "high-top-table", "table-dining-4"],
  stool: ["stool-bar"],
  barCounter: ["bar-counter"],
  backBar: ["backbar-shelf-bottles", "back-bar-shelves", "back-bar", "shelf-back-bar", "shelf-storage"],
  taps: ["tap-tower-beer", "beer-taps", "tap-tower", "beer-tap-tower"],
  dartboard: ["dartboard-wall", "dartboard"],
  poolTable: ["table-pool-2x3", "pool-table", "table-pool", "billiard-table"],
  counter: ["counter-plain"],
  sinkCounter: ["counter-sink"],
  range: ["stove-range"],
  fridge: ["fridge-tall"],
  cooler: ["cooler-walkin-tall", "cooler-walk-in", "cooler-tall", "fridge-tall"],
  dishwasher: ["dishwasher-hood", "dishwasher", "dishwasher-commercial"],
  coffee: ["espresso-machine", "coffee-machine", "espresso-machine", "machine-espresso"],
  pastry: ["case-pastry-display", "pastry-case", "display-pastry", "case-pastry"],
  menuBoard: ["chalkboard-menu-wall", "menu-chalkboard", "chalkboard-menu", "sign-menu"],
  register: ["register"],
  rack: ["rack-display"],
  shelfWall: ["shelving-wall-display", "shelf-retail-wall", "wall-shelving", "shelving-wall", "rack-display"],
  glassCase: ["counter-glass-display", "display-counter-glass", "glass-display-counter", "counter-glass", "counter-plain"],
  mannequin: ["mannequin-skiwear", "mannequin", "mannequin-parka"],
  skiRack: ["rack-ski-wall", "ski-rack-wall", "rack-ski-wall", "ski-rack"],
  boardRack: ["rack-snowboard", "snowboard-rack", "rack-snowboard", "ski-rack-wall"],
  bootWall: ["cubbies-boot-wall", "boot-wall", "boot-cubbies", "cubbies-boot"],
  bootBench: ["bench-boot-fitting", "boot-bench", "bench-boot-fitting", "bench-locker"],
  bootDryer: ["dryer-boot-rack", "boot-dryer", "boot-dryer-rack", "dryer-boot"],
  tuning: ["bench-tuning-vise", "tuning-bench", "bench-tuning", "ski-tuning-bench"],
  rentalCounter: ["rental-counter-ski"],
  bootCounter: ["counter-rental-boots", "rental-counter-boot", "boot-rental-counter", "counter-boot-rental"],
  lockers: ["lockers-bank"],
  lockerBench: ["bench-locker-slat", "bench-locker", "locker-bench", "boot-bench", "bench-outdoor"],
  hooks: ["hooks-wall-row", "wall-hooks", "hooks-wall", "coat-hooks"],
  staffLockers: ["staff-lockers"],
  staffDesk: ["desk-staff-computer", "staff-desk", "desk-staff", "desk-staff-computer"],
  timeClock: ["clock-time-punch", "time-clock", "clock-time"],
  shelf: ["shelf-storage"],
  crates: ["crates-stack", "crate-stack", "crates"],
  checkin: ["desk-checkin"],
  exitSign: ["sign-exit-wall", "sign-exit", "exit-sign"],
  hangingSign: ["sign-hanging-wood", "sign-hanging", "hanging-sign", "sign-hanging-wood"],
  // outdoor / structure
  hotTub: ["hot-tub-cedar-round", "hot-tub-cedar", "hottub-cedar", "hot-tub-round"],
  firePit: ["fire-pit", "firepit-ring", "fire-pit-ring"],
  adirondack: ["chair-adirondack", "adirondack-chair", "chair-adirondack"],
  picnic: ["picnic-table-alpine", "picnic-table", "table-picnic"],
  column: ["column-timber", "timber-column", "column-log"],
  pillar: ["pillar-stone", "stone-pillar", "column-timber"],
  beam: ["beam-ceiling", "beam-ceiling", "ceiling-beam", "beam-timber"],
  streetLamp: ["street-lamp", "lamp-post", "lamppost"],
  trailMap: ["trail-map-board", "trail-map-board", "trail-map", "sign-trail-map"],
  outdoorSkiRack: ["ski-rack-outdoor", "ski-rack-outdoor", "outdoor-ski-rack", "rack-ski-outdoor"],
  spruce: ["tree-spruce"],
  shrub: ["shrub", "shrub-round", "bush"],
  massage: ["massage-table-padded", "massage-table", "table-massage"],
  lounger: ["lounger-relax", "lounger", "relax-lounger", "spa-lounger"],
  sauna: ["sauna-cabin"],
  bench: ["bench-outdoor"],
  flowerBox: ["flower-box-window", "flower-box", "window-flower-box", "flowerbox"],
  chimney: ["chimney-stack", "chimney-stone"],
};

/** The starters. Each returns its blueprint; coordinates are relative to the building's corner. */
const STARTER_BUILDERS: [string, (b: B) => Blueprint][] = [
  [
    "01-chalet",
    (b) => {
      // Edelweiss Chalet: a one-bedroom log cabin with a stone fireplace
      b.room(0, 0, 8, 6, { wall: "wall-log", floor: "floor-pine" });
      b.wall(5, 0, 5, 6, { style: "wall-log" });
      b.open("door-arched", 1, 6, "h");
      b.open("door-pine", 5, 3, "v");
      b.open("win-shutters", 3, 6, "h");
      b.open("win-shutters", 6, 6, "h");
      b.open("win-shutters", 2, 0, "h");
      b.open("win-small", 8, 2, "v");
      b.floor(5, 0, 7, 5, "floor-carpet-red");
      b.paintIn(6, 2, "wc-knotty");
      b.paintIn(2, 2, "wc-log");
      b.paintOut("wc-log");
      // living room
      b.obj(O.fireplace, 0, 1, 3);
      b.obj(O.rug, 2, 2, 0);
      b.obj(O.sofa, 2, 4, 2);
      b.obj(O.armchair, 4, 2, 1);
      b.obj(O.lampFloor, 0, 4, 0);
      b.obj(O.art, 3, 0, 0);
      b.obj(O.chandelier, 2, 2, 0);
      // bedroom
      b.obj(O.bed, 6, 0, 0);
      b.obj(O.nightstand, 5, 0, 0);
      b.obj(O.lampTable, 5, 0, 0);
      b.obj(O.wardrobe, 7, 4, 1);
      b.obj(O.antlers, 7, 0, 0);
      b.autoRoof("gable", "roof-snow", 40, 0.6);
      return b.capture("starter-chalet", 8, 6, "One-bedroom log chalet with a fireplace. A cosy guest room.");
    },
  ],
  [
    "02-aframe",
    (b) => {
      // Larch A-frame cabin: one open room under a steep roof
      b.room(0, 0, 6, 7, { wall: "wall-log", floor: "floor-barnwood" });
      b.open("door-french", 2, 7, "h");
      b.open("win-tall", 0, 2, "v");
      b.open("win-tall", 6, 2, "v");
      b.paintIn(3, 3, "wc-pine-v");
      b.paintOut("wc-shingle");
      b.obj(O.bedQueen, 0, 0, 0);
      b.obj(O.nightstand, 2, 0, 0);
      b.obj(O.lampTable, 2, 0, 0);
      b.obj(O.stove, 5, 0, 0);
      b.obj(O.armchair, 4, 2, 2);
      b.obj(O.rug, 3, 3, 0);
      b.obj(O.dresser, 5, 4, 1);
      b.obj(O.plant, 0, 6, 0);
      b.obj(O.pendant, 3, 3, 0);
      b.roof(0, 0, 0, 6, 7, "aframe", "roof-shake", { pitch: 62, eave: 0.5, ridge: "y" });
      return b.capture("starter-aframe", 6, 7, "Steep-roofed A-frame cabin: bed, wood stove and reading chair.");
    },
  ],
  [
    "03-cafe",
    (b) => {
      // Village café: dining room in front, a small kitchen behind
      b.room(0, 0, 10, 8, { wall: "wall-plaster", floor: "floor-terracotta" });
      b.wall(0, 3, 10, 3);
      b.wall(8, 0, 8, 3);
      b.floor(0, 0, 9, 2, "floor-whitetile");
      b.open("door-double", 4, 8, "h");
      b.open("win-picture", 1, 8, "h");
      b.open("win-picture", 7, 8, "h");
      b.open("win-arched", 0, 5, "v");
      b.open("win-arched", 10, 5, "v");
      b.open("door-pine", 6, 3, "h");
      b.open("door-pine", 9, 3, "h");
      b.paintIn(5, 5, "wc-edelweiss");
      b.paintIn(5, 1, "wc-subway");
      b.paintIn(9, 1, "wc-mosaic");
      b.obj(O.toilet, 9, 0, 0);
      b.obj(O.vanity, 8, 0, 0);
      b.obj(O.pendant, 9, 1, 0);
      b.obj(O.pendant, 2, 1, 0);
      b.paintOut("wc-bavarian");
      // kitchen
      b.obj(O.range, 0, 0, 0);
      b.obj(O.counter, 1, 0, 0);
      b.obj(O.sinkCounter, 2, 0, 0);
      b.obj(O.counter, 3, 0, 0);
      b.obj(O.coffee, 3, 0, 0);
      b.obj(O.fridge, 4, 0, 0);
      b.obj(O.dishwasher, 5, 0, 0);
      b.obj(O.shelf, 0, 2, 0);
      b.obj(O.pastry, 6, 4, 0);
      // service counter + dining
      b.obj(O.counter, 4, 4, 0);
      b.obj(O.register, 4, 4, 0);
      b.obj(O.menuBoard, 2, 3, 0);
      for (const [tx, ty] of [[1, 5], [6, 6]] as const) {
        b.obj(O.tableDining, tx, ty, 0);
        b.obj(O.chair, tx, ty - 1, 0);
        b.obj(O.chair, tx + 1, ty - 1, 0);
        b.obj(O.chair, tx, ty + 1, 2);
        b.obj(O.chair, tx + 1, ty + 1, 2);
      }
      b.obj(O.pendant, 2, 5, 0);
      b.obj(O.pendant, 7, 6, 0);
      b.obj(O.plant, 9, 4, 0);
      b.autoRoof("hip", "roof-slate", 32, 0.6);
      return b.capture("starter-cafe", 10, 8, "Village café with a dining room, service counter and a small kitchen.");
    },
  ],
  [
    "04-rental",
    (b) => {
      // Ski rental shop: counter, skis and boots, a tuning bench, a fitting bench
      b.room(0, 0, 10, 7, { wall: "wall-plaster", floor: "floor-rubber" });
      b.wall(7, 0, 7, 7);
      b.open("door-double", 2, 7, "h");
      b.open("win-picture", 5, 7, "h");
      b.open("win-small", 0, 3, "v");
      b.open("door-pine", 7, 5, "v");
      b.paintIn(3, 3, "wc-barnboard");
      b.paintIn(8, 3, "wc-plaster");
      b.paintOut("wc-clapboard");
      b.obj(O.rentalCounter, 1, 2, 0);
      b.obj(O.register, 1, 2, 0);
      b.obj(O.skiRack, 0, 0, 0);
      b.obj(O.skiRack, 2, 0, 0);
      b.obj(O.bootWall, 4, 0, 0);
      b.obj(O.bootBench, 1, 4, 0);
      b.obj(O.rack, 4, 4, 0);
      b.obj(O.poster, 6, 3, 1);
      // back room: tuning
      b.obj(O.tuning, 8, 0, 0);
      b.obj(O.bootDryer, 9, 3, 1);
      b.obj(O.shelf, 8, 6, 2);
      b.obj(O.pendant, 8, 3, 0);
      b.obj(O.pendant, 3, 3, 0);
      b.autoRoof("gable", "roof-metal", 30, 0.5);
      return b.capture("starter-rental", 10, 7, "Ski and boot rental with a tuning workshop at the back.");
    },
  ],
  [
    "05-apres",
    (b) => {
      // Après bar: bar counter, stools, tables, a big fireplace
      b.room(0, 0, 10, 8, { wall: "wall-log", floor: "floor-walnut" });
      b.open("door-double", 4, 8, "h");
      b.open("win-picture", 1, 8, "h");
      b.open("win-picture", 7, 8, "h");
      b.open("win-small", 10, 3, "v");
      b.paintIn(5, 4, "wc-log");
      b.paintOut("wc-log");
      b.obj(O.backBar, 1, 0, 0);
      b.obj(O.barCounter, 1, 2, 0);
      b.obj(O.barCounter, 3, 2, 0);
      b.obj(O.taps, 2, 2, 0);
      b.obj(O.register, 4, 2, 0);
      b.wall(8, 0, 8, 2, { style: "wall-log" });
      b.wall(8, 2, 10, 2, { style: "wall-log" });
      b.open("door-pine", 8, 1, "v");
      b.paintIn(9, 0, "wc-pine-v");
      b.obj(O.toilet, 9, 0, 0);
      b.obj(O.pendant, 9, 1, 0);
      for (const x of [1, 2, 3, 4]) b.obj(O.stool, x, 3, 2);
      b.obj(O.fireplace, 9, 4, 1);
      b.obj(O.rug, 6, 4, 0);
      b.obj(O.sofa, 6, 3, 0);
      b.obj(O.armchair, 7, 6, 2);
      b.obj(O.highTop, 1, 6, 0);
      b.obj(O.stool, 1, 5, 0);
      b.obj(O.stool, 2, 5, 0);
      b.obj(O.dartboard, 0, 4, 3);
      b.obj(O.antlers, 5, 0, 0);
      b.obj(O.wheel, 3, 5, 0);
      b.obj(O.wheel, 7, 4, 0);
      b.autoRoof("gable", "roof-snow", 35, 0.75);
      return b.capture("starter-apres", 10, 8, "Après-ski bar with a carved counter, stools and a big fireplace.");
    },
  ],
  [
    "06-tickets",
    (b) => {
      // Ticket office: a small booth with a service desk
      b.room(0, 0, 5, 4, { wall: "wall-stone", floor: "floor-slate" });
      b.open("door-pine", 0, 2, "v");
      b.open("win-picture", 1, 4, "h");
      b.open("win-small", 5, 1, "v");
      b.paintIn(2, 1, "wc-pine-v");
      b.obj(O.checkin, 1, 2, 2);
      b.obj(O.register, 1, 2, 2);
      b.obj(O.staffLockers, 4, 0, 0);
      b.obj(O.trailMap, 2, 0, 0);
      b.obj(O.pendant, 2, 1, 0);
      b.roof(0, 0, 0, 5, 4, "shed", "roof-metal", { pitch: 18, eave: 0.6, ridge: "x" });
      return b.capture("starter-tickets", 5, 4, "Lift-ticket office: a service desk facing the street.");
    },
  ],
  [
    "07-dorm",
    (b) => {
      // Staff dorm: staff room + restroom downstairs, bunk room upstairs
      b.room(0, 0, 8, 6, { wall: "wall-plaster", floor: "floor-concrete" });
      b.wall(5, 0, 5, 6);
      b.wall(5, 3, 8, 3);
      b.open("door-pine", 2, 6, "h");
      b.open("door-pine", 5, 1, "v");
      b.open("door-pine", 5, 4, "v");
      b.open("win-small", 0, 2, "v");
      b.open("win-small", 8, 4, "v");
      b.floor(5, 0, 7, 2, "floor-hextile");
      b.paintIn(6, 1, "wc-subway");
      b.paintOut("wc-stucco");
      b.obj(O.staffLockers, 0, 0, 0);
      b.obj(O.staffLockers, 1, 0, 0);
      b.obj(O.tableDining, 1, 3, 0);
      b.obj(O.chair, 1, 2, 0);
      b.obj(O.chair, 2, 4, 2);
      b.obj(O.counter, 4, 0, 0);
      b.obj(O.coffee, 4, 0, 0);
      b.obj(O.toilet, 7, 0, 1);
      b.obj(O.vanity, 7, 2, 1);
      b.obj(O.shelf, 6, 5, 2);
      // upstairs
      b.room(0, 0, 8, 6, { level: 1, wall: "wall-plaster", floor: "floor-carpet-blue" });
      b.stairs("stairs-pine", 4, 4, 0);
      b.open("win-small", 0, 2, "v", { level: 1 });
      b.open("win-small", 8, 2, "v", { level: 1 });
      b.open("win-small", 2, 0, "h", { level: 1 });
      b.paintOut("wc-stucco", 1);
      b.obj(O.bunk, 0, 0, 0, { level: 1 });
      b.obj(O.bunk, 2, 0, 0, { level: 1 });
      b.obj(O.bunk, 6, 0, 0, { level: 1 });
      b.obj(O.lockers, 0, 5, 2, { level: 1 });
      b.obj(O.lampFloor, 7, 5, 0, { level: 1 });
      b.autoRoof("gable", "roof-shingle", 35, 0.5);
      return b.capture("starter-dorm", 8, 6, "Two-storey staff dorm: break room and restroom below, bunks above.");
    },
  ],
  [
    "08-hotel",
    (b) => {
      // Gasthof: three-storey alpine hotel. Lobby below; upstairs a central hall with the stairs and four guest rooms a floor.
      b.room(0, 0, 10, 8, { wall: "wall-stone", floor: "floor-flagstone" });
      b.open("door-double", 7, 8, "h");
      b.open("win-arched", 1, 8, "h");
      b.open("win-arched", 3, 8, "h");
      b.open("win-arched", 0, 3, "v");
      b.open("win-arched", 10, 3, "v");
      b.paintIn(5, 2, "wc-wainscot");
      b.paintOut("wc-fieldstone");
      b.obj(O.checkin, 1, 2, 0);
      b.obj(O.lampTable, 1, 2, 0);
      b.obj(O.info, 8, 5, 3);
      b.obj(O.luggage, 9, 7, 0);
      b.obj(O.sofa, 0, 4, 1);
      b.obj(O.armchair, 2, 6, 0);
      b.obj(O.clock, 6, 0, 0);
      b.wall(8, 0, 8, 2, { style: "wall-stone" });
      b.wall(8, 2, 10, 2, { style: "wall-stone" });
      b.open("door-pine", 8, 1, "v");
      b.paintIn(9, 0, "wc-subway");
      b.obj(O.toilet, 9, 0, 0);
      b.obj(O.pendant, 9, 1, 0);
      b.obj(O.chandelier, 7, 2, 0);
      b.obj(O.art, 3, 0, 0);
      b.obj(O.plant, 0, 7, 0);
      b.obj(O.column, 2, 3, 0); // columns hold up the floors over the big lobby
      b.obj(O.column, 7, 3, 0);
      for (const level of [1, 2]) {
        b.room(0, 0, 10, 8, { level, wall: "wall-plaster", floor: "floor-oak" });
        b.wall(4, 0, 4, 8, { level });
        b.wall(6, 0, 6, 8, { level });
        b.wall(0, 4, 4, 4, { level });
        b.wall(6, 4, 10, 4, { level });
        for (const [x, y] of [[4, 1], [4, 6], [6, 1], [6, 6]] as const) b.open("door-pine", x, y, "v", { level });
        for (const [x, y, d] of [[1, 0, "h"], [8, 0, "h"], [1, 8, "h"], [8, 8, "h"], [0, 6, "v"], [10, 6, "v"]] as const) b.open("win-shutters", x, y, d, { level, flip: d === "h" && y === 0 });
        b.paintOut(level === 1 ? "wc-bavarian" : "wc-halftimber", level);
        b.paintIn(1, 1, "wc-damask", level);
        b.paintIn(1, 6, "wc-plaid", level);
        b.paintIn(8, 1, "wc-knotty", level);
        b.paintIn(8, 6, "wc-edelweiss", level);
        b.paintIn(5, 6, "wc-wainscot", level);
        // north-west
        b.obj(O.bed, 0, 1, 0, { level });
        b.obj(O.nightstand, 2, 1, 0, { level });
        b.obj(O.lampTable, 2, 1, 0, { level });
        b.obj(O.wardrobe, 2, 3, 2, { level });
        b.obj(O.art, 2, 0, 0, { level });
        // south-west
        b.obj(O.bedQueen, 0, 5, 0, { level });
        b.obj(O.dresser, 2, 7, 2, { level });
        // north-east
        b.obj(O.bunk, 8, 1, 0, { level });
        b.obj(O.armchair, 9, 3, 2, { level });
        // south-east
        b.obj(O.bed, 8, 5, 0, { level });
        b.obj(O.nightstand, 7, 5, 0, { level });
        b.obj(O.pendant, 5, 7, 0, { level });
      }
      b.stairs("stairs-wide", 4, 7, 0); // ground -> 1st floor, climbing north up the hall
      b.stairs("stairs-wide", 5, 0, 2, 1); // 1st -> 2nd, climbing south (origin is its right-hand corner)
      b.autoRoof("gable", "roof-snow", 38, 0.8);
      return b.capture("starter-hotel", 10, 8, "Three-storey Gasthof: lobby with check-in, eight guest rooms upstairs.");
    },
  ],
  [
    "09-lodge",
    (b) => {
      // Mid-mountain lodge: a big dining hall, kitchen and restrooms
      b.room(0, 0, 12, 9, { wall: "wall-log", floor: "floor-pine" });
      b.wall(0, 3, 7, 3, { style: "wall-log" });
      b.wall(7, 0, 7, 3, { style: "wall-log" });
      b.wall(9, 0, 9, 3, { style: "wall-log" });
      b.wall(9, 3, 12, 3, { style: "wall-log" });
      b.wall(7, 3, 9, 3, { style: "wall-log" });
      b.open("door-double", 5, 9, "h");
      b.open("door-pine", 2, 3, "h");
      b.open("door-pine", 8, 3, "h");
      b.open("door-pine", 10, 3, "h");
      for (const [x, y, d] of [[1, 9, "h"], [3, 9, "h"], [8, 9, "h"], [10, 9, "h"], [0, 5, "v"], [12, 6, "v"]] as const) b.open("win-tall", x, y, d);
      b.floor(0, 0, 6, 2, "floor-whitetile");
      b.floor(7, 0, 11, 2, "floor-hextile");
      b.paintIn(5, 6, "wc-log");
      b.paintIn(1, 1, "wc-subway");
      b.paintIn(10, 1, "wc-mosaic");
      b.paintOut("wc-log");
      // kitchen
      b.obj(O.range, 0, 0, 0);
      b.obj(O.range, 1, 0, 0);
      b.obj(O.counter, 2, 0, 0);
      b.obj(O.sinkCounter, 3, 0, 0);
      b.obj(O.dishwasher, 4, 0, 0);
      b.obj(O.cooler, 5, 0, 0);
      b.obj(O.shelf, 4, 2, 2);
      b.obj(O.pendant, 2, 1, 0);
      b.obj(O.pendant, 8, 1, 0);
      b.obj(O.pendant, 11, 1, 0);
      // restrooms (two stalls each side of the hall)
      b.obj(O.toilet, 7, 0, 0);
      b.obj(O.vanity, 8, 0, 0);
      b.obj(O.toilet, 10, 0, 0);
      b.obj(O.vanity, 11, 0, 0);
      // dining hall
      b.obj(O.counter, 0, 5, 3);
      b.obj(O.register, 0, 5, 3);
      for (const [tx, ty] of [[2, 5], [5, 5], [8, 5], [2, 7], [8, 7]] as const) {
        b.obj(O.tableLong, tx, ty, 0);
        b.obj(O.chair, tx, ty - 1, 0);
        b.obj(O.chair, tx + 1, ty + 1, 2);
      }
      b.obj(O.fireplace, 11, 4, 1);
      b.obj(O.wheel, 3, 6, 0);
      b.obj(O.wheel, 9, 6, 0);
      b.obj(O.poster, 4, 3, 0);
      b.autoRoof("gable", "roof-snow", 30, 0.8);
      return b.capture("starter-lodge", 12, 9, "Mid-mountain lodge: dining hall, kitchen and restrooms.");
    },
  ],
  [
    "10-gondola",
    (b) => {
      // Gondola base station shell: an open timber hall on columns, ready for M5's lift machinery
      b.floor(0, 0, 9, 6, "floor-concrete");
      b.wall(0, 0, 10, 0, { style: "wall-stone" });
      b.wall(0, 0, 0, 3, { style: "wall-stone" });
      b.wall(10, 0, 10, 3, { style: "wall-stone" });
      b.paintOut("wc-fieldstone");
      for (const x of [0, 3, 6, 9]) b.obj(O.column, x, 6, 0);
      b.obj(O.trailMap, 4, 0, 0);
      b.obj(O.bench, 1, 1, 0);
      b.obj(O.bench, 6, 1, 0);
      b.obj(O.outdoorSkiRack, 4, 4, 0);
      b.obj(O.streetLamp, 0, 4, 0);
      b.obj(O.streetLamp, 9, 4, 0);
      b.roof(0, 0, 0, 10, 7, "gable", "roof-metal", { pitch: 25, eave: 0.6, ridge: "x" });
      return b.capture("starter-gondola", 10, 7, "Gondola base station hall: open timber shell, benches and a trail map (lift comes in M5).");
    },
  ],
  [
    "11-spa",
    (b) => {
      // Alpenglow Spa: a hot-tub hall in front; sauna, restroom and treatment room behind
      b.room(0, 0, 10, 8, { wall: "wall-stone", floor: "floor-limestone" });
      b.wall(0, 3, 10, 3, { style: "wall-stone" });
      b.wall(4, 0, 4, 3, { style: "wall-stone" });
      b.wall(6, 0, 6, 3, { style: "wall-stone" });
      b.floor(0, 0, 3, 2, "floor-teak");
      b.floor(4, 0, 5, 2, "floor-river-stone");
      b.floor(6, 0, 9, 2, "floor-cork");
      b.open("door-arched-double", 4, 8, "h");
      b.open("win-bay-tall", 0, 8, "h");
      b.open("win-shutters-double", 7, 8, "h");
      b.open("win-tall", 0, 5, "v");
      b.open("win-tall", 10, 5, "v");
      b.open("win-clerestory", 0, 0, "h");
      b.open("win-round", 10, 1, "v");
      b.open("door-pine", 1, 3, "h");
      b.open("door-dutch", 5, 3, "h");
      b.open("door-barn-slide", 7, 3, "h");
      b.paintIn(1, 1, "wc-shiplap-cedar");
      b.paintIn(5, 1, "wc-mosaic");
      b.paintIn(8, 1, "wc-birchbark");
      b.paintIn(5, 6, "wc-slate-tile@2");
      b.paintOut("wc-log-chinked");
      // sauna
      b.obj("stove-sauna-rocks", 0, 0, 0);
      b.obj("bench-sauna-tiered", 2, 0, 0);
      b.obj("bench-sauna-tiered", 3, 1, 1);
      b.obj(O.pendant, 1, 1, 0);
      // restroom
      b.obj(O.toilet, 4, 0, 0);
      b.obj(O.vanity, 5, 0, 0);
      b.obj(O.pendant, 4, 1, 0);
      // treatment room
      b.obj(O.massage, 7, 0, 0);
      b.obj("chair-pedicure-spa", 9, 0, 0, { sw: 2 });
      b.obj("spa-towel-shelf", 6, 0, 0);
      b.obj("fountain-zen-wall", 8, 0, 0);
      b.obj(O.pendant, 7, 1, 0);
      // hot-tub hall
      b.obj(O.hotTub, 6, 4, 0);
      b.obj(O.lounger, 1, 4, 0);
      b.obj(O.lounger, 2, 4, 0);
      b.obj(O.lounger, 3, 4, 0);
      b.obj("fountain-zen-wall", 3, 3, 0);
      b.obj(O.plant, 9, 7, 0);
      b.obj(O.plant, 0, 7, 0);
      b.obj("plant-fiddle-leaf", 9, 3, 0);
      b.obj("chandelier-antler-grand", 6, 4, 0);
      b.obj("sconce-antler", 0, 4, 3);
      b.obj(O.pendant, 2, 5, 0);
      b.autoRoof("hip", "roof-slate", 30, 0.7);
      return b.capture("starter-spa", 10, 8, "Alpenglow Spa: hot-tub hall, cedar sauna, treatment room and a restroom.");
    },
  ],
  [
    "12-outfitter",
    (b) => {
      // Summit Outfitters: a ski & outdoor shop floor with a stock room at the back
      b.room(0, 0, 10, 7, { wall: "wall-log", floor: "floor-hickory-wide" });
      b.wall(7, 0, 7, 3, { style: "wall-log" });
      b.wall(7, 3, 10, 3, { style: "wall-log" });
      b.floor(7, 0, 9, 2, "floor-concrete");
      b.open("door-glass-auto", 4, 7, "h");
      b.open("win-picture", 1, 7, "h");
      b.open("win-picture", 7, 7, "h");
      b.open("win-tall", 0, 3, "v");
      b.open("win-tall", 10, 5, "v");
      b.open("win-fanlight", 2, 0, "h");
      b.open("door-barn-slide", 8, 3, "h");
      b.paintIn(3, 4, "wc-heart-batten@2");
      b.paintIn(8, 1, "wc-plaster@2");
      b.paintOut("wc-shiplap-cedar");
      // checkout
      b.obj("counter-checkout-log", 5, 1, 0);
      b.obj(O.register, 5, 1, 0);
      // displays
      b.obj("shelf-gondola-island", 2, 4, 0);
      b.obj("rack-clothes-round", 5, 4, 0);
      b.obj("table-display-nesting", 7, 4, 0);
      b.obj("rack-ski-aframe", 0, 1, 3);
      b.obj(O.mannequin, 9, 6, 2);
      b.obj("tower-goggles", 4, 0, 0);
      b.obj("bin-socks-hats", 0, 6, 0);
      b.obj("shelf-helmets", 6, 0, 0);
      b.obj("rack-jacket-wall", 1, 0, 0);
      b.obj("rack-jacket-wall", 0, 4, 3);
      b.obj("map-resort-wall", 6, 1, 1);
      b.obj("mount-crossed-skis", 9, 4, 1);
      b.obj("banner-wall-pennant", 5, 0, 0);
      b.obj(O.bootBench, 2, 6, 2);
      b.obj(O.pendant, 2, 2, 0);
      b.obj(O.pendant, 5, 5, 0);
      b.obj(O.pendant, 8, 5, 0);
      // stock room
      b.obj(O.shelf, 8, 0, 0);
      b.obj(O.crates, 7, 2, 0);
      b.obj(O.pendant, 8, 1, 0);
      b.autoRoof("gable", "roof-metal", 32, 0.6);
      return b.capture("starter-outfitter", 10, 7, "Summit Outfitters: a ski & outdoor shop with displays, a checkout and a stock room.");
    },
  ],
  [
    "13-bikeshop",
    (b) => {
      // Trailhead Bike Shop: rental bikes, a repair stand and a checkout, with a parts room at the back
      b.room(0, 0, 10, 7, { wall: "wall-log", floor: "floor-hickory-wide" });
      b.wall(7, 0, 7, 3, { style: "wall-log" });
      b.wall(7, 3, 10, 3, { style: "wall-log" });
      b.floor(7, 0, 9, 2, "floor-concrete");
      b.open("door-double", 4, 7, "h");
      b.open("win-picture", 1, 7, "h");
      b.open("win-picture", 7, 7, "h");
      b.open("win-tall", 0, 3, "v");
      b.open("win-tall", 10, 5, "v");
      b.open("win-small", 8, 0, "h");
      b.open("door-barn-slide", 7, 3, "h");
      b.paintIn(3, 4, "wc-shiplap-cedar");
      b.paintIn(8, 1, "wc-plaster@2");
      b.paintOut("wc-barnboard");
      // rental bikes along the back wall
      b.obj("bike-rental-rack", 0, 0, 0, { sw: 0 });
      b.obj("bike-rental-rack", 2, 0, 0, { sw: 1 });
      b.obj("bike-rental-rack", 4, 0, 0, { sw: 2 });
      b.obj("display-bike-helmets", 6, 0, 0);
      // checkout
      b.obj("counter-checkout-log", 3, 3, 0);
      b.obj(O.register, 3, 3, 0);
      // displays
      b.obj("display-bike-helmets", 0, 2, 3, { sw: 1 });
      b.obj("display-bike-showroom", 0, 4, 3);
      b.obj("spinner-sunglasses", 6, 5, 0);
      b.obj("banner-wall-pennant", 3, 6, 2);
      // repair corner
      b.obj("bike-repair-stand", 8, 3, 0);
      b.obj("bike-pump-station", 9, 4, 0);
      b.obj(O.bootBench, 8, 6, 2);
      b.obj(O.pendant, 2, 2, 0);
      b.obj(O.pendant, 5, 5, 0);
      b.obj(O.pendant, 8, 5, 0);
      // parts room
      b.obj(O.shelf, 8, 0, 0);
      b.obj(O.crates, 7, 0, 0);
      b.obj(O.pendant, 8, 1, 0);
      b.autoRoof("gable", "roof-metal", 32, 0.6);
      return b.capture("starter-bikeshop", 10, 7, "Trailhead Bike Shop: rental bikes, a repair stand, helmets and a checkout. Summer only.");
    },
  ],
  [
    "14-boathouse",
    (b) => {
      // Lakeside Boathouse Café: a board-clad dining room with big lake windows, a kitchen and a restroom
      b.room(0, 0, 10, 8, { wall: "wall-plaster", floor: "floor-teak" });
      b.wall(0, 3, 10, 3);
      b.wall(8, 0, 8, 3);
      b.floor(0, 0, 7, 2, "floor-quarry-tile");
      b.floor(8, 0, 9, 2, "floor-penny");
      b.open("door-french", 4, 8, "h");
      b.open("win-bay-tall", 1, 8, "h");
      b.open("win-picture", 7, 8, "h");
      b.open("win-picture", 0, 4, "v");
      b.open("win-picture", 10, 4, "v");
      b.open("win-tall", 0, 6, "v");
      b.open("win-tall", 10, 6, "v");
      b.open("win-small", 2, 0, "h");
      b.open("door-dutch", 6, 3, "h");
      b.open("door-pine", 9, 3, "h");
      b.paintIn(5, 5, "wc-shiplap-cedar");
      b.paintIn(3, 1, "wc-subway");
      b.paintIn(9, 1, "wc-mosaic");
      b.paintOut("wc-batten");
      // kitchen
      b.obj(O.range, 0, 0, 0);
      b.obj(O.counter, 1, 0, 0);
      b.obj(O.sinkCounter, 2, 0, 0);
      b.obj(O.counter, 3, 0, 0);
      b.obj(O.coffee, 3, 0, 0);
      b.obj(O.fridge, 4, 0, 0);
      b.obj(O.dishwasher, 5, 0, 0);
      b.obj(O.shelf, 0, 2, 0);
      b.obj(O.pendant, 2, 1, 0);
      // restroom
      b.obj(O.toilet, 9, 0, 0);
      b.obj(O.vanity, 8, 0, 0);
      b.obj(O.pendant, 9, 1, 0);
      // service counter
      b.obj(O.counter, 4, 4, 0);
      b.obj(O.register, 4, 4, 0);
      b.obj(O.pastry, 6, 4, 0);
      b.obj(O.menuBoard, 2, 3, 0);
      // lakeside dining
      b.obj("picnic-table-lake", 1, 5, 0, { sw: 2 });
      b.obj("table-cafe-bistro", 0, 3, 0);
      b.obj("booth-horseshoe", 7, 6, 0);
      b.obj("oars-crossed-wall", 0, 7, 3);
      b.obj("life-ring-wall", 9, 7, 1);
      b.obj(O.plant, 9, 4, 0);
      b.obj(O.pendant, 2, 5, 0);
      b.obj(O.pendant, 5, 6, 0);
      b.obj(O.pendant, 8, 6, 0);
      b.autoRoof("gable", "roof-metal", 35, 0.7);
      return b.capture("starter-boathouse", 10, 8, "Lakeside Boathouse Café: a board-clad dining room with lake windows, a kitchen and a restroom.");
    },
  ],
];

describe.skipIf(!process.env.GEN_STARTERS)("generate starter buildings", () => {
  it("builds every starter and writes data/blueprints", () => {
    mkdirSync("data/blueprints", { recursive: true });
    for (const f of readdirSync("data/blueprints")) if (f.endsWith(".json")) unlinkSync(`data/blueprints/${f}`);
    const made: string[] = [];
    const errors: string[] = [];
    for (const [file, build] of STARTER_BUILDERS) {
      const b = site(file);
      const bp = build(b);
      errors.push(...b.errors);
      bp.name = {
        "01-chalet": "Edelweiss Chalet",
        "02-aframe": "Larch A-Frame",
        "03-cafe": "Village Café",
        "04-rental": "Ski Rental Shop",
        "05-apres": "Après Bar",
        "06-tickets": "Ticket Office",
        "07-dorm": "Staff Dorm",
        "08-hotel": "Gasthof Hotel",
        "09-lodge": "Mid-Mountain Lodge",
        "10-gondola": "Gondola Base Station",
        "11-spa": "Alpenglow Spa",
        "12-outfitter": "Summit Outfitters",
        "13-bikeshop": "Trailhead Bike Shop",
        "14-boathouse": "Lakeside Boathouse Café",
      }[file]!;
      writeFileSync(`data/blueprints/${file}.json`, JSON.stringify(bp) + "\n");
      made.push(`${file}: ${bp.walls.length} walls, ${bp.objects.length} objects`);
    }
    console.log(made.join("\n"));
    expect(errors).toEqual([]);
    expect(made.length).toBe(STARTER_BUILDERS.length);
  });
});

describe("M8 starter buildings", () => {
  it.each([
    ["starter-spa", "spa"],
    ["starter-outfitter", "shop"],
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
});
