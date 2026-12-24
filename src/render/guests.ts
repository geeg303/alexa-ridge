// Guest rendering: hundreds of little low-poly people drawn from the shared sim state with a handful of InstancedMeshes
// (one body mesh per pose, heads, helmets, skis; in summer bare arms and legs, backpacks and bikes). Geometry is built once; every frame `update` only rewrites instance
// matrices/colours and sets `count`, so the cost is a few draw calls whatever the crowd size.
//
// Conventions: 1 unit = 1 m. Local +Z is the guest's forward, so a heading h faces world direction (sin h, 0, cos h)
// (see headingOf). Standing/walking/skiing poses have the feet at the origin; sitting/riding poses have the seat
// (hips) at the origin, so for those the position resolver should return the seat height.
import * as THREE from "three";
import type { Guest, SeasonKind } from "../core/sim/types";
import type { World } from "../core/world";
import { MeshBuilder, v3, type V3 } from "./meshBuilder";

/** "bike" = riding a bike trail (crouched on a bike). */
export type GuestPose = "stand" | "walk" | "ski" | "sit" | "ride" | "bike";
export interface GuestPos {
  x: number;
  y: number;
  z: number;
  /** radians; the guest faces (sin heading, 0, cos heading) */
  heading: number;
}

/** Most guests drawn at once (extra guests are skipped). */
export const MAX_GUESTS = 1000;

/** Heading (radians) for a movement direction, matching the renderer's convention. */
export function headingOf(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

/** Small deterministic integer hash (so colours stay put for a guest across frames and reloads). */
export function guestHash(id: number): number {
  let h = (id | 0) * 0x9e3779b1;
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca77);
  h ^= h >>> 13;
  return h >>> 0;
}

const SKIN = ["#f3d2b6", "#e8b894", "#d39a72", "#b57a52", "#8d5a3b", "#64402a"];
const HELMET = ["#d8dde3", "#2b2d33", "#c0392b", "#2f6fb5", "#e3b23c", "#3e8e5a", "#e06c9f"];
const SKIS = ["#c0392b", "#1f1f24", "#2f6fb5", "#e8e8e8", "#e3b23c", "#16a085"];

/** Skin tone hex for a guest id (deterministic). */
export function skinOf(id: number): string {
  return SKIN[guestHash(id) % SKIN.length];
}
/** Helmet colour hex for a guest id (deterministic, independent of the skin tone). */
export function helmetOf(id: number): string {
  return HELMET[(guestHash(id) >>> 8) % HELMET.length];
}

/** Which body mesh a pose uses. */
export function bodyKind(p: GuestPose): 0 | 1 | 2 {
  return p === "ski" || p === "bike" ? 1 : p === "sit" || p === "ride" ? 2 : 0;
}

/** What a guest carries in summer: a backpack (hikers), a bike they push (riders off the trail). */
export function summerGear(g: Pick<Guest, "arch" | "act" | "gear">, pose: GuestPose): { pack: boolean; bike: boolean; helmet: boolean } {
  const rider = g.arch === "rider" || g.arch === "expertRider";
  const pack = (g.arch === "hiker" || g.act.k === "hike") && pose !== "bike";
  const push = rider && !!g.gear && (g.act.k === "queue" || g.act.k === "mwalk");
  return { pack, bike: push, helmet: pose === "bike" || push };
}

// ---- geometry ----------------------------------------------------------------------------------------------------

/**
 * A limb: a box from point a to point b (centre line in the y-z plane) with width wx along x and depth wd.
 * Four sides (8 triangles) plus optional caps at a / b (2 each).
 */
function limb(mb: MeshBuilder, a: V3, b: V3, wx: number, wd: number, c: THREE.Color, capA = false, capB = false): void {
  const along = v3.norm(v3.sub(b, a));
  const X: V3 = [1, 0, 0];
  const D = v3.norm(v3.cross(X, along)); // depth axis, perpendicular to the limb in the y-z plane
  const hx = wx / 2,
    hd = wd / 2;
  const corner = (p: V3, sx: number, sd: number): V3 => v3.add(p, v3.add(v3.mul(X, sx * hx), v3.mul(D, sd * hd)));
  const ring = (p: V3): V3[] => [corner(p, -1, -1), corner(p, 1, -1), corner(p, 1, 1), corner(p, -1, 1)];
  const ra = ring(a),
    rb = ring(b);
  const mid = v3.mul(v3.add(a, b), 0.5);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const fm = v3.mul(v3.add(v3.add(ra[i], ra[j]), v3.add(rb[i], rb[j])), 0.25);
    mb.quad(ra[i], ra[j], rb[j], rb[i], c, v3.sub(fm, mid));
  }
  if (capA) mb.quad(ra[0], ra[1], ra[2], ra[3], c, v3.mul(along, -1));
  if (capB) mb.quad(rb[0], rb[1], rb[2], rb[3], c, along);
}

