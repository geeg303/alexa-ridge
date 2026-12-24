// Builds the mesh for everything constructed on one lot: walls (with per-side coverings), doors/windows, floors,
// stairs, roofs and foundations, for every visible level. Rebuilt when the lot changes or the view changes.
// Reads the World; never mutates it.
import * as THREE from "three";
import { parseRef, type FloorPattern, type OpeningDef } from "../core/catalog";
import { wallCover } from "../core/build2";
import { inLotRoof } from "../core/roofs";
import { isSummer } from "../core/season";
import { detectRooms, roomAt, type RoomMap } from "../core/rooms";
import { stairTiles } from "../core/stairs";
import { stairwellTiles } from "../core/support";
import type { Lot } from "../core/terrain";
import { HALF_WALL_HEIGHT, LEVEL_HEIGHT, MAX_LEVEL, MIN_LEVEL, type GP, type Quarter } from "../core/types";
import { parseFloorKey, parseWallKey, wallSides, type Opening, type Wall } from "../core/walls";
import { levelBase, type World } from "../core/world";
import { col, MeshBuilder, v3, type V3 } from "./meshBuilder";
import { baseColor, drawPattern } from "./patterns";
import { buildRoof } from "./roofs";
import { buildStair } from "./stairs";
import { buildLotObjects } from "./objectsView";
import { backSegments } from "../core/objects";

export type WallView = "up" | "cutaway" | "down";
export const WALL_T = 0.14;
const CUT_H = 1.0;
const DOWN_H = 0.22;

const inLot = (l: Lot, p: GP) => p.x >= l.x && p.x <= l.x + l.w && p.y >= l.y && p.y <= l.y + l.h;

export function lotWalls(world: World, lot: Lot, level?: number): Wall[] {
  return [...world.walls.values()].filter((w) => inLot(lot, w.a) && inLot(lot, w.b) && (level === undefined || w.level === level));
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
  /** the level being edited (lot mode); null = village view (all levels >= 0, walls up, roofs on) */
  activeLevel: number | null;
  /** objects not to draw (e.g. the one the hand tool is carrying) */
  hidden?: Set<string>;
}

export function buildLotMesh(world: World, lot: Lot, opt: LotViewOptions): THREE.BufferGeometry | null {
  const mb = new MeshBuilder();
  const top = opt.activeLevel ?? MAX_LEVEL;
  const bottom = opt.activeLevel === null ? 0 : MIN_LEVEL;
  const shownHeights = new Map<string, number>();
  for (let level = bottom; level <= top; level++) {
    const isActive = opt.activeLevel === level;
    buildLevel(mb, world, lot, level, isActive ? opt.view : "up", opt.camDir, isActive ? detectRooms(world, lot, level) : null, shownHeights, opt.activeLevel === null ? hiddenInside(world, lot, level) : null);
  }
  // furniture: hide wall objects whose wall has been cut down below them
  // village view: furniture under a roof can't be seen (glass is opaque), so skip it; it's most of a furnished lot's triangles
  const roofs = opt.activeLevel === null ? [...world.roofs.values()].filter((r) => r.x1 > lot.x && r.x0 < lot.x + lot.w && r.y1 > lot.y && r.y0 < lot.y + lot.h) : [];
  const covered = (o: { x: number; y: number; level: number }) => roofs.some((r) => o.x >= r.x0 && o.x < r.x1 && o.y >= r.y0 && o.y < r.y1 && r.level >= o.level);
  buildLotObjects(mb, world, lot, (l) => l >= bottom && l <= top, opt.hidden, (o, def) => {
    if (roofs.length && def.place !== "wall" && covered(o)) return false;
    return def.place !== "wall" || backSegments(o, def).every((k) => (shownHeights.get(k) ?? 3) >= (def.elev ?? 0) + def.h - 0.05);
  });
  if (lot.foundation > 0 && top >= 0) buildFoundation(mb, world, lot);
  // roofs: below the active level always; on the active level only with walls up; above it never
  for (const r of world.roofs.values()) {
    if (!inLotRoof(lot, r)) continue;
    const show = opt.activeLevel === null || r.level < opt.activeLevel || (r.level === opt.activeLevel && opt.view === "up");
    if (!show) continue;
    const look = world.catalog.roofLook(r.material);
    buildRoof(mb, r, levelBase(lot, r.level) + LEVEL_HEIGHT, levelBase(lot, r.level), {
      ...look,
      gable: col(gableColor(world, lot, r.level, r)),
      trim: col("#4a2e19"),
      summer: isSummer(world), // M9
    });
  }
  // stairs that start on a visible level
  for (const s of world.stairs.values()) {
    if (s.level < bottom || s.level > top) continue;
    const def = world.catalog.stair(s.def);
    if (!stairTiles(s, def).every((t) => t.x >= lot.x && t.x < lot.x + lot.w && t.y >= lot.y && t.y < lot.y + lot.h)) continue;
    buildStair(mb, s, def, levelBase(lot, s.level) + 0.03);
  }
  return mb.empty ? null : mb.geometry();
}

