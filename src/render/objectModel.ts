// Turns an object's model recipe (data) into triangles. Local space: x = width, y = up, z = depth, front = +z.
import { swatchColor, type ModelPart, type ObjectDef, type ObjSwatch } from "../core/objectDefs";
import { col, MeshBuilder, v3, type V3 } from "./meshBuilder";

export interface ObjPose {
  /** world position of the footprint's min corner (x, floor height, z) before rotation is applied */
  x: number;
  y: number;
  z: number;
  /** quarter turns: 0 = front faces south (+z), 1 = west, 2 = north, 3 = east */
  rot: number;
  /** extra lift (m) applied to every vertex: wall mounting height, counter height */
  lift?: number;
  /** push along the front direction (m), e.g. half a wall's thickness for wall objects */
  push?: number;
}

/** Footprint size in world tiles after rotation. */
export function rotatedSize(def: Pick<ObjectDef, "size">, rot: number): [number, number] {
  return rot % 2 ? [def.size[1], def.size[0]] : [def.size[0], def.size[1]];
}

const DEG = Math.PI / 180;

function eulerRotate(p: V3, c: V3, rot?: [number, number, number]): V3 {
  if (!rot) return p;
  let [x, y, z] = v3.sub(p, c);
  const [ax, ay, az] = rot.map((d) => d * DEG);
  // X
  [y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)];
  // Y
  [x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)];
  // Z
  [x, y] = [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az)];
  return v3.add([x, y, z], c);
}

export function buildObjectModel(mb: MeshBuilder, def: ObjectDef, sw: ObjSwatch, pose: ObjPose, tint?: string): void {
  const [w, d] = def.size;
  const [W, D] = rotatedSize(def, pose.rot);
  const r = ((pose.rot % 4) + 4) % 4;
  const lift = pose.lift ?? 0;
  const front = rotXZ(0, 1, r);
  const push = pose.push ?? 0;
  const cx = pose.x + W / 2 + front[0] * push,
    cz = pose.z + D / 2 + front[1] * push;
  const T = (p: V3): V3 => {
    const [x, z] = rotXZ(p[0] - w / 2, p[2] - d / 2, r);
    return [cx + x, pose.y + lift + p[1], cz + z];
  };
  const Tn = (n: V3): V3 => {
    const [x, z] = rotXZ(n[0], n[2], r);
    return [x, n[1], z];
  };
  for (const part of def.model) {
    const c = col(tint ?? swatchColor(sw, part.m));
    emitPart(mb, part, c, T, Tn);
  }
}

/** Rotate a horizontal vector by r quarter turns: (x, z) -> (-z, x) per turn. */
function rotXZ(x: number, z: number, r: number): [number, number] {
  for (let i = 0; i < r; i++) [x, z] = [-z, x];
  return [x, z];
}

type Col = ReturnType<typeof col>;

