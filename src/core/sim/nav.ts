// Walking navigation for guests (DESIGN.md 10.2): one graph over the village tiles (ground level, inside and out) plus the
// floors of every other level, joined by doors and stairs. Walls, windows, fences and furniture block; paths are fastest,
// deep snow slowest. Guests follow cached flow fields: one Dijkstra per destination, reused until the next build edit.
import { stairLanding, stairTiles } from "../stairs";
import { GROUND } from "../terrain";
import type { Quarter } from "../types";
import { floorKey, wallKey } from "../walls";
import type { World } from "../world";

export interface NavGraph {
  version: number;
  n: number; // village size
  count: number; // nodes
  level: Int8Array;
  x: Int16Array;
  y: Int16Array;
  /** CSR adjacency */
  start: Int32Array;
  adj: Int32Array;
  cost: Float32Array; // seconds-ish: metres x pace
  /** per node: walking pace (1 = path speed) */
  pace: Float32Array;
  index: Map<number, number>; // packed (level, x, y) -> node, for levels other than 0
}

const pack = (level: number, x: number, y: number) => ((level + 8) * 1024 + y) * 1024 + x;

export function hasFloor(world: World, level: number, x: number, y: number): boolean {
  for (let q = 0; q < 4; q++) if (world.floors.has(floorKey(level, x, y, q as Quarter))) return true;
  return false;
}

/** Tiles covered by furniture that stands on the floor (not rugs, not wall/ceiling/counter items), per level. */
function blockedTiles(world: World): Set<number> {
  const out = new Set<number>();
  for (const o of world.objects.values()) {
    const d = world.catalog.object(o.def);
    if (d.place !== "floor") continue;
    if ((d.h ?? 1) < 0.25) continue; // low things (rugs-ish platforms, rinks' ice) can be walked over
    const [W, D] = o.rot % 2 ? [d.size[1], d.size[0]] : d.size;
    // big outdoor amenities (rink, stage, tubing) are walk-around; small furniture blocks its tiles too
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) out.add(pack(o.level, o.x + i, o.y + j));
  }
  return out;
}

/** Is the edge between two orthogonally adjacent tiles blocked by a wall (door openings let you through)? */
function wallBetween(world: World, level: number, x: number, y: number, dx: number, dy: number): boolean {
  // the shared edge: moving +x crosses the segment (x+1,y)-(x+1,y+1); moving +y crosses (x,y+1)-(x+1,y+1)
  const ax = dx > 0 ? x + 1 : dx < 0 ? x : x,
    ay = dy > 0 ? y + 1 : dy < 0 ? y : y;
  const a = { x: ax, y: ay },
    b = dx !== 0 ? { x: ax, y: ay + 1 } : { x: ax + 1, y: ay };
  const k = wallKey(level, a, b);
  if (!world.walls.has(k)) return false;
  const oid = world.openingBySeg.get(k);
  if (!oid) return true;
  const op = world.openings.get(oid);
  return !op || world.catalog.opening(op.def).type !== "door";
}

/** Tiles with a diagonal wall through them (blocked unless that wall has a door). */
function diagonalTiles(world: World): Set<number> {
  const out = new Set<number>();
  for (const w of world.walls.values()) {
    if (w.a.x === w.b.x || w.a.y === w.b.y) continue;
    const oid = world.openingBySeg.get(w.key);
    if (oid && world.catalog.opening(world.openings.get(oid)!.def).type === "door") continue;
    out.add(pack(w.level, Math.min(w.a.x, w.b.x), Math.min(w.a.y, w.b.y)));
  }
  return out;
}

