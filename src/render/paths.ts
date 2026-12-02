// Draws village paths: each tile follows the terrain a few cm up, with a pattern and edging where it meets non-path.
import type { PathDef } from "../core/catalog";
import type { World } from "../core/world";
import { col, MeshBuilder, type V3 } from "./meshBuilder";

const LIFT = 0.05;

export function buildPathMesh(mb: MeshBuilder, world: World): void {
  const t = world.terrain;
  const n = t.size;
  const defs = new Map<string, PathDef>();
  const def = (id: string) => {
    let d = defs.get(id);
    if (!d) defs.set(id, (d = world.catalog.path(id)));
    return d;
  };
  const has = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && world.paths.has(y * n + x);
  const h = (x: number, y: number) => t.heightAt(x, y) + LIFT;
  for (const [i, id] of world.paths) {
    const x = i % n,
      y = Math.floor(i / n);
    const d = def(id);
    const base = col(d.color),
      alt = col(d.alt),
      edge = col(d.edge);
    // 2 x 2 sub-tiles so patterns have some detail
    for (let sj = 0; sj < 2; sj++)
      for (let si = 0; si < 2; si++) {
        const x0 = x + si / 2,
          y0 = y + sj / 2,
          x1 = x0 + 0.5,
          y1 = y0 + 0.5;
        let c = base;
        switch (d.pattern) {
          case "cobble":
          case "plaza":
            c = (si + sj + x + y) % 2 ? alt : base;
            break;
          case "pavers":
            c = (sj + (y % 2)) % 2 ? alt : base;
            break;
          case "boards":
            c = (sj + y) % 2 ? alt : base;
            break;
          case "asphalt":
            c = ((x * 7 + y * 13 + si * 3 + sj) % 5) === 0 ? alt : base;
            break;
          default:
            c = base;
        }
        quad(mb, x0, y0, x1, y1, h, c);
      }
    // details
    if (d.pattern === "parking") {
      // white bay lines on the west edge of every tile (cars park north-south)
      strip(mb, x, y, x + 0.06, y + 1, h, alt, 0.004);
    }
    if (d.pattern === "heated") {
      // warm seam down the middle
      strip(mb, x + 0.46, y, x + 0.54, y + 1, h, alt, 0.004);
    }
    // edging on sides that border something else
    const w = 0.09;
    if (!has(x, y - 1)) strip(mb, x, y, x + 1, y + w, h, edge, 0.02);
    if (!has(x, y + 1)) strip(mb, x, y + 1 - w, x + 1, y + 1, h, edge, 0.02);
    if (!has(x - 1, y)) strip(mb, x, y, x + w, y + 1, h, edge, 0.02);
    if (!has(x + 1, y)) strip(mb, x + 1 - w, y, x + 1, y + 1, h, edge, 0.02);
  }
}

function quad(mb: MeshBuilder, x0: number, y0: number, x1: number, y1: number, h: (x: number, y: number) => number, c: ReturnType<typeof col>): void {
  const a: V3 = [x0, h(x0, y0), y0],
    b: V3 = [x1, h(x1, y0), y0],
    cc: V3 = [x1, h(x1, y1), y1],
    d: V3 = [x0, h(x0, y1), y1];
  mb.triOut(a, b, cc, c, [0, 1, 0]);
  mb.triOut(a, cc, d, c, [0, 1, 0]);
}

function strip(mb: MeshBuilder, x0: number, y0: number, x1: number, y1: number, h: (x: number, y: number) => number, c: ReturnType<typeof col>, up: number): void {
  quad(mb, x0, y0, x1, y1, (x, y) => h(x, y) + up, c);
}
