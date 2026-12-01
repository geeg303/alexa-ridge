// Builds the mesh for everything constructed on one lot: walls, doors/windows, floors. Rebuilt when the lot changes
// or the cutaway view changes. Reads the World; never mutates it.
import * as THREE from "three";
import type { OpeningDef } from "../core/catalog";
import { detectRooms, roomAt, type RoomMap } from "../core/rooms";
import type { Lot } from "../core/terrain";
import { HALF_WALL_HEIGHT, LEVEL_HEIGHT, type GP, type Quarter } from "../core/types";
import { parseFloorKey, parseWallKey, wallSides, type Opening, type Wall } from "../core/walls";
import type { World } from "../core/world";
import { col, MeshBuilder, v3, type V3 } from "./meshBuilder";

export type WallView = "up" | "cutaway" | "down";
export const WALL_T = 0.14;
const CUT_H = 1.0;
const DOWN_H = 0.22;

const inLot = (l: Lot, p: GP) => p.x >= l.x && p.x <= l.x + l.w && p.y >= l.y && p.y <= l.y + l.h;

export function lotWalls(world: World, lot: Lot): Wall[] {
  return [...world.walls.values()].filter((w) => inLot(lot, w.a) && inLot(lot, w.b));
}

/** Corner posts go where walls meet at an angle (not straight continuations), so wall ends never overlap. */
function postPoints(walls: Wall[]): Map<string, { p: GP; h: number; walls: Wall[] }> {
  const at = new Map<string, Wall[]>();
  for (const w of walls)
    for (const p of [w.a, w.b]) {
      const k = `${p.x},${p.y}`;
      if (!at.has(k)) at.set(k, []);
      at.get(k)!.push(w);
    }
  const out = new Map<string, { p: GP; h: number; walls: Wall[] }>();
  for (const [k, ws] of at) {
    if (ws.length < 2) continue;
    const cls = (w: Wall) => (w.a.y === w.b.y ? "h" : w.a.x === w.b.x ? "v" : (w.b.x - w.a.x) * (w.b.y - w.a.y) > 0 ? "d1" : "d2");
    if (ws.length === 2 && cls(ws[0]) === cls(ws[1])) continue; // straight join: no post needed
    const [x, y] = k.split(",").map(Number);
    out.set(k, { p: { x, y }, h: 0, walls: ws });
  }
  return out;
}

export interface LotViewOptions {
  view: WallView;
  /** horizontal camera forward direction (x, z), used for cutaway */
  camDir: [number, number];
}

