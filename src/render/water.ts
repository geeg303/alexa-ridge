// Lakes in the village (DESIGN.md 15.6): water tiles (ground "water") grouped into 4-connected lakes, each filled to a
// flat level set by the lowest point of its shore. Summer: blue water with a pale shore line; winter: ice. The drawn
// terrain under a lake is pushed down so the basin looks deep (visual only: core heights are unchanged).
import * as THREE from "three";
import type { SeasonKind } from "../core/season";
import { GROUND, type Terrain } from "../core/terrain";
import { fbm } from "../core/rng";

/** Water sits this far above the lowest shore point. */
export const WATER_ABOVE_RIM = 0.05;
/** The drawn lake bed sits this far below the water level (grid points with water on all four sides). */
export const BASIN_DEPTH = 0.8;
/** Shore grid points are drawn at least this far below the water, so the water edge never z-fights the ground. */
export const SHORE_DIP = 0.2;

export interface Lake {
  /** tile indexes (y * size + x) */
  tiles: number[];
  /** flat water height (m) */
  level: number;
  /** tile bounds, inclusive */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type TerrainLike = Pick<Terrain, "size" | "ground" | "h">;

const isWater = (t: TerrainLike, x: number, y: number): boolean => x >= 0 && y >= 0 && x < t.size && y < t.size && t.ground[y * t.size + x] === GROUND.water;

/** Is grid point (x, y) on a shore: a corner of some tile that is not water (or off the map)? */
function rimPoint(t: TerrainLike, x: number, y: number): boolean {
  return !isWater(t, x - 1, y - 1) || !isWater(t, x, y - 1) || !isWater(t, x - 1, y) || !isWater(t, x, y);
}

/** Every lake: 4-connected water tiles, levelled at the lowest shore grid point + WATER_ABOVE_RIM. */
export function findLakes(t: TerrainLike): Lake[] {
  const n = t.size;
  const seen = new Uint8Array(n * n);
  const lakes: Lake[] = [];
  const stack: number[] = [];
  for (let start = 0; start < n * n; start++) {
    if (seen[start] || t.ground[start] !== GROUND.water) continue;
    const tiles: number[] = [];
    let x0 = n,
      y0 = n,
      x1 = -1,
      y1 = -1;
    let low = Infinity;
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const k = stack.pop()!;
      tiles.push(k);
      const x = k % n,
        y = (k - x) / n;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
      for (const [cx, cy] of [
        [x, y],
        [x + 1, y],
        [x, y + 1],
        [x + 1, y + 1],
      ])
        if (rimPoint(t, cx, cy)) low = Math.min(low, t.h(cx, cy));
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ]) {
        if (!isWater(t, nx, ny)) continue;
        const j = ny * n + nx;
        if (seen[j]) continue;
        seen[j] = 1;
        stack.push(j);
      }
    }
    // a lake covering the whole map has no shore: keep it at its lowest point
    if (low === Infinity) for (const k of tiles) low = Math.min(low, t.h(k % n, Math.floor(k / n)));
    lakes.push({ tiles, level: low + WATER_ABOVE_RIM, x0, y0, x1, y1 });
  }
  return lakes;
}

/** Water level per tile (NaN = dry), for the terrain mesh. */
export function waterLevels(t: TerrainLike, lakes = findLakes(t)): Float32Array {
  const out = new Float32Array(t.size * t.size).fill(NaN);
  for (const l of lakes) for (const k of l.tiles) out[k] = l.level;
  return out;
}

/**
 * Drawn height of a village grid point: lake beds (water on all four sides) sink BASIN_DEPTH under the water, shore
 * points near the waterline dip SHORE_DIP under it (higher banks keep their height). Everything else is the real height.
 */
