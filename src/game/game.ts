// Game: owns the World, History, renderer and input tools, and exposes a small store for the Preact UI.
import * as THREE from "three";
import { History, type Command } from "../core/commands";
import { planBuyLot, planFloorFillRoom, planFloorRect, planOpening, planRoom, planSellOpening, planSellWalls, planWalls, openingRun, type Plan } from "../core/plan";
import { detectRooms } from "../core/rooms";
import type { Lot } from "../core/terrain";
import type { GP, Quarter } from "../core/types";
import { parseFloorKey, parseWallKey, snapRun, wallKey } from "../core/walls";
import { World } from "../core/world";
import { CameraRig } from "../render/camera";
import { buildLotMesh, lotWalls, WALL_T, type WallView } from "../render/lotView";
import { col, MeshBuilder, v3, type V3 } from "../render/meshBuilder";
import { buildForest, buildSurroundings, buildTerrainMesh } from "../render/scenery";

export type Mode = "village" | "lot";
export type ToolId = "select" | "wall" | "room" | "floor" | "door" | "window" | "sell";

export interface UIState {
  mode: Mode;
  lotId: number | null; // selected (village) / active (lot edit)
  hoverLotId: number | null;
  tool: ToolId;
  item: string | null; // wall style / floor id / opening id
  roomFloor: string | null; // floor laid by the room tool
  floorFill: boolean; // floor tool: fill whole room on click
  flip: boolean; // doors/windows: which side faces out
  wallView: WallView;
  money: number;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string;
  redoLabel: string;
  preview: { x: number; y: number; text: string; bad: boolean } | null;
  toast: string | null;
  rooms: number;
}

const DEFAULT_ITEM: Record<ToolId, string | null> = {
  select: null,
  wall: "wall-plaster",
  room: "wall-plaster",
  floor: "floor-pine",
  door: "door-pine",
  window: "win-small",
  sell: null,
};

export const money = (n: number) => (n < 0 ? "-" : "") + "$" + Math.abs(Math.round(n)).toLocaleString("en-US");

