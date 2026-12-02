// The mountain north of the village (DESIGN.md section 9): a procedural heightmap on a 4 m grid with a thermal-erosion pass,
// a tree-density map, and the height/slope lookups trails and lifts use. Derived from the seed, so it isn't saved.
import { fbm, valueNoise } from "./rng";
import type { Terrain } from "./terrain";

export const CELL = 4; // metres per grid cell
export const MX0 = -384; // mountain area, world metres (village is x 0..256, z 0..256)
export const MX1 = 640;
export const MZ0 = -768;
export const MZ1 = 0;
const GW = (MX1 - MX0) / CELL; // 256 cells
const GH = (MZ1 - MZ0) / CELL; // 192 cells

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Height of the land around the village square (valley walls), continuous with the village terrain at its edge. */
export function valleyHeight(t: Terrain, x: number, z: number, seed: number): number {
  const size = t.size;
  const cx = Math.max(0, Math.min(size, x)),
    cz = Math.max(0, Math.min(size, z));
  const d = Math.hypot(x - cx, z - cz);
  return t.heightAt(cx, cz) + 70 * Math.pow(d / 256, 1.2) + fbm(x / 60, z / 60, seed + 31, 3) * 30 * Math.min(1, d / 64);
}

/** Ridged noise in [-1, 1]: sharp crests, rounded valleys. */
function ridged(x: number, y: number, seed: number): number {
  let sum = 0,
    amp = 0.5,
    freq = 1,
    norm = 0;
  for (let i = 0; i < 3; i++) {
    const n = 1 - Math.abs(valueNoise(x * freq, y * freq, seed + i * 57) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return (sum / norm) * 2 - 1;
}

/** Raw (un-eroded) mountain height for any point north of the village line (z < 0). */
export function mountainFormula(t: Terrain, x: number, z: number, seed: number): number {
  const d = Math.max(0, -z);
  const edge = valleyHeight(t, x, 0, seed);
  const rise = 290 * Math.pow(Math.min(d, 900) / 768, 1.4) + Math.max(0, d - 900) * 0.55;
  const ridge = ridged(x / 300, z / 300, seed + 404) * 22 * smoothstep(0, 200, d);
  const bowl = Math.pow(Math.max(0, Math.abs(x - 128) - 300) / 200, 2) * 60 * smoothstep(0, 200, d); // the ski bowl's side ridges
  const peaks =
    (Math.exp(-Math.pow((x - 140) / 260, 2)) * 520 + Math.exp(-Math.pow((x + 80) / 160, 2)) * 300 + Math.exp(-Math.pow((x - 376) / 180, 2)) * 340 + fbm(x / 90, z / 90, seed + 77, 5) * 160) *
    smoothstep(760, 1500, d);
  return edge + rise + ridge + bowl + peaks;
}

/** Height of the land outside the village square: the mountain to the north, valley walls elsewhere. */
export function outerHeight(t: Terrain, x: number, z: number, seed: number): number {
  return z < 0 ? mountainFormula(t, x, z, seed) : valleyHeight(t, x, z, seed);
}

export class Mountain {
  readonly w = GW;
  readonly h = GH;
  /** (w+1) x (h+1) grid-point heights */
  readonly heights: Float32Array;
  /** w x h cells, 0..1 */
  readonly trees: Float32Array;
  /** the height of the bottom edge (z = 0) at the village centre, for "vertical drop" readouts */
  readonly baseHeight: number;
  private readonly far: (x: number, z: number) => number;

  constructor(heights: Float32Array, trees: Float32Array, far: (x: number, z: number) => number, baseHeight = 0) {
    this.heights = heights;
    this.trees = trees;
    this.far = far;
    this.baseHeight = baseHeight;
  }

  inside(x: number, z: number): boolean {
    return x >= MX0 && x <= MX1 && z >= MZ0 && z <= MZ1;
  }
  private gh(i: number, j: number): number {
    i = Math.max(0, Math.min(this.w, i));
    j = Math.max(0, Math.min(this.h, j));
    return this.heights[j * (this.w + 1) + i];
  }
  /** Bilinear height (m) at a world position inside the mountain area; the raw formula outside it. */
  heightAt(x: number, z: number): number {
    if (!this.inside(x, z)) return this.far(x, z);
    const fx = (x - MX0) / CELL,
      fz = (z - MZ0) / CELL;
    const i = Math.min(this.w - 1, Math.floor(fx)),
      j = Math.min(this.h - 1, Math.floor(fz));
    const tx = fx - i,
      tz = fz - j;
    return (
      this.gh(i, j) * (1 - tx) * (1 - tz) + this.gh(i + 1, j) * tx * (1 - tz) + this.gh(i, j + 1) * (1 - tx) * tz + this.gh(i + 1, j + 1) * tx * tz
    );
  }
  /** Tree density 0..1 at a world position (0 outside the mountain area). */
  treeAt(x: number, z: number): number {
    if (!this.inside(x, z)) return 0;
    const i = Math.min(this.w - 1, Math.floor((x - MX0) / CELL)),
      j = Math.min(this.h - 1, Math.floor((z - MZ0) / CELL));
    return this.trees[j * this.w + i];
  }
}

/** Slope (degrees) of a height function at a point, from central differences over +-2 m. */
export function slopeOf(height: (x: number, z: number) => number, x: number, z: number): number {
  const e = 2;
  const gx = (height(x + e, z) - height(x - e, z)) / (2 * e);
  const gz = (height(x, z + e) - height(x, z - e)) / (2 * e);
  return (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI;
}

/** Thermal erosion: material slides from cells steeper than the talus angle to their lower neighbours. */
function erode(h: Float32Array, w: number, hh: number, iterations: number, talusDeg: number): void {
  const n = w + 1;
  const talus = Math.tan((talusDeg * Math.PI) / 180) * CELL;
  const delta = new Float32Array(h.length);
  const nb = [1, -1, n, -n];
  for (let it = 0; it < iterations; it++) {
    delta.fill(0);
    for (let j = 1; j < hh; j++)
      for (let i = 1; i < w; i++) {
        const k = j * n + i;
        let total = 0,
          maxD = 0;
        for (const o of nb) {
          const d = h[k] - h[k + o];
          if (d > talus) {
            total += d - talus;
            if (d > maxD) maxD = d;
          }
        }
        if (total <= 0) continue;
        const move = 0.25 * (maxD - talus);
        for (const o of nb) {
          const d = h[k] - h[k + o];
          if (d > talus) {
            const share = (move * (d - talus)) / total;
            delta[k] -= share;
            delta[k + o] += share;
          }
        }
      }
    for (let k = 0; k < h.length; k++) h[k] += delta[k];
  }
}

/** Builds the seed's mountain. Erosion fades out toward the borders so the edges meet the backdrop and the village exactly. */
export function generateMountain(t: Terrain, seed: number): Mountain {
  const n = GW + 1;
  const raw = new Float32Array(n * (GH + 1));
  for (let j = 0; j <= GH; j++) for (let i = 0; i <= GW; i++) raw[j * n + i] = mountainFormula(t, MX0 + i * CELL, MZ0 + j * CELL, seed);
  const h = Float32Array.from(raw);
  erode(h, GW, GH, 24, 38);
  for (let j = 0; j <= GH; j++)
    for (let i = 0; i <= GW; i++) {
      const border = Math.min(i, j, GW - i, GH - j);
      const f = smoothstep(0, 12, border);
      const k = j * n + i;
      h[k] = raw[k] + (h[k] - raw[k]) * f;
    }
  const far = (x: number, z: number) => outerHeight(t, x, z, seed);
  const base = valleyHeight(t, 128, 0, seed);
  const trees = new Float32Array(GW * GH);
  const m = new Mountain(h, trees, far, base);
  for (let j = 0; j < GH; j++)
    for (let i = 0; i < GW; i++) {
      const x = MX0 + (i + 0.5) * CELL,
        z = MZ0 + (j + 0.5) * CELL;
      const rel = m.heightAt(x, z) - base;
      const line = 1 - smoothstep(190, 270, rel); // tree line
      const steep = 1 - smoothstep(32, 40, slopeOf((a, b) => m.heightAt(a, b), x, z));
      const patch = Math.max(0, Math.min(1, (fbm(x / 90, z / 90, seed + 515, 3) - 0.36) * 2.6));
      trees[j * GW + i] = patch * line * steep;
    }
  return m;
}

/** A mountain from any height function (tests use planes of known slope). */
export function mountainFrom(height: (x: number, z: number) => number, tree: (x: number, z: number) => number = () => 0): Mountain {
  const n = GW + 1;
  const h = new Float32Array(n * (GH + 1));
  for (let j = 0; j <= GH; j++) for (let i = 0; i <= GW; i++) h[j * n + i] = height(MX0 + i * CELL, MZ0 + j * CELL);
  const trees = new Float32Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) trees[j * GW + i] = tree(MX0 + (i + 0.5) * CELL, MZ0 + (j + 0.5) * CELL);
  return new Mountain(h, trees, height, height(128, 0));
}