export function drawnHeight(t: TerrainLike, levels: Float32Array, x: number, y: number): number {
  const h = t.h(x, y);
  const n = t.size;
  let lv = NaN,
    wet = 0;
  for (const [tx, ty] of [
    [x - 1, y - 1],
    [x, y - 1],
    [x - 1, y],
    [x, y],
  ]) {
    if (tx < 0 || ty < 0 || tx >= n || ty >= n) continue;
    const l = levels[ty * n + tx];
    if (Number.isNaN(l)) continue;
    wet++;
    lv = Number.isNaN(lv) ? l : Math.min(lv, l);
  }
  if (!wet) return h;
  if (wet === 4) return Math.min(h, lv - BASIN_DEPTH);
  // shore: only points near the waterline dip (higher banks keep their height and rise out of the water)
  return h < lv + SHORE_DIP ? Math.min(h, lv - SHORE_DIP) : h;
}

/** Water colours by season: deep, shore (foam / snowy ice edge). */
export function waterLook(season: SeasonKind): { deep: string; shore: string; opacity: number; shininess: number } {
  return season === "summer" ? { deep: "#3d86b8", shore: "#cfe6ee", opacity: 0.86, shininess: 70 } : { deep: "#cfe0ea", shore: "#f3f7fb", opacity: 1, shininess: 25 };
}

/** One flat surface per lake (plus a short skirt round the edge so the water never shows a gap at the shore). */
export function buildWaterMesh(t: TerrainLike, season: SeasonKind, seed = 0, lakes = findLakes(t)): THREE.Mesh | null {
  if (!lakes.length) return null;
  const look = waterLook(season);
  const deep = new THREE.Color(look.deep),
    shore = new THREE.Color(look.shore);
  const pos: number[] = [],
    clr: number[] = [],
    idx: number[] = [];
  const c = new THREE.Color();
  const n = t.size;
  for (const l of lakes) {
    const vid = new Map<number, number>();
    const vert = (x: number, y: number): number => {
      const key = y * (n + 1) + x;
      let i = vid.get(key);
      if (i !== undefined) return i;
      i = pos.length / 3;
      vid.set(key, i);
      pos.push(x, l.level, y);
      const rim = rimPoint(t, x, y);
      c.copy(deep).lerp(shore, rim ? (season === "summer" ? 0.55 : 0.7) : 0.08 * fbm(x / 5, y / 5, seed + 21, 2));
      clr.push(c.r, c.g, c.b);
      return i;
    };
    for (const k of l.tiles) {
      const x = k % n,
        y = (k - x) / n;
      const a = vert(x, y),
        b = vert(x + 1, y),
        d = vert(x, y + 1),
        e = vert(x + 1, y + 1);
      idx.push(a, d, b, b, d, e);
      // skirt down the sides that face dry land
      const skirt = (x0: number, y0: number, x1: number, y1: number) => {
        const i = pos.length / 3;
        pos.push(x0, l.level, y0, x1, l.level, y1, x1, l.level - 0.5, y1, x0, l.level - 0.5, y0);
        for (let j = 0; j < 4; j++) clr.push(shore.r * 0.8, shore.g * 0.8, shore.b * 0.8);
        idx.push(i, i + 1, i + 2, i, i + 2, i + 3); // double-sided material: one winding is enough
      };
      if (!isWater(t, x, y - 1)) skirt(x, y, x + 1, y);
      if (!isWater(t, x, y + 1)) skirt(x, y + 1, x + 1, y + 1);
      if (!isWater(t, x - 1, y)) skirt(x, y, x, y + 1);
      if (!isWater(t, x + 1, y)) skirt(x + 1, y, x + 1, y + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(clr, 3));
  // flat surface: the normal is straight up everywhere (the skirt only shows from the side and is lit the same)
  const nrm = new Float32Array(pos.length);
  for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  const mat = new THREE.MeshPhongMaterial({
    vertexColors: true,
    transparent: look.opacity < 1,
    opacity: look.opacity,
    shininess: look.shininess,
    specular: new THREE.Color(season === "summer" ? "#9fb8c8" : "#40464c"),
    side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(g, mat);
  m.name = "water";
  m.receiveShadow = true;
  m.renderOrder = 2;
  return m;
}

export function disposeWater(m: THREE.Mesh | null): void {
  if (!m) return;
  m.removeFromParent();
  m.geometry.dispose();
  (m.material as THREE.Material).dispose();
}
