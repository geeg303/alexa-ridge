// Procedural wall-covering patterns, drawn as thin overlay quads just in front of a wall face.
import * as THREE from "three";
import type { Swatch, WallPattern } from "../core/catalog";
import { col, MeshBuilder, v3, type V3 } from "./meshBuilder";

const OFF = 0.005;

function hash(a: number, b: number, c = 0): number {
  let h = (a * 73856093) ^ (b * 19349663) ^ (c * 83492791);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

const shadeCol = (c: THREE.Color, k: number) => new THREE.Color(Math.min(1, c.r * k), Math.min(1, c.g * k), Math.min(1, c.b * k));

/** Colour of the wall face itself under the pattern (mortar / grout patterns use the alt colour). */
export function baseColor(pattern: WallPattern, sw: Swatch): string {
  return pattern === "brick" || pattern === "tile" ? sw.alt : sw.color;
}

/**
 * Draws pattern detail on one wall face region.
 * o: bottom-left of the face region at height y0 (world), u: unit along the wall, n: outward normal of this face,
 * len: width of the region (m), y0..y1: absolute heights relative to the level floor (used for pattern phase),
 * seed: stable per-segment number, H: full wall height for this level (for top trims).
 */
export function drawPattern(
  mb: MeshBuilder,
  pattern: WallPattern,
  sw: Swatch,
  o: V3,
  u: V3,
  n: V3,
  len: number,
  y0: number,
  y1: number,
  sAt: number,
  seed: number,
  H: number,
): void {
  if (y1 - y0 < 0.01 || len < 0.01) return;
  const c = col(sw.color),
    a = col(sw.alt),
    trim = col(sw.trim ?? sw.alt);
  const off = v3.mul(n, OFF);
  /** rect in face coords: s from s0..s1 along u (0..len), t from t0..t1 heights relative to the floor */
  const rect = (s0: number, s1: number, t0: number, t1: number, colr: THREE.Color, extra = 0) => {
    s0 = Math.max(0, s0);
    s1 = Math.min(len, s1);
    t0 = Math.max(y0, t0);
    t1 = Math.min(y1, t1);
    if (s1 - s0 < 0.002 || t1 - t0 < 0.002) return;
    const p = (s: number, t: number): V3 => v3.add(v3.add(v3.add(o, v3.mul(u, s)), [0, t - y0, 0]), extra ? v3.mul(n, OFF + extra) : off);
    mb.quad(p(s0, t0), p(s1, t0), p(s1, t1), p(s0, t1), colr, n);
  };
  // s coordinates are local to the region; sAt = offset of this region along the whole wall run (for continuity)
  const S = (gs: number) => gs - sAt; // global s -> local
  const g0 = sAt,
    g1 = sAt + len;
  switch (pattern) {
    case "plain":
      return;
    case "speckle":
      for (let i = 0; i < Math.ceil(len * (y1 - y0) * 14); i++) {
        const s = hash(seed, i, 1) * len,
          t = y0 + hash(seed, i, 2) * (y1 - y0);
        rect(s, s + 0.05, t, t + 0.05, hash(seed, i, 3) < 0.5 ? a : shadeCol(c, 1.05));
      }
      return;
    case "painted":
      rect(0, len, 0, 0.55, a);
      rect(0, len, 0.55, 0.62, trim);
      rect(0, len, H - 0.32, H - 0.24, trim);
      rect(0, len, H - 0.24, H, a);
      for (let gs = Math.ceil(g0 / 0.5) * 0.5; gs < g1; gs += 0.5) rect(S(gs) - 0.06, S(gs) + 0.06, H - 0.2, H - 0.08, trim, 0.001); // painted dentils
      return;
    case "halftimber": {
      const w = 0.1;
      rect(0, len, 0, 0.14, a);
      rect(0, len, H / 2 - 0.06, H / 2 + 0.06, a);
      rect(0, len, H - 0.14, H, a);
      rect(0, w / 2, 0, H, a);
      rect(len - w / 2, len, 0, H, a);
      // diagonal brace in each 1 m bay of the lower half: a thin parallelogram
      if (y0 < H / 2) {
        const flip = Math.floor(sAt) % 2 === 0;
        const t0 = Math.max(y0, 0.14),
          t1 = Math.min(y1, H / 2 - 0.06);
        if (t1 > t0) {
          const sx = (t: number) => ((t - 0.14) / (H / 2 - 0.2)) * (len - 0.1) + 0.05;
          const P = (s: number, t: number): V3 => v3.add(v3.add(v3.add(o, v3.mul(u, flip ? s : len - s)), [0, t - y0, 0]), off);
          mb.quad(P(sx(t0) - 0.05, t0), P(sx(t0) + 0.05, t0), P(sx(t1) + 0.05, t1), P(sx(t1) - 0.05, t1), a, n);
        }
      }
      return;
    }
    case "log":
      for (let t = 0, i = 0; t < H; t += 0.26, i++) {
        rect(0, len, t, t + 0.04, shadeCol(a, 0.8));
        if (i % 2) rect(0, len, t + 0.04, t + 0.26, a);
      }
      return;
    case "plank-h":
      for (let t = 0.2; t < H; t += 0.2) rect(0, len, t - 0.015, t + 0.01, a);
      return;
    case "plank-v":
      for (let gs = Math.ceil(g0 / 0.2) * 0.2; gs < g1 + 0.001; gs += 0.2) {
        rect(S(gs) - 0.012, S(gs) + 0.012, y0, y1, a);
        if (hash(Math.round(gs * 5), seed) < 0.35) rect(S(gs) + 0.012, S(gs) + 0.188, y0, y1, shadeCol(c, 0.94));
      }
      return;
    case "shingle":
      for (let t = 0, row = 0; t < H; t += 0.18, row++) {
        rect(0, len, t, t + 0.025, shadeCol(a, 0.8));
        const shift = (row % 2) * 0.09;
        for (let gs = Math.floor(g0 / 0.18) * 0.18 + shift; gs < g1; gs += 0.18) rect(S(gs), S(gs) + 0.012, t, t + 0.18, a);
      }
      return;
    case "stone":
    case "ledger": {
      const rowH = pattern === "stone" ? 0.32 : 0.11;
      for (let t = 0, row = 0; t < H; t += rowH, row++) {
        let gs = Math.floor(g0) - hash(row, 7) * 0.6;
        let i = 0;
        while (gs < g1) {
          const wdt = pattern === "stone" ? 0.28 + hash(row, i, 11) * 0.35 : 0.4 + hash(row, i, 13) * 0.8;
          const k = 0.9 + hash(row, Math.round(gs * 10), 17) * 0.2;
          rect(S(gs) + 0.02, S(gs + wdt) - 0.02, t + 0.02, t + rowH - 0.02, hash(row, Math.round(gs * 10), 5) < 0.45 ? shadeCol(a, k) : shadeCol(c, k));
          gs += wdt;
          i++;
        }
      }
      return;
    }
    case "brick":
      for (let t = 0, row = 0; t < H; t += 0.075, row++) {
        const shift = (row % 2) * 0.11;
        for (let gs = Math.floor(g0 / 0.22) * 0.22 - shift; gs < g1; gs += 0.22) {
          const k = 0.92 + hash(row, Math.round(gs * 100), 3) * 0.14;
          rect(S(gs) + 0.008, S(gs) + 0.212, t + 0.008, t + 0.067, shadeCol(c, k));
        }
      }
      return;
    case "tile":
      for (let t = 0, row = 0; t < H; t += 0.15, row++) {
        const shift = (row % 2) * 0.15;
        for (let gs = Math.floor(g0 / 0.3) * 0.3 - shift; gs < g1; gs += 0.3) rect(S(gs) + 0.008, S(gs) + 0.292, t + 0.008, t + 0.142, c);
      }
      return;
    case "mosaic":
      for (let t = 0, row = 0; t < H; t += 0.1, row++)
        for (let gs = Math.floor(g0 / 0.1) * 0.1; gs < g1; gs += 0.1) if (hash(row, Math.round(gs * 10), seed & 7) < 0.4) rect(S(gs) + 0.005, S(gs) + 0.095, t + 0.005, t + 0.095, a);
      return;
    case "stripe":
      for (let gs = Math.floor(g0 / 0.25) * 0.25; gs < g1; gs += 0.25) {
        rect(S(gs), S(gs) + 0.07, y0, y1, a);
        rect(S(gs) + 0.12, S(gs) + 0.135, y0, y1, a);
      }
      return;
    case "damask":
      for (let t = 0.2, row = 0; t < H; t += 0.35, row++)
        for (let gs = Math.floor(g0 / 0.35) * 0.35 + (row % 2) * 0.175; gs < g1; gs += 0.35) {
          const cs = S(gs),
            r = 0.08;
          if (cs < 0 || cs > len || t < y0 || t > y1) continue;
          const P = (s: number, tt: number): V3 => v3.add(v3.add(v3.add(o, v3.mul(u, s)), [0, tt - y0, 0]), off);
          mb.quad(P(cs, t - r), P(cs + r, t), P(cs, t + r), P(cs - r, t), a, n);
        }
      return;
    case "plaid":
      for (let t = 0.1; t < H; t += 0.5) {
        rect(0, len, t, t + 0.14, a);
        rect(0, len, t + 0.24, t + 0.26, shadeCol(a, 0.7));
      }
      for (let gs = Math.floor(g0 / 0.5) * 0.5; gs < g1; gs += 0.5) {
        rect(S(gs) + 0.1, S(gs) + 0.24, y0, y1, shadeCol(a, 0.85), 0.001);
        rect(S(gs) + 0.36, S(gs) + 0.38, y0, y1, shadeCol(a, 0.7), 0.001);
      }
      return;
    case "wainscot":
      rect(0, len, 0, 1.0, a);
      rect(0, len, 1.0, 1.06, shadeCol(a, 0.75), 0.004);
      rect(0, len, 0, 0.1, shadeCol(a, 0.75), 0.002);
      for (let gs = Math.floor(g0 / 0.5) * 0.5; gs < g1; gs += 0.5) rect(S(gs) + 0.08, S(gs) + 0.42, 0.2, 0.9, shadeCol(a, 1.08), 0.001);
      return;
    case "batten":
      for (let gs = Math.floor(g0 / 0.3) * 0.3; gs < g1; gs += 0.3) rect(S(gs) - 0.025, S(gs) + 0.025, y0, y1, a, 0.012);
      return;
  }
}
