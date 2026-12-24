// Village terrain mesh, mountain backdrop and pine forest (all procedural).
import * as THREE from "three";
import { fbm, mulberry32 } from "../core/rng";
import { GROUND, type Terrain } from "../core/terrain";
import { MX0, MX1, MZ0, outerHeight } from "../core/mountain";
import { groundLook, seasonOf, type SeasonKind } from "../core/season";
import { clearedAt } from "../core/trails";
import type { World } from "../core/world";
import { col, MeshBuilder } from "./meshBuilder";
import { drawnHeight, waterLevels } from "./water";

/** Village terrain mesh: one vertex per grid point, coloured by the ground cover of the tiles around it. */
export function buildTerrainMesh(world: World): THREE.Mesh {
  const t = world.terrain;
  const n = t.size + 1;
  const idx: number[] = [];
  for (let y = 0; y < t.size; y++)
    for (let x = 0; x < t.size; x++) {
      const a = y * n + x,
        b = a + 1,
        d = a + n,
        e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * n * 3), 3));
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * n * 3), 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  m.receiveShadow = true;
  m.name = "terrain";
  updateTerrainMesh(m, world);
  return m;
}

/** The other three tiles that share a grid point with tile (x, y). */
const SHORE_N: [number, number][] = [
  [-1, 0],
  [0, -1],
  [-1, -1],
];

/** Re-reads heights and ground cover into the terrain mesh (after terrain tools / undo). */
export function updateTerrainMesh(m: THREE.Mesh, world: World, area?: { x0: number; y0: number; x1: number; y1: number }): void {
  const t = world.terrain;
  const n = t.size + 1;
  const X0 = Math.max(0, Math.floor(area?.x0 ?? 0)),
    Y0 = Math.max(0, Math.floor(area?.y0 ?? 0)),
    X1 = Math.min(n - 1, Math.ceil(area?.x1 ?? n - 1)),
    Y1 = Math.min(n - 1, Math.ceil(area?.y1 ?? n - 1));
  const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute;
  const clr = m.geometry.getAttribute("color") as THREE.BufferAttribute;
  const ground = world.catalog.ground;
  const season = seasonOf(world.sim);
  const looks = ground.map((g) => groundLook(g, season));
  const levels = waterLevels(t); // lake beds are drawn deeper than the real ground (render/water.ts)
  const c = new THREE.Color();
  for (let y = Y0; y <= Y1; y++)
    for (let x = X0; x <= X1; x++) {
      const i = y * n + x;
      pos.setXYZ(i, x, drawnHeight(t, levels, x, y), y);
      let gi = t.groundAt(Math.min(x, t.size - 1), Math.min(y, t.size - 1));
      // a shore point takes the colour of a dry tile next to it, so lake banks above the water aren't painted blue
      if (gi === GROUND.water) for (const [dx, dy] of SHORE_N) {
        const k = t.groundAt(Math.max(0, Math.min(t.size - 1, x + dx)), Math.max(0, Math.min(t.size - 1, y + dy)));
        if (k !== GROUND.water) {
          gi = k;
          break;
        }
      }
      const g = looks[gi] ?? looks[0];
      c.copy(col(g.color)).lerp(col(g.alt), fbm(x / 6, y / 6, world.seed + 9, 2));
      clr.setXYZ(i, c.r, c.g, c.b);
    }
  pos.needsUpdate = true;
  clr.needsUpdate = true;
  m.geometry.computeVertexNormals();
  m.geometry.computeBoundingSphere();
  m.geometry.computeBoundingBox();
}

/** Colour of a surroundings triangle: rock on steep faces, forest patches, snow (winter) or meadow and alpine grass
 * with snow left only on the highest peaks (summer). */
export function surroundColor(season: SeasonKind, h: number, steep: number, forest: boolean, patch: number): string {
  if (steep > 0.6) return h > 220 ? "#7d7a78" : "#64605d";
  if (season === "summer") {
    if (forest) return "#4a6b45";
    if (h > 520 || (h > 400 && patch > 0.56)) return "#eef2f6"; // last snowfields on the highest peaks
    if (h > 230) return "#8e9479"; // alpine scree and grass
    return h > 140 ? "#7f9a5a" : "#73934f";
  }
  if (forest) return "#6f8a74";
  return h > 160 ? "#f7f9fd" : "#dce6f2";
}

