// Room detection: each tile is split into 4 triangles (N,E,S,W). Flood-fill across triangles;
// full and half walls block movement (fences do not). A component that never reaches the lot edge is a room.
import type { Lot } from "./terrain";
import type { Quarter } from "./types";
import { wallKey } from "./walls";
import type { World } from "./world";

export interface Room {
  id: string; // stable: lot:level:first-triangle
  lotId: number;
  level: number;
  tris: number[]; // encoded local triangle indices, see triIndex()
  area: number; // m^2
  bbox: { x0: number; y0: number; x1: number; y1: number }; // tiles, inclusive-exclusive
}

export interface RoomMap {
  rooms: Room[];
  /** encoded local triangle -> index into rooms, or -1 = outdoors */
  roomOf: Int32Array;
  lot: Lot;
  level: number;
}

export function triIndex(lot: Lot, x: number, y: number, q: Quarter): number {
  return ((y - lot.y) * lot.w + (x - lot.x)) * 4 + q;
}

export function triFromIndex(lot: Lot, i: number): [number, number, Quarter] {
  const q = (i % 4) as Quarter;
  const t = (i - q) / 4;
  return [lot.x + (t % lot.w), lot.y + Math.floor(t / lot.w), q];
}

function blocks(world: World, level: number, ax: number, ay: number, bx: number, by: number): boolean {
  const w = world.walls.get(wallKey(level, { x: ax, y: ay }, { x: bx, y: by }));
  return !!w && w.kind !== "fence";
}

/** Neighbouring triangles reachable from (x,y,q), honouring walls. Out-of-lot neighbours are returned too. */
export function neighbours(world: World, level: number, x: number, y: number, q: Quarter): [number, number, Quarter][] {
  const out: [number, number, Quarter][] = [];
  const tlbr = blocks(world, level, x, y, x + 1, y + 1); // diagonal (x,y)-(x+1,y+1)
  const trbl = blocks(world, level, x + 1, y, x, y + 1); // diagonal (x+1,y)-(x,y+1)
  // within the tile: N-E and W-S cut by TR-BL; N-W and E-S cut by TL-BR
  const inTile: Record<Quarter, [Quarter, boolean][]> = {
    0: [[1, trbl], [3, tlbr]],
    1: [[0, trbl], [2, tlbr]],
    2: [[1, tlbr], [3, trbl]],
    3: [[0, tlbr], [2, trbl]],
  };
  for (const [nq, cut] of inTile[q]) if (!cut) out.push([x, y, nq]);
  // across the tile edge
  if (q === 0 && !blocks(world, level, x, y, x + 1, y)) out.push([x, y - 1, 2]);
  if (q === 2 && !blocks(world, level, x, y + 1, x + 1, y + 1)) out.push([x, y + 1, 0]);
  if (q === 1 && !blocks(world, level, x + 1, y, x + 1, y + 1)) out.push([x + 1, y, 3]);
  if (q === 3 && !blocks(world, level, x, y, x, y + 1)) out.push([x - 1, y, 1]);
  return out;
}

export function detectRooms(world: World, lot: Lot, level = 0): RoomMap {
  const n = lot.w * lot.h * 4;
  const roomOf = new Int32Array(n).fill(-2); // -2 unvisited
  const rooms: Room[] = [];
  const inLot = (x: number, y: number) => x >= lot.x && x < lot.x + lot.w && y >= lot.y && y < lot.y + lot.h;
  for (let start = 0; start < n; start++) {
    if (roomOf[start] !== -2) continue;
    const comp: number[] = [start];
    roomOf[start] = -3; // in progress
    let escapes = false;
    for (let i = 0; i < comp.length; i++) {
      const [x, y, q] = triFromIndex(lot, comp[i]);
      for (const [nx, ny, nq] of neighbours(world, level, x, y, q)) {
        if (!inLot(nx, ny)) {
          escapes = true;
          continue;
        }
        const ni = triIndex(lot, nx, ny, nq);
        if (roomOf[ni] === -2) {
          roomOf[ni] = -3;
          comp.push(ni);
        }
      }
    }
    if (escapes) {
      for (const t of comp) roomOf[t] = -1;
      continue;
    }
    const idx = rooms.length;
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const t of comp) {
      roomOf[t] = idx;
      const [x, y] = triFromIndex(lot, t);
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + 1);
      y1 = Math.max(y1, y + 1);
    }
    rooms.push({ id: `${lot.id}:${level}:${start}`, lotId: lot.id, level, tris: comp, area: comp.length / 4, bbox: { x0, y0, x1, y1 } });
  }
  return { rooms, roomOf, lot, level };
}

/** Room index of a triangle (-1 outdoors / outside the lot). */
export function roomAt(map: RoomMap, x: number, y: number, q: Quarter): number {
  const l = map.lot;
  if (x < l.x || x >= l.x + l.w || y < l.y || y >= l.y + l.h) return -1;
  return map.roomOf[triIndex(l, x, y, q)];
}
