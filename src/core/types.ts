// Shared core types. core/ is pure TypeScript: no three.js, no DOM.

/** A grid point = a tile corner. x grows east, y grows south (rendered as world z). 1 unit = 1 m. */
export interface GP {
  x: number;
  y: number;
}

export type Money = number;

/** Triangle quarter of a tile: N, E, S, W (touching the top, right, bottom, left edge). */
export const Q = { N: 0, E: 1, S: 2, W: 3 } as const;
export type Quarter = 0 | 1 | 2 | 3;

export const LEVEL_HEIGHT = 3; // m per story
export const MIN_LEVEL = -1; // basement
export const MAX_LEVEL = 4;
export const HALF_WALL_HEIGHT = 1;

export function gp(x: number, y: number): GP {
  return { x, y };
}

export function gpEq(a: GP, b: GP): boolean {
  return a.x === b.x && a.y === b.y;
}