/** The most common covering colour of the walls under a roof, for its gable ends. */
function gableColor(world: World, lot: Lot, level: number, box: { x0: number; y0: number; x1: number; y1: number }): string {
  const count = new Map<string, number>();
  const inBox = (p: GP) => p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1;
  for (const w of lotWalls(world, lot, level)) {
    if (w.kind === "fence" || !inBox(w.a) || !inBox(w.b)) continue;
    for (const side of ["pos", "neg"] as const) {
      const look = world.catalog.wallLook(wallCover(world, w, side));
      const c = baseColor(look.covering.pattern, look.sw);
      count.set(c, (count.get(c) ?? 0) + 1);
    }
  }
  let best = "#efe4d2",
    n = 0;
  for (const [c, k] of count) if (k > n) [best, n] = [c, k];
  return best;
}

/** Village view: a wall face that looks into a room with a roof or a floor above it can't be seen from outside. */
function hiddenInside(world: World, lot: Lot, level: number): ((x: number, y: number, q: Quarter) => boolean) | null {
  const roofs = [...world.roofs.values()].filter((r) => r.level >= level && r.x1 > lot.x && r.x0 < lot.x + lot.w && r.y1 > lot.y && r.y0 < lot.y + lot.h);
  const rm = detectRooms(world, lot, level);
  if (!rm.rooms.length) return null;
  return (x, y, q) => {
    if (roomAt(rm, x, y, q) < 0) return false;
    if (roofs.some((r) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1)) return true;
    for (let k = 0; k < 4; k++) if (world.floors.has(`${level + 1}:${x}:${y}:${k}`)) return true;
    return false;
  };
}