const JACKET = new THREE.Color(1, 1, 1); // multiplied by the per-instance jacket colour
const PANTS = new THREE.Color(0.2, 0.2, 0.22); // dark (tinted slightly by the jacket colour)
const SHORTS = new THREE.Color(0.36, 0.34, 0.31); // summer shorts (tinted by the shirt colour)
const SKIN_W = JACKET; // skin parts: multiplied by the per-instance skin tone
const LEG_X = 0.1,
  ARM_X = 0.27;

/** Upright body (stand / walk): feet at the origin, shoulders at 1.45 m. 42 triangles. */
function uprightBody(): THREE.BufferGeometry {
  const mb = new MeshBuilder();
  for (const s of [-1, 1]) {
    limb(mb, [s * LEG_X, 0, 0], [s * LEG_X, 0.86, 0], 0.15, 0.17, PANTS);
    limb(mb, [s * ARM_X, 1.42, 0], [s * (ARM_X + 0.02), 0.86, 0.02], 0.1, 0.11, JACKET);
  }
  limb(mb, [0, 0.82, 0], [0, 1.46, 0], 0.44, 0.25, JACKET, false, true);
  return mb.geometry();
}

/** Skiing body: knees bent, hips back, torso leaning forward, hands forward. 42 triangles. */
function skiBody(): THREE.BufferGeometry {
  const mb = new MeshBuilder();
  for (const s of [-1, 1]) {
    limb(mb, [s * LEG_X, 0.02, 0.08], [s * LEG_X, 0.74, -0.12], 0.15, 0.17, PANTS);
    limb(mb, [s * ARM_X, 1.22, 0.06], [s * (ARM_X + 0.03), 0.84, 0.42], 0.1, 0.11, JACKET);
  }
  limb(mb, [0, 0.7, -0.14], [0, 1.27, 0.08], 0.44, 0.25, JACKET, false, true);
  return mb.geometry();
}

/** Sitting body (chairlift, bench): seat (hips) at the origin, thighs forward, shins hanging. 58 triangles. */
function sitBody(): THREE.BufferGeometry {
  const mb = new MeshBuilder();
  for (const s of [-1, 1]) {
    limb(mb, [s * LEG_X, 0.08, -0.08], [s * LEG_X, 0.08, 0.46], 0.15, 0.16, PANTS);
    limb(mb, [s * LEG_X, 0.12, 0.44], [s * LEG_X, -0.42, 0.5], 0.14, 0.15, PANTS);
    limb(mb, [s * ARM_X, 0.6, -0.04], [s * (ARM_X - 0.03), 0.16, 0.22], 0.1, 0.11, JACKET);
  }
  limb(mb, [0, 0.0, -0.12], [0, 0.64, -0.06], 0.44, 0.25, JACKET, false, true);
  return mb.geometry();
}

