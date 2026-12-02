// Mountain rendering: the 4 m heightmap mesh (snow, rock on steep faces), its pine forest (cleared along trails and lift
// lines), trails with rating-coloured edges, signs and snow guns, and lifts with stations, towers, cable and carriers.
import * as THREE from "three";
import type { LiftDef } from "../core/catalog";
import { cableHeightAt, liftStats, liftSupports, lineGround, type Lift } from "../core/lifts";
import { CELL, MX0, MZ0, slopeOf } from "../core/mountain";
import { fbm, mulberry32 } from "../core/rng";
import { clearedAt, samplePolyline, trailStats, type P2, type Trail } from "../core/trails";
import type { World } from "../core/world";
import { col, MeshBuilder, type V3 } from "./meshBuilder";
import { lowPineGeometry, tiledInstances } from "./scenery";

export function buildMountainMesh(world: World): THREE.Group {
  const m = world.mountain;
  const n = m.w + 1;
  const pos = new Float32Array(n * (m.h + 1) * 3);
  const clr = new Float32Array(n * (m.h + 1) * 3);
  const snow = col("#f6f8fc"),
    snowB = col("#e3ebf5"),
    rock = col("#8a8682"),
    rockD = col("#6d6965"),
    under = col("#dfe7e2"); // snow under the trees, a touch green-grey
  const c = new THREE.Color();
  const h = (x: number, z: number) => m.heightAt(x, z);
  for (let j = 0; j <= m.h; j++)
    for (let i = 0; i <= m.w; i++) {
      const k = j * n + i;
      const x = MX0 + i * CELL,
        z = MZ0 + j * CELL;
      pos[k * 3] = x;
      pos[k * 3 + 1] = m.heights[k];
      pos[k * 3 + 2] = z;
      const s = slopeOf(h, x, z);
      c.copy(snow).lerp(snowB, fbm(x / 40, z / 40, world.seed + 3, 2));
      c.lerp(under, Math.min(1, m.treeAt(Math.min(x, MX0 + m.w * CELL - 1), Math.min(z, -1)) * 0.6));
      if (s > 34) c.lerp(s > 46 ? rockD : rock, Math.min(0.75, (s - 34) / 16)); // snow-dusted rock on steep faces
      clr[k * 3] = c.r;
      clr[k * 3 + 1] = c.g;
      clr[k * 3 + 2] = c.b;
    }
  // 32 x 32-cell chunks so the renderer can skip the parts that are off screen
  const group = new THREE.Group();
  group.name = "mountain";
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const CH = 32;
  for (let j0 = 0; j0 < m.h; j0 += CH)
    for (let i0 = 0; i0 < m.w; i0 += CH) {
      const i1 = Math.min(m.w, i0 + CH),
        j1 = Math.min(m.h, j0 + CH);
      const cw = i1 - i0 + 1;
      const P = new Float32Array(cw * (j1 - j0 + 1) * 3),
        C = new Float32Array(cw * (j1 - j0 + 1) * 3);
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const src = (j * n + i) * 3,
            dst = ((j - j0) * cw + (i - i0)) * 3;
          for (let k = 0; k < 3; k++) {
            P[dst + k] = pos[src + k];
            C[dst + k] = clr[src + k];
          }
        }
      const idx: number[] = [];
      for (let j = 0; j < j1 - j0; j++)
        for (let i = 0; i < i1 - i0; i++) {
          const a = j * cw + i,
            b = a + 1,
            d = a + cw,
            e = d + 1;
          idx.push(a, d, b, b, d, e);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(P, 3));
      g.setAttribute("color", new THREE.BufferAttribute(C, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.computeBoundingBox();
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, mat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  return group;
}

/** Pines on the mountain where the density map says so, skipping cleared trails and lift lines. */
export function buildMountainForest(world: World): THREE.Group {
  const m = world.mountain;
  const rnd = mulberry32(world.seed + 911);
  const mats: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion(),
    s = new THREE.Vector3(),
    p = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0);
  // bounding boxes so most points skip the corridor test
  const boxes = [
    ...[...world.trails.values()].filter((t) => !t.glade).map((t) => box(t.points, t.width / 2 + 2)),
    ...[...world.lifts.values()].map((l) => box([l.base, l.top], 10)),
  ];
  const step = 5;
  for (let z = MZ0 + 2; z < -2; z += step)
    for (let x = MX0 + 2; x < MX0 + m.w * CELL - 2; x += step) {
      const fx = x + rnd() * step,
        fz = z + rnd() * step;
      const d = m.treeAt(fx, fz);
      if (rnd() > d * 0.6) continue;
      const pt = { x: fx, z: fz };
      if (boxes.some((b) => fx >= b.x0 && fx <= b.x1 && fz >= b.z0 && fz <= b.z1) && clearedAt(world, pt)) continue;
      const k = 0.8 + rnd() * 0.9;
      p.set(fx, m.heightAt(fx, fz) - 0.2, fz);
      q.setFromAxisAngle(up, rnd() * Math.PI * 2);
      s.set(k, k * (0.9 + rnd() * 0.4), k);
      mats.push(new THREE.Matrix4().compose(p.clone(), q.clone(), s.clone()));
    }
  // thousands of distant trees: no shadows (they would double the cost), tiled so off-screen ones are skipped
  return tiledInstances(lowPineGeometry(), mats, 96, "mountain-forest", false);
}

function box(pts: P2[], pad: number) {
  return {
    x0: Math.min(...pts.map((p) => p.x)) - pad,
    x1: Math.max(...pts.map((p) => p.x)) + pad,
    z0: Math.min(...pts.map((p) => p.z)) - pad,
    z1: Math.max(...pts.map((p) => p.z)) + pad,
  };
}

// ------------------------------------------------------------------ trails

const LIFT = 0.35; // trail ribbon above the terrain

/** One trail as a ribbon draped over the terrain: groomed corduroy in the middle, rating colour along the edges. */
export function buildTrail(mb: MeshBuilder, world: World, t: Pick<Trail, "points" | "width" | "groom" | "snow" | "glade" | "rating">, opts: { ghost?: string } = {}): void {
  const st = trailStats(world, { ...t });
  const rating = world.catalog.rating(st.rating);
  const h = (x: number, z: number) => world.heightAt(x, z) + LIFT;
  const S = samplePolyline(t.points, 3);
  const half = t.width / 2;
  const base = col(opts.ghost ?? (t.glade ? "#e6ede8" : "#f2f5f9"));
  const cord = col(opts.ghost ?? "#e2e8f0");
  const edge = col(opts.ghost ?? (rating.id === "green" ? "#4bb36a" : rating.id === "blue" ? "#3b82d6" : "#3a3a40"));
  const ew = Math.min(1.4, t.width * 0.12);
  // a smooth perpendicular at every sample (from its neighbours), so the ribbon never twists at a bend
  const N = S.map((_, i) => {
    const p = S[Math.max(0, i - 1)],
      q = S[Math.min(S.length - 1, i + 1)];
    const dx = q.x - p.x,
      dz = q.z - p.z;
    const L = Math.hypot(dx, dz) || 1;
    return { x: -dz / L, z: dx / L };
  });
  for (let i = 1; i < S.length; i++) {
    const a = S[i - 1],
      b = S[i];
    const na = N[i - 1],
      nb = N[i];
    // edges sit a little lower than the body, so where two trails meet the bodies cover each other's edges
    const strip = (o0: number, o1: number, c: THREE.Color, up: number) => {
      const P = (s: typeof a, nn: { x: number; z: number }, o: number): V3 => [s.x + nn.x * o, h(s.x + nn.x * o, s.z + nn.z * o) + up, s.z + nn.z * o];
      mb.quad(P(a, na, o0), P(b, nb, o0), P(b, nb, o1), P(a, na, o1), c, [0, 1, 0]);
    };
    strip(-half, -half + ew, edge, 0);
    strip(half - ew, half, edge, 0);
    if (t.groom && !opts.ghost) {
      // corduroy: alternating lanes along the trail
      const lanes = Math.max(2, Math.round((t.width - 2 * ew) / 2));
      const w = (t.width - 2 * ew) / lanes;
      for (let k = 0; k < lanes; k++) strip(-half + ew + k * w, -half + ew + (k + 1) * w, k % 2 ? cord : base, 0.2);
    } else strip(-half + ew, half - ew, base, 0.2);
  }
  if (opts.ghost) return;
  // trail sign at the top: post + board with the rating symbol
  const top = S[0];
  const side = { x: -top.dz * (half + 1.5), z: top.dx * (half + 1.5) };
  const sx = top.x + side.x,
    sz = top.z + side.z;
  const gy = world.heightAt(sx, sz);
  mb.aabb([sx - 0.08, gy, sz - 0.08], [sx + 0.08, gy + 2.4, sz + 0.08], col("#6b4a2b"));
  mb.aabb([sx - 0.6, gy + 1.6, sz - 0.05], [sx + 0.6, gy + 2.5, sz + 0.05], col("#f4f1ea"));
  const sym = col(rating.color);
  const cy = gy + 2.05;
  const symbol = (ox: number, kind: string) => {
    const r = 0.28;
    if (kind === "circle") mb.disc([sx + ox, cy, sz + 0.06], [1, 0, 0], [0, 1, 0], [0, 0, 1], r, 0, 0.01, false, sym, 12);
    else if (kind === "square") mb.aabb([sx + ox - r, cy - r, sz + 0.05], [sx + ox + r, cy + r, sz + 0.07], sym);
    else {
      const p0: V3 = [sx + ox, cy + r * 1.2, sz + 0.07],
        p1: V3 = [sx + ox + r, cy, sz + 0.07],
        p2: V3 = [sx + ox, cy - r * 1.2, sz + 0.07],
        p3: V3 = [sx + ox - r, cy, sz + 0.07];
      mb.quad(p0, p1, p2, p3, sym, [0, 0, 1]);
      mb.quad(p3, p2, p1, p0, sym, [0, 0, -1]);
    }
  };
  if (rating.sign === "double-diamond") (symbol(-0.3, "diamond"), symbol(0.3, "diamond"));
  else symbol(0, rating.sign);
  // snow guns along one edge
  if (t.snow) {
    const sp = world.catalog.trails.costs.snowGunSpacing;
    for (const g of samplePolyline(t.points, sp).slice(1)) {
      const gx = g.x - g.dz * (half + 0.8),
        gz = g.z + g.dx * (half + 0.8);
      const y = world.heightAt(gx, gz);
      mb.aabb([gx - 0.07, y, gz - 0.07], [gx + 0.07, y + 3.2, gz + 0.07], col("#9aa1a8"));
      mb.box([gx - 0.25, y + 3.0, gz - 0.25], [0.5, 0, 0], [0, 0.5, 0], [0, 0, 0.8], col("#e8c22e"));
    }
  }
}

// ------------------------------------------------------------------ lifts

/** A lift: two stations, towers with cross-arms, the cable loop and evenly spaced carriers. */
/** Moving carriers: two meshes (up line, down line) built one spacing short, slid along `dir` by 0..spacing each frame. */
export interface CarrierLines {
  up: MeshBuilder;
  down: MeshBuilder;
  spacing: number;
  /** world movement per metre of travel up the line (horizontal unit vector plus average cable rise) */
  dir: [number, number, number];
  /** metres of cable per metre of horizontal travel */
  slope: number;
}

export function buildLift(mb: MeshBuilder, world: World, l: Pick<Lift, "def" | "base" | "top" | "towers">, opts: { ghost?: string; movers?: CarrierLines } = {}): void {
  const def = world.catalog.lift(l.def);
  const { ground, length, dx, dz } = lineGround(world, l.base, l.top);
  const C = def.colors;
  const g = opts.ghost;
  const cStation = col(g ?? C.station),
    cRoof = col(g ?? "#3a3d42"),
    cTower = col(g ?? C.tower),
    cCable = col(g ?? C.cable),
    cCar = col(g ?? C.carrier);
  const px = -dz,
    pz = dx; // across the line
  const at = (d: number, off: number, y: number): V3 => [l.base.x + dx * d + px * off, y, l.base.z + dz * d + pz * off];
  if (def.kind === "carpet") {
    // a belt on the ground with low side walls and a little shelter at the bottom
    for (let d = 0; d < length; d += 2) {
      const d1 = Math.min(length, d + 2);
      mb.quad(at(d, -0.6, ground(d) + 0.25), at(d1, -0.6, ground(d1) + 0.25), at(d1, 0.6, ground(d1) + 0.25), at(d, 0.6, ground(d) + 0.25), cCar, [0, 1, 0]);
      for (const s of [-0.75, 0.75]) mb.quad(at(d, s, ground(d)), at(d1, s, ground(d1)), at(d1, s, ground(d1) + 0.55), at(d, s, ground(d) + 0.55), cStation, [px * s, 0, pz * s]);
    }
    station(mb, at, ground, 0, def, cStation, cRoof, -1);
    return;
  }
  const [sw, sd] = def.station;
  station(mb, at, ground, 0, def, cStation, cRoof, -1);
  station(mb, at, ground, length, def, cStation, cRoof, 1);
  const sup = liftSupports(ground, length, l.towers, def);
  const arm = def.kind === "surface" ? 1.2 : Math.min(sw * 0.35, 2.6);
  for (const t of l.towers) {
    const y0 = ground(t.d),
      y1 = y0 + t.h;
    const w = def.kind === "gondola" ? 0.5 : 0.32;
    mb.box(at(t.d, -w / 2, y0), [dx * w, 0, dz * w], [0, y1 - y0 + 0.4, 0], [px * w, 0, pz * w], cTower);
    mb.box(at(t.d - 0.15, -arm - 0.2, y1 + 0.1), [dx * 0.3, 0, dz * 0.3], [0, 0.3, 0], [px * (2 * arm + 0.4), 0, pz * (2 * arm + 0.4)], cTower);
  }
  // cable: up line on one side, down line on the other, between supports
  for (const side of [-arm, arm]) {
    for (let i = 1; i < sup.length; i++) {
      const a = sup[i - 1],
        b = sup[i];
      mb.box(at(a.d, side - 0.05, a.y), [dx * (b.d - a.d), b.y - a.y, dz * (b.d - a.d)], [0, 0.1, 0], [px * 0.1, 0, pz * 0.1], cCable);
    }
  }
  if (opts.ghost) return;
  // carriers
  const st = liftStats(world, def, l.base, l.top, l.towers);
  const spacing = Math.max(def.kind === "surface" ? 8 : 10, st.carrierSpacing * (length / st.slopeLength));
  const mv = opts.movers;
  if (mv) {
    const rise = (sup[sup.length - 1].y - sup[0].y) / Math.max(1, length);
    mv.spacing = spacing;
    mv.dir = [dx, rise, dz];
    mv.slope = st.slopeLength / Math.max(1, length);
  }
  let k = 0;
  for (let d = sd / 2 + spacing / 2; d < length - sd / 2; d += spacing, k++) {
    for (const side of [-arm, arm]) {
      // moving: the up line slides forward by up to one spacing, the down line backward, so skip the end one each
      if (mv && side < 0 && d + spacing >= length - sd / 2) continue;
      if (mv && side > 0 && d - spacing < sd / 2) continue;
      const y = cableHeightAt(sup, d);
      carrier(mv ? (side < 0 ? mv.up : mv.down) : mb, def, at, d, side, y, cCar, cTower, dx, dz, px, pz, (k + (side > 0 ? 1 : 0)) % 2 === 0);
    }
  }
}

type At = (d: number, off: number, y: number) => V3;

function station(mb: MeshBuilder, at: At, ground: (d: number) => number, d: number, def: LiftDef, c: THREE.Color, roof: THREE.Color, dir: 1 | -1): void {
  const [sw, sd] = def.kind === "carpet" ? [2.5, 3] : def.station;
  const d0 = dir < 0 ? d - sd : d,
    y = Math.min(ground(Math.max(0, d0)), ground(d0 + sd), ground(d)) - 0.2;
  const hgt = def.kind === "gondola" ? 7 : def.kind === "carpet" ? 2.6 : 5;
  const o = at(d0, -sw / 2, y);
  const u = sub(at(d0 + sd, -sw / 2, y), o),
    w = sub(at(d0, sw / 2, y), o);
  // base platform + a smaller drive house, open bay where riders load
  mb.box(o, u, [0, 0.6, 0], w, c);
  const hx = 0.35;
  const ho = add(o, mul(w, 0.5 - hx));
  mb.box(add(ho, [0, 0.6, 0]), u, [0, hgt - 0.6, 0], mul(w, 2 * hx), c);
  // roof slab overhanging
  const ro = add(o, [-u[0] * 0.05 - w[0] * 0.05, hgt, -u[2] * 0.05 - w[2] * 0.05]);
  mb.box(ro, mul(u, 1.1), [0, 0.35, 0], mul(w, 1.1), roof);
  // bullwheel
  const cx = add(o, add(mul(u, dir < 0 ? 0.15 : 0.85), mul(w, 0.5)));
  mb.disc(add(cx, [0, hgt - 0.5, 0]), [1, 0, 0], [0, 0, 1], [0, 1, 0], Math.min(sw * 0.38, 2.6), 0, 0.25, false, col("#55595e"), 16);
}

function carrier(mb: MeshBuilder, def: LiftDef, at: At, d: number, side: number, y: number, c: THREE.Color, metal: THREE.Color, dx: number, dz: number, px: number, pz: number, up: boolean): void {
  const p = at(d, side, y);
  if (def.kind === "surface") {
    // a T-bar: spring box on the cable, a pole down, the T at hip height
    mb.box([p[0] - 0.1, p[1] - 2.4, p[2] - 0.1], [0.2, 0, 0], [0, 2.4, 0], [0, 0, 0.2], metal);
    mb.box([p[0] - px * 0.5, p[1] - 2.6, p[2] - pz * 0.5], [px * 1.0, 0, pz * 1.0], [0, 0.12, 0], [dx * 0.12, 0, dz * 0.12], c);
    return;
  }
  const hang = def.kind === "gondola" ? 2.6 : 2.2;
  mb.box([p[0] - 0.04, p[1] - hang, p[2] - 0.04], [0.08, 0, 0], [0, hang, 0], [0, 0, 0.08], metal);
  if (def.kind === "gondola") {
    const s = 1.1;
    mb.box([p[0] - px * s - dx * s, p[1] - hang - 2.0, p[2] - pz * s - dz * s], [px * 2 * s, 0, pz * 2 * s], [0, 2.0, 0], [dx * 2 * s, 0, dz * 2 * s], c, col("#dfe6ee"));
    mb.box([p[0] - px * (s + 0.01) - dx * s * 0.6, p[1] - hang - 1.2, p[2] - pz * (s + 0.01) - dz * s * 0.6], [px * 2 * (s + 0.01), 0, pz * 2 * (s + 0.01)], [0, 0.7, 0], [dx * 1.2 * s, 0, dz * 1.2 * s], col("#9fc3dc"));
    return;
  }
  // chair: seat + back, width by seats
  const w = 0.5 * def.seats;
  const face = up ? 1 : -1;
  const so: V3 = [p[0] - px * w / 2, p[1] - hang, p[2] - pz * w / 2];
  mb.box(so, [px * w, 0, pz * w], [0, 0.1, 0], [dx * 0.55 * face, 0, dz * 0.55 * face], c);
  mb.box(so, [px * w, 0, pz * w], [0, 0.6, 0], [-dx * 0.08 * face, 0, -dz * 0.08 * face], c);
  if (def.seats >= 6) mb.box([so[0], so[1] + 0.9, so[2]], [px * w, 0, pz * w], [0, 0.08, 0], [dx * 0.7 * face, 0, dz * 0.7 * face], col("#9fc3dc"));
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
