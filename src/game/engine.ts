// Game: owns the World, History, renderer and input tools, and exposes a small store for the Preact UI.
import * as THREE from "three";
import {
  brushHeights, groundDab, planGroundChange, planAutoRoof, planFoundation, planPaintRoom, planPaintWalls, planRestyleRoof, planRoof, planSellRoof, planSellStair,
  planStair, planTerrainStroke, roofAt, stairAt, terrainLocked, wallCover, type RoofOptions, type TerrainMode,
} from "../core/build2";
import { makeRef, parseRef, type RoofTypeId } from "../core/catalog";
import { History, type Command } from "../core/commands";
import { planBuyLot, planFloorFillRoom, planFloorRect, planOpening, planRoom, planSellOpening, planSellWalls, planWalls, openingRun, type Plan } from "../core/plan";
import { detectRooms } from "../core/rooms";
import { stairTiles, type Dir } from "../core/stairs";
import type { Lot } from "../core/terrain";
import { MAX_LEVEL, MIN_LEVEL, type GP, type Quarter } from "../core/types";
import { floorKey, parseFloorKey, parseWallKey, snapRun, wallKey, type Side } from "../core/walls";
import { levelBase, World } from "../core/world";
import { CameraRig } from "../render/camera";
import { buildLotMesh, lotWalls, WALL_T, type WallView } from "../render/lotView";
import { col, MeshBuilder, v3, type V3 } from "../render/meshBuilder";
import { buildRoof } from "../render/roofs";
import { buildForest, buildSurroundings, buildTerrainMesh, updateTerrainMesh } from "../render/scenery";
import { buildStair } from "../render/stairs";

export type Mode = "village" | "lot";
export type ToolId = "select" | "wall" | "room" | "floor" | "paint" | "door" | "window" | "stairs" | "roof" | "terrain" | "sell" | "eyedropper";

export interface UIState {
  mode: Mode;
  lotId: number | null; // selected (village) / active (lot edit)
  hoverLotId: number | null;
  level: number; // active level in lot mode
  tool: ToolId;
  item: string | null; // wall style / floor ref / wall covering ref / opening id / stair id / roof material ref / ground index
  roomFloor: string | null; // floor laid by the room tool
  floorFill: boolean; // floor tool: fill whole room on click
  paintRoom: boolean; // wall paint: whole room
  flip: boolean; // doors/windows: which side faces out
  dir: Dir; // stairs facing
  roof: { type: RoofTypeId; pitch: number; eave: number; ridge: "x" | "y" };
  terrain: { mode: TerrainMode; radius: number };
  wallView: WallView;
  money: number;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string;
  redoLabel: string;
  preview: { x: number; y: number; text: string; bad: boolean } | null;
  toast: string | null;
  rooms: number;
  foundation: number;
}

const DEFAULT_ITEM: Record<ToolId, string | null> = {
  select: null,
  wall: "wall-plaster",
  room: "wall-plaster",
  floor: "floor-pine",
  paint: "wc-plaster",
  door: "door-pine",
  window: "win-small",
  stairs: "stairs-pine",
  roof: "roof-shingle",
  terrain: "0",
  sell: null,
  eyedropper: null,
};

export const money = (n: number) => (n < 0 ? "-" : "") + "$" + Math.abs(Math.round(n)).toLocaleString("en-US");
export const levelName = (l: number) => (l < 0 ? "Basement" : l === 0 ? "Ground floor" : `Floor ${l + 1}`);

type Ptr = { clientX: number; clientY: number };