// Summer bodies: t-shirt and shorts (instance colour = shirt), with bare arms and shins in a second mesh (instance
// colour = skin). Same poses and joints as the winter bodies above.
type Seg = [V3, V3, number, number];
const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
interface Rig {
  torso: [V3, V3];
  legs: Seg[][]; // per side: thigh .. foot segments (the last one is the shin)
  arms: Seg[];
}
const RIGS: Rig[] = [
  {
    torso: [
      [0, 0.82, 0],
      [0, 1.46, 0],
    ],
    legs: [-1, 1].map((s) => [[[s * LEG_X, 0.86, 0] as V3, [s * LEG_X, 0, 0] as V3, 0.15, 0.17]] as Seg[]),
    arms: [-1, 1].map((s) => [[s * ARM_X, 1.42, 0], [s * (ARM_X + 0.02), 0.86, 0.02], 0.1, 0.11] as Seg),
  },
  {
    torso: [
      [0, 0.7, -0.14],
      [0, 1.27, 0.08],
    ],
    legs: [-1, 1].map((s) => [[[s * LEG_X, 0.74, -0.12] as V3, [s * LEG_X, 0.02, 0.08] as V3, 0.15, 0.17]] as Seg[]),
    arms: [-1, 1].map((s) => [[s * ARM_X, 1.22, 0.06], [s * (ARM_X + 0.03), 0.84, 0.42], 0.1, 0.11] as Seg),
  },
  {
    torso: [
      [0, 0.0, -0.12],
      [0, 0.64, -0.06],
    ],
    legs: [-1, 1].map(
      (s) =>
        [
          [[s * LEG_X, 0.08, -0.08], [s * LEG_X, 0.08, 0.46], 0.15, 0.16],
          [[s * LEG_X, 0.12, 0.44], [s * LEG_X, -0.42, 0.5], 0.14, 0.15],
        ] as Seg[],
    ),
    arms: [-1, 1].map((s) => [[s * ARM_X, 0.6, -0.04], [s * (ARM_X - 0.03), 0.16, 0.22], 0.1, 0.11] as Seg),
  },
];

/** Summer body for a body kind: shirt torso and shorts (thighs). */
function summerBody(k: 0 | 1 | 2): THREE.BufferGeometry {
  const r = RIGS[k],
    mb = new MeshBuilder();
  for (const leg of r.legs) {
    if (leg.length === 1) {
      const [a, b, wx, wd] = leg[0];
      limb(mb, a, lerp3(a, b, 0.48), wx + 0.01, wd + 0.01, SHORTS); // shorts to just above the knee
    } else limb(mb, leg[0][0], leg[0][1], leg[0][2] + 0.01, leg[0][3] + 0.01, SHORTS);
  }
  limb(mb, r.torso[0], r.torso[1], 0.44, 0.25, JACKET, false, true);
  return mb.geometry();
}
/** Summer bare skin for a body kind: arms and shins. */
function summerSkin(k: 0 | 1 | 2): THREE.BufferGeometry {
  const r = RIGS[k],
    mb = new MeshBuilder();
  for (const leg of r.legs) {
    if (leg.length === 1) {
      const [a, b, wx, wd] = leg[0];
      limb(mb, lerp3(a, b, 0.48), b, wx * 0.85, wd * 0.85, SKIN_W);
    } else limb(mb, leg[1][0], leg[1][1], leg[1][2] * 0.85, leg[1][3] * 0.85, SKIN_W);
  }
  for (const [a, b, wx, wd] of r.arms) limb(mb, a, b, wx * 0.85, wd * 0.85, SKIN_W);
  return mb.geometry();
}

/** A small backpack (on an upright or crouched body's back). 10 triangles. */
function packGeometry(): THREE.BufferGeometry {
  const mb = new MeshBuilder();
  limb(mb, [0, 0.0, 0], [0, 0.42, 0], 0.3, 0.16, new THREE.Color(0.55, 0.42, 0.28), false, true);
  return mb.geometry();
}
/** Where the pack sits for body kinds 0 (upright) and 1 (crouched), and its tilt (radians about x). */
const PACK_AT: [V3, number][] = [
  [[0, 0.95, -0.19], 0],
  [[0, 0.78, -0.24], -0.38],
];

/** A low-poly bike along +z, wheels on the ground: two flat hexagon wheels, a frame bar, a fork and a handlebar. 44 triangles. */
function bikeGeometry(): THREE.BufferGeometry {
  const mb = new MeshBuilder();
  const tyre = new THREE.Color(0.12, 0.12, 0.13),
    frame = new THREE.Color(0.85, 0.85, 0.87);
  const R = 0.33;
  for (const z of [-0.52, 0.52]) {
    const pts: V3[] = [];
    for (let i = 0; i < 6; i++) pts.push([0, R + Math.sin((i / 6) * Math.PI * 2) * R, z + Math.cos((i / 6) * Math.PI * 2) * R]);
    for (const side of [1, -1]) for (let i = 1; i < 5; i++) mb.triOut(pts[0], pts[i], pts[i + 1], tyre, [side, 0, 0]);
  }
  limb(mb, [0, R, -0.52], [0, 0.92, 0.36], 0.09, 0.09, frame); // rear axle up to the head tube
  limb(mb, [0, R, 0.52], [0, 0.95, 0.36], 0.06, 0.06, frame); // fork
  mb.box([-0.28, 0.92, 0.34], [0.56, 0, 0], [0, 0.05, 0], [0, 0, 0.05], tyre); // handlebar
  return mb.geometry();
}
/** Riders sit this much higher than skiers on the same body. */
const BIKE_SEAT = 0.12;