export function buildLotMesh(world: World, lot: Lot, opt: LotViewOptions, rooms?: RoomMap): THREE.BufferGeometry | null {
  const mb = new MeshBuilder();
  const base = lot.height;
  const rm = rooms ?? detectRooms(world, lot, 0);
  const walls = lotWalls(world, lot);
  const posts = postPoints(walls);
  const cat = world.catalog;

  // ---- wall heights (cutaway) ----
  const heightOf = (w: Wall): number => {
    const full = w.kind === "full" ? LEVEL_HEIGHT : w.kind === "half" ? HALF_WALL_HEIGHT : 1.0;
    if (opt.view === "up" || w.kind === "fence") return opt.view === "down" ? Math.min(full, DOWN_H) : full;
    if (opt.view === "down") return Math.min(full, DOWN_H);
    // cutaway: lower walls that sit in front of a room, as seen from the camera
    const s = wallSides(w.a, w.b);
    const dx = w.b.x - w.a.x,
      dy = w.b.y - w.a.y;
    const nx = dy,
      nz = -dx; // normal pointing to the "pos" side
    const posFacesCam = nx * -opt.camDir[0] + nz * -opt.camDir[1] > 0; // pos side is toward the camera
    const far = posFacesCam ? s.neg : s.pos;
    const near = posFacesCam ? s.pos : s.neg;
    const farRoom = roomAt(rm, far[0], far[1], far[2]);
    const nearRoom = roomAt(rm, near[0], near[1], near[2]);
    if (farRoom >= 0 && farRoom !== nearRoom) return Math.min(full, CUT_H);
    return full;
  };
  const hOf = new Map(walls.map((w) => [w.key, heightOf(w)]));
  for (const p of posts.values()) p.h = Math.max(...p.walls.map((w) => hOf.get(w.key)!));

  const wallBox = (a: V3, b: V3, y0: number, y1: number, color: THREE.Color, top: THREE.Color) => {
    if (y1 - y0 < 0.001) return;
    const d = v3.sub(b, a);
    const len = Math.hypot(d[0], d[2]);
    const n: V3 = [d[2] / len, 0, -d[0] / len];
    const o = v3.add(v3.add(a, v3.mul(n, -WALL_T / 2)), [0, y0, 0]);
    mb.box(o, d, [0, y1 - y0, 0], v3.mul(n, WALL_T), color, top);
  };

  for (const w of walls) {
    const style = cat.wallStyle(w.style);
    const c = col(style.color),
      trim = col(style.trim);
    const H = hOf.get(w.key)!;
    // shorten ends that meet a corner post
    const dx = w.b.x - w.a.x,
      dy = w.b.y - w.a.y;
    const len = Math.hypot(dx, dy);
    const ux = dx / len,
      uy = dy / len;
    const cutA = posts.has(`${w.a.x},${w.a.y}`) ? WALL_T / 2 : 0;
    const cutB = posts.has(`${w.b.x},${w.b.y}`) ? WALL_T / 2 : 0;
    const a: V3 = [w.a.x + ux * cutA, base, w.a.y + uy * cutA];
    const b: V3 = [w.b.x - ux * cutB, base, w.b.y - uy * cutB];
    if (w.kind === "fence") {
      buildFence(mb, style.fence ?? "rail", a, b, base, H, c, trim);
      continue;
    }
    const opId = world.openingBySeg.get(w.key);
    if (opId) {
      const def = cat.opening(world.openings.get(opId)!.def);
      wallBox(a, b, 0, Math.min(def.sill, H), c, trim);
      if (H > def.top) wallBox(a, b, def.top, H, c, trim);
    } else {
      wallBox(a, b, 0, H, c, trim);
    }
  }
  for (const p of posts.values()) {
    const style = cat.wallStyle(p.walls[0].style);
    if (p.walls.every((w) => w.kind === "fence")) continue;
    const h = p.h;
    const t = WALL_T / 2;
    mb.aabb([p.p.x - t, base, p.p.y - t], [p.p.x + t, base + h, p.p.y + t], col(style.color), col(style.trim));
  }

  // ---- doors & windows ----
  for (const o of world.openings.values()) {
    if (!o.segs.every((k) => hOf.has(k))) continue;
    const def = cat.opening(o.def);
    const H = Math.min(...o.segs.map((k) => hOf.get(k)!));
    buildOpening(mb, world, o, def, base, H);
  }

  // ---- floors ----
  for (const [k, id] of world.floors) {
    const f = parseFloorKey(k);
    if (f.level !== 0 || f.x < lot.x || f.x >= lot.x + lot.w || f.y < lot.y || f.y >= lot.y + lot.h) continue;
    const fc = cat.floor(id);
    const c = floorColor(fc.pattern, fc.color, fc.alt, f.x, f.y, f.q);
    const y = base + 0.03;
    const tl: V3 = [f.x, y, f.y],
      tr: V3 = [f.x + 1, y, f.y],
      br: V3 = [f.x + 1, y, f.y + 1],
      bl: V3 = [f.x, y, f.y + 1],
      cc: V3 = [f.x + 0.5, y, f.y + 0.5];
    const tri: Record<Quarter, [V3, V3]> = { 0: [tl, tr], 1: [tr, br], 2: [br, bl], 3: [bl, tl] };
    const [p1, p2] = tri[f.q];
    mb.triOut(p1, p2, cc, col(c), [0, 1, 0]);
  }
  return mb.empty ? null : mb.geometry();
}