/** Far mountains and valley walls around the village and the ski mountain (the ski mountain itself is render/mountain.ts). */
export function buildSurroundings(t: Terrain, seed: number, season: SeasonKind = "winter"): THREE.Mesh {
  const mb = new MeshBuilder();
  const size = t.size;
  const winter: string[] = [],
    summer: string[] = [];
  const shade = (a: number[], b: number[], c: number[]) => {
    const h = (a[1] + b[1] + c[1]) / 3;
    const nx = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    const steep = 1 - Math.abs(nx.y);
    const mx = (a[0] + b[0] + c[0]) / 3,
      mz = (a[2] + b[2] + c[2]) / 3;
    const forest = h < 320 && fbm(mx / 70, mz / 70, seed + 13, 3) > 0.56; // tree-line patches
    const patch = h > 400 ? fbm(mx / 50, mz / 50, seed + 17, 2) : 0;
    winter.push(surroundColor("winter", h, steep, forest, patch));
    summer.push(surroundColor("summer", h, steep, forest, patch));
    return col(season === "summer" ? summer[summer.length - 1] : winter[winter.length - 1]);
  };
  const P = (x: number, z: number): [number, number, number] => [x, outerHeight(t, x, z, seed), z];
  const grid = (x0: number, x1: number, z0: number, z1: number, step: number, skipAt: (x: number, z: number, step: number) => boolean) => {
    for (let z = z0; z < z1; z += step)
      for (let x = x0; x < x1; x += step) {
        if (skipAt(x, z, step)) continue;
        const a = P(x, z),
          b = P(x + step, z),
          c = P(x, z + step),
          d = P(x + step, z + step);
        mb.triOut(a, c, b, shade(a, c, b), [0, 1, 0]);
        mb.triOut(b, c, d, shade(b, c, d), [0, 1, 0]);
      }
  };
  const skip = (x: number, z: number, step: number) => (x >= 0 && x + step <= size && z >= 0 && z + step <= size) || (x >= MX0 && x + step <= MX1 && z >= MZ0 && z + step <= 0);
  grid(-768, size + 768, -1536, size + 256, 16, skip); // everything but the village square and the ski mountain
  const m = new THREE.Mesh(mb.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.name = "surroundings";
  m.receiveShadow = true;
  // M9: both seasons' colours, one per triangle, so a season switch is a single colour-buffer copy
  const perVertex = (list: string[]) => {
    const out = new Float32Array(list.length * 9);
    list.forEach((hex, i) => {
      const c = col(hex);
      for (let k = 0; k < 3; k++) out.set([c.r, c.g, c.b], i * 9 + k * 3);
    });
    return out;
  };
  m.userData.colors = { winter: perVertex(winter), summer: perVertex(summer) };
  m.userData.season = season;
  return m;
}

/** Recolour the surroundings for a season (no geometry change). */
export function setSurroundingsSeason(m: THREE.Mesh, season: SeasonKind): void {
  const cs = m.userData.colors as Record<SeasonKind, Float32Array> | undefined;
  if (!cs || m.userData.season === season) return;
  const attr = m.geometry.getAttribute("color") as THREE.BufferAttribute;
  (attr.array as Float32Array).set(cs[season]);
  attr.needsUpdate = true;
  m.userData.season = season;
}

/**
 * Instances split into square tiles, one InstancedMesh each with its own bounds, so the renderer skips tiles that are
 * off screen (software-rendered browsers draw every triangle of a visible mesh).
 */
export function tiledInstances(geo: THREE.BufferGeometry, mats: THREE.Matrix4[], tile: number, name: string, castShadow: boolean): THREE.Group {
  const groups = new Map<string, THREE.Matrix4[]>();
  const p = new THREE.Vector3();
  for (const m of mats) {
    p.setFromMatrixPosition(m);
    const k = `${Math.floor(p.x / tile)},${Math.floor(p.z / tile)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(m);
  }
  const g = new THREE.Group();
  g.name = name;
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const list of groups.values()) {
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.computeBoundingSphere();
    inst.castShadow = castShadow;
    g.add(inst);
  }
  return g;
}

/** Free the GPU buffers of a group built by tiledInstances / chunked meshes (the shared pine geometry included). */
export function disposeGroup(o: THREE.Object3D): void {
  const seen = new Set<unknown>();
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.geometry && !seen.has(m.geometry)) {
      seen.add(m.geometry);
      m.geometry.dispose();
    }
  });
}

const PINE_SNOW = "#eef3f8";

/** One low-poly pine (about 6 m tall at scale 1). The snow-cap vertices are listed in userData for setPineSeason. */
export function pineGeometry(season: SeasonKind = "winter"): THREE.BufferGeometry {
  const mb = new MeshBuilder();
  const trunk = col("#5b3a24"),
    g1 = col("#2f5a3c"),
    g2 = col("#3b6b48");
  const caps: number[] = [];
  mb.aabb([-0.15, 0, -0.15], [0.15, 1.2, 0.15], trunk);
  const cone = (y: number, r: number, h: number, c: THREE.Color, capSnow: boolean) => {
    const seg = 7;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2,
        a1 = ((i + 1) / seg) * Math.PI * 2;
      const p0: [number, number, number] = [Math.cos(a0) * r, y, Math.sin(a0) * r];
      const p1: [number, number, number] = [Math.cos(a1) * r, y, Math.sin(a1) * r];
      const top: [number, number, number] = [0, y + h, 0];
      const mid0: [number, number, number] = [p0[0] * 0.45, y + h * 0.55, p0[2] * 0.45];
      const mid1: [number, number, number] = [p1[0] * 0.45, y + h * 0.55, p1[2] * 0.45];
      mb.quad(p0, p1, mid1, mid0, c, [Math.cos(a0) + Math.cos(a1), 0.4, Math.sin(a0) + Math.sin(a1)]);
      if (capSnow) caps.push(mb.pos.length / 3);
      mb.triOut(mid0, mid1, top, c, [Math.cos(a0) + Math.cos(a1), 1, Math.sin(a0) + Math.sin(a1)]);
      mb.triOut(p0, p1, [0, y, 0], c, [0, -1, 0]);
    }
  };
  cone(0.8, 1.6, 2.6, g1, false);
  cone(2.3, 1.25, 2.4, g2, false);
  cone(3.7, 0.9, 2.3, g1, true);
  const g = mb.geometry();
  g.userData.caps = { first: caps, green: "#2f5a3c" };
  setPineSeason(g, season);
  return g;
}

/** A cheap pine for distant mountain forest: two 5-sided cones, 10 triangles (thousands of these are drawn). */
export function lowPineGeometry(season: SeasonKind = "winter"): THREE.BufferGeometry {
  const mb = new MeshBuilder();
  const g1 = col("#2f5a3c"),
    g2 = col("#3b6b48");
  const caps: number[] = [];
  const cone = (y: number, r: number, h: number, c: THREE.Color, snowTop: boolean) => {
    const seg = 5;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2,
        a1 = ((i + 1) / seg) * Math.PI * 2;
      if (snowTop && i % 2 === 0) caps.push(mb.pos.length / 3);
      mb.triOut([Math.cos(a0) * r, y, Math.sin(a0) * r], [Math.cos(a1) * r, y, Math.sin(a1) * r], [0, y + h, 0], c, [Math.cos(a0) + Math.cos(a1), 0.5, Math.sin(a0) + Math.sin(a1)]);
    }
  };
  cone(0.4, 1.7, 3.6, g1, false);
  cone(2.6, 1.15, 3.6, g2, true);
  const g = mb.geometry();
  g.userData.caps = { first: caps, green: "#46784f" };
  setPineSeason(g, season);
  return g;
}

/** Snow caps on (winter) or off (summer): rewrites the colours of the cap triangles only. */
export function setPineSeason(g: THREE.BufferGeometry, season: SeasonKind): void {
  const caps = g.userData.caps as { first: number[]; green: string } | undefined;
  if (!caps || g.userData.season === season) return;
  const attr = g.getAttribute("color") as THREE.BufferAttribute;
  const c = col(season === "summer" ? caps.green : PINE_SNOW);
  for (const v of caps.first) for (let k = 0; k < 3; k++) attr.setXYZ(v + k, c.r, c.g, c.b);
  attr.needsUpdate = true;
  g.userData.season = season;
}

/** Season look of a forest group built by tiledInstances (they share one pine geometry). */
export function setForestSeason(group: THREE.Object3D, season: SeasonKind): void {
  const seen = new Set<THREE.BufferGeometry>();
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry && !seen.has(m.geometry)) {
      seen.add(m.geometry);
      setPineSeason(m.geometry, season);
    }
  });
}

/** Instanced pines on open snow (not on lots or streets). */
export function buildForest(world: World): THREE.Group {
  const t = world.terrain;
  const geo = pineGeometry(seasonOf(world.sim));
  const rnd = mulberry32(world.seed + 3);
  const spots: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion(),
    s = new THREE.Vector3(),
    p = new THREE.Vector3();
  for (let y = 2; y < t.size - 2; y += 2)
    for (let x = 2; x < t.size - 2; x += 2) {
      const fx = x + rnd() * 2,
        fy = y + rnd() * 2;
      if (t.groundAt(Math.floor(fx), Math.floor(fy)) !== GROUND.snow) continue;
      if (world.lotAtTile(Math.floor(fx), Math.floor(fy))) continue;
      if (fy < 80 && (world.trails.size || world.lifts.size) && clearedAt(world, { x: fx, z: fy })) continue; // ski runs and lifts into the village
      const dens = fbm(fx / 30, fy / 30, world.seed + 5, 3);
      if (rnd() > (dens - 0.42) * 2.2) continue;
      const k = 0.7 + rnd() * 0.8;
      p.set(fx, t.heightAt(fx, fy) - 0.1, fy);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
      s.set(k, k * (0.9 + rnd() * 0.3), k);
      spots.push(new THREE.Matrix4().compose(p.clone(), q.clone(), s.clone()));
    }
  return tiledInstances(geo, spots, 48, "forest", true);
}
