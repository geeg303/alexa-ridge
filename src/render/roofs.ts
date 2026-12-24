// Roof geometry for the 6 roof types, with banded materials (shingle rows, metal seams, snow).
import * as THREE from "three";
import type { RoofMaterial, Swatch } from "../core/catalog";
import type { Roof } from "../core/roofs";
import { col, MeshBuilder, v3, type V3 } from "./meshBuilder";

type Band = { axis: V3; width: number; colors: (i: number, f: number) => THREE.Color };

/** Clip a convex polygon to a <= dot(p, axis) < b. */
function clip(poly: V3[], axis: V3, a: number, b: number): V3[] {
  const cut = (pts: V3[], keep: (d: number) => boolean, at: number): V3[] => {
    const out: V3[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i],
        q = pts[(i + 1) % pts.length];
      const dp = v3.dot(p, axis),
        dq = v3.dot(q, axis);
      if (keep(dp)) out.push(p);
      if (keep(dp) !== keep(dq)) {
        const t = (at - dp) / (dq - dp);
        out.push(v3.add(p, v3.mul(v3.sub(q, p), t)));
      }
    }
    return out;
  };
  return cut(cut(poly, (d) => d >= a, a), (d) => d <= b, b);
}

/** Convex planar polygon, split into bands along an axis, drawn on both sides (outward = `up`). */
function face(mb: MeshBuilder, poly: V3[], up: V3, band: Band | null, base: THREE.Color, under: THREE.Color): void {
  const fan = (pts: V3[], c: THREE.Color) => {
    for (let i = 1; i + 1 < pts.length; i++) {
      mb.triOut(pts[0], pts[i], pts[i + 1], c, up);
      mb.triOut(pts[0], pts[i], pts[i + 1], under, v3.mul(up, -1));
    }
  };
  if (!band) return fan(poly, base);
  const ds = poly.map((p) => v3.dot(p, band.axis));
  const lo = Math.min(...ds),
    hi = Math.max(...ds);
  let i = 0;
  for (let a = Math.floor(lo / band.width) * band.width; a < hi; a += band.width, i++) {
    const piece = clip(poly, band.axis, a, a + band.width);
    if (piece.length >= 3) fan(piece, band.colors(Math.round(a / band.width), (a - lo) / Math.max(0.001, hi - lo)));
  }
}

export interface RoofLook {
  material: RoofMaterial;
  sw: Swatch;
  gable: THREE.Color; // colour of gable-end walls
  trim: THREE.Color;
  /** M9: summer melts the snow off snow-dusted roofs (the shingle underneath shows) */
  summer?: boolean;
}

