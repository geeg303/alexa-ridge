// Content catalog: loads the data/*.json files and validates them. Adding content = editing data only.
import wallData from "../../data/wallStyles.json";
import floorData from "../../data/floorCoverings.json";
import openingData from "../../data/openings.json";

export type WallKind = "full" | "half" | "fence";

export interface WallStyle {
  id: string;
  name: string;
  kind: WallKind;
  price: number;
  color: string;
  trim: string;
  fence?: "picket" | "rail" | "bars";
}

export interface FloorCovering {
  id: string;
  name: string;
  price: number; // per full tile
  color: string;
  alt: string;
  pattern: "solid" | "plank" | "checker" | "tile" | "stone";
  rooms: string[];
}

export type Prim =
  | { s: "box"; u: [number, number]; y: [number, number]; z: [number, number]; m: string }
  | { s: "disc"; cu: number; cy: number; r: number; z: [number, number]; half?: boolean; m: string };

export interface OpeningDef {
  id: string;
  name: string;
  type: "door" | "window";
  width: number; // segments
  sill: number;
  top: number;
  price: number;
  colors: Record<string, string>;
  model: Prim[];
}

export interface Catalog {
  wallStyles: WallStyle[];
  floors: FloorCovering[];
  openings: OpeningDef[];
  wallStyle(id: string): WallStyle;
  floor(id: string): FloorCovering;
  opening(id: string): OpeningDef;
}

export function makeCatalog(
  walls: WallStyle[] = wallData.styles as WallStyle[],
  floors: FloorCovering[] = floorData.coverings as FloorCovering[],
  openings: OpeningDef[] = openingData.openings as unknown as OpeningDef[],
): Catalog {
  const idx = <T extends { id: string }>(xs: T[], what: string) => {
    const m = new Map(xs.map((x) => [x.id, x]));
    return (id: string): T => {
      const v = m.get(id);
      if (!v) throw new Error(`unknown ${what}: ${id}`);
      return v;
    };
  };
  return {
    wallStyles: walls,
    floors,
    openings,
    wallStyle: idx(walls, "wall style"),
    floor: idx(floors, "floor covering"),
    opening: idx(openings, "opening"),
  };
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Returns a list of human-readable problems; empty = valid. Run at startup and in tests. */
export function validateCatalog(c: Catalog): string[] {
  const errs: string[] = [];
  const dupes = (xs: { id: string }[], what: string) => {
    const seen = new Set<string>();
    for (const x of xs) {
      if (seen.has(x.id)) errs.push(`${what}: duplicate id ${x.id}`);
      seen.add(x.id);
    }
  };
  dupes(c.wallStyles, "wallStyles");
  dupes(c.floors, "floors");
  dupes(c.openings, "openings");
  for (const w of c.wallStyles) {
    if (!["full", "half", "fence"].includes(w.kind)) errs.push(`wall ${w.id}: bad kind ${w.kind}`);
    if (!(w.price > 0)) errs.push(`wall ${w.id}: price must be > 0`);
    if (!HEX.test(w.color) || !HEX.test(w.trim)) errs.push(`wall ${w.id}: colours must be #rrggbb`);
    if (w.kind === "fence" && !w.fence) errs.push(`wall ${w.id}: fence needs a fence style`);
  }
  for (const f of c.floors) {
    if (!(f.price > 0)) errs.push(`floor ${f.id}: price must be > 0`);
    if (!HEX.test(f.color) || !HEX.test(f.alt)) errs.push(`floor ${f.id}: colours must be #rrggbb`);
    if (!["solid", "plank", "checker", "tile", "stone"].includes(f.pattern)) errs.push(`floor ${f.id}: bad pattern`);
  }
  for (const o of c.openings) {
    if (!["door", "window"].includes(o.type)) errs.push(`opening ${o.id}: bad type`);
    if (!Number.isInteger(o.width) || o.width < 1 || o.width > 4) errs.push(`opening ${o.id}: width must be 1-4 segments`);
    if (!(o.top > o.sill) || o.top > 2.9 || o.sill < 0) errs.push(`opening ${o.id}: needs 0 <= sill < top <= 2.9`);
    if (o.type === "door" && o.sill !== 0) errs.push(`opening ${o.id}: doors must have sill 0`);
    for (const c2 of Object.values(o.colors)) if (!HEX.test(c2)) errs.push(`opening ${o.id}: colour ${c2} must be #rrggbb`);
    for (const p of o.model) {
      if (p.m !== "wall" && !o.colors[p.m]) errs.push(`opening ${o.id}: material ${p.m} has no colour`);
      if (p.s !== "box" && p.s !== "disc") errs.push(`opening ${o.id}: unknown shape`);
    }
  }
  return errs;
}

export const catalog = makeCatalog();
