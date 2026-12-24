// Room types: what a room is for, detected from the capabilities of the objects inside it (data/roomTypes.json).
// The player can also pick a type by hand; it sticks to the room's id (see rooms.ts).
import { diffCommand } from "./commands";
import type { Capability, RoomTypeDef } from "./objectDefs";
import { objectTiles, type PlacedObject } from "./objects";
import type { Plan } from "./plan";
import { detectRooms, roomAt, type Room, type RoomMap } from "./rooms";
import type { Lot } from "./terrain";
import type { Quarter } from "./types";
import type { World } from "./world";

export interface RoomInfo {
  room: Room;
  /** the type in effect: the player's choice if any, otherwise the detected one */
  type: RoomTypeDef | null;
  detected: RoomTypeDef | null;
  chosen: boolean;
  caps: Set<Capability>;
  objects: PlacedObject[];
  /** for the type in effect: required capabilities still missing (only when chosen by hand), then nice-to-haves */
  needs: Capability[];
  wants: Capability[];
}

export function satisfies(t: RoomTypeDef, caps: Set<string>): boolean {
  return t.needs.some((g) => g.every((c) => caps.has(c)));
}

/** Best-matching room type for a capability set (highest priority that is satisfied). */
export function detectType(types: RoomTypeDef[], caps: Set<string>): RoomTypeDef | null {
  let best: RoomTypeDef | null = null;
  for (const t of types) if (satisfies(t, caps) && (!best || t.priority > best.priority)) best = t;
  return best;
}

/** Which room (index into rm.rooms) an object belongs to: the room holding most of its footprint triangles. */
function roomOfObject(world: World, rm: RoomMap, o: PlacedObject): number {
  const def = world.catalog.object(o.def);
  const votes = new Map<number, number>();
  for (const t of objectTiles(o, def))
    for (let q = 0; q < 4; q++) {
      if (t.x < rm.lot.x || t.y < rm.lot.y || t.x >= rm.lot.x + rm.lot.w || t.y >= rm.lot.y + rm.lot.h) continue;
      const r = roomAt(rm, t.x, t.y, q as Quarter);
      if (r >= 0) votes.set(r, (votes.get(r) ?? 0) + 1);
    }
  let best = -1,
    n = 0;
  for (const [r, k] of votes) if (k > n) [best, n] = [r, k];
  return best;
}

export function classifyRooms(world: World, lot: Lot, level: number, rm: RoomMap = detectRooms(world, lot, level)): RoomInfo[] {
  const byRoom = rm.rooms.map(() => [] as PlacedObject[]);
  for (const o of world.objects.values()) {
    if (o.level !== level) continue;
    const r = roomOfObject(world, rm, o);
    if (r >= 0) byRoom[r].push(o);
  }
  const types = world.catalog.roomTypes;
  return rm.rooms.map((room, i) => {
    const caps = new Set<Capability>();
    for (const o of byRoom[i]) for (const c of world.catalog.object(o.def).provides ?? []) caps.add(c);
    const detected = detectType(types, caps);
    const pickedId = world.roomTypes.get(room.id);
    const picked = pickedId ? types.find((t) => t.id === pickedId) ?? null : null;
    const type = picked ?? detected;
    let needs: Capability[] = [];
    if (type && !satisfies(type, caps)) {
      // the closest group: fewest missing
      const groups = type.needs.map((g) => g.filter((c) => !caps.has(c)));
      needs = groups.reduce((a, b) => (b.length < a.length ? b : a));
    }
    const wants = type ? type.wants.filter((c) => !caps.has(c)) : [];
    return { room, type, detected, chosen: !!picked, caps, objects: byRoom[i], needs, wants };
  });
}

/** Choose a room's type by hand (null = back to automatic). Free. */
export function planSetRoomType(world: World, lotId: number, roomId: string, typeId: string | null): Plan {
  const before = world.roomTypes.get(roomId);
  const after = typeId ?? undefined;
  if (before === after) return { cmd: null, cost: 0, issues: ["No change."], newWalls: [], newFloors: [] };
  const name = typeId ? world.catalog.roomTypeDef(typeId).name : "automatic";
  return {
    cmd: diffCommand(`Room type: ${name}`, 0, [lotId], { roomTypes: new Map([[roomId, [before, after]]]) }),
    cost: 0,
    issues: [],
    newWalls: [],
    newFloors: [],
  };
}

/** Plain-language capability names for hints ("add a stove"). */
export const CAP_LABEL: Record<Capability, string> = {
  checkin: "a check-in desk", seat: "seating", table: "a table", cook: "a stove", fridge: "a fridge", sink: "a sink", prep: "a prep counter",
  dishwash: "a dishwasher", bar: "a bar counter", coffee: "a coffee machine", sleep: "a bed", register: "a cash register", display: "a display",
  toilet: "a toilet", shower: "a shower", bath: "a bathtub", locker: "lockers", "boot-dry": "a boot dryer", "ski-rack": "a ski rack",
  "rent-skis": "a ski rental counter", "rent-boots": "a boot rental counter", tune: "a tuning bench", sauna: "a sauna", massage: "a massage table",
  "hot-tub": "a hot tub", pool: "a pool", storage: "shelving", staff: "staff lockers or a staff desk", desk: "a desk", wardrobe: "a wardrobe",
  tv: "a TV", games: "games", fire: "a fireplace", light: "lights", decor: "decorations", bench: "a bench", luggage: "a luggage cart", info: "an info stand",
  skating: "an ice rink", tubing: "tubing lanes", park: "terrain-park features", shuttle: "a shuttle shelter", events: "an event stage",
  "rent-bikes": "a bike rental rack", "bike-repair": "a bike repair stand", "bike-rack": "a bike rack", beach: "a beach", swim: "a swim dock",
  boats: "a boat dock", fishing: "a fishing pier", minigolf: "a mini golf course", "alpine-slide": "an alpine slide", shade: "shade",
  picnic: "a picnic table",
};

export function roomHint(info: RoomInfo, types: RoomTypeDef[]): string {
  if (info.type && info.needs.length) return `Needs ${info.needs.map((c) => CAP_LABEL[c]).join(" and ")} to work as a ${info.type.name.toLowerCase()}.`;
  if (info.type) return info.wants.length ? `Could use ${info.wants.slice(0, 3).map((c) => CAP_LABEL[c]).join(", ")}.` : "Fully equipped.";
  const ideas = [...types]
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 4)
    .map((t) => `${t.hint} for a ${t.name.toLowerCase()}`);
  return `No type yet: add ${ideas.join(", ")}…`;
}