/** Head offset (centre of the head) from the body origin for each body kind. */
const HEAD_AT: V3[] = [
  [0, 1.6, 0.0],
  [0, 1.4, 0.15],
  [0, 0.79, -0.06],
];
const HEAD = 0.24; // head cube size

/** Head centred on the origin: skin-coloured sides (instance colour) and darker hair on top. 10 triangles. */
function headGeometry(): THREE.BufferGeometry {
  const mb = new MeshBuilder();
  const h = HEAD / 2;
  limb(mb, [0, -h, 0], [0, h * 0.6, 0], HEAD * 0.9, HEAD, JACKET);
  // the hair band on top (also the cap face): 4 sides + top would add triangles, so just the cap in hair colour
  const hair = new THREE.Color(0.3, 0.24, 0.2);
  const t: V3[] = [
    [-HEAD * 0.45, h * 0.6, -h],
    [HEAD * 0.45, h * 0.6, -h],
    [HEAD * 0.45, h * 0.6, h],
    [-HEAD * 0.45, h * 0.6, h],
  ];
  mb.quad(t[0], t[1], t[2], t[3], hair, [0, 1, 0]);
  return mb.geometry();
}

/** Helmet/beanie shell over the top of the head (same origin as the head). 10 triangles. */
function helmetGeometry(): THREE.BufferGeometry {
  const mb = new MeshBuilder();
  const h = HEAD / 2;
  limb(mb, [0, 0.0, -0.01], [0, h + 0.05, -0.01], HEAD * 0.9 + 0.05, HEAD + 0.05, JACKET, false, true);
  return mb.geometry();
}

/** A pair of skis under the feet, 1.6 m long (flat quads, 4 triangles). */
function skisGeometry(): THREE.BufferGeometry {
  const mb = new MeshBuilder();
  for (const s of [-1, 1]) {
    const x0 = s * LEG_X - 0.045,
      x1 = s * LEG_X + 0.045;
    mb.quad([x0, 0.03, -0.7], [x1, 0.03, -0.7], [x1, 0.03, 0.9], [x0, 0.03, 0.9], JACKET, [0, 1, 0]);
  }
  return mb.geometry();
}

/** Triangles per guest for each pose (body + head [+ helmet + skis]); summer: shirt + bare skin [+ helmet + bike / pack]. */
export function trianglesPerGuest(p: GuestPose, season: SeasonKind = "winter"): number {
  const tris = (g: THREE.BufferGeometry) => g.getAttribute("position").count / 3;
  const k = bodyKind(p);
  if (season === "summer") {
    let n = tris(summerBody(k)) + tris(summerSkin(k)) + tris(headGeometry());
    if (p === "bike") n += tris(helmetGeometry()) + tris(bikeGeometry());
    else if (k !== 2) n += tris(packGeometry()); // the most a hiker carries
    return n;
  }
  const body = [uprightBody, skiBody, sitBody][k]();
  let n = tris(body) + tris(headGeometry());
  if (p === "ski" || p === "ride") n += tris(helmetGeometry()) + tris(skisGeometry());
  return n;
}

// ---- the view ----------------------------------------------------------------------------------------------------