function buildLevel(mb: MeshBuilder, world: World, lot: Lot, level: number, view: WallView, camDir: [number, number], rm: RoomMap | null, shownHeights: Map<string, number>, inside: ((x: number, y: number, q: Quarter) => boolean) | null = null): void {
  const base = levelBase(lot, level);
  const walls = lotWalls(world, lot, level);
  const posts = postPoints(walls);
  const cat = world.catalog;

  // ---- wall heights (cutaway applies to the active level only: rm != null) ----
  const heightOf = (w: Wall): number => {
    const full = w.kind === "full" ? LEVEL_HEIGHT : w.kind === "half" ? HALF_WALL_HEIGHT : 1.0;
    if (view === "down") return Math.min(full, DOWN_H);
    if (view === "up" || w.kind === "fence" || !rm) return full;
    const s = wallSides(w.a, w.b);
    const dx = w.b.x - w.a.x,
      dy = w.b.y - w.a.y;
    const posFacesCam = dy * -camDir[0] + -dx * -camDir[1] > 0; // pos side is toward the camera
    const far = posFacesCam ? s.neg : s.pos;
    const near = posFacesCam ? s.pos : s.neg;
    const farRoom = roomAt(rm, far[0], far[1], far[2]);
    const nearRoom = roomAt(rm, near[0], near[1], near[2]);
    if (farRoom >= 0 && farRoom !== nearRoom) return Math.min(full, CUT_H);
    return full;
  };
  const hOf = new Map(walls.map((w) => [w.key, heightOf(w)]));
  for (const [k, h] of hOf) shownHeights.set(k, h);
  for (const p of posts.values()) p.h = Math.max(...p.walls.map((w) => hOf.get(w.key)!));

  for (const w of walls) {
    const style = cat.wallStyle(w.style);
    const trim = col(style.trim);
    const H = hOf.get(w.key)!;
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
      buildFence(mb, style.fence ?? "rail", a, b, base, H, col(style.color), trim);
      continue;
    }
    const pos = cat.wallLook(wallCover(world, w, "pos")),
      neg = cat.wallLook(wallCover(world, w, "neg"));
    const cPos = col(baseColor(pos.covering.pattern, pos.sw)),
      cNeg = col(baseColor(neg.covering.pattern, neg.sw));
    const u: V3 = [ux, 0, uy];
    const n: V3 = [uy, 0, -ux]; // pos-side normal
    const sAt = ux * a[0] + uy * a[2];
    const seed = (w.a.x * 31 + w.a.y * 17 + level * 7) | 0;
    // pattern detail (bricks, planks, wallpaper motifs) only on faces you can actually see
    const sides = inside ? wallSides(w.a, w.b) : null;
    const showPos = !sides || !inside!(...sides.pos),
      showNeg = !sides || !inside!(...sides.neg);
    const piece = (y0: number, y1: number) => {
      if (y1 - y0 < 0.001) return;
      const segLen = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const o = v3.add(v3.add(a, v3.mul(n, -WALL_T / 2)), [0, y0, 0]);
      mb.box(o, v3.sub(b, a), [0, y1 - y0, 0], v3.mul(n, WALL_T), cPos, trim, cNeg, cPos);
      // pattern overlays: pos face (at +n), neg face (at -n, mirrored direction so s still runs a->b)
      if (showPos) drawPattern(mb, pos.covering.pattern, pos.sw, v3.add(v3.add(a, v3.mul(n, WALL_T / 2)), [0, y0, 0]), u, n, segLen, y0, y1, sAt, seed, H);
      if (showNeg) drawPattern(mb, neg.covering.pattern, neg.sw, v3.add(v3.add(a, v3.mul(n, -WALL_T / 2)), [0, y0, 0]), u, v3.mul(n, -1), segLen, y0, y1, sAt, seed + 1, H);
    };
    const opId = world.openingBySeg.get(w.key);
    if (opId) {
      const def = cat.opening(world.openings.get(opId)!.def);
      piece(0, Math.min(def.sill, H));
      if (H > def.top) piece(def.top, H);
    } else piece(0, H);
  }
  for (const p of posts.values()) {
    if (p.walls.every((w) => w.kind === "fence")) continue;
    const w0 = p.walls.find((w) => w.kind !== "fence")!;
    const look = cat.wallLook(wallCover(world, w0, "pos"));
    const t = WALL_T / 2;
    mb.aabb([p.p.x - t, base, p.p.y - t], [p.p.x + t, base + p.h, p.p.y + t], col(baseColor(look.covering.pattern, look.sw)), col(cat.wallStyle(w0.style).trim));
  }

  // ---- doors & windows ----
  for (const o of world.openings.values()) {
    if (o.level !== level || !o.segs.every((k) => hOf.has(k))) continue;
    const def = cat.opening(o.def);
    const H = Math.min(...o.segs.map((k) => hOf.get(k)!));
    buildOpening(mb, world, o, def, base, H);
  }

  // ---- floors (+ a slab underneath on upper levels, so ceilings look solid from below) ----
  const well = stairwellTiles(world, level);
  const under = col("#efe9df");
  for (const [k, ref] of world.floors) {
    const f = parseFloorKey(k);
    if (f.level !== level || f.x < lot.x || f.x >= lot.x + lot.w || f.y < lot.y || f.y >= lot.y + lot.h) continue;
    if (well.has(`${f.x},${f.y}`)) continue;
    const look = cat.floorLook(ref);
    const c = floorColor(look.covering.pattern, look.sw.color, look.sw.alt, f.x, f.y, f.q);
    const y = base + 0.03;
    const tl: V3 = [f.x, y, f.y],
      tr: V3 = [f.x + 1, y, f.y],
      br: V3 = [f.x + 1, y, f.y + 1],
      bl: V3 = [f.x, y, f.y + 1],
      cc: V3 = [f.x + 0.5, y, f.y + 0.5];
    const tri: Record<Quarter, [V3, V3]> = { 0: [tl, tr], 1: [tr, br], 2: [br, bl], 3: [bl, tl] };
    const [p1, p2] = tri[f.q];
    mb.triOut(p1, p2, cc, col(c), [0, 1, 0]);
    if (level > 0) {
      const d: V3 = [0, -0.25, 0];
      mb.triOut(v3.add(p1, d), v3.add(p2, d), v3.add(cc, d), under, [0, -1, 0]);
    }
  }
}

