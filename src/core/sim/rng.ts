// Deterministic RNG for the simulation: the state is one 32-bit integer saved in SimState.rng, so a saved game and a
// seeded test replay exactly. mulberry32.
export function nextRand(state: number): [number, number] {
  let t = (state + 0x6d2b79f5) | 0;
  let r = Math.imul(t ^ (t >>> 15), 1 | t);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return [((r ^ (r >>> 14)) >>> 0) / 4294967296, t];
}

/** A stateful wrapper used during one sim step; write `.state` back into SimState.rng afterwards. */
export class Rng {
  constructor(public state: number) {}
  next(): number {
    const [v, s] = nextRand(this.state);
    this.state = s;
    return v;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  int(a: number, b: number): number {
    return Math.floor(this.range(a, b + 1));
  }
  pick<T>(xs: readonly T[]): T {
    return xs[Math.floor(this.next() * xs.length)];
  }
  /** index chosen with probability proportional to weights (all zero -> -1) */
  weighted(ws: readonly number[]): number {
    const tot = ws.reduce((t, w) => t + Math.max(0, w), 0);
    if (tot <= 0) return -1;
    let r = this.next() * tot;
    for (let i = 0; i < ws.length; i++) {
      r -= Math.max(0, ws[i]);
      if (r < 0) return i;
    }
    return ws.length - 1;
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
}
