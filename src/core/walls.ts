// Wall segments, openings and floors: the structural data of a lot.
import type { WallKind } from "./catalog";
import type { GP, Quarter } from "./types";

/** One 1 m wall segment between two adjacent grid points (orthogonal or diagonal). */
export interface Wall {
  key: string; // canonical, see wallKey()
  level: number;
  a: GP; // canonical order: a < b
  b: GP;
  style: string; // wall style id (data/wallStyles.json)
  kind: WallKind;
  /** Per-side wall covering refs ("id@swatch"); missing = the style's default cover. pos/neg as in wallSides(). */
  cover?: { pos?: string; neg?: string };
}

export type Side = "pos" | "neg";

/** A door or window occupying `segs` consecutive collinear full-wall segments. */
export interface Opening {
  id: string;
  def: string; // opening def id (data/openings.json)
  level: number;
  segs: string[]; // wall keys in run order
  flip: boolean; // swaps which side is "front"
}

function lessGP(a: GP, b: GP): boolean {
  return a.y < b.y || (a.y === b.y && a.x < b.x);
}

export function canon(a: GP, b: GP): [GP, GP] {
  return lessGP(a, b) ? [a, b] : [b, a];
}

export function wallKey(level: number, a: GP, b: GP): string {
  const [p, q] = canon(a, b);
  return `${level}:${p.x},${p.y}:${q.x},${q.y}`;
}

export function parseWallKey(k: string): { level: number; a: GP; b: GP } {
  const [lv, p, q] = k.split(":");
  const [ax, ay] = p.split(",").map(Number);
  const [bx, by] = q.split(",").map(Number);
  return { level: Number(lv), a: { x: ax, y: ay }, b: { x: bx, y: by } };
}

export function isUnit(a: GP, b: GP): boolean {
  const dx = Math.abs(a.x - b.x),
    dy = Math.abs(a.y - b.y);
  return dx <= 1 && dy <= 1 && dx + dy > 0;
}

export function isDiagonal(a: GP, b: GP): boolean {
  return Math.abs(a.x - b.x) === 1 && Math.abs(a.y - b.y) === 1;
}

/** Splits a straight run into unit segments. Only orthogonal or exact 45-degree runs are valid; else null. */
export function splitRun(a: GP, b: GP): [GP, GP][] | null {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  if (dx === 0 && dy === 0) return [];
  if (dx !== 0 && dy !== 0 && Math.abs(dx) !== Math.abs(dy)) return null;
  const n = Math.max(Math.abs(dx), Math.abs(dy));
  const sx = Math.sign(dx),
    sy = Math.sign(dy);
  const out: [GP, GP][] = [];
  for (let i = 0; i < n; i++) out.push([{ x: a.x + sx * i, y: a.y + sy * i }, { x: a.x + sx * (i + 1), y: a.y + sy * (i + 1) }]);
  return out;
}

/** Snaps a drag end-point so the run from `a` is orthogonal or 45 degrees (whichever is closest). */
export function snapRun(a: GP, b: GP): GP {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const adx = Math.abs(dx),
    ady = Math.abs(dy);
  if (adx >= 2 * ady) return { x: b.x, y: a.y };
  if (ady >= 2 * adx) return { x: a.x, y: b.y };
  const n = Math.round((adx + ady) / 2);
  return { x: a.x + Math.sign(dx) * n, y: a.y + Math.sign(dy) * n };
}

/** Rectangle outline (room tool) as 4 runs. */
export function rectRuns(a: GP, b: GP): [GP, GP][] {
  const x0 = Math.min(a.x, b.x),
    x1 = Math.max(a.x, b.x),
    y0 = Math.min(a.y, b.y),
    y1 = Math.max(a.y, b.y);
  return [
    [{ x: x0, y: y0 }, { x: x1, y: y0 }],
    [{ x: x1, y: y0 }, { x: x1, y: y1 }],
    [{ x: x1, y: y1 }, { x: x0, y: y1 }],
    [{ x: x0, y: y1 }, { x: x0, y: y0 }],
  ];
}

/** Tile containing a diagonal segment, plus which diagonal it is. */
export function diagTile(a: GP, b: GP): { x: number; y: number; tlbr: boolean } {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y);
  // TL-BR goes (x,y)->(x+1,y+1); TR-BL goes (x+1,y)->(x,y+1)
  const tlbr = (a.x - b.x) * (a.y - b.y) > 0;
  return { x, y, tlbr };
}

export function floorKey(level: number, x: number, y: number, q: Quarter): string {
  return `${level}:${x}:${y}:${q}`;
}

export function parseFloorKey(k: string): { level: number; x: number; y: number; q: Quarter } {
  const [l, x, y, q] = k.split(":").map(Number);
  return { level: l, x, y, q: q as Quarter };
}

/**
 * The (up to) two triangles touching a wall segment, one per side.
 * side "pos" is the side the segment's left-hand normal (dy,-dx) of a->b canonical points to.
 */
export function wallSides(a: GP, b: GP): { pos: [number, number, Quarter]; neg: [number, number, Quarter] } {
  const [p, q] = canon(a, b);
  if (p.y === q.y) {
    // horizontal edge at y=p.y between x=p.x..p.x+1. canonical p->q points east; normal (0,-1) => north side
    return { pos: [p.x, p.y - 1, 2], neg: [p.x, p.y, 0] };
  }
  if (p.x === q.x) {
    // vertical edge at x=p.x, p->q points south; normal (1,0) => east side
    return { pos: [p.x, p.y, 3], neg: [p.x - 1, p.y, 1] };
  }
  const d = diagTile(p, q);
  if (d.tlbr) {
    // p=(x,y) -> q=(x+1,y+1), direction (1,1), normal (1,-1) => north-east side: N or E triangle
    return { pos: [d.x, d.y, 1], neg: [d.x, d.y, 3] };
  }
  // p=(x+1,y) -> q=(x,y+1), direction (-1,1), normal (1,1) => south-east side: S or E
  return { pos: [d.x, d.y, 1], neg: [d.x, d.y, 3] };
}