export function buildNav(world: World): NavGraph {
  const n = world.terrain.size;
  const pace = world.catalog.guests.pace;
  const blocked = blockedTiles(world);
  const blockedGround = world.catalog.ground.map((g) => !!g.blocked);
  const diag = diagonalTiles(world);
  // nodes: every ground tile, plus floored tiles on other levels
  const index = new Map<number, number>();
  const L: number[] = [],
    X: number[] = [],
    Y: number[] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) (L.push(0), X.push(x), Y.push(y));
  const others = new Set<string>();
  for (const k of world.floors.keys()) {
    const [lv, x, y] = k.split(":").map(Number);
    if (lv === 0) continue;
    const key = `${lv}:${x}:${y}`;
    if (others.has(key)) continue;
    others.add(key);
  }
  for (const s of world.stairs.values()) for (const t of stairTiles(s, world.catalog.stair(s.def))) others.add(`${s.level}:${t.x}:${t.y}`);
  for (const key of [...others].sort()) {
    const [lv, x, y] = key.split(":").map(Number);
    if (lv === 0) continue;
    index.set(pack(lv, x, y), L.length);
    L.push(lv);
    X.push(x);
    Y.push(y);
  }
  const count = L.length;
  const nodeAt = (lv: number, x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= n || y >= n) return -1;
    if (lv === 0) return y * n + x;
    return index.get(pack(lv, x, y)) ?? -1;
  };
  const walk = new Uint8Array(count);
  const pc = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const lv = L[i],
      x = X[i],
      y = Y[i];
    const pk = pack(lv, x, y);
    if (blocked.has(pk) || diag.has(pk)) continue;
    if (lv === 0 && blockedGround[world.terrain.groundAt(x, y)] && !hasFloor(world, 0, x, y)) continue; // M9: the lake
    walk[i] = 1;
    if (lv !== 0 || hasFloor(world, 0, x, y)) pc[i] = pace.inside;
    else if (world.paths.has(y * n + x)) pc[i] = pace.path / world.catalog.path(world.paths.get(y * n + x)!).speed;
    else {
      const g = world.terrain.groundAt(x, y);
      pc[i] = g === GROUND.street ? pace.street : g === GROUND.packed || g === GROUND.gravel || g === GROUND.dirt ? pace.packed : pace.snow;
    }
  }
  const lists: number[][] = Array.from({ length: count }, () => []);
  const costs: number[][] = Array.from({ length: count }, () => []);
  const link = (a: number, b: number, c: number) => {
    lists[a].push(b);
    costs[a].push(c);
  };
  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (let i = 0; i < count; i++) {
    if (!walk[i]) continue;
    const lv = L[i],
      x = X[i],
      y = Y[i];
    const open: boolean[] = [];
    for (const [dx, dy] of dirs) {
      const j = nodeAt(lv, x + dx, y + dy);
      const ok = j >= 0 && walk[j] === 1 && !wallBetween(world, lv, x, y, dx, dy);
      open.push(ok);
      if (ok) link(i, j, (pc[i] + pc[j]) / 2);
    }
    // diagonals: only when both orthogonal steps around the corner are open (no squeezing past wall ends)
    const diagPairs: [number, number, number, number][] = [
      [1, 1, 0, 2],
      [1, -1, 0, 3],
      [-1, 1, 1, 2],
      [-1, -1, 1, 3],
    ];
    for (const [dx, dy, a, b] of diagPairs) {
      if (!open[a] || !open[b]) continue;
      const j = nodeAt(lv, x + dx, y + dy);
      if (j < 0 || !walk[j]) continue;
      const via1 = nodeAt(lv, x + dx, y),
        via2 = nodeAt(lv, x, y + dy);
      if (wallBetween(world, lv, x + dx, y, 0, dy) || wallBetween(world, lv, x, y + dy, dx, 0) || !walk[via1] || !walk[via2]) continue;
      link(i, j, ((pc[i] + pc[j]) / 2) * Math.SQRT2);
    }
  }
  // stairs: top of the run on level L <-> landing on level L+1 (spirals and elevators: any walkable tile beside the shaft)
  for (const s of world.stairs.values()) {
    const def = world.catalog.stair(s.def);
    const tiles = stairTiles(s, def);
    const d = def.footprint[1];
    const tops = tiles.filter((t) => t.i === d - 1);
    let lands = stairLanding(s, def);
    if (!lands.length) {
      lands = [];
      for (const t of tiles) for (const [dx, dy] of dirs) lands.push({ x: t.x + dx, y: t.y + dy });
    }
    for (const t of tops)
      for (const l of lands) {
        const a = nodeAt(s.level, t.x, t.y),
          b = nodeAt(s.level + 1, l.x, l.y);
        if (a < 0 || b < 0 || !walk[a] || !walk[b]) continue;
        if (Math.abs(l.x - t.x) + Math.abs(l.y - t.y) > 1 && def.kind === "straight") continue;
        const c = def.kind === "elevator" ? 4 : d * 1.6;
        link(a, b, c);
        link(b, a, c);
      }
    // walking along the run itself, on level L
    for (const t of tiles)
      for (const u of tiles) {
        if (t === u || Math.abs(t.x - u.x) + Math.abs(t.y - u.y) !== 1) continue;
        const a = nodeAt(s.level, t.x, t.y),
          b = nodeAt(s.level, u.x, u.y);
        if (a >= 0 && b >= 0 && walk[a] && walk[b] && !lists[a].includes(b)) link(a, b, 1.5);
      }
  }
  const startArr = new Int32Array(count + 1);
  let tot = 0;
  for (let i = 0; i < count; i++) {
    startArr[i] = tot;
    tot += lists[i].length;
  }
  startArr[count] = tot;
  const adj = new Int32Array(tot),
    cost = new Float32Array(tot);
  for (let i = 0; i < count; i++) {
    adj.set(lists[i], startArr[i]);
    cost.set(costs[i], startArr[i]);
  }
  return { version: world.navVersion, n, count, level: Int8Array.from(L), x: Int16Array.from(X), y: Int16Array.from(Y), start: startArr, adj, cost, pace: pc, index };
}

export function nodeOf(g: NavGraph, level: number, x: number, y: number): number {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < 0 || y < 0 || x >= g.n || y >= g.n) return -1;
  if (level === 0) return y * g.n + x;
  return g.index.get(pack(level, x, y)) ?? -1;
}

