// What guests can use (DESIGN.md 10.2): every working business becomes one or more services (food, tickets, rooms...)
// with destination tiles to walk to, a capacity, price, opening hours and a staffing factor. Rebuilt after edits.
import { villageBusinesses, type Business } from "../businesses";
import { footprint } from "../objects";
import { triFromIndex } from "../rooms";
import type { World } from "../world";
import { nodeOf, walkable, type NavGraph } from "./nav";

export type Service = "ticket" | "rental" | "food" | "bar" | "shop" | "spa" | "play" | "warm" | "toilet" | "checkin" | "park" | "bikes" | "lake";

export interface LodgingRoom {
  id: string; // room id
  goals: number[];
  beds: number;
}
export interface Place {
  id: string; // business key
  name: string;
  defId: string;
  services: Service[];
  /** nav goal nodes per service (the room(s) where that service happens) */
  goals: Partial<Record<Service, number[]>>;
  capacity: number;
  price: number;
  fair: number;
  quality: number;
  open: number; // minute of day
  close: number;
  /** 0 = can't operate (errors or a role with no staff); otherwise service-speed factor <= 1 */
  staff: number;
  rooms: LodgingRoom[]; // lodging only
  public: boolean;
  lotId: number;
  at: { x: number; y: number };
  biz: Business;
  closedWhy: string | null;
}

/** Which services a business offers, by business type. */
const SERVICES: Record<string, Service[]> = {
  tickets: ["ticket", "warm"],
  rental: ["rental", "warm"],
  cafe: ["food", "warm"],
  restaurant: ["food", "warm"],
  bar: ["bar", "warm"],
  shop: ["shop", "warm"],
  spa: ["spa", "warm"],
  hotel: ["checkin", "warm"],
  guesthouse: [],
  staffHousing: [],
  rink: ["play"],
  tubing: ["play"],
  events: ["play"],
  park: ["park"],
  shuttle: [],
  // M9 summer
  bikeRental: ["bikes", "warm"],
  beach: ["lake"],
  swimDock: ["lake"],
  boatRental: ["lake"],
  fishing: ["lake"],
  minigolf: ["play"],
  alpineSlide: ["play"],
};
/** Guests at once for object-based businesses. */
const AMENITY_CAPACITY: Record<string, number> = { rink: 40, tubing: 24, events: 80, beach: 40, swimDock: 20, boatRental: 16, fishing: 12, minigolf: 24, alpineSlide: 20 };
/** Room types where each service happens (all of the business's rooms if none match). */
const ROOMS_FOR: Partial<Record<Service, string[]>> = {
  food: ["dining", "bar", "lounge"],
  bar: ["bar", "lounge", "dining"],
  ticket: ["lobby"],
  checkin: ["lobby"],
  rental: ["rental"],
  bikes: ["rental"],
  shop: ["retail"],
  spa: ["spa"],
  warm: ["lobby", "lounge", "dining", "bar"],
  toilet: ["restroom"],
};

function roomTiles(g: NavGraph, world: World, r: Business["rooms"][number]): number[] {
  const lot = world.lot(r.info.room.lotId)!;
  const seen = new Set<number>();
  for (const t of r.info.room.tris) {
    const [x, y] = triFromIndex(lot, t);
    const nd = nodeOf(g, r.level, x, y);
    if (walkable(g, nd)) seen.add(nd);
  }
  return [...seen].sort((a, b) => a - b);
}

/** Tiles just outside an object's footprint (where you stand to use a rink, a stage...). Out on the water (docks,
 *  piers): the nearest shore tiles, up to 8 tiles away. */
function aroundTiles(g: NavGraph, world: World, objs: Business["objects"]): number[] {
  const out = new Set<number>();
  for (const o of objs) {
    const d = world.catalog.object(o.def);
    const [W, D] = footprint(d, o.rot);
    for (let r = 1; r <= 8; r++) {
      for (let y = o.y - r; y <= o.y + D - 1 + r; y++)
        for (let x = o.x - r; x <= o.x + W - 1 + r; x++) {
          if (x > o.x - r && x < o.x + W - 1 + r && y > o.y - r && y < o.y + D - 1 + r) continue; // ring r only
          const nd = nodeOf(g, 0, x, y);
          if (walkable(g, nd)) out.add(nd);
        }
      if (out.size) break;
    }
  }
  return [...out].sort((a, b) => a - b);
}