export class GuestsView {
  readonly group = new THREE.Group();
  private bodies: THREE.InstancedMesh[];
  private heads: THREE.InstancedMesh;
  private helmets: THREE.InstancedMesh;
  private skis: THREE.InstancedMesh;
  /** M9 summer: bare arms and legs per body kind, backpacks, bikes */
  private skins: THREE.InstancedMesh[];
  private packs: THREE.InstancedMesh;
  private bikes: THREE.InstancedMesh;
  private bodyGeo: Record<SeasonKind, THREE.BufferGeometry[]>;
  private season: SeasonKind = "winter";
  private marker: THREE.Group;
  private mat: THREE.MeshLambertMaterial;
  /** guest id per instance, for each mesh (filled by update) */
  private ids = new Map<THREE.InstancedMesh, Int32Array>();
  /** chest positions of the drawn guests (x, y, z per entry) for forgiving picks */
  private chest = new Float32Array(MAX_GUESTS * 3);
  private chestIds = new Int32Array(MAX_GUESTS);
  private chestN = 0;
  private jackets = new Map<string, THREE.Color>();
  private selected: number | null = null;

  constructor(parent: THREE.Object3D, world: Pick<World, "catalog">) {
    this.group.name = "guests";
    for (const a of world.catalog.guests.archetypes) this.jackets.set(a.id, new THREE.Color(a.jacket));
    for (const a of world.catalog.guests.summer?.archetypes ?? []) this.jackets.set(a.id, new THREE.Color(a.jacket)); // summer shirts
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const make = (geo: THREE.BufferGeometry, name: string) => {
      const m = new THREE.InstancedMesh(geo, this.mat, MAX_GUESTS);
      m.name = name;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, JACKET); // allocates instanceColor for all instances
      m.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false; // instances move every frame; bounds are only computed for picking
      this.ids.set(m, new Int32Array(MAX_GUESTS));
      this.group.add(m);
      return m;
    };
    this.bodyGeo = { winter: [uprightBody(), skiBody(), sitBody()], summer: [summerBody(0), summerBody(1), summerBody(2)] };
    this.bodies = [make(this.bodyGeo.winter[0], "guest-bodies"), make(this.bodyGeo.winter[1], "guest-skiers"), make(this.bodyGeo.winter[2], "guest-sitters")];
    this.skins = [0, 1, 2].map((k) => make(summerSkin(k as 0 | 1 | 2), `guest-skin-${k}`));
    this.packs = make(packGeometry(), "guest-packs");
    this.bikes = make(bikeGeometry(), "guest-bikes");
    this.heads = make(headGeometry(), "guest-heads");
    this.helmets = make(helmetGeometry(), "guest-helmets");
    this.skis = make(skisGeometry(), "guest-skis");
    this.marker = this.buildMarker();
    this.group.add(this.marker);
    parent.add(this.group);
  }

  /** Selection marker: a flat ring at the feet and a small downward cone floating above the head. */
  private buildMarker(): THREE.Group {
    const g = new THREE.Group();
    g.name = "guest-marker";
    const m = new THREE.MeshBasicMaterial({ color: "#ffd23f", depthTest: false, transparent: true, opacity: 0.95 });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.55, 20), m);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    ring.renderOrder = 10;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.32, 6), m);
    cone.rotation.x = Math.PI; // point down
    cone.name = "cone";
    cone.renderOrder = 10;
    g.add(ring, cone);
    g.visible = false;
    return g;
  }

  /** Summer: shirts, shorts and bare arms, no skis; winter: jackets and ski gear. */
  setSeason(season: SeasonKind): void {
    if (season === this.season) return;
    this.season = season;
    this.bodies.forEach((b, k) => (b.geometry = this.bodyGeo[season][k]));
  }

  /**
   * Place every visible guest. `posOf` returns null for hidden guests (asleep, gone, inside a building on a hidden
   * level...). For "sit"/"ride" the returned y is the seat height, otherwise the ground under the feet.
   */
  update(guests: readonly Guest[], posOf: (g: Guest) => GuestPos | null, pose: (g: Guest) => GuestPose, timeSec: number): void {
    const cnt = [0, 0, 0];
    let nh = 0,
      nhel = 0,
      nski = 0,
      npack = 0,
      nbike = 0;
    const nskin = [0, 0, 0];
    const summer = this.season === "summer";
    const skinIds = this.skins.map((b) => this.ids.get(b)!);
    const packIds = this.ids.get(this.packs)!,
      bikeIds = this.ids.get(this.bikes)!;
    const skin = new THREE.Color(),
      qf = new THREE.Quaternion(),
      qt = new THREE.Quaternion(),
      xAxis = new THREE.Vector3(1, 0, 0),
      p2 = new THREE.Vector3(),
      m2 = new THREE.Matrix4();
    this.chestN = 0;
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      p = new THREE.Vector3(),
      one = new THREE.Vector3(1, 1, 1),
      off = new THREE.Vector3(),
      up = new THREE.Vector3(0, 1, 0),
      c = new THREE.Color();
    const bodyIds = this.bodies.map((b) => this.ids.get(b)!);
    const headIds = this.ids.get(this.heads)!,
      helIds = this.ids.get(this.helmets)!,
      skiIds = this.ids.get(this.skis)!;
    let markerOn = false;
    for (const g of guests) {
      if (this.chestN >= MAX_GUESTS) break;
      if (g.act.k === "sleep" || g.act.k === "gone") continue;
      const at = posOf(g);
      if (!at) continue;
      const ps = pose(g);
      const k = bodyKind(ps);
      const hsh = guestHash(g.id);
      // walking bob and a slight side-to-side sway; skiers rock gently
      let bob = 0,
        sway = 0;
      if (ps === "walk") {
        const ph = timeSec * 11 + (hsh % 628) / 100;
        bob = Math.abs(Math.sin(ph)) * 0.05;
        sway = Math.sin(ph) * 0.05;
      } else if (ps === "ski") sway = Math.sin(timeSec * 2.2 + (hsh % 628) / 100) * 0.12;
      else if (ps === "bike") sway = Math.sin(timeSec * 1.7 + (hsh % 628) / 100) * 0.06;
      if (ps === "bike") bob = BIKE_SEAT;
      q.setFromAxisAngle(up, at.heading);
      const qFlat = qf.copy(q);
      if (sway) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), sway));
      p.set(at.x, at.y + bob, at.z);
      m.compose(p, q, one);
      // body with the archetype jacket colour
      const bm = this.bodies[k];
      const i = cnt[k]++;
      bm.setMatrixAt(i, m);
      bm.setColorAt(i, this.jackets.get(g.arch) ?? JACKET);
      bodyIds[k][i] = g.id;
      skin.set(SKIN[hsh % SKIN.length]);
      if (summer) {
        const sm = this.skins[k],
          si = nskin[k]++;
        sm.setMatrixAt(si, m);
        sm.setColorAt(si, skin);
        skinIds[k][si] = g.id;
      }
      const gear = summer ? summerGear(g, ps) : null;
      if (gear?.pack && k !== 2) {
        const [pp, tilt] = PACK_AT[k];
        off.set(pp[0], pp[1], pp[2]).applyQuaternion(q);
        qt.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(xAxis, tilt));
        this.packs.setMatrixAt(npack, m2.compose(p2.set(at.x + off.x, at.y + bob + off.y, at.z + off.z), qt, one));
        this.packs.setColorAt(npack, JACKET);
        packIds[npack++] = g.id;
      }
      if (ps === "bike" || gear?.bike) {
        // the bike under a rider, or beside a rider walking it
        if (ps === "bike") off.set(0, 0, 0);
        else off.set(0.5, 0, 0.1).applyQuaternion(qFlat);
        this.bikes.setMatrixAt(nbike, m2.compose(p2.set(at.x + off.x, at.y + off.y, at.z + off.z), qFlat, one));
        this.bikes.setColorAt(nbike, c.set(SKIS[(hsh >>> 16) % SKIS.length]).lerp(JACKET, 0.15));
        bikeIds[nbike++] = g.id;
      }
      // head
      off.set(HEAD_AT[k][0], HEAD_AT[k][1], HEAD_AT[k][2]).applyQuaternion(q);
      p.set(at.x + off.x, at.y + bob + off.y, at.z + off.z);
      m.compose(p, q, one);
      this.heads.setMatrixAt(nh, m);
      this.heads.setColorAt(nh, skin);
      headIds[nh++] = g.id;
      if (summer) {
        // summer: helmets for bikers only, no skis on anybody
        if (gear?.helmet) {
          this.helmets.setMatrixAt(nhel, m);
          this.helmets.setColorAt(nhel, c.set(HELMET[(hsh >>> 8) % HELMET.length]));
          helIds[nhel++] = g.id;
        }
      } else if (ps === "ski" || ps === "ride") {
        // skiers and riders (who carry skis) wear helmets and have skis on
        this.helmets.setMatrixAt(nhel, m);
        this.helmets.setColorAt(nhel, c.set(HELMET[(hsh >>> 8) % HELMET.length]));
        helIds[nhel++] = g.id;
        // feet: on the ground for skiers, at the end of the hanging shins for riders
        if (ps === "ski") p.set(at.x, at.y, at.z);
        else {
          off.set(0, -0.46, 0.4).applyQuaternion(q);
          p.set(at.x + off.x, at.y + off.y, at.z + off.z);
        }
        m.compose(p, q, one);
        this.skis.setMatrixAt(nski, m);
        this.skis.setColorAt(nski, c.set(SKIS[(hsh >>> 16) % SKIS.length]));
        skiIds[nski++] = g.id;
      }
      // chest point for picking
      const ci = this.chestN++;
      const chestY = k === 2 ? 0.35 : k === 1 ? 1.0 : 1.15;
      this.chest[ci * 3] = at.x;
      this.chest[ci * 3 + 1] = at.y + chestY;
      this.chest[ci * 3 + 2] = at.z;
      this.chestIds[ci] = g.id;
      if (g.id === this.selected) {
        markerOn = true;
        const ground = k === 2 ? at.y - 0.5 : at.y;
        this.marker.position.set(at.x, ground, at.z);
        const cone = this.marker.getObjectByName("cone")!;
        cone.position.y = (k === 2 ? 1.3 : 2.15) + Math.sin(timeSec * 3) * 0.08;
        // ring only on the ground (a ring under a chairlift rider would float in the air)
        this.marker.children[0].visible = ps !== "ride";
      }
    }
    const finish = (mesh: THREE.InstancedMesh, n: number) => {
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.boundingSphere = null; // stale; recomputed lazily by pick()
    };
    this.bodies.forEach((b, k) => finish(b, cnt[k]));
    finish(this.heads, nh);
    finish(this.helmets, nhel);
    finish(this.skis, nski);
    this.skins.forEach((b, k) => finish(b, nskin[k]));
    finish(this.packs, npack);
    finish(this.bikes, nbike);
    this.marker.visible = markerOn;
  }

  /**
   * Guest id under the ray (exact hit on a body/head first, else the nearest guest within a forgiving radius of the
   * ray so tiny far-away people are still clickable), or null.
   */
  pick(raycaster: THREE.Raycaster): number | null {
    const meshes = [...this.bodies, ...this.skins, this.heads, this.helmets].filter((mm) => mm.count > 0);
    for (const mm of meshes) mm.computeBoundingSphere();
    const hit = raycaster.intersectObjects(meshes, false)[0];
    if (hit && hit.instanceId !== undefined) {
      const ids = this.ids.get(hit.object as THREE.InstancedMesh);
      if (ids) return ids[hit.instanceId];
    }
    const ray = raycaster.ray;
    const v = new THREE.Vector3();
    let best: number | null = null,
      bestT = Infinity;
    for (let i = 0; i < this.chestN; i++) {
      v.set(this.chest[i * 3], this.chest[i * 3 + 1], this.chest[i * 3 + 2]);
      const t = v.sub(ray.origin).dot(ray.direction);
      if (t <= 0 || t >= bestT) continue;
      v.set(this.chest[i * 3], this.chest[i * 3 + 1], this.chest[i * 3 + 2]);
      const tol = Math.max(0.6, t * 0.012); // ~0.7 degrees of view, at least 0.6 m
      if (ray.distanceSqToPoint(v) <= tol * tol) {
        best = this.chestIds[i];
        bestT = t;
      }
    }
    return best;
  }

  /** Show the selection marker over a guest (applied on the next update), or hide it with null. */
  highlight(id: number | null): void {
    this.selected = id;
    if (id === null) this.marker.visible = false;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const mm of [...this.bodies, this.heads, this.helmets, this.skis, ...this.skins, this.packs, this.bikes]) {
      mm.geometry.dispose();
      mm.dispose();
    }
    for (const geo of [...this.bodyGeo.winter, ...this.bodyGeo.summer]) geo.dispose();
    this.mat.dispose();
    this.marker.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    ((this.marker.children[0] as THREE.Mesh).material as THREE.Material).dispose();
  }
}
