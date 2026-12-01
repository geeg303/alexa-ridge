// Village terrain mesh, mountain backdrop and pine forest (all procedural).
import * as THREE from "three";
import { fbm, mulberry32 } from "../core/rng";
import { GROUND, type Terrain } from "../core/terrain";
import type { World } from "../core/world";
import { col, MeshBuilder } from "./meshBuilder";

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
  const c = new THREE.Color();
  for (let y = Y0; y <= Y1; y++)
    for (let x = X0; x <= X1; x++) {
      const i = y * n + x;
      pos.setXYZ(i, x, t.h(x, y), y);
      const g = ground[t.groundAt(Math.min(x, t.size - 1), Math.min(y, t.size - 1))] ?? ground[0];
      c.copy(col(g.color)).lerp(col(g.alt), fbm(x / 6, y / 6, world.seed + 9, 2));
      clr.setXYZ(i, c.r, c.g, c.b);
    }
  pos.needsUpdate = true;
  clr.needsUpdate = true;
  m.geometry.computeVertexNormals();
  m.geometry.computeBoundingSphere();
  m.geometry.computeBoundingBox();
}

/** Height of the land outside the 256 m village square: valley walls all round and the big mountain to the north. */
export function outerHeight(t: Terrain, x: number, z: number, seed: number): number {
  const size = t.size;
  const cx = Math.max(0, Math.min(size, x)),
    cz = Math.max(0, Math.min(size, z));
  const base = t.heightAt(cx, cz);
  const d = Math.hypot(x - cx, z - cz);
  const ramp = 70 * Math.pow(d / 256, 1.2) + fbm(x / 60, z / 60, seed + 31, 3) * 30 * Math.min(1, d / 64);
  let h = base + ramp;
  if (z < 0) {
    const north = -z;
    const rise = Math.pow(Math.min(1, north / 450), 1.4);
    const peak = Math.exp(-Math.pow((x - size * 0.55) / 260, 2)) * 520 + Math.exp(-Math.pow((x + 80) / 160, 2)) * 300 + Math.exp(-Math.pow((x - size - 120) / 180, 2)) * 340;
    const ridges = fbm(x / 90, z / 90, seed + 77, 5) * 160;
    h += (peak + ridges) * rise;
  }
  return h;
}

/** Mountain range to the north + valley walls around the village (decorative until Mountain mode in M5). */
export function buildSurroundings(t: Terrain, seed: number): THREE.Mesh {
  const mb = new MeshBuilder();
  const size = t.size;
  const rock = col("#7d7a78"),
    rockD = col("#64605d"),
    snow = col("#f7f9fd"),
    snowB = col("#dce6f2"),
    forest = col("#2f4a35");
  const shade = (a: number[], b: number[], c: number[]) => {
    const h = (a[1] + b[1] + c[1]) / 3;
    const nx = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    const steep = 1 - Math.abs(nx.y);
    const mx = (a[0] + b[0] + c[0]) / 3,
      mz = (a[2] + b[2] + c[2]) / 3;
    if (steep > 0.6) return h > 220 ? rock : rockD;
    if (h < 320 && fbm(mx / 70, mz / 70, seed + 13, 3) > 0.56) return forest; // tree-line patches
    return h > 160 ? snow : snowB;
  };
  const P = (x: number, z: number): [number, number, number] => [x, outerHeight(t, x, z, seed), z];
  const grid = (x0: number, x1: number, z0: number, z1: number, step: number, skipInside: boolean) => {
    for (let z = z0; z < z1; z += step)
      for (let x = x0; x < x1; x += step) {
        if (skipInside && x >= 0 && x + step <= size && z >= 0 && z + step <= size) continue;
        const a = P(x, z),
          b = P(x + step, z),
          c = P(x, z + step),
          d = P(x + step, z + step);
        mb.triOut(a, c, b, shade(a, c, b), [0, 1, 0]);
        mb.triOut(b, c, d, shade(b, c, d), [0, 1, 0]);
      }
  };
  grid(-256, size + 256, -768, 0, 16, false); // mountain to the north
  grid(-256, size + 256, 0, size + 256, 16, true); // valley walls around the village
  const m = new THREE.Mesh(mb.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.name = "surroundings";
  m.receiveShadow = true;
  return m;
}

/** Instanced pines on open snow (not on lots or streets). */
export function buildForest(world: World): THREE.InstancedMesh {
  const t = world.terrain;
  const mb = new MeshBuilder();
  const trunk = col("#5b3a24"),
    g1 = col("#2f5a3c"),
    g2 = col("#3b6b48"),
    sn = col("#eef3f8");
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
      mb.triOut(mid0, mid1, top, capSnow ? sn : c, [Math.cos(a0) + Math.cos(a1), 1, Math.sin(a0) + Math.sin(a1)]);
      mb.triOut(p0, p1, [0, y, 0], c, [0, -1, 0]);
    }
  };
  cone(0.8, 1.6, 2.6, g1, false);
  cone(2.3, 1.25, 2.4, g2, false);
  cone(3.7, 0.9, 2.3, g1, true);
  const geo = mb.geometry();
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
      const dens = fbm(fx / 30, fy / 30, world.seed + 5, 3);
      if (rnd() > (dens - 0.42) * 2.2) continue;
      const k = 0.7 + rnd() * 0.8;
      p.set(fx, t.heightAt(fx, fy) - 0.1, fy);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
      s.set(k, k * (0.9 + rnd() * 0.3), k);
      spots.push(new THREE.Matrix4().compose(p.clone(), q.clone(), s.clone()));
    }
  const inst = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), spots.length);
  spots.forEach((m, i) => inst.setMatrixAt(i, m));
  inst.castShadow = true;
  inst.name = "forest";
  return inst;
}
