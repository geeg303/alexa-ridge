// Where a placed object sits in the world (height above its floor, wall offset), and drawing it.
import type { ObjectDef } from "../core/objectDefs";
import { counterHeight, Occupancy, type PlacedObject } from "../core/objects";
import type { Lot } from "../core/terrain";
import { LEVEL_HEIGHT, type Quarter } from "../core/types";
import { floorKey } from "../core/walls";
import { levelBase, type World } from "../core/world";
import { MeshBuilder } from "./meshBuilder";
import { buildObjectModel, type ObjPose } from "./objectModel";

export const FLOOR_T = 0.03; // floor coverings sit this far above the level base
export const CEILING_GAP = 0.25; // underside of the next floor's slab
const WALL_HALF = 0.07;

function hasFloor(world: World, level: number, x: number, y: number): boolean {
  for (let q = 0; q < 4; q++) if (world.floors.has(floorKey(level, x, y, q as Quarter))) return true;
  return false;
}

export function objectPose(world: World, lot: Lot, o: Pick<PlacedObject, "x" | "y" | "rot" | "level" | "id">, def: ObjectDef, occ?: Occupancy): ObjPose {
  const base = levelBase(lot, o.level);
  let y = base + FLOOR_T;
  let push = 0;
  if (def.place === "floor" || def.place === "rug") {
    // outdoor things standing on bare ground follow the terrain
    if (o.level === 0 && !hasFloor(world, 0, o.x, o.y)) {
      const [W, D] = o.rot % 2 ? [def.size[1], def.size[0]] : def.size;
      y = world.terrain.heightAt(o.x + W / 2, o.y + D / 2) + (def.place === "rug" ? 0.02 : 0);
    } else if (def.place === "rug") y += 0.005;
  } else if (def.place === "wall") {
    y = base + FLOOR_T + (def.elev ?? 1);
    push = WALL_HALF;
  } else if (def.place === "counter") {
    y += counterHeight(world, o, def, occ ?? new Occupancy(world, o.level, new Set([o.id]))) ?? 0.8;
  } else if (def.place === "ceiling") {
    y = base + LEVEL_HEIGHT - CEILING_GAP - def.h;
  }
  return { x: o.x, y, z: o.y, rot: o.rot, push };
}

/** Draw every object of the given levels on a lot. `hidden` skips objects (e.g. one being carried by the hand tool). */
export function buildLotObjects(mb: MeshBuilder, world: World, lot: Lot, levels: (level: number) => boolean, hidden: Set<string> = new Set(), wallVisible?: (o: PlacedObject, def: ObjectDef) => boolean): void {
  const occs = new Map<number, Occupancy>();
  for (const o of world.objects.values()) {
    if (hidden.has(o.id) || !levels(o.level)) continue;
    if (o.x < lot.x || o.y < lot.y || o.x >= lot.x + lot.w || o.y >= lot.y + lot.h) continue;
    const def = world.catalog.object(o.def);
    if (def.place === "wall" && wallVisible && !wallVisible(o, def)) continue;
    let occ = occs.get(o.level);
    if (!occ && def.place === "counter") occs.set(o.level, (occ = new Occupancy(world, o.level)));
    const sw = def.swatches[Math.min(o.sw, def.swatches.length - 1)];
    buildObjectModel(mb, def, sw, objectPose(world, lot, o, def, occ));
  }
}