function hash(x: number, y: number): number {
  let h = (x * 73856093) ^ (y * 19349663);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function floorColor(pattern: string, a: string, b: string, x: number, y: number, q: Quarter): string {
  switch (pattern) {
    case "plank":
      return (y + (x >> 2)) % 2 === 0 ? a : b;
    case "checker":
      return (x + y) % 2 === 0 ? a : b;
    case "tile":
      return (q + x + y) % 2 === 0 ? a : b;
    case "stone":
      return hash(x * 4 + q, y) < 0.5 ? a : b;
    default:
      return a;
  }
}

function buildFence(mb: MeshBuilder, kind: string, a: V3, b: V3, base: number, H: number, c: THREE.Color, trim: THREE.Color): void {
  const d = v3.sub(b, a);
  const len = Math.hypot(d[0], d[2]);
  const u: V3 = [d[0] / len, 0, d[2] / len];
  const n: V3 = [u[2], 0, -u[0]];
  const post = (p: V3, w: number, h: number, colr: THREE.Color) =>
    mb.box(v3.add(v3.add(p, v3.mul(u, -w / 2)), v3.mul(n, -w / 2)), v3.mul(u, w), [0, h, 0], v3.mul(n, w), colr);
  const rail = (y: number, th: number, colr: THREE.Color) => mb.box(v3.add(v3.add(a, [0, y - base, 0]), v3.mul(n, -th / 2)), d, [0, th, 0], v3.mul(n, th), colr);
  post(a, 0.1, H, trim);
  if (kind === "picket") {
    rail(base + 0.3, 0.06, trim);
    rail(base + 0.75, 0.06, trim);
    const count = Math.max(2, Math.round(len / 0.16));
    for (let i = 1; i < count; i++) {
      const p = v3.add(a, v3.mul(u, (len * i) / count));
      mb.box(v3.add(v3.add(p, v3.mul(u, -0.04)), v3.mul(n, 0.04)), v3.mul(u, 0.08), [0, H * 0.95, 0], v3.mul(n, 0.025), c);
    }
  } else if (kind === "bars") {
    rail(base + 0.08, 0.04, c);
    rail(base + H - 0.06, 0.05, c);
    const count = Math.max(2, Math.round(len / 0.12));
    for (let i = 1; i < count; i++) post(v3.add(a, v3.mul(u, (len * i) / count)), 0.02, H, c);
  } else {
    rail(base + 0.35, 0.09, c);
    rail(base + 0.8, 0.09, c);
  }
}

/** Run endpoints of an opening (start, end) in grid points. */
export function openingEnds(o: Opening): [GP, GP] {
  const segs = o.segs.map(parseWallKey);
  if (segs.length === 1) return [segs[0].a, segs[0].b];
  const pts = new Map<string, { p: GP; n: number }>();
  for (const s of segs)
    for (const p of [s.a, s.b]) {
      const k = `${p.x},${p.y}`;
      const e = pts.get(k) ?? { p, n: 0 };
      e.n++;
      pts.set(k, e);
    }
  const ends = [...pts.values()].filter((e) => e.n === 1).map((e) => e.p);
  ends.sort((p, q) => p.y - q.y || p.x - q.x);
  return [ends[0], ends[1]];
}

function buildOpening(mb: MeshBuilder, world: World, o: Opening, def: OpeningDef, base: number, H: number): void {
  const [s, e] = openingEnds(o);
  const A: V3 = [s.x, base, s.y],
    B: V3 = [e.x, base, e.y];
  const d = v3.sub(B, A);
  const len = Math.hypot(d[0], d[2]);
  const u: V3 = [d[0] / len, 0, d[2] / len];
  let n: V3 = [u[2], 0, -u[0]];
  if (o.flip) n = v3.mul(n, -1);
  const wallStyle = world.catalog.wallStyle(world.walls.get(o.segs[0])!.style);
  const colour = (m: string) => col(m === "wall" ? wallStyle.color : def.colors[m]);
  for (const p of def.model) {
    if (p.s === "box") {
      const y0 = p.y[0],
        y1 = Math.min(p.y[1], H);
      if (y1 <= y0) continue;
      const o0 = v3.add(v3.add(A, v3.mul(u, p.u[0] * len)), v3.add([0, y0, 0], v3.mul(n, p.z[0])));
      mb.box(o0, v3.mul(u, (p.u[1] - p.u[0]) * len), [0, y1 - y0, 0], v3.mul(n, p.z[1] - p.z[0]), colour(p.m));
    } else {
      if (p.cy + (p.half ? p.r : p.r) > H + 0.001) continue;
      const c = v3.add(v3.add(A, v3.mul(u, p.cu * len)), [0, p.cy, 0]);
      mb.disc(c, u, [0, 1, 0], n, p.r, p.z[0], p.z[1], !!p.half, colour(p.m));
    }
  }
}