export class Game {
  readonly world: World;
  readonly history = new History();
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  private sun!: THREE.DirectionalLight;
  private lotMeshes = new Map<number, THREE.Mesh>();
  private lotMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private ghostMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false });
  private ghost = new THREE.Group();
  private lotLines!: THREE.LineSegments;
  private lotFill = new THREE.Group();
  private grid: THREE.LineSegments | null = null;
  private pit: THREE.Mesh | null = null;
  private terrainMesh!: THREE.Mesh;
  private scenery: THREE.Object3D[] = [];
  private raycaster = new THREE.Raycaster();
  private keys = new Set<string>();
  private lastCamDir: [number, number] = [0, 0];
  private drag: { button: number; x: number; y: number; start: GP | null; startTile: GP | null; startF: THREE.Vector3 | null; moved: boolean; side?: Side } | null = null;
  private stroke: { kind: "heights" | "ground"; before: Map<number, number>; after: Map<number, number>; flatten: number; last: THREE.Vector3 | null } | null = null;
  private plan: Plan | null = null;
  private listeners = new Set<() => void>();
  private toastTimer = 0;
  private last = performance.now();
  state: UIState;

  constructor(readonly canvas: HTMLCanvasElement, seed?: number) {
    this.world = new World(seed);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.rig = new CameraRig(canvas.clientWidth / Math.max(1, canvas.clientHeight));
    this.rig.groundHeight = (x, z) => {
      const lot = this.activeLot();
      if (lot) return levelBase(lot, this.state.level);
      return this.world.terrain.heightAt(Math.max(0, Math.min(255, x)), Math.max(0, Math.min(255, z)));
    };
    const start = this.world.lots.find((l) => l.owned)!;
    this.rig.focus(start.x + start.w / 2, start.y + start.h / 2 + 10, 150);
    this.state = {
      mode: "village",
      lotId: null,
      hoverLotId: null,
      level: 0,
      tool: "select",
      item: null,
      roomFloor: "floor-pine",
      floorFill: false,
      paintRoom: false,
      flip: false,
      dir: 0,
      roof: { type: "gable", pitch: 35, eave: 0.5, ridge: "x" },
      terrain: { mode: "raise", radius: 2 },
      wallView: "cutaway",
      money: this.world.money,
      canUndo: false,
      canRedo: false,
      undoLabel: "",
      redoLabel: "",
      preview: null,
      toast: null,
      rooms: 0,
      foundation: 0,
    };
    this.setupScene();
    this.world.onChange((kinds, lots) => {
      if (kinds.has("terrain")) updateTerrainMesh(this.terrainMesh, this.world);
      for (const id of lots) this.rebuildLot(id);
      this.refreshLotLines();
      this.syncState();
    });
    this.bindInput();
    this.resize();
    window.addEventListener("resize", () => this.resize());
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ------------------------------------------------------------------ store
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private set(p: Partial<UIState>): void {
    this.state = { ...this.state, ...p };
    for (const fn of this.listeners) fn();
  }
  private syncState(): void {
    const u = this.history.peekUndo(),
      r = this.history.peekRedo();
    const lot = this.activeLot();
    this.set({
      money: this.world.money,
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      undoLabel: u?.label ?? "",
      redoLabel: r?.label ?? "",
      rooms: lot ? detectRooms(this.world, lot, this.state.level).rooms.length : 0,
      foundation: lot?.foundation ?? 0,
    });
  }
  toast(msg: string): void {
    this.set({ toast: msg });
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.set({ toast: null }), 2600);
  }

  // ------------------------------------------------------------------ public actions (UI)
  setTool(tool: ToolId, item?: string | null): void {
    this.clearPlan();
    this.set({ tool, item: item !== undefined ? item : DEFAULT_ITEM[tool] });
  }
  setItem(item: string | null): void {
    this.set({ item });
  }
  setRoomFloor(id: string | null): void {
    this.set({ roomFloor: id });
  }
  setFloorFill(on: boolean): void {
    this.set({ floorFill: on });
  }
  setPaintRoom(on: boolean): void {
    this.set({ paintRoom: on });
  }
  setRoof(p: Partial<UIState["roof"]>): void {
    this.set({ roof: { ...this.state.roof, ...p } });
  }
  setTerrain(p: Partial<UIState["terrain"]>): void {
    this.set({ terrain: { ...this.state.terrain, ...p } });
  }
  cycleWallView(): void {
    const order: WallView[] = ["up", "cutaway", "down"];
    this.setWallView(order[(order.indexOf(this.state.wallView) + 1) % 3]);
  }
  setWallView(v: WallView): void {
    this.set({ wallView: v });
    if (this.state.lotId) this.rebuildLot(this.state.lotId);
  }
  setLevel(level: number): void {
    const lv = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, level));
    if (lv === this.state.level || this.state.mode !== "lot") return;
    this.clearPlan();
    this.set({ level: lv });
    const lot = this.activeLot();
    if (lot) {
      this.buildGrid(lot);
      this.rebuildLot(lot.id);
      this.updateBasementView();
    }
    this.syncState();
  }
  rotate(dir: 1 | -1): void {
    this.rig.rotateStep(dir);
  }
  /** R: rotate the stairs direction or the roof ridge. */
  rotateItem(): void {
    if (this.state.tool === "stairs") this.set({ dir: ((this.state.dir + 1) % 4) as Dir });
    else if (this.state.tool === "roof") this.setRoof({ ridge: this.state.roof.ridge === "x" ? "y" : "x" });
  }
  selectLot(id: number | null): void {
    this.set({ lotId: id });
    this.refreshLotLines();
  }
  buySelectedLot(): void {
    if (!this.state.lotId) return;
    const p = planBuyLot(this.world, this.state.lotId);
    if (!p.cmd) return this.toast(p.issues[0] ?? "Can't buy that lot.");
    this.exec(p.cmd);
    this.toast(`You bought ${this.world.lot(this.state.lotId)!.name}!`);
  }
  enterLot(id: number): void {
    const lot = this.world.lot(id);
    if (!lot) return;
    this.clearPlan();
    this.set({ mode: "lot", lotId: id, level: 0, tool: lot.owned ? "room" : "select", item: lot.owned ? "wall-plaster" : null });
    this.rig.bounds = { x0: lot.x - 6, z0: lot.y - 6, x1: lot.x + lot.w + 6, z1: lot.y + lot.h + 6 };
    this.rig.minDist = 6;
    this.rig.maxDist = 90;
    this.rig.focus(lot.x + lot.w / 2, lot.y + lot.h / 2, Math.max(lot.w, lot.h) * 1.05 + 6);
    this.buildGrid(lot);
    this.rebuildLot(id);
    this.refreshLotLines();
    this.syncState();
  }
  exitToVillage(): void {
    const id = this.state.lotId;
    this.clearPlan();
    this.set({ mode: "village", tool: "select", item: null, level: 0 });
    this.updateBasementView();
    this.rig.bounds = { x0: 0, z0: 0, x1: 256, z1: 256 };
    this.rig.minDist = 8;
    this.rig.maxDist = 320;
    this.rig.zoom(2.2);
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
      this.grid = null;
    }
    if (id) this.rebuildLot(id);
    this.refreshLotLines();
  }
  autoRoof(): void {
    const lot = this.activeLot();
    if (!lot || !this.state.item) return;
    const r = this.state.roof;
    const p = planAutoRoof(this.world, lot.id, { type: r.type, pitch: r.pitch, eave: r.eave, material: this.roofMaterial() });
    if (!p.cmd) return this.toast(p.issues[0]);
    if (this.exec(p.cmd)) this.toast(`Auto-roof: ${p.roofs!.length} section${p.roofs!.length > 1 ? "s" : ""} (${money(p.cost)})`);
  }
  setFoundation(h: number): void {
    const lot = this.activeLot();
    if (!lot) return;
    const p = planFoundation(this.world, lot.id, h);
    if (!p.cmd) return this.toast(p.issues[0]);
    this.exec(p.cmd);
  }
  undo(): void {
    if (this.history.undo(this.world)) this.toast(`Undid: ${this.history.peekRedo()?.label}`);
    this.syncState();
  }
  redo(): void {
    const label = this.history.peekRedo()?.label;
    if (this.history.redo(this.world)) this.toast(`Redid: ${label}`);
    else if (label) this.toast("Not enough money to redo that.");
    this.syncState();
  }
  private exec(c: Command): boolean {
    if (!this.history.exec(this.world, c)) {
      this.toast(`Not enough money: that costs ${money(c.cost)}.`);
      return false;
    }
    this.syncState();
    return true;
  }
  private roofMaterial(): string {
    return this.state.tool === "roof" && this.state.item ? this.state.item : "roof-shingle";
  }
  private roofOpts(): RoofOptions {
    return { ...this.state.roof, material: this.roofMaterial() };
  }

  // ------------------------------------------------------------------ scene
  private setupScene(): void {
    const s = this.scene;
    s.background = new THREE.Color("#bcd6ee");
    s.fog = new THREE.Fog("#cfe0f0", 380, 1500);
    s.add(new THREE.HemisphereLight("#dcecff", "#f3e6d4", 1.7));
    const sun = new THREE.DirectionalLight("#ffe3bd", 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    s.add(sun, sun.target);
    this.sun = sun;
    this.terrainMesh = buildTerrainMesh(this.world);
    const sur = buildSurroundings(this.world.terrain, this.world.seed);
    const forest = buildForest(this.world);
    this.scenery = [sur, forest];
    s.add(this.terrainMesh, sur, forest);
    this.lotLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 }));
    s.add(this.lotLines, this.lotFill, this.ghost);
    this.refreshLotLines();
    for (const l of this.world.lots) this.rebuildLot(l.id);
  }

  private resize(): void {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight;
    this.renderer.setSize(w, h, false);
    this.rig.camera.aspect = w / Math.max(1, h);
    this.rig.camera.updateProjectionMatrix();
  }

  private rebuildLot(id: number): void {
    const lot = this.world.lot(id);
    if (!lot) return;
    const old = this.lotMeshes.get(id);
    if (old) {
      this.scene.remove(old);
      old.geometry.dispose();
      this.lotMeshes.delete(id);
    }
    const active = this.state?.mode === "lot" && this.state.lotId === id;
    const geo = buildLotMesh(this.world, lot, {
      view: active ? this.state.wallView : "up",
      camDir: this.rig.forwardXZ(),
      activeLevel: active ? this.state.level : null,
    });
    this.lastCamDir = this.rig.forwardXZ();
    if (!geo) return;
    const m = new THREE.Mesh(geo, this.lotMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = `lot-${id}`;
    this.scene.add(m);
    this.lotMeshes.set(id, m);
  }

  /** In the basement, hide the ground so you can see down into the dig. */
  private updateBasementView(): void {
    const lot = this.activeLot();
    const under = !!lot && this.state.level < 0;
    this.terrainMesh.visible = !under;
    for (const o of this.scenery) o.visible = !under;
    if (this.pit) {
      this.scene.remove(this.pit);
      this.pit.geometry.dispose();
      this.pit = null;
    }
    if (!under || !lot) return;
    const mb = new MeshBuilder();
    const dirt = col("#6e5643"),
      dark = col("#57432f");
    const y0 = levelBase(lot, -1) - 0.05,
      y1 = lot.height;
    const pad = 3;
    const X0 = lot.x - pad,
      X1 = lot.x + lot.w + pad,
      Z0 = lot.y - pad,
      Z1 = lot.y + lot.h + pad;
    mb.quad([X0, y0, Z0], [X1, y0, Z0], [X1, y0, Z1], [X0, y0, Z1], dark, [0, 1, 0]);
    mb.quad([X0, y0, Z0], [X1, y0, Z0], [X1, y1, Z0], [X0, y1, Z0], dirt, [0, 0, 1]);
    mb.quad([X0, y0, Z1], [X1, y0, Z1], [X1, y1, Z1], [X0, y1, Z1], dirt, [0, 0, -1]);
    mb.quad([X0, y0, Z0], [X0, y0, Z1], [X0, y1, Z1], [X0, y1, Z0], dirt, [1, 0, 0]);
    mb.quad([X1, y0, Z0], [X1, y0, Z1], [X1, y1, Z1], [X1, y1, Z0], dirt, [-1, 0, 0]);
    this.pit = new THREE.Mesh(mb.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.scene.add(this.pit);
  }

  private refreshLotLines(): void {
    const pos: number[] = [],
      clr: number[] = [];
    const st = this.state;
    for (const l of this.world.lots) {
      const active = st?.mode === "lot" && st.lotId === l.id;
      if (st?.mode === "lot" && !active) continue;
      const c = col(l.owned ? "#f2b23a" : "#ffffff");
      const y = (active ? levelBase(l, st.level) : l.height) + 0.06;
      const pts: V3[] = [
        [l.x, y, l.y],
        [l.x + l.w, y, l.y],
        [l.x + l.w, y, l.y + l.h],
        [l.x, y, l.y + l.h],
      ];
      for (let i = 0; i < 4; i++) {
        const a = pts[i],
          b = pts[(i + 1) % 4];
        pos.push(...a, ...b);
        clr.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(clr, 3));
    this.lotLines.geometry.dispose();
    this.lotLines.geometry = g;
    this.lotFill.clear();
    if (st?.mode === "village") {
      for (const [id, colour, op] of [
        [st.hoverLotId, "#ffffff", 0.18],
        [st.lotId, "#f2b23a", 0.3],
      ] as [number | null, string, number][]) {
        const l = id ? this.world.lot(id) : null;
        if (!l) continue;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(l.w, l.h), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: op, depthWrite: false }));
        m.rotation.x = -Math.PI / 2;
        m.position.set(l.x + l.w / 2, l.height + 0.08, l.y + l.h / 2);
        this.lotFill.add(m);
      }
    }
  }

  private buildGrid(lot: Lot): void {
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
    }
    const pos: number[] = [];
    const y = levelBase(lot, this.state.level) + (this.state.level === 0 && lot.foundation === 0 ? 0.015 : 0.04);
    for (let x = lot.x; x <= lot.x + lot.w; x++) pos.push(x, y, lot.y, x, y, lot.y + lot.h);
    for (let z = lot.y; z <= lot.y + lot.h; z++) pos.push(lot.x, y, z, lot.x + lot.w, y, z);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    this.grid = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: "#8fa6bf", transparent: true, opacity: 0.35 }));
    this.scene.add(this.grid);
  }

  private frame(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const sp = this.rig.dist * 0.9 * dt;
    if (this.keys.has("w") || this.keys.has("arrowup")) this.rig.move(sp, 0);
    if (this.keys.has("s") || this.keys.has("arrowdown")) this.rig.move(-sp, 0);
    if (this.keys.has("a") || this.keys.has("arrowleft")) this.rig.move(0, -sp);
    if (this.keys.has("d") || this.keys.has("arrowright")) this.rig.move(0, sp);
    this.rig.update(dt);
    if (this.state.mode === "lot" && this.state.wallView === "cutaway" && this.state.lotId) {
      const f = this.rig.forwardXZ();
      if (f[0] * this.lastCamDir[0] + f[1] * this.lastCamDir[1] < Math.cos((8 * Math.PI) / 180)) this.rebuildLot(this.state.lotId);
    }
    const t = this.rig.target;
    const span = Math.min(260, Math.max(30, this.rig.dist * 0.9));
    this.sun.position.set(t.x - 60, t.y + 120, t.z + 40);
    this.sun.target.position.copy(t);
    const sc = this.sun.shadow.camera;
    if (sc.right !== span) {
      sc.left = -span;
      sc.right = span;
      sc.top = span;
      sc.bottom = -span;
      sc.far = 600;
      sc.updateProjectionMatrix();
    }
    this.renderer.render(this.scene, this.rig.camera);
  }

  // ------------------------------------------------------------------ picking
  private ndc(e: Ptr): THREE.Vector2 {
    const r = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  private rayPlane(e: Ptr, y: number): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.ndc(e), this.rig.camera);
    const hit = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), hit);
  }
  private activeLot(): Lot | null {
    return this.state?.mode === "lot" && this.state.lotId ? this.world.lot(this.state.lotId) ?? null : null;
  }
  private base(lot: Lot): number {
    return levelBase(lot, this.state.level);
  }
  private pickTerrain(e: Ptr): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.ndc(e), this.rig.camera);
    const hits = this.raycaster.intersectObject(this.terrainMesh);
    return hits.length ? hits[0].point : null;
  }
  private pickLot(e: Ptr): Lot | null {
    const p = this.pickTerrain(e);
    return p ? this.world.lotAtTile(Math.floor(p.x), Math.floor(p.z)) ?? null : null;
  }
  /**
   * Wall under the cursor on the active level, and which side of it the cursor is on. Candidates: where the ray hits
   * the lot mesh (a wall face) and where it crosses 1.2 m and 0.5 m above the floor.
   */
  private pickWall(e: Ptr, lot: Lot, maxD = 0.45): { key: string; side: Side } | null {
    const pts: THREE.Vector3[] = [];
    const base = this.base(lot);
    const mesh = this.lotMeshes.get(lot.id);
    if (mesh) {
      this.raycaster.setFromCamera(this.ndc(e), this.rig.camera);
      const hit = this.raycaster.intersectObject(mesh)[0];
      if (hit && hit.point.y > base + 0.1 && hit.point.y < base + 3.05) pts.push(hit.point);
    }
    for (const h of [1.2, 0.5]) {
      const p = this.rayPlane(e, base + h);
      if (p) pts.push(p);
    }
    let best: { key: string; side: Side } | null = null,
      bd = maxD;
    for (const p of pts)
      for (const w of lotWalls(this.world, lot, this.state.level)) {
        const ax = w.a.x,
          az = w.a.y,
          dx = w.b.x - ax,
          dz = w.b.y - az;
        const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz)));
        const d = Math.hypot(p.x - (ax + dx * t), p.z - (az + dz * t));
        if (d < bd) {
          bd = d;
          // pos side normal is (dz, -dx) in (x, z)
          const side: Side = (p.x - ax) * dz + (p.z - az) * -dx >= 0 ? "pos" : "neg";
          best = { key: w.key, side };
        }
      }
    if (best && this.drag?.side && this.drag.moved) best.side = this.drag.side;
    return best;
  }

  /** Test/debug hook: screen position of a grid point on the active (or given) lot at the active level. */
  gridToScreen(x: number, y: number, h = 0): { x: number; y: number } {
    this.rig.settle();
    const lot = this.activeLot() ?? this.world.lotAtPoint({ x, y });
    const base = lot ? (this.activeLot() ? this.base(lot) : lot.height) : this.world.terrain.h(x, y);
    const v = new THREE.Vector3(x, base + h, y).project(this.rig.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  // ------------------------------------------------------------------ input
  private bindInput(): void {
    const c = this.canvas;
    c.addEventListener("contextmenu", (e) => e.preventDefault());
    c.addEventListener("pointerdown", (e) => {
      c.setPointerCapture(e.pointerId);
      const lot = this.activeLot();
      let start: GP | null = null,
        startTile: GP | null = null,
        startF: THREE.Vector3 | null = null;
      if (lot && e.button === 0) {
        const p = this.state.tool === "terrain" ? this.pickTerrain(e) : this.rayPlane(e, this.base(lot));
        if (p) {
          start = { x: Math.round(p.x), y: Math.round(p.z) };
          startTile = { x: Math.floor(p.x), y: Math.floor(p.z) };
          startF = p.clone();
        }
      }
      this.drag = { button: e.button, x: e.clientX, y: e.clientY, start, startTile, startF, moved: false };
      if (lot && e.button === 0 && (this.state.tool === "paint" || this.state.tool === "sell")) this.drag.side = this.pickWall(e, lot)?.side;
      if (lot && e.button === 0 && this.state.tool === "terrain" && startF && !(e.ctrlKey || e.metaKey)) this.beginStroke(lot, startF);
    });
    c.addEventListener("pointermove", (e) => {
      const d = this.drag;
      if (d) {
        const dx = e.clientX - d.x,
          dy = e.clientY - d.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
        if (d.button === 2) this.rig.orbit(dx, dy);
        if (d.button === 1) this.rig.pan(dx, dy);
        if (d.button !== 0) {
          d.x = e.clientX;
          d.y = e.clientY;
          return;
        }
      }
      this.hover(e);
    });
    c.addEventListener("pointerup", (e) => {
      const d = this.drag;
      this.drag = null;
      if (!d || d.button !== 0) return;
      if (this.stroke) return this.endStroke(e);
      if (e.ctrlKey || e.metaKey || this.state.tool === "eyedropper") return this.eyedrop(e);
      this.click(e, d);
    });
    c.addEventListener("pointerleave", () => this.clearPlan());
    c.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.rig.zoom(Math.exp(e.deltaY * 0.0012));
      },
      { passive: false },
    );
    window.addEventListener("keydown", (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT") return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "z") {
        e.preventDefault();
        e.shiftKey ? this.redo() : this.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === "y") {
        e.preventDefault();
        this.redo();
        return;
      }
      if (k === "q") this.rotate(-1);
      else if (k === "e") this.rotate(1);
      else if (k === "c") this.cycleWallView();
      else if (k === "f") this.set({ flip: !this.state.flip });
      else if (k === "r") this.rotateItem();
      else if (k === "pageup") {
        e.preventDefault();
        this.setLevel(this.state.level + 1);
      } else if (k === "pagedown") {
        e.preventDefault();
        this.setLevel(this.state.level - 1);
      } else if (k === "escape") {
        if (this.state.mode === "lot" && this.state.tool === "select") this.exitToVillage();
        else this.setTool("select");
      } else if (k === "tab") {
        e.preventDefault();
        if (this.state.mode === "lot") this.exitToVillage();
        else if (this.state.lotId) {
          if (this.world.lot(this.state.lotId)?.owned) this.enterLot(this.state.lotId);
          else this.toast("Buy this lot first, then you can build on it.");
        }
      } else this.keys.add(k);
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener("blur", () => this.keys.clear());
  }

  private clearPlan(): void {
    this.plan = null;
    this.ghost.clear();
    if (this.state?.preview) this.set({ preview: null });
  }

  private showPlan(plan: Plan | null, e: Ptr, extra: (bad: boolean) => void = () => {}): void {
    this.plan = plan;
    this.ghost.clear();
    const lot = this.activeLot();
    if (!plan || !lot) {
      this.set({ preview: null });
      return;
    }
    const bad = !plan.cmd || plan.cost > this.world.money;
    const mb = new MeshBuilder();
    const c = col(bad ? "#e5534b" : "#59c27a");
    const base = this.base(lot);
    for (const w of plan.newWalls) {
      const h = w.kind === "full" ? 3 : 1;
      const a: V3 = [w.a.x, base, w.a.y],
        b: V3 = [w.b.x, base, w.b.y];
      const d = v3.sub(b, a);
      const len = Math.hypot(d[0], d[2]);
      const n: V3 = [d[2] / len, 0, -d[0] / len];
      mb.box(v3.add(a, v3.mul(n, -WALL_T / 2)), d, [0, h, 0], v3.mul(n, WALL_T), c);
    }
    for (const k of plan.newFloors) {
      const f = parseFloorKey(k);
      const y = base + 0.05;
      const corners: Record<Quarter, [V3, V3]> = {
        0: [[f.x, y, f.y], [f.x + 1, y, f.y]],
        1: [[f.x + 1, y, f.y], [f.x + 1, y, f.y + 1]],
        2: [[f.x + 1, y, f.y + 1], [f.x, y, f.y + 1]],
        3: [[f.x, y, f.y + 1], [f.x, y, f.y]],
      };
      mb.triOut(corners[f.q][0], corners[f.q][1], [f.x + 0.5, y, f.y + 0.5], c, [0, 1, 0]);
    }
    if (!mb.empty) this.ghost.add(new THREE.Mesh(mb.geometry(), this.ghostMat));
    extra(bad);
    const text = plan.issues.length ? plan.issues[0] : plan.cost > this.world.money ? `${money(plan.cost)}: not enough money` : plan.cost < 0 ? `Refund ${money(-plan.cost)}` : money(plan.cost);
    this.set({ preview: { x: e.clientX, y: e.clientY, text, bad } });
  }

  private ghostMesh(build: (mb: MeshBuilder) => void): void {
    const mb = new MeshBuilder();
    build(mb);
    if (!mb.empty) this.ghost.add(new THREE.Mesh(mb.geometry(), this.ghostMat));
  }

  private highlightSegs(lot: Lot, keys: string[], colour: string): void {
    const base = this.base(lot);
    this.ghostMesh((mb) => {
      for (const k of keys) {
        const { a, b } = parseWallKey(k);
        const A: V3 = [a.x, base, a.y],
          B: V3 = [b.x, base, b.y];
        const d = v3.sub(B, A);
        const len = Math.hypot(d[0], d[2]);
        const n: V3 = [d[2] / len, 0, -d[0] / len];
        mb.box(v3.add(A, v3.mul(n, -0.12)), d, [0, 3.02, 0], v3.mul(n, 0.24), col(colour));
      }
    });
  }

  private highlightSide(lot: Lot, keys: string[], side: Side, colour: string): void {
    const base = this.base(lot);
    this.ghostMesh((mb) => {
      for (const k of keys) {
        const { a, b } = parseWallKey(k);
        const d: V3 = [b.x - a.x, 0, b.y - a.y];
        const len = Math.hypot(d[0], d[2]);
        let n: V3 = [d[2] / len, 0, -d[0] / len];
        if (side === "neg") n = v3.mul(n, -1);
        const A = v3.add([a.x, base, a.y], v3.mul(n, WALL_T / 2 + 0.01));
        mb.box(A, d, [0, 3, 0], v3.mul(n, 0.04), col(colour));
      }
    });
  }

  private highlightTiles(lot: Lot, tiles: { x: number; y: number }[], colour: string, h = 0.06): void {
    const base = this.base(lot);
    this.ghostMesh((mb) => {
      for (const t of tiles) mb.aabb([t.x + 0.03, base + 0.02, t.y + 0.03], [t.x + 0.97, base + h, t.y + 0.97], col(colour));
    });
  }

  private cursorMarker(lot: Lot, p: GP): void {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 12), new THREE.MeshBasicMaterial({ color: "#2b6cb0" }));
    m.position.set(p.x, this.base(lot) + 0.06, p.y);
    this.ghost.add(m);
  }

  private brushRing(p: THREE.Vector3, r: number): void {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const x = p.x + Math.cos(a) * r,
        z = p.z + Math.sin(a) * r;
      pts.push(new THREE.Vector3(x, this.world.terrain.heightAt(Math.max(0, x), Math.max(0, z)) + 0.15, z));
    }
    this.ghost.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: "#2b6cb0" })));
  }

  private hover(e: Ptr): void {
    const st = this.state;
    if (st.mode === "village") {
      const l = this.pickLot(e);
      if ((l?.id ?? null) !== st.hoverLotId) {
        this.set({ hoverLotId: l?.id ?? null });
        this.refreshLotLines();
      }
      return;
    }
    const lot = this.activeLot();
    if (!lot || !lot.owned) return;
    const level = st.level;
    const base = this.base(lot);
    const p = st.tool === "terrain" ? this.pickTerrain(e) : this.rayPlane(e, base);
    if (!p) return;
    const pt: GP = { x: Math.round(p.x), y: Math.round(p.z) };
    const tile: GP = { x: Math.floor(p.x), y: Math.floor(p.z) };
    const d = this.drag && this.drag.button === 0 ? this.drag : null;
    switch (st.tool) {
      case "wall": {
        if (d?.start) this.showPlan(planWalls(this.world, lot.id, level, d.start, snapRun(d.start, pt), st.item!), e);
        else {
          this.clearPlan();
          this.cursorMarker(lot, pt);
        }
        break;
      }
      case "room": {
        if (d?.start) this.showPlan(planRoom(this.world, lot.id, level, d.start, pt, st.item!, st.roomFloor), e);
        else {
          this.clearPlan();
          this.cursorMarker(lot, pt);
        }
        break;
      }
      case "floor": {
        const fid = st.item === "erase" ? null : st.item;
        if (st.floorFill && fid) {
          const q = quarterAt(p.x - tile.x, p.z - tile.y);
          this.showPlan(planFloorFillRoom(this.world, lot.id, level, tile.x, tile.y, q, fid), e);
        } else this.showPlan(planFloorRect(this.world, lot.id, level, d?.startTile ?? tile, tile, fid), e);
        break;
      }
      case "paint": {
        if (!st.item) break;
        if (st.paintRoom) {
          const q = quarterAt(p.x - tile.x, p.z - tile.y);
          const plan = planPaintRoom(this.world, lot.id, level, tile.x, tile.y, q, st.item);
          this.showPlan(plan, e);
          break;
        }
        const hit = this.pickWall(e, lot);
        if (!hit) {
          this.clearPlan();
          break;
        }
        let keys = [hit.key];
        if (d?.start && d.moved) {
          const end = snapRun(d.start, pt);
          keys = runKeys(level, d.start, end).filter((k) => this.world.walls.has(k));
        }
        const side = d?.side ?? hit.side;
        const plan = planPaintWalls(this.world, lot.id, keys.map((k) => [k, side] as [string, Side]), st.item);
        this.showPlan(plan, e, (bad) => this.highlightSide(lot, keys, side, bad ? "#e5534b" : "#59c27a"));
        break;
      }
      case "door":
      case "window": {
        const hit = this.pickWall(e, lot);
        if (!hit || !st.item) {
          this.clearPlan();
          break;
        }
        const plan = planOpening(this.world, lot.id, hit.key, st.item, st.flip);
        const run = openingRun(this.world, hit.key, this.world.catalog.opening(st.item).width) ?? [hit.key];
        this.showPlan(plan, e, () => this.highlightSegs(lot, run, plan.cmd ? "#59c27a" : "#e5534b"));
        break;
      }
      case "stairs": {
        if (!st.item) break;
        const plan = planStair(this.world, lot.id, level, tile.x, tile.y, st.dir, st.item);
        const def = this.world.catalog.stair(st.item);
        const sx = { x: tile.x, y: tile.y, dir: st.dir };
        this.showPlan(plan, e, (bad) => {
          if (plan.stair) this.ghostMesh((mb) => buildStair(mb, plan.stair!, def, base + 0.03));
          else this.highlightTiles(lot, stairTiles(sx, def), bad ? "#e5534b" : "#59c27a");
        });
        break;
      }
      case "roof": {
        if (!st.item) break;
        if (d?.start && d.moved) {
          const plan = planRoof(this.world, lot.id, level, d.start, pt, this.roofOpts());
          this.showPlan(plan, e, () => {
            if (plan.roof) this.ghostMesh((mb) => buildRoof(mb, plan.roof!, base + 3, base, { ...this.world.catalog.roofLook(plan.roof!.material), gable: col("#efe4d2"), trim: col("#4a2e19") }));
          });
        } else {
          const r = roofAt(this.world, lot, p.x, p.z, level);
          if (r && r.level === level) {
            const plan = planRestyleRoof(this.world, lot.id, r.id, { ...this.roofOpts(), ridge: st.roof.ridge });
            this.showPlan(plan.cmd ? { ...plan, issues: [] } : plan, e);
            if (plan.cmd) this.set({ preview: { x: e.clientX, y: e.clientY, text: `Click: restyle this roof (${money(plan.cost)})`, bad: false } });
          } else {
            this.clearPlan();
            this.cursorMarker(lot, pt);
          }
        }
        break;
      }
      case "terrain": {
        this.clearPlan();
        this.brushRing(p, st.terrain.radius);
        if (this.stroke && d) this.dab(lot, p);
        break;
      }
      case "sell": {
        if (d?.start && d.moved) {
          const end = snapRun(d.start, pt);
          this.showPlan(planSellWalls(this.world, lot.id, level, d.start, end), e, () =>
            this.highlightSegs(lot, runKeys(level, d.start!, end).filter((k) => this.world.walls.has(k)), "#e5534b"),
          );
          break;
        }
        const hit = this.pickWall(e, lot);
        const oid = hit ? this.world.openingBySeg.get(hit.key) : undefined;
        const stair = stairAt(this.world, level, tile.x, tile.y);
        const roof = roofAt(this.world, lot, p.x, p.z, level);
        if (oid) {
          const o = this.world.openings.get(oid)!;
          this.showPlan(planSellOpening(this.world, oid), e, () => this.highlightSegs(lot, o.segs, "#e5534b"));
        } else if (stair) {
          this.showPlan(planSellStair(this.world, lot.id, stair.id), e, () => this.highlightTiles(lot, stairTiles(stair, this.world.catalog.stair(stair.def)), "#e5534b", 0.4));
        } else if (hit) {
          const { a, b } = parseWallKey(hit.key);
          this.showPlan(planSellWalls(this.world, lot.id, level, a, b), e, () => this.highlightSegs(lot, [hit.key], "#e5534b"));
        } else if (roof && (roof.level < level || st.wallView === "up")) {
          this.showPlan(planSellRoof(this.world, lot.id, roof.id), e);
        } else {
          this.clearPlan();
          this.cursorMarker(lot, pt);
        }
        break;
      }
      case "eyedropper":
        this.clearPlan();
        this.cursorMarker(lot, pt);
        break;
      default:
        this.clearPlan();
    }
  }

  // ------------------------------------------------------------------ terrain strokes (one undo step per drag)
  private beginStroke(lot: Lot, p: THREE.Vector3): void {
    const paint = this.state.terrain.mode === "paint";
    this.stroke = { kind: paint ? "ground" : "heights", before: new Map(), after: new Map(), flatten: this.world.terrain.heightAt(p.x, p.z), last: null };
    this.dab(lot, p);
  }
  private dab(lot: Lot, p: THREE.Vector3): void {
    const s = this.stroke!;
    if (s.last && s.last.distanceTo(p) < Math.max(0.4, this.state.terrain.radius * 0.35)) return;
    s.last = p.clone();
    const t = this.world.terrain;
    const r = this.state.terrain.radius;
    if (s.kind === "heights") {
      const mode = this.state.terrain.mode as Exclude<TerrainMode, "paint">;
      const next = brushHeights(this.world, lot, p.x, p.z, r, mode, s.after, s.flatten, terrainLocked(this.world, lot));
      for (const [i, v] of next) {
        if (!s.before.has(i)) s.before.set(i, t.heights[i]);
        t.heights[i] = v; // live preview; the command re-applies it
      }
      s.after = next;
    } else {
      const gi = Number(this.state.item ?? 0);
      for (const [i, [b, a]] of groundDab(this.world, lot, p.x, p.z, r, gi)) {
        if (!s.before.has(i)) s.before.set(i, b);
        t.ground[i] = a;
        s.after.set(i, a);
      }
    }
    updateTerrainMesh(this.terrainMesh, this.world, { x0: p.x - r - 2, y0: p.z - r - 2, x1: p.x + r + 2, y1: p.z + r + 2 });
  }
  private endStroke(e: Ptr): void {
    const s = this.stroke!;
    this.stroke = null;
    const lot = this.activeLot();
    const t = this.world.terrain;
    // undo the live preview, then run it as a real command
    for (const [i, v] of s.before) (s.kind === "heights" ? t.heights : t.ground)[i] = v;
    if (!lot) return updateTerrainMesh(this.terrainMesh, this.world);
    let plan: Plan;
    if (s.kind === "heights") plan = planTerrainStroke(this.world, lot.id, s.before, s.after, `${cap(this.state.terrain.mode)} ground`);
    else {
      const ground = new Map<number, [number, number]>();
      for (const [i, a] of s.after) if (s.before.get(i) !== a) ground.set(i, [s.before.get(i)!, a]);
      plan = planGroundChange(this.world, lot.id, ground, Number(this.state.item ?? 0));
    }
    if (plan.cmd) this.exec(plan.cmd);
    else this.toast(plan.issues[0]);
    updateTerrainMesh(this.terrainMesh, this.world);
    this.hover(e);
  }

  // ------------------------------------------------------------------ eyedropper (Ctrl+click)
  private eyedrop(e: Ptr): void {
    const lot = this.activeLot();
    if (!lot) return;
    const level = this.state.level;
    const hit = this.pickWall(e, lot);
    if (hit) {
      const oid = this.world.openingBySeg.get(hit.key);
      if (oid) {
        const def = this.world.catalog.opening(this.world.openings.get(oid)!.def);
        this.setTool(def.type, def.id);
        return this.toast(`Picked ${def.name}`);
      }
      const w = this.world.walls.get(hit.key)!;
      if (w.kind === "fence") {
        this.setTool("wall", w.style);
        return this.toast(`Picked ${this.world.catalog.wallStyle(w.style).name}`);
      }
      const ref = wallCover(this.world, w, hit.side);
      this.setTool("paint", ref);
      return this.toast(`Picked ${this.world.catalog.wallLook(ref).covering.name} (${this.world.catalog.wallLook(ref).sw.name ?? "default"})`);
    }
    const p = this.rayPlane(e, this.base(lot));
    if (!p) return;
    const tx = Math.floor(p.x),
      ty = Math.floor(p.z);
    const st = stairAt(this.world, level, tx, ty);
    if (st) {
      this.setTool("stairs", st.def);
      this.set({ dir: st.dir });
      return this.toast(`Picked ${this.world.catalog.stair(st.def).name}`);
    }
    const f = this.world.floors.get(floorKey(level, tx, ty, quarterAt(p.x - tx, p.z - ty)));
    if (f) {
      this.setTool("floor", f);
      return this.toast(`Picked ${this.world.catalog.floorLook(f).covering.name}`);
    }
    const r = roofAt(this.world, lot, p.x, p.z, MAX_LEVEL);
    if (r) {
      this.setTool("roof", r.material);
      this.setRoof({ type: r.type, pitch: r.pitch, eave: r.eave, ridge: r.ridge });
      return this.toast(`Picked ${this.world.catalog.roofType(r.type).name} roof, ${this.world.catalog.roofLook(r.material).material.name}`);
    }
    this.toast("Nothing to pick there.");
  }

  private click(e: PointerEvent, d: { start: GP | null; moved: boolean }): void {
    const st = this.state;
    if (st.mode === "village") {
      if (d.moved) return;
      const l = this.pickLot(e);
      this.selectLot(l?.id ?? null);
      return;
    }
    const plan = this.plan;
    if (plan?.cmd) {
      if (plan.cost > this.world.money) this.toast(`Not enough money: that costs ${money(plan.cost)}.`);
      else this.exec(plan.cmd);
    } else if (plan?.issues.length) this.toast(plan.issues[0]);
    this.clearPlan();
    this.hover(e);
  }

  /** Swatch helper for the UI: the item's id with a chosen swatch. */
  withSwatch(id: string, sw: number): string {
    return makeRef(id, sw);
  }
  itemId(): string | null {
    return this.state.item ? parseRef(this.state.item).id : null;
  }
}

function cap(s: string): string {
  return s[0].toUpperCase() + s.slice(1);
}

function runKeys(level: number, a: GP, b: GP): string[] {
  const n = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  const sx = Math.sign(b.x - a.x),
    sy = Math.sign(b.y - a.y);
  const keys: string[] = [];
  for (let i = 0; i < n; i++) keys.push(wallKey(level, { x: a.x + sx * i, y: a.y + sy * i }, { x: a.x + sx * (i + 1), y: a.y + sy * (i + 1) }));
  return keys;
}

function quarterAt(fx: number, fy: number): Quarter {
  const dx = fx - 0.5,
    dy = fy - 0.5;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 1 : 3;
  return dy > 0 ? 2 : 0;
}