/** Stone plinth under the ground floor when the lot has a foundation. */
function buildFoundation(mb: MeshBuilder, world: World, lot: Lot): void {
  const stone = col("#8f8a82"),
    cap = col("#b9b2a6");
  const top = levelBase(lot, 0),
    bot = lot.height - 0.1;
  const tiles = new Set<string>();
  for (const k of world.floors.keys()) {
    const f = parseFloorKey(k);
    if (f.level === 0 && f.x >= lot.x && f.x < lot.x + lot.w && f.y >= lot.y && f.y < lot.y + lot.h) tiles.add(`${f.x},${f.y}`);
  }
  for (const w of lotWalls(world, lot, 0)) {
    if (w.kind === "fence") continue;
    const a: V3 = [w.a.x, bot, w.a.y],
      b: V3 = [w.b.x, bot, w.b.y];
    const d = v3.sub(b, a);
    const len = Math.hypot(d[0], d[2]);
    const n: V3 = [d[2] / len, 0, -d[0] / len];
    mb.box(v3.add(a, v3.mul(n, -0.1)), d, [0, top - bot, 0], v3.mul(n, 0.2), stone, cap);
  }
  for (const k of tiles) {
    const [x, y] = k.split(",").map(Number);
    const edges: [number, number, V3, V3, V3][] = [
      [x, y - 1, [x, 0, y], [x + 1, 0, y], [0, 0, -1]],
      [x, y + 1, [x + 1, 0, y + 1], [x, 0, y + 1], [0, 0, 1]],
      [x - 1, y, [x, 0, y + 1], [x, 0, y], [-1, 0, 0]],
      [x + 1, y, [x + 1, 0, y], [x + 1, 0, y + 1], [1, 0, 0]],
    ];
    for (const [nx, ny, p, q, out] of edges) {
      if (tiles.has(`${nx},${ny}`)) continue;
      mb.quad([p[0], bot, p[2]], [q[0], bot, q[2]], [q[0], top, q[2]], [p[0], top, p[2]], stone, out);
    }
  }
}

function hash(x: number, y: number): number {
  let h = (x * 73856093) ^ (y * 19349663);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function floorColor(pattern: FloorPattern, a: string, b: string, x: number, y: number, q: Quarter): string {
  switch (pattern) {
    case "plank":
      return (y + (x >> 2)) % 2 === 0 ? a : b;
    case "checker":
      return (x + y) % 2 === 0 ? a : b;
    case "tile":
      return (q + x + y) % 2 === 0 ? a : b;
    case "stone":
      return hash(x * 4 + q, y) < 0.5 ? a : b;
    case "herring":
      return (q + (x % 2) * 2 + y) % 3 === 0 ? b : a;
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
  } else if (kind === "glass") {
    rail(base + H - 0.06, 0.06, trim);
    mb.box(v3.add(v3.add(a, [0, 0.05, 0]), v3.mul(n, -0.01)), d, [0, H - 0.12, 0], v3.mul(n, 0.02), c);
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
  const w0 = world.walls.get(o.segs[0])!;
  const look = world.catalog.wallLook(wallCover(world, w0, "pos"));
  const wallColour = baseColor(look.covering.pattern, look.sw);
  const colour = (m: string) => col(m === "wall" ? wallColour : def.colors[m]);
  for (const p of def.model) {
    if (p.s === "box") {
      const y0 = p.y[0],
        y1 = Math.min(p.y[1], H);
      if (y1 <= y0) continue;
      const o0 = v3.add(v3.add(A, v3.mul(u, p.u[0] * len)), v3.add([0, y0, 0], v3.mul(n, p.z[0])));
      mb.box(o0, v3.mul(u, (p.u[1] - p.u[0]) * len), [0, y1 - y0, 0], v3.mul(n, p.z[1] - p.z[0]), colour(p.m));
    } else {
      if (p.cy + p.r > H + 0.001) continue;
      const c = v3.add(v3.add(A, v3.mul(u, p.cu * len)), [0, p.cy, 0]);
      mb.disc(c, u, [0, 1, 0], n, p.r, p.z[0], p.z[1], !!p.half, colour(p.m));
    }
  }
}

export { parseRef };

/** M9: does the lot have a roof whose look changes with the season (snow-dusted roofs)? */
export function lotHasSeasonalRoof(world: World, lot: Lot): boolean {
  for (const r of world.roofs.values()) if (inLotRoof(lot, r) && world.catalog.roofLook(r.material).material.pattern === "snow") return true;
  return false;
}