/** Is a node usable (some edge leaves it)? */
export function walkable(g: NavGraph, node: number): boolean {
  return node >= 0 && g.start[node + 1] > g.start[node];
}

/** Nearest walkable ground node to a point (spiral search), for spawn points and mountain portals. */
export function nearestWalkable(g: NavGraph, level: number, x: number, y: number, maxR = 12): number {
  const cx = Math.max(0, Math.min(g.n - 1, Math.floor(x))),
    cy = Math.max(0, Math.min(g.n - 1, Math.floor(y)));
  for (let r = 0; r <= maxR; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nd = nodeOf(g, level, cx + dx, cy + dy);
        if (walkable(g, nd)) return nd;
      }
  return -1;
}

/** A flow field toward a set of goal nodes: each node's next step and its remaining cost. */
/** A flow field toward a set of goals, stored compactly (2 bytes a node) so a few hundred fit in memory:
 *  the remaining cost to the nearest goal in quarter units, 65535 = unreachable. The next step is the neighbour
 *  that's closer to the goal (computed on demand). */
export interface Field {
  d: Uint16Array;
  /** remaining cost to the goal (Infinity = unreachable) */
  dist(node: number): number;
  /** the next node toward the goal; -1 at a goal or when unreachable */
  next(node: number): number;
}
const FIELD_SCALE = 4,
  FIELD_NONE = 65535;
function packField(g: NavGraph, dist: Float32Array): Field {
  const d = new Uint16Array(dist.length);
  for (let i = 0; i < dist.length; i++) d[i] = isFinite(dist[i]) ? Math.min(FIELD_NONE - 1, Math.round(dist[i] * FIELD_SCALE)) : FIELD_NONE;
  return {
    d,
    dist: (n) => (n < 0 || d[n] === FIELD_NONE ? Infinity : d[n] / FIELD_SCALE),
    next: (n) => {
      if (n < 0 || d[n] === FIELD_NONE || d[n] === 0) return -1;
      // the neighbour that minimises (its distance + the step to it): the downhill direction of the field
      let best = -1,
        bv = d[n];
      for (let e = g.start[n]; e < g.start[n + 1]; e++) {
        const v = g.adj[e];
        if (d[v] === FIELD_NONE) continue;
        const via = d[v] + Math.round(g.cost[e] * FIELD_SCALE) * 0.999;
        if (d[v] < d[n] && (best < 0 || via < bv)) (best = v), (bv = via);
      }
      return best;
    },
  };
}

export function flowField(g: NavGraph, goals: number[]): Field {
  const dist = new Float32Array(g.count).fill(Infinity);
  // binary heap of [dist, node]
  const hd: number[] = [],
    hn: number[] = [];
  const push = (d: number, nd: number) => {
    let i = hd.length;
    hd.push(d);
    hn.push(nd);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hd[p] <= d) break;
      hd[i] = hd[p];
      hn[i] = hn[p];
      i = p;
    }
    hd[i] = d;
    hn[i] = nd;
  };
  const pop = (): number => {
    const top = hn[0];
    const d = hd.pop()!,
      nd = hn.pop()!;
    if (hd.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1,
          r = l + 1;
        let m = i;
        let md = d;
        if (l < hd.length && hd[l] < md) (m = l), (md = hd[l]);
        if (r < hd.length && hd[r] < md) m = r;
        if (m === i) break;
        hd[i] = hd[m];
        hn[i] = hn[m];
        i = m;
      }
      hd[i] = d;
      hn[i] = nd;
    }
    return top;
  };
  for (const s of goals) {
    if (s < 0) continue;
    dist[s] = 0;
    push(0, s);
  }
  // edges are symmetric (every link is added both ways), so expanding outward from the goals gives distances *to* them
  while (hd.length) {
    const d0 = hd[0];
    const u = pop();
    if (d0 > dist[u]) continue;
    for (let e = g.start[u]; e < g.start[u + 1]; e++) {
      const v = g.adj[e];
      const nd = Math.fround(d0 + g.cost[e]); // dist is Float32: compare in float32 or nodes get skipped as stale
      if (nd < dist[v]) {
        dist[v] = nd;
        push(nd, v);
      }
    }
  }
  return packField(g, dist);
}

/** Caches the graph and fields per world nav version. */
export class Nav {
  private g: NavGraph | null = null;
  private fields = new Map<string, Field>();
  constructor(private world: World, private max = 256) {}
  graph(): NavGraph {
    if (!this.g || this.g.version !== this.world.navVersion) {
      this.g = buildNav(this.world);
      this.fields.clear();
    }
    return this.g;
  }
  field(key: string, goals: () => number[]): Field {
    const g = this.graph();
    let f = this.fields.get(key);
    if (f) {
      // least recently used order: re-insert on use
      this.fields.delete(key);
      this.fields.set(key, f);
      return f;
    }
    f = flowField(g, goals());
    this.fields.set(key, f);
    if (this.fields.size > this.max) this.fields.delete(this.fields.keys().next().value!);
    return f;
  }
}
