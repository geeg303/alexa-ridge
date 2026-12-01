// Builds flat-shaded, vertex-coloured, non-indexed geometry from simple primitives.
import * as THREE from "three";

export type V3 = [number, number, number];

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const v3 = { add, mul, sub, cross, dot, norm };

const colorCache = new Map<string, THREE.Color>();
export function col(hex: string): THREE.Color {
  let c = colorCache.get(hex);
  if (!c) {
    c = new THREE.Color(hex);
    colorCache.set(hex, c);
  }
  return c;
}

export class MeshBuilder {
  pos: number[] = [];
  nrm: number[] = [];
  clr: number[] = [];

  tri(a: V3, b: V3, c: V3, color: THREE.Color, shade = 1): void {
    const n = norm(cross(sub(b, a), sub(c, a)));
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nrm.push(n[0], n[1], n[2]);
      this.clr.push(color.r * shade, color.g * shade, color.b * shade);
    }
  }

  /** Triangle whose normal is flipped to point along `out`. */
  triOut(a: V3, b: V3, c: V3, color: THREE.Color, out: V3): void {
    if (dot(cross(sub(b, a), sub(c, a)), out) < 0) this.tri(a, c, b, color);
    else this.tri(a, b, c, color);
  }

  /** Quad a,b,c,d in order; flips winding if needed so the normal points along `out` (if given). */
  quad(a: V3, b: V3, c: V3, d: V3, color: THREE.Color, out?: V3, shade = 1): void {
    if (out) {
      const n = cross(sub(b, a), sub(c, a));
      if (dot(n, out) < 0) [b, d] = [d, b];
    }
    this.tri(a, b, c, color, shade);
    this.tri(a, c, d, color, shade);
  }

  /** Box spanned by origin o + s*u + t*v + r*w for s,t,r in [0,1]. topColor for the +v face. */
  box(o: V3, u: V3, v: V3, w: V3, color: THREE.Color, topColor?: THREE.Color, w0Color?: THREE.Color, w1Color?: THREE.Color): void {
    const c = add(o, mul(add(add(u, v), w), 0.5));
    const p = (s: number, t: number, r: number) => add(add(add(o, mul(u, s)), mul(v, t)), mul(w, r));
    const face = (a: V3, b: V3, cc: V3, d: V3, colr: THREE.Color) => {
      const mid = mul(add(add(a, b), add(cc, d)), 0.25);
      this.quad(a, b, cc, d, colr, sub(mid, c));
    };
    face(p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1), color); // bottom
    face(p(0, 1, 0), p(1, 1, 0), p(1, 1, 1), p(0, 1, 1), topColor ?? color); // top
    face(p(0, 0, 0), p(1, 0, 0), p(1, 1, 0), p(0, 1, 0), w0Color ?? color);
    face(p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1), w1Color ?? color);
    face(p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0), color);
    face(p(1, 0, 0), p(1, 0, 1), p(1, 1, 1), p(1, 1, 0), color);
  }

  /** Axis-aligned box from min to max corner. */
  aabb(min: V3, max: V3, color: THREE.Color, topColor?: THREE.Color): void {
    this.box(min, [max[0] - min[0], 0, 0], [0, max[1] - min[1], 0], [0, 0, max[2] - min[2]], color, topColor);
  }

  /** A disc prism: centre c, in-plane axes ax (along) and ay (up), thickness along n from z0 to z1. */
  disc(c: V3, ax: V3, ay: V3, n: V3, r: number, z0: number, z1: number, half: boolean, color: THREE.Color, seg = 16): void {
    const a0 = 0,
      a1 = half ? Math.PI : Math.PI * 2;
    const pts: V3[] = [];
    for (let i = 0; i <= seg; i++) {
      const t = a0 + ((a1 - a0) * i) / seg;
      pts.push(add(c, add(mul(ax, Math.cos(t) * r), mul(ay, Math.sin(t) * r))));
    }
    const f = (p: V3) => add(p, mul(n, z1));
    const b = (p: V3) => add(p, mul(n, z0));
    const cf = f(c),
      cb = b(c);
    for (let i = 0; i < seg; i++) {
      const p = pts[i],
        q = pts[i + 1];
      this.triOut(f(p), f(q), cf, color, n);
      this.triOut(b(p), b(q), cb, color, mul(n, -1));
      const mid = mul(add(p, q), 0.5);
      this.quad(f(p), f(q), b(q), b(p), color, sub(mid, c));
    }
    if (half) this.quad(f(pts[0]), f(pts[seg]), b(pts[seg]), b(pts[0]), color, mul(ay, -1));
  }

  get empty(): boolean {
    return this.pos.length === 0;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.clr, 3));
    g.computeBoundingSphere();
    return g;
  }
}