function emitPart(mb: MeshBuilder, p: ModelPart, c: Col, T: (p: V3) => V3, Tn: (n: V3) => V3): void {
  const tri = (a: V3, b: V3, cc: V3, out: V3) => mb.triOut(T(a), T(b), T(cc), c, Tn(out));
  const quad = (a: V3, b: V3, cc: V3, dd: V3, out: V3) => {
    tri(a, b, cc, out);
    tri(a, cc, dd, out);
  };
  switch (p.s) {
    case "box":
    case "wedge": {
      const [x0, y0, z0] = p.p.map((v, i) => Math.min(v, p.q[i])) as V3;
      const [x1, y1, z1] = p.p.map((v, i) => Math.max(v, p.q[i])) as V3;
      const ctr: V3 = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
      const R = (v: V3) => eulerRotate(v, ctr, p.rot);
      const out = (a: V3) => v3.sub(a, R(ctr));
      const P = (x: number, y: number, z: number) => R([x, y, z]);
      if (p.s === "box") {
        const faces: [V3, V3, V3, V3][] = [
          [P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)],
          [P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)],
          [P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0)],
          [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)],
          [P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)],
          [P(x1, y0, z0), P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0)],
        ];
        for (const f of faces) {
          const m = v3.mul(v3.add(v3.add(f[0], f[1]), v3.add(f[2], f[3])), 0.25);
          quad(f[0], f[1], f[2], f[3], out(m));
        }
      } else {
        // wedge: full height at the back (z0), sloping to nothing at the front (z1)
        const a = P(x0, y0, z0),
          b = P(x1, y0, z0),
          e = P(x1, y0, z1),
          f = P(x0, y0, z1),
          g = P(x0, y1, z0),
          h = P(x1, y1, z0);
        const mid = (...vs: V3[]) => v3.mul(vs.reduce((s, v) => v3.add(s, v), [0, 0, 0] as V3), 1 / vs.length);
        quad(a, b, e, f, out(mid(a, b, e, f)));
        quad(a, b, h, g, out(mid(a, b, h, g)));
        quad(g, h, e, f, out(mid(g, h, e, f)));
        tri(a, f, g, out(mid(a, f, g)));
        tri(b, e, h, out(mid(b, e, h)));
      }
      return;
    }
    case "cyl": {
      const n = Math.max(3, p.n ?? 10);
      const r2 = p.r2 ?? p.r;
      const axis = p.axis ?? "y";
      const at = (rad: number, t: number, k: number): V3 => {
        const th = (2 * Math.PI * k) / n + Math.PI / 2;
        const u = Math.cos(th) * rad,
          v = Math.sin(th) * rad;
        const [cx, cy, cz] = p.c;
        if (axis === "y") return [cx + u, cy + t, cz + v];
        if (axis === "x") return [cx + t, cy + v, cz + u];
        return [cx + u, cy + v, cz + t];
      };
      const dir: V3 = axis === "y" ? [0, 1, 0] : axis === "x" ? [1, 0, 0] : [0, 0, 1];
      const c0 = p.c,
        c1 = v3.add(p.c, v3.mul(dir, p.h));
      for (let k = 0; k < n; k++) {
        const a = at(p.r, 0, k),
          b = at(p.r, 0, k + 1),
          e = at(r2, p.h, k + 1),
          f = at(r2, p.h, k);
        const m = v3.mul(v3.add(v3.add(a, b), v3.add(e, f)), 0.25);
        const axisPt = v3.add(c0, v3.mul(dir, v3.dot(v3.sub(m, c0), dir)));
        const radial = v3.sub(m, axisPt);
        if (r2 > 0.0001) quad(a, b, e, f, radial);
        else tri(a, b, f, radial);
        tri(c0, a, b, v3.mul(dir, -1));
        if (r2 > 0.0001) tri(c1, f, e, dir);
      }
      return;
    }
    case "sph": {
      const n = Math.max(4, p.n ?? 8);
      const [rx, ry, rz] = typeof p.r === "number" ? [p.r, p.r, p.r] : p.r;
      const rings = p.half ? Math.ceil(n / 2) : n;
      const pt = (i: number, k: number): V3 => {
        const lat = p.half ? (Math.PI / 2) * (i / rings) : Math.PI * (i / rings) - Math.PI / 2;
        const th = (2 * Math.PI * k) / n;
        return [p.c[0] + Math.cos(lat) * Math.cos(th) * rx, p.c[1] + Math.sin(lat) * ry, p.c[2] + Math.cos(lat) * Math.sin(th) * rz];
      };
      for (let i = 0; i < rings; i++)
        for (let k = 0; k < n; k++) {
          const a = pt(i, k),
            b = pt(i, k + 1),
            e = pt(i + 1, k + 1),
            f = pt(i + 1, k);
          const m = v3.mul(v3.add(v3.add(a, b), v3.add(e, f)), 0.25);
          const o = v3.sub(m, p.c);
          if (v3.dot(v3.sub(a, b), v3.sub(a, b)) < 1e-10) tri(a, e, f, o);
          else if (v3.dot(v3.sub(e, f), v3.sub(e, f)) < 1e-10) tri(a, b, e, o);
          else quad(a, b, e, f, o);
        }
      if (p.half) for (let k = 0; k < n; k++) tri(p.c, pt(0, k), pt(0, k + 1), [0, -1, 0]);
      return;
    }
    case "lathe": {
      const n = Math.max(3, p.n ?? 12);
      const pt = (j: number, k: number): V3 => {
        const [rad, y] = p.pts[j];
        const th = (2 * Math.PI * k) / n;
        return [p.c[0] + Math.cos(th) * rad, p.c[1] + y, p.c[2] + Math.sin(th) * rad];
      };
      for (let j = 0; j + 1 < p.pts.length; j++)
        for (let k = 0; k < n; k++) {
          const a = pt(j, k),
            b = pt(j, k + 1),
            e = pt(j + 1, k + 1),
            f = pt(j + 1, k);
          const m = v3.mul(v3.add(v3.add(a, b), v3.add(e, f)), 0.25);
          const o: V3 = [m[0] - p.c[0], 0, m[2] - p.c[2]];
          const ra = p.pts[j][0],
            rb = p.pts[j + 1][0];
          if (ra < 1e-4) tri(a, e, f, o);
          else if (rb < 1e-4) tri(a, b, e, o);
          else quad(a, b, e, f, o);
        }
      const first = p.pts[0],
        last = p.pts[p.pts.length - 1];
      for (let k = 0; k < n; k++) {
        if (first[0] > 1e-4) tri([p.c[0], p.c[1] + first[1], p.c[2]], pt(0, k), pt(0, k + 1), [0, -1, 0]);
        if (last[0] > 1e-4) tri([p.c[0], p.c[1] + last[1], p.c[2]], pt(p.pts.length - 1, k), pt(p.pts.length - 1, k + 1), [0, 1, 0]);
      }
      return;
    }
  }
}