export class Game {
  readonly world: World;
  readonly history = new History();
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  private sun!: THREE.DirectionalLight;
  private lotMeshes = new Map<number, THREE.Mesh>();
  private lotMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private ghost = new THREE.Group();
  private lotLines!: THREE.LineSegments;
  private lotFill = new THREE.Group();
  private grid: THREE.LineSegments | null = null;
  private terrainMesh!: THREE.Mesh;
  private raycaster = new THREE.Raycaster();
  private keys = new Set<string>();
  private lastCamDir: [number, number] = [0, 0];
  private drag: { button: number; x: number; y: number; start: GP | null; startTile: GP | null; moved: boolean } | null = null;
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
    this.rig.groundHeight = (x, z) => this.world.terrain.heightAt(Math.max(0, Math.min(255, x)), Math.max(0, Math.min(255, z)));
    const start = this.world.lots.find((l) => l.owned)!;
    this.rig.focus(start.x + start.w / 2, start.y + start.h / 2 + 10, 150);
    this.state = {
      mode: "village",
      lotId: null,
      hoverLotId: null,
      tool: "select",
      item: null,
      roomFloor: "floor-pine",
      floorFill: false,
      flip: false,
      wallView: "cutaway",
      money: this.world.money,
      canUndo: false,
      canRedo: false,
      undoLabel: "",
      redoLabel: "",
      preview: null,
      toast: null,
      rooms: 0,
    };
    this.setupScene();
    this.world.onChange((_k, lots) => {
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
    const lot = this.state.mode === "lot" && this.state.lotId ? this.world.lot(this.state.lotId) : null;
    this.set({
      money: this.world.money,
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      undoLabel: u?.label ?? "",
      redoLabel: r?.label ?? "",
      rooms: lot ? detectRooms(this.world, lot).rooms.length : 0,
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
  cycleWallView(): void {
    const order: WallView[] = ["up", "cutaway", "down"];
    this.setWallView(order[(order.indexOf(this.state.wallView) + 1) % 3]);
  }
  setWallView(v: WallView): void {
    this.set({ wallView: v });
    if (this.state.lotId) this.rebuildLot(this.state.lotId);
  }
  rotate(dir: 1 | -1): void {
    this.rig.rotateStep(dir);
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
    this.set({ mode: "lot", lotId: id, tool: lot.owned ? "room" : "select", item: lot.owned ? "wall-plaster" : null });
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
    this.set({ mode: "village", tool: "select", item: null });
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
    this.terrainMesh = buildTerrainMesh(this.world.terrain, this.world.seed);
    s.add(this.terrainMesh);
    s.add(buildSurroundings(this.world.terrain, this.world.seed));
    s.add(buildForest(this.world));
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
    const geo = buildLotMesh(this.world, lot, { view: active ? this.state.wallView : "up", camDir: this.rig.forwardXZ() });
    this.lastCamDir = this.rig.forwardXZ();
    if (!geo) return;
    const m = new THREE.Mesh(geo, this.lotMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = `lot-${id}`;
    this.scene.add(m);
    this.lotMeshes.set(id, m);
  }

  private refreshLotLines(): void {
    const pos: number[] = [],
      clr: number[] = [];
    const st = this.state;
    for (const l of this.world.lots) {
      const active = st?.mode === "lot" && st.lotId === l.id;
      if (st?.mode === "lot" && !active) continue;
      const c = col(l.owned ? "#f2b23a" : "#ffffff");
      const y = l.height + 0.06;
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
    // hover / selection fills (village mode)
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
    const y = lot.height + 0.015;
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
    // cutaway follows the camera direction
    if (this.state.mode === "lot" && this.state.wallView === "cutaway" && this.state.lotId) {
      const f = this.rig.forwardXZ();
      if (f[0] * this.lastCamDir[0] + f[1] * this.lastCamDir[1] < Math.cos((8 * Math.PI) / 180)) this.rebuildLot(this.state.lotId);
    }
    // shadows follow the view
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
  private ndc(e: { clientX: number; clientY: number }): THREE.Vector2 {
    const r = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  private rayPlane(e: { clientX: number; clientY: number }, y: number): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.ndc(e), this.rig.camera);
    const hit = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), hit);
  }
  private activeLot(): Lot | null {
    return this.state.mode === "lot" && this.state.lotId ? this.world.lot(this.state.lotId) ?? null : null;
  }
  private pickLot(e: { clientX: number; clientY: number }): Lot | null {
    this.raycaster.setFromCamera(this.ndc(e), this.rig.camera);
    const hits = this.raycaster.intersectObject(this.terrainMesh);
    if (!hits.length) return null;
    const p = hits[0].point;
    return this.world.lotAtTile(Math.floor(p.x), Math.floor(p.z)) ?? null;
  }
  /**
   * Wall under the cursor. Candidates: where the ray hits the lot's mesh (a wall face), and where it crosses
   * 1.2 m and 0.5 m above the floor (works for lowered cutaway walls too). Nearest wall within maxD wins.
   */
  private pickWall(e: { clientX: number; clientY: number }, lot: Lot, maxD = 0.45): string | null {
    const pts: THREE.Vector3[] = [];
    const mesh = this.lotMeshes.get(lot.id);
    if (mesh) {
      this.raycaster.setFromCamera(this.ndc(e), this.rig.camera);
      const hit = this.raycaster.intersectObject(mesh)[0];
      if (hit && hit.point.y > lot.height + 0.1) pts.push(hit.point);
    }
    for (const h of [1.2, 0.5]) {
      const p = this.rayPlane(e, lot.height + h);
      if (p) pts.push(p);
    }
    let best: string | null = null,
      bd = maxD;
    const walls = lotWalls(this.world, lot);
    for (const p of pts)
      for (const w of walls) {
        const ax = w.a.x,
          az = w.a.y,
          dx = w.b.x - ax,
          dz = w.b.y - az;
        const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz)));
        const d = Math.hypot(p.x - (ax + dx * t), p.z - (az + dz * t));
        if (d < bd) {
          bd = d;
          best = w.key;
        }
      }
    return best;
  }

  /** Test/debug hook: screen position of a grid point on the active (or given) lot's ground. */
  gridToScreen(x: number, y: number, h = 0): { x: number; y: number } {
    const lot = this.activeLot() ?? this.world.lotAtPoint({ x, y });
    const v = new THREE.Vector3(x, (lot?.height ?? this.world.terrain.h(x, y)) + h, y).project(this.rig.camera);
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
        startTile: GP | null = null;
      if (lot && e.button === 0) {
        const p = this.rayPlane(e, lot.height);
        if (p) {
          start = { x: Math.round(p.x), y: Math.round(p.z) };
          startTile = { x: Math.floor(p.x), y: Math.floor(p.z) };
        }
      }
      this.drag = { button: e.button, x: e.clientX, y: e.clientY, start, startTile, moved: false };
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
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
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
      else if (k === "escape") {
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

  private showPlan(plan: Plan | null, e: { clientX: number; clientY: number }, extra: () => void = () => {}): void {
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
    for (const w of plan.newWalls) {
      const h = w.kind === "full" ? 3 : 1;
      const a: V3 = [w.a.x, lot.height, w.a.y],
        b: V3 = [w.b.x, lot.height, w.b.y];
      const d = v3.sub(b, a);
      const len = Math.hypot(d[0], d[2]);
      const n: V3 = [d[2] / len, 0, -d[0] / len];
      mb.box(v3.add(a, v3.mul(n, -WALL_T / 2)), d, [0, h, 0], v3.mul(n, WALL_T), c);
    }
    for (const k of plan.newFloors) {
      const f = parseFloorKey(k);
      const y = lot.height + 0.05;
      const corners: Record<Quarter, [V3, V3]> = {
        0: [[f.x, y, f.y], [f.x + 1, y, f.y]],
        1: [[f.x + 1, y, f.y], [f.x + 1, y, f.y + 1]],
        2: [[f.x + 1, y, f.y + 1], [f.x, y, f.y + 1]],
        3: [[f.x, y, f.y + 1], [f.x, y, f.y]],
      };
      mb.triOut(corners[f.q][0], corners[f.q][1], [f.x + 0.5, y, f.y + 0.5], c, [0, 1, 0]);
    }
    if (!mb.empty) this.ghost.add(new THREE.Mesh(mb.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false })));
    extra();
    const text = plan.issues.length ? plan.issues[0] : plan.cost > this.world.money ? `${money(plan.cost)}: not enough money` : plan.cost < 0 ? `Refund ${money(-plan.cost)}` : money(plan.cost);
    this.set({ preview: { x: e.clientX, y: e.clientY, text, bad } });
  }

  private highlightSegs(lot: Lot, keys: string[], colour: string): void {
    const mb = new MeshBuilder();
    for (const k of keys) {
      const { a, b } = parseWallKey(k);
      const A: V3 = [a.x, lot.height, a.y],
        B: V3 = [b.x, lot.height, b.y];
      const d = v3.sub(B, A);
      const len = Math.hypot(d[0], d[2]);
      const n: V3 = [d[2] / len, 0, -d[0] / len];
      mb.box(v3.add(A, v3.mul(n, -0.12)), d, [0, 3.02, 0], v3.mul(n, 0.24), col(colour));
    }
    if (!mb.empty) this.ghost.add(new THREE.Mesh(mb.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.35, depthWrite: false })));
  }

  private cursorMarker(lot: Lot, p: GP): void {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 12), new THREE.MeshBasicMaterial({ color: "#2b6cb0" }));
    m.position.set(p.x, lot.height + 0.06, p.y);
    this.ghost.add(m);
  }

  private hover(e: PointerEvent): void {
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
    const p = this.rayPlane(e, lot.height);
    if (!p) return;
    const pt: GP = { x: Math.round(p.x), y: Math.round(p.z) };
    const tile: GP = { x: Math.floor(p.x), y: Math.floor(p.z) };
    const d = this.drag && this.drag.button === 0 ? this.drag : null;
    switch (st.tool) {
      case "wall": {
        if (d?.start) this.showPlan(planWalls(this.world, lot.id, 0, d.start, snapRun(d.start, pt), st.item!), e);
        else {
          this.clearPlan();
          this.cursorMarker(lot, pt);
        }
        break;
      }
      case "room": {
        if (d?.start) this.showPlan(planRoom(this.world, lot.id, 0, d.start, pt, st.item!, st.roomFloor), e);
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
          this.showPlan(planFloorFillRoom(this.world, lot.id, 0, tile.x, tile.y, q, fid), e);
        } else this.showPlan(planFloorRect(this.world, lot.id, 0, d?.startTile ?? tile, tile, fid), e);
        break;
      }
      case "door":
      case "window": {
        const k = this.pickWall(e, lot);
        if (!k || !st.item) {
          this.clearPlan();
          break;
        }
        const plan = planOpening(this.world, lot.id, k, st.item, st.flip);
        const run = openingRun(this.world, k, this.world.catalog.opening(st.item).width) ?? [k];
        this.showPlan(plan, e, () => this.highlightSegs(lot, run, plan.cmd ? "#59c27a" : "#e5534b"));
        break;
      }
      case "sell": {
        if (d?.start) {
          this.showPlan(planSellWalls(this.world, lot.id, 0, d.start, snapRun(d.start, pt)), e, () => {
            const end = snapRun(d.start!, pt);
            const keys: string[] = [];
            const n = Math.max(Math.abs(end.x - d.start!.x), Math.abs(end.y - d.start!.y));
            const sx = Math.sign(end.x - d.start!.x),
              sy = Math.sign(end.y - d.start!.y);
            for (let i = 0; i < n; i++) keys.push(wallKey(0, { x: d.start!.x + sx * i, y: d.start!.y + sy * i }, { x: d.start!.x + sx * (i + 1), y: d.start!.y + sy * (i + 1) }));
            this.highlightSegs(lot, keys.filter((k) => this.world.walls.has(k)), "#e5534b");
          });
          break;
        }
        const k = this.pickWall(e, lot);
        const oid = k ? this.world.openingBySeg.get(k) : undefined;
        if (oid) {
          const o = this.world.openings.get(oid)!;
          this.showPlan(planSellOpening(this.world, oid), e, () => this.highlightSegs(lot, o.segs, "#e5534b"));
        } else if (k) {
          const { a, b } = parseWallKey(k);
          this.showPlan(planSellWalls(this.world, lot.id, 0, a, b), e, () => this.highlightSegs(lot, [k], "#e5534b"));
        } else {
          this.clearPlan();
          this.cursorMarker(lot, pt);
        }
        break;
      }
      default:
        this.clearPlan();
    }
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
    } else if (plan?.issues.length && (d.moved || st.tool === "door" || st.tool === "window" || st.tool === "floor")) this.toast(plan.issues[0]);
    this.clearPlan();
    this.hover(e);
  }
}

function quarterAt(fx: number, fy: number): Quarter {
  // which triangle of the tile (fx, fy in 0..1) the point is in
  const dx = fx - 0.5,
    dy = fy - 0.5;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 1 : 3;
  return dy > 0 ? 2 : 0;
}