export function buildRoof(mb: MeshBuilder, r: Roof, baseY: number, floorY: number, look: RoofLook): void {
  const e = r.eave;
  const alongX = r.ridge === "x";
  // local frame: u along the ridge, v across. (u,v) -> world x/z.
  const X0 = r.x0 - e,
    Z0 = r.y0 - e,
    X1 = r.x1 + e,
    Z1 = r.y1 + e;
  const L = alongX ? X1 - X0 : Z1 - Z0;
  const W = alongX ? Z1 - Z0 : X1 - X0;
  const P = (u: number, v: number, y: number): V3 => (alongX ? [X0 + u, y, Z0 + v] : [X0 + v, y, Z0 + u]);
  const uAxis: V3 = alongX ? [1, 0, 0] : [0, 0, 1];
  const c = col(look.sw.color),
    alt = col(look.sw.alt);
  const under = col("#6d5a49");
  const altD = alt.clone().multiplyScalar(0.82); // summer shingle rows under a snow roof
  const pitch = r.type === "aframe" ? Math.max(50, r.pitch) : r.pitch;
  const t = Math.tan((pitch * Math.PI) / 180);
  const base = r.type === "aframe" ? floorY : baseY;
  const h0 = base - e * t; // eave height (the roof plane passes through the wall top line)

  const band = (slopeAxis: V3): Band | null => {
    switch (look.material.pattern) {
      case "rows":
        return { axis: [0, 1, 0], width: 0.28 * Math.max(0.3, Math.sin((pitch * Math.PI) / 180)), colors: (i) => (i % 2 ? alt : c) };
      case "seams":
        return { axis: uAxis, width: 0.5, colors: () => c };
      case "snow":
        if (look.summer) return { axis: [0, 1, 0], width: 0.28 * Math.max(0.3, Math.sin((pitch * Math.PI) / 180)), colors: (i) => (i % 2 ? alt : altD) };
        return { axis: [0, 1, 0], width: 0.35, colors: (i, f) => (i === 0 || (f < 0.2 && i % 2 === 0) ? alt : c) };
      default:
        void slopeAxis;
        return null;
    }
  };
  const seamRibs = (poly: V3[], up: V3) => {
    if (look.material.pattern !== "seams") return;
    const ds = poly.map((p) => v3.dot(p, uAxis));
    for (let a = Math.ceil(Math.min(...ds) / 0.5) * 0.5; a < Math.max(...ds); a += 0.5) {
      const piece = clip(poly, uAxis, a - 0.025, a + 0.025);
      if (piece.length >= 3) for (let i = 1; i + 1 < piece.length; i++) mb.triOut(...lift(piece[0], piece[i], piece[i + 1], up), alt, up);
    }
  };
  const lift = (a: V3, b: V3, d: V3, up: V3): [V3, V3, V3] => [v3.add(a, v3.mul(up, 0.02)), v3.add(b, v3.mul(up, 0.02)), v3.add(d, v3.mul(up, 0.02))];
  const slope = (poly: V3[]) => {
    const up0 = v3.norm(v3.cross(v3.sub(poly[1], poly[0]), v3.sub(poly[2], poly[0])));
    const up = up0[1] < 0 ? v3.mul(up0, -1) : up0;
    face(mb, poly, up, band(up), c, under);
    seamRibs(poly, up);
  };
  const wallTri = (pts: V3[], out: V3) => {
    for (let i = 1; i + 1 < pts.length; i++) {
      mb.triOut(pts[0], pts[i], pts[i + 1], look.gable, out);
      mb.triOut(pts[0], pts[i], pts[i + 1], look.gable, v3.mul(out, -1));
    }
  };
  const fascia = (a: V3, b: V3) => {
    const d = v3.sub(b, a);
    const len = Math.hypot(d[0], d[1], d[2]);
    if (len < 0.01) return;
    const side = v3.norm(v3.cross(d, [0, 1, 0]));
    mb.box(v3.add(a, [0, -0.12, 0]), d, [0, 0.14, 0], v3.mul(side, 0.06), look.trim);
  };

  switch (r.type) {
    case "gable":
    case "aframe": {
      const hr = h0 + (W / 2) * t;
      slope([P(0, 0, h0), P(L, 0, h0), P(L, W / 2, hr), P(0, W / 2, hr)]);
      slope([P(0, W, h0), P(L, W, h0), P(L, W / 2, hr), P(0, W / 2, hr)]);
      // gable-end walls sit in the wall planes (u = e and u = L - e), from the wall top up to the roof
      for (const u of [e, L - e]) {
        const inset = e; // the wall line is e inside the eave on the v axis too
        const yTop = hr;
        wallTri([P(u, inset, base), P(u, W - inset, base), P(u, W / 2, yTop - 0.02)], uAxis);
      }
      fascia(P(0, 0, h0), P(L, 0, h0));
      fascia(P(0, W, h0), P(L, W, h0));
      fascia(P(0, 0, h0), P(0, W / 2, hr));
      fascia(P(0, W, h0), P(0, W / 2, hr));
      fascia(P(L, 0, h0), P(L, W / 2, hr));
      fascia(P(L, W, h0), P(L, W / 2, hr));
      break;
    }
    case "hip": {
      const h = Math.min(W, L) / 2;
      const hr = h0 + h * t;
      if (L >= W) {
        slope([P(0, 0, h0), P(L, 0, h0), P(L - h, W / 2, hr), P(h, W / 2, hr)]);
        slope([P(0, W, h0), P(L, W, h0), P(L - h, W / 2, hr), P(h, W / 2, hr)]);
        slope([P(0, 0, h0), P(0, W, h0), P(h, W / 2, hr)]);
        slope([P(L, 0, h0), P(L, W, h0), P(L - h, W / 2, hr)]);
      } else {
        slope([P(0, 0, h0), P(0, W, h0), P(h, W - h, hr), P(h, h, hr)]);
        slope([P(L, 0, h0), P(L, W, h0), P(L - h, W - h, hr), P(L - h, h, hr)]);
        slope([P(0, 0, h0), P(L, 0, h0), P(L / 2, h, hr)]);
        slope([P(0, W, h0), P(L, W, h0), P(L / 2, W - h, hr)]);
      }
      fascia(P(0, 0, h0), P(L, 0, h0));
      fascia(P(L, 0, h0), P(L, W, h0));
      fascia(P(L, W, h0), P(0, W, h0));
      fascia(P(0, W, h0), P(0, 0, h0));
      break;
    }
    case "mansard": {
      const d = Math.min(W, L) * 0.2;
      const steep = Math.tan((72 * Math.PI) / 180);
      const h1 = h0 + d * steep * 0.55;
      const ring = [P(0, 0, h0), P(L, 0, h0), P(L, W, h0), P(0, W, h0)];
      const inner = [P(d, d, h1), P(L - d, d, h1), P(L - d, W - d, h1), P(d, W - d, h1)];
      for (let i = 0; i < 4; i++) slope([ring[i], ring[(i + 1) % 4], inner[(i + 1) % 4], inner[i]]);
      // shallow hip on top of the inner rectangle
      const Li = L - 2 * d,
        Wi = W - 2 * d;
      const h = Math.min(Li, Wi) / 2;
      const hr = h1 + h * t * 0.6;
      if (Li >= Wi) {
        slope([inner[0], inner[1], P(L - d - h, W / 2, hr), P(d + h, W / 2, hr)]);
        slope([inner[3], inner[2], P(L - d - h, W / 2, hr), P(d + h, W / 2, hr)]);
        slope([inner[0], inner[3], P(d + h, W / 2, hr)]);
        slope([inner[1], inner[2], P(L - d - h, W / 2, hr)]);
      } else {
        slope([inner[0], inner[3], P(L / 2, W - d - h, hr), P(L / 2, d + h, hr)]);
        slope([inner[1], inner[2], P(L / 2, W - d - h, hr), P(L / 2, d + h, hr)]);
        slope([inner[0], inner[1], P(L / 2, d + h, hr)]);
        slope([inner[3], inner[2], P(L / 2, W - d - h, hr)]);
      }
      for (let i = 0; i < 4; i++) fascia(ring[i], ring[(i + 1) % 4]);
      break;
    }
    case "shed": {
      const hi = h0 + W * t;
      slope([P(0, 0, h0), P(L, 0, h0), P(L, W, hi), P(0, W, hi)]);
      const wallHi = base + (W - e) * t;
      for (const u of [e, L - e]) wallTri([P(u, e, base), P(u, W - e, base), P(u, W - e, wallHi), P(u, e, base + 0.001)], uAxis);
      wallTri([P(e, W - e, base), P(L - e, W - e, base), P(L - e, W - e, wallHi), P(e, W - e, wallHi)], alongX ? [0, 0, 1] : [1, 0, 0]);
      fascia(P(0, 0, h0), P(L, 0, h0));
      fascia(P(0, W, hi), P(L, W, hi));
      break;
    }
    case "flat": {
      const y = baseY + 0.25;
      face(mb, [P(0, 0, y), P(L, 0, y), P(L, W, y), P(0, W, y)], [0, 1, 0], null, c, under);
      // parapet lip + edge
      const lip = (a: V3, b: V3) => {
        const d = v3.sub(b, a);
        const len = Math.hypot(d[0], d[2]);
        const n: V3 = [d[2] / len, 0, -d[0] / len];
        mb.box(v3.add(a, [0, -0.25, 0]), d, [0, 0.55, 0], v3.mul(n, 0.15), look.trim, alt);
      };
      const pts = [P(0, 0, y), P(L, 0, y), P(L, W, y), P(0, W, y)];
      for (let i = 0; i < 4; i++) lip(pts[i], pts[(i + 1) % 4]);
      break;
    }
  }
}