export function buildPlaces(world: World, g: NavGraph): Place[] {
  const { businesses } = villageBusinesses(world);
  const out: Place[] = [];
  for (const b of businesses) {
    const services = [...(SERVICES[b.def.id] ?? [])];
    const goals: Place["goals"] = {};
    const rooms: LodgingRoom[] = [];
    const bRooms = b.building?.rooms ?? [];
    if (b.building) {
      const restrooms = bRooms.filter((r) => r.info.type?.id === "restroom");
      if (restrooms.length && b.def.public) services.push("toilet");
      for (const s of services) {
        const want = ROOMS_FOR[s];
        let rs = s === "toilet" ? restrooms : b.rooms.filter((r) => !want || want.includes(r.info.type?.id ?? ""));
        if (!rs.length) rs = b.rooms.filter((r) => !["kitchen", "staff", "storage", "restroom", "guest"].includes(r.info.type?.id ?? ""));
        if (!rs.length) rs = b.rooms;
        goals[s] = [...new Set(rs.flatMap((r) => roomTiles(g, world, r)))].sort((p, q) => p - q);
      }
      if (b.def.category === "lodging") {
        for (const r of b.rooms.filter((x) => x.info.type?.id === "guest" && !x.info.needs.length)) {
          const beds = r.info.objects.reduce((t, o) => {
            const d = world.catalog.object(o.def);
            if (!d.provides?.includes("sleep")) return t;
            return t + (d.id.includes("bunk") ? 2 : d.size[0] * d.size[1] >= 4 ? 2 : 1);
          }, 0);
          const gl = roomTiles(g, world, r);
          if (beds > 0 && gl.length) rooms.push({ id: r.info.room.id, goals: gl, beds });
        }
      }
    } else {
      const around = aroundTiles(g, world, b.objects);
      for (const s of services) goals[s] = around;
    }
    // capacity by service
    const seats = bRooms.reduce((t, r) => t + r.info.objects.reduce((u, o) => u + (world.catalog.object(o.def).provides?.includes("seat") ? world.catalog.object(o.def).seats ?? 1 : 0), 0), 0);
    const area = b.rooms.reduce((t, r) => t + r.info.room.area, 0);
    let capacity = 8;
    if (services.includes("food") || services.includes("bar")) capacity = Math.max(4, seats);
    else if (services.includes("shop")) capacity = Math.max(4, Math.round(area / 3));
    else if (services.includes("spa")) capacity = Math.max(3, b.rooms.reduce((t, r) => t + r.info.objects.length, 0));
    else if (b.objects.length) capacity = AMENITY_CAPACITY[b.def.id] ?? 30;
    // staffing: any needed role with nobody = closed
    let staff = 1;
    let closedWhy: string | null = null;
    for (const [role, need] of Object.entries(b.staffNeeded)) {
      const have = b.settings.staff[role] ?? 0;
      if (need > 0 && have === 0) {
        staff = 0;
        closedWhy = `no ${world.catalog.role(role).name.toLowerCase()}`;
      } else if (need > 0) staff = Math.min(staff, have / need);
    }
    const err = b.issues.find((i) => i.severity === "error");
    if (err) {
      staff = 0;
      closedWhy = err.text;
    }
    if (!services.length && !rooms.length) continue;
    const everyGoal = Object.values(goals).every((x) => !x || x.length);
    if (!everyGoal && !rooms.length) {
      staff = 0;
      closedWhy ??= "nowhere to stand";
    }
    out.push({
      id: b.key,
      name: b.name,
      defId: b.def.id,
      services,
      goals,
      capacity,
      price: b.def.price ? b.settings.price : 0,
      fair: b.def.price ? Math.round(b.def.price.base * (0.55 + (b.quality / 100) * 0.9)) : 0,
      quality: b.quality,
      open: b.settings.open * 60,
      close: b.settings.close * 60,
      staff,
      rooms,
      public: b.def.public,
      lotId: b.at.lotId,
      at: { x: b.at.x, y: b.at.y },
      biz: b,
      closedWhy,
    });
  }
  // stable order (saves sort by key, live worlds keep insertion order): the sim must replay identically after a load
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
