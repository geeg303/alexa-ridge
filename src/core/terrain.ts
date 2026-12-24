// Village terrain (heightmap on grid points) and lot layout.
import { fbm, mulberry32 } from "./rng";

/** Ground cover index into data/ground.json (append-only). */
export const GROUND = { snow: 0, packed: 1, street: 2, gravel: 3, stone: 4, grass: 5, dirt: 6, water: 7, sand: 8, lawn: 9 } as const;

export interface Lot {
  id: number;
  x: number; // top-left grid point
  y: number;
  w: number; // tiles
  h: number;
  price: number;
  owned: boolean;
  height: number; // flattened building base height (m)
  foundation: number; // extra height of the ground floor above the lot (0 = none)
  name: string;
}

export class Terrain {
  readonly size: number; // tiles per side
  readonly heights: Float32Array; // (size+1)^2 grid points
  readonly ground: Uint8Array; // size^2 tiles, GROUND.*

  constructor(size: number) {
    this.size = size;
    this.heights = new Float32Array((size + 1) * (size + 1));
    this.ground = new Uint8Array(size * size);
  }
  h(x: number, y: number): number {
    const n = this.size;
    x = Math.max(0, Math.min(n, x));
    y = Math.max(0, Math.min(n, y));
    return this.heights[y * (n + 1) + x];
  }
  setH(x: number, y: number, v: number): void {
    this.heights[y * (this.size + 1) + x] = v;
  }
  /** Bilinear height at a continuous position (m). */
  heightAt(fx: number, fy: number): number {
    const x = Math.floor(fx),
      y = Math.floor(fy);
    const tx = fx - x,
      ty = fy - y;
    const a = this.h(x, y),
      b = this.h(x + 1, y),
      c = this.h(x, y + 1),
      d = this.h(x + 1, y + 1);
    return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
  }
  groundAt(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.size || y >= this.size) return GROUND.snow;
    return this.ground[y * this.size + x];
  }
}

const LOT_NAMES = [
  "Edelweiss Way", "Gondola Row", "Bridge Lane", "Alder Creek", "Pine Hollow", "Meadow Drive", "Willow Bridge", "Larch Walk",
  "Fir Lane", "Tannenbaum", "Kirchplatz", "Alpenrose", "Bergblick", "Marktplatz", "Glockenturm", "Snowbell Court",
];

/** Lays out ~40 lots in rows separated by streets. Village sits at the south of the map; the mountain rises north. */
export function generateLots(size: number, seed: number): Lot[] {
  const rnd = mulberry32(seed ^ 0x5eed);
  const lots: Lot[] = [];
  const street = 6;
  const widths = [16, 20, 24, 28, 32];
  const depths = [20, 24, 28];
  let y = 64;
  let id = 1;
  while (y < size - 36) {
    const h = depths[Math.floor(rnd() * depths.length)];
    let x = 24;
    while (true) {
      const w = widths[Math.floor(rnd() * widths.length)];
      if (x + w > size - 24) break;
      lots.push({ id, x, y, w, h, price: 0, owned: false, height: 0, foundation: 0, name: "" });
      id++;
      x += w + street;
    }
    y += h + street;
  }
  // price: area x closeness to the mountain (north) and to the village centre column
  const cx = size / 2;
  for (const l of lots) {
    const north = 1 - (l.y - 64) / (size - 100);
    const centre = 1 - Math.abs(l.x + l.w / 2 - cx) / cx;
    l.price = Math.round((l.w * l.h * (35 + 45 * north + 25 * centre)) / 500) * 500;
    l.name = `${LOT_NAMES[(l.id * 7) % LOT_NAMES.length]} ${l.id}`;
  }
  // two starter lots near the centre of the first rows are pre-owned
  const starters = [...lots].sort((a, b) => Math.abs(a.x + a.w / 2 - cx) + a.y * 0.5 - (Math.abs(b.x + b.w / 2 - cx) + b.y * 0.5)).slice(0, 2);
  for (const s of starters) s.owned = true;
  return lots;
}

export function generateTerrain(size: number, seed: number, lots: Lot[]): Terrain {
  const t = new Terrain(size);
  const n = size + 1;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const rolling = fbm(x / 48, y / 48, seed, 4) * 6; // gentle hills
      const north = Math.max(0, (70 - y) / 70); // slope rising to the mountain at the north edge
      const sides = Math.pow(Math.abs(x - size / 2) / (size / 2), 3) * 14; // valley walls
      t.setH(x, y, rolling + north * north * 30 + sides);
    }
  }
  // streets = everything between lots inside the village block; paint + soften
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) t.ground[y * size + x] = GROUND.snow;
  const minX = Math.min(...lots.map((l) => l.x)) - 6,
    maxX = Math.max(...lots.map((l) => l.x + l.w)) + 6,
    minY = Math.min(...lots.map((l) => l.y)) - 6,
    maxY = Math.max(...lots.map((l) => l.y + l.h)) + 6;
  for (let y = minY; y < maxY; y++) for (let x = minX; x < maxX; x++) t.ground[y * size + x] = GROUND.street;
  // flatten each lot to its average height, blend a 4-tile skirt into the surroundings
  for (const l of lots) {
    let sum = 0,
      cnt = 0;
    for (let y = l.y; y <= l.y + l.h; y++)
      for (let x = l.x; x <= l.x + l.w; x++) {
        sum += t.h(x, y);
        cnt++;
      }
    l.height = Math.round((sum / cnt) * 4) / 4;
  }
  const skirt = 6;
  const orig = Float32Array.from(t.heights);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let best = -1,
        bestW = 0;
      for (const l of lots) {
        const dx = Math.max(l.x - x, 0, x - (l.x + l.w));
        const dy = Math.max(l.y - y, 0, y - (l.y + l.h));
        const d = Math.max(dx, dy);
        if (d > skirt) continue;
        const w = d === 0 ? 1 : 1 - d / skirt;
        if (w > bestW) {
          bestW = w;
          best = l.height;
        }
      }
      if (best >= 0) t.setH(x, y, orig[y * n + x] * (1 - bestW) + best * bestW);
    }
  }
  for (const l of lots) for (let y = l.y; y < l.y + l.h; y++) for (let x = l.x; x < l.x + l.w; x++) t.ground[y * size + x] = GROUND.snow;
  return t;
}
