// Staircase / spiral stair / elevator geometry.
import type { StairDef } from "../core/catalog";
import { FWD, RIGHT, type Stair } from "../core/stairs";
import { LEVEL_HEIGHT } from "../core/types";
import { col, MeshBuilder, v3, type V3 } from "./meshBuilder";

export function buildStair(mb: MeshBuilder, s: Stair, def: StairDef, baseY: number): void {
  const [w, d] = def.footprint;
  const f: V3 = [FWD[s.dir][0], 0, FWD[s.dir][1]];
  const r: V3 = [RIGHT[s.dir][0], 0, RIGHT[s.dir][1]];
  // origin = the outer corner of the bottom-left tile (the corner opposite the climb direction, on the left)
  const tileC: V3 = [s.x + 0.5, baseY, s.y + 0.5];
  const o = v3.add(v3.add(tileC, v3.mul(f, -0.5)), v3.mul(r, -0.5));
  const tread = col(def.colors.tread),
    str = col(def.colors.stringer),
    rail = col(def.colors.rail);
  const H = LEVEL_HEIGHT;

  if (def.kind === "straight") {
    const n = 14;
    const run = d / n,
      rise = H / n;
    for (let i = 0; i < n; i++) {
      const p = v3.add(v3.add(o, v3.mul(f, i * run)), [0, i * rise, 0]);
      mb.box(v3.add(p, v3.mul(r, 0.04)), v3.mul(f, run), [0, rise, 0], v3.mul(r, w - 0.08), str, tread);
    }
    // side stringers: sloped slabs
    for (const side of [0, w - 0.06]) {
      const a = v3.add(o, v3.mul(r, side));
      const top = v3.add(a, v3.add(v3.mul(f, d), [0, H, 0]));
      mb.quad(a, v3.add(a, v3.mul(f, d)), v3.add(top, [0, 0.25, 0]), v3.add(a, [0, 0.25, 0]), str, v3.mul(r, side ? 1 : -1));
      // handrail
      const ra = v3.add(a, [0, 0.95, 0]);
      const rb = v3.add(top, [0, 0.95, 0]);
      mb.box(ra, v3.sub(rb, ra), [0, 0.05, 0], v3.mul(r, 0.06), rail);
      for (let i = 0; i <= d; i++) {
        const p = v3.add(v3.add(a, v3.mul(f, Math.min(d - 0.05, i))), [0, (Math.min(d - 0.05, i) / d) * H, 0]);
        mb.box(p, v3.mul(f, 0.05), [0, 0.95, 0], v3.mul(r, 0.05), rail);
      }
    }
    return;
  }

  const c = v3.add(v3.add(o, v3.mul(f, d / 2)), v3.mul(r, w / 2));
  if (def.kind === "spiral") {
    mb.box(v3.add(c, [-0.07, 0, -0.07]), [0.14, 0, 0], [0, H + 1, 0], [0, 0, 0.14], str);
    const n = 14;
    const R = Math.min(w, d) / 2 - 0.05;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 1.75,
        a1 = ((i + 1) / n) * Math.PI * 1.75;
      const y = (i + 1) * (H / n);
      const p0: V3 = [c[0] + Math.cos(a0) * R, c[1] + y, c[2] + Math.sin(a0) * R];
      const p1: V3 = [c[0] + Math.cos(a1) * R, c[1] + y, c[2] + Math.sin(a1) * R];
      const cy: V3 = [c[0], c[1] + y, c[2]];
      mb.triOut(cy, p0, p1, tread, [0, 1, 0]);
      mb.triOut(v3.add(cy, [0, -0.06, 0]), v3.add(p0, [0, -0.06, 0]), v3.add(p1, [0, -0.06, 0]), str, [0, -1, 0]);
      mb.quad(p0, p1, v3.add(p1, [0, -0.06, 0]), v3.add(p0, [0, -0.06, 0]), str, [Math.cos(a0), 0, Math.sin(a0)]);
      mb.box(v3.add(p0, [-0.02, 0, -0.02]), [0.04, 0, 0], [0, 0.95, 0], [0, 0, 0.04], rail);
    }
    return;
  }
  // elevator: glass shaft over two levels with a frame and a cab
  const s0 = o;
  const W = v3.mul(r, w),
    D = v3.mul(f, d);
  const corners = [s0, v3.add(s0, W), v3.add(v3.add(s0, W), D), v3.add(s0, D)];
  for (const p of corners) mb.box(v3.add(p, [-0.05, 0, -0.05]), [0.1, 0, 0], [0, H * 2 - 0.05, 0], [0, 0, 0.1], rail);
  const glass = col(def.colors.tread);
  for (let i = 1; i < 4; i++) {
    const a = corners[i],
      b = corners[(i + 1) % 4];
    mb.quad(a, b, v3.add(b, [0, H * 2 - 0.1, 0]), v3.add(a, [0, H * 2 - 0.1, 0]), glass, v3.sub(v3.mul(v3.add(a, b), 0.5), c));
  }
  mb.box(v3.add(s0, v3.add(v3.mul(r, 0.15), v3.mul(f, 0.15))), v3.mul(r, w - 0.3), [0, 2.3, 0], v3.mul(f, d - 0.3), str, rail);
  mb.box(v3.add(corners[0], [0, H * 2 - 0.1, 0]), W, [0, 0.12, 0], D, rail);
}
