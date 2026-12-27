// Game: owns the World, History, renderer and input tools, and exposes a small store for the Preact UI.
import * as THREE from "three";
import {
  brushHeights, groundDab, planGroundChange, planAutoRoof, planFoundation, planPaintRoom, planPaintWalls, planRestyleRoof, planRoof, planSellRoof, planSellStair,
  GROUND_MODES, planStair, planTerrainStroke, roofAt, stairAt, terrainLocked, wallCover, type RoofOptions, type TerrainMode,
} from "../core/build2";
import { makeRef, parseRef, type RoofTypeId } from "../core/catalog";
import { History, type Command } from "../core/commands";
import { planBuyLot, planFloorFillRoom, planFloorRect, planOpening, planRoom, planSellOpening, planSellWalls, planWalls, openingRun, type Plan } from "../core/plan";
import { detectRooms } from "../core/rooms";
import { stairTiles, type Dir } from "../core/stairs";
import { GROUND, type Lot } from "../core/terrain";
import { LEVEL_HEIGHT, MAX_LEVEL, MIN_LEVEL, type GP, type Quarter } from "../core/types";
import { floorKey, parseFloorKey, parseWallKey, snapRun, wallKey, type Side } from "../core/walls";
import { levelBase, World } from "../core/world";
import { CameraRig } from "../render/camera";
import { buildLotMesh, lotHasSeasonalRoof, lotWalls, WALL_T, type WallView } from "../render/lotView";
import { col, MeshBuilder, v3, type V3 } from "../render/meshBuilder";
import { buildRoof } from "../render/roofs";
import { buildForest, buildSurroundings, buildTerrainMesh, disposeGroup, setSurroundingsSeason, updateTerrainMesh } from "../render/scenery";
import { buildWaterMesh, disposeWater } from "../render/water"; // M9 render
import { seasonOf, type SeasonKind } from "../core/season"; // M9 render
import { buildStair } from "../render/stairs";
import { captureBlueprint, planPlaceBlueprint, STARTERS, type Blueprint } from "../core/blueprints";
import type { ObjectDef } from "../core/objectDefs";
import { footprint, objRef, planMoveObject, planPlaceObject, planRecolorObject, planSellObject, type PlacedObject } from "../core/objects";
import { classifyRooms, planSetRoomType, roomHint } from "../core/roomTypes";
import { serializeWorld } from "../core/save";
import { buildObjectModel } from "../render/objectModel";
import { objectPose } from "../render/objectsView";
import { saves, userBlueprints } from "./storage";
import { issueCounts, planBizSettings, villageBusinesses, type Business } from "../core/businesses";
import { planPaths, tileRun } from "../core/paths";
import { buildPathMesh } from "../render/paths";
import { buildLotObjects } from "../render/objectsView";
import { COMMONS, type BizSettings } from "../core/world";
import { MX0, MX1, MZ0 } from "../core/mountain";
import { planSellTrail, planTrail, planTrailSettings, trailAt, trailStats, type P2, type TrailChange, type TrailKind, type TrailStats } from "../core/trails";
import { liftAt, liftStats, planLift, planRenameLift, planSellLift, type LiftStats } from "../core/lifts";
import { skiNetwork, type SkiNetwork } from "../core/skiNetwork";
import { buildLift, buildMountainForest, buildMountainMesh, buildTrail, setMountainSeason, trailTop, type CarrierLines } from "../render/mountain";
import { newSim, Sim, TICKS_PER_SECOND } from "../core/sim/sim";
import type { Guest, SimState } from "../core/sim/types";
import { liftPoint } from "../core/sim/skiNav";
import { GuestsView, headingOf, type GuestPos, type GuestPose } from "../render/guests";
import { WeatherView } from "../render/weather";
import { countNear, liftProximity, ridersNear, Sound, waterProximity, type SfxName } from "../audio/sound";
import { OverlayView, overlayInSeason, type OverlayKind } from "../render/overlays";
import type { Ops } from "../core/sim/types";

export type Mode = "village" | "lot" | "mountain";
export type ToolId =
  | "select" | "wall" | "room" | "floor" | "paint" | "door" | "window" | "stairs" | "roof" | "terrain" | "sell" | "eyedropper"
  | "buy" | "hand" | "blueprint" | "capture" | "path" | "trail" | "lift";
export type Panel = "build" | "buy" | "blueprints" | "rooms" | "business";
export type VillagePanel = "lots" | "paths" | "outdoor" | "business";
export type MountainPanel = "trails" | "lifts" | "network";
export interface TrailRow {
  id: string;
  name: string;
  stats: TrailStats;
  groom: boolean;
  snow: boolean;
  glade: boolean;
  width: number;
  override: boolean;
  /** M9 */
  kind: TrailKind;
  from: string[];
  to: string[];
  issues: number;
}
export interface LiftRow {
  id: string;
  name: string;
  def: string;
  stats: LiftStats;
  down: string[];
  up: string[];
  issues: number;
}

export interface RoomRow {
  id: string;
  area: number;
  type: string | null; // type id in effect
  typeName: string;
  detected: string | null;
  chosen: boolean;
  ok: boolean; // has what the type needs
  hint: string;
  objects: number;
}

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
  panel: Panel;
  objRot: 0 | 1 | 2 | 3; // buy / hand / blueprint rotation
  buyRoom: string | null; // catalog filter: room tag
  buyFunc: string | null; // catalog filter: function tag
  held: string | null; // hand tool: object being carried
  roomRows: RoomRow[];
  myBlueprints: Blueprint[];
  savedAt: string | null; // last manual save
  autosavedAt: string | null;
  naming: { suggestion: string; size: string } | null; // "name this blueprint" box
  villagePanel: VillagePanel;
  pathWidth: number;
  businesses: Business[]; // on the active lot (lot mode) or the whole village
  bizFocus: string | null; // business key highlighted in the panel
  mtnPanel: MountainPanel;
  trailWidth: number;
  trailGlade: boolean;
  /** M9: what the trail tool paints */
  trailKind: TrailKind;
  liftBase: P2 | null; // lift tool: bottom station placed, waiting for the top
  skiFocus: { kind: "trail" | "lift"; id: string } | null;
  trailRows: TrailRow[];
  liftRows: LiftRow[];
  skiIssues: SkiNetwork["issues"];
  /** M6: the resort simulation UI */
  guest: number | null; // selected guest (inspector)
  resortOpen: boolean;
  speed: SimState["speed"];
  simV: number; // bumps when the sim advanced (UI refresh)
  overlay: OverlayKind; // M7 map overlay
  stats: boolean; // M8: frame stats box (F3)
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
  buy: null,
  hand: null,
  blueprint: null,
  capture: null,
  path: "path-cobble",
  trail: null,
  lift: "double",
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
  private labelBox: HTMLDivElement;
  private labels: { el: HTMLDivElement; x: number; y: number; z: number }[] = [];
  private autosaveTimer = 0;
  private draft: Blueprint | null = null;
  private pathMesh: THREE.Mesh | null = null;
  private bizLabels: { el: HTMLDivElement; x: number; z: number; lotId: number; top: number | null }[] = [];
  private bizTimer = 0;
  private mountainMesh!: THREE.Group;
  private mountainForest: THREE.Group | null = null;
  private villageForest: THREE.Group | null = null;
  private skiMesh: THREE.Mesh | null = null;
  private skiStroke: P2[] | null = null;
  private skiLabels: { el: HTMLDivElement; x: number; y: number; z: number }[] = [];
  state: UIState;
  readonly sim: Sim;
  readonly sound = new Sound();
  private soundTimer = 0;
  private lastMoney = 0;
  private lastAlerts = 0;
  private guestsView: GuestsView;
  private weatherView!: WeatherView;
  private overlayView!: OverlayView;
  private overlayTimer = 0;
  private headings = new Map<number, number>();
  private simUi = 0;
  private carrierMeshes: { mesh: THREE.Mesh; dir: [number, number, number]; spacing: number; sign: number; speed: number }[] = [];
  private carrierTravel = 0; // game seconds the lifts have run
  private simDay = 0;
  // M9 render: the season the scene is drawn for, the lake surfaces, the valley walls, and how long the last switch took
  private season: SeasonKind = "winter";
  private waterMesh: THREE.Mesh | null = null;
  private surroundings!: THREE.Mesh;
  seasonSwitchMs = 0;

  constructor(readonly canvas: HTMLCanvasElement, world?: World) {
    this.world = world ?? new World();
    this.labelBox = document.createElement("div");
    this.labelBox.className = "room-labels";
    canvas.parentElement?.appendChild(this.labelBox);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.rig = new CameraRig(canvas.clientWidth / Math.max(1, canvas.clientHeight));
    this.rig.groundHeight = (x, z) => {
      const lot = this.activeLot();
      if (lot) return levelBase(lot, this.state.level);
      if (this.state?.mode === "mountain") return this.world.heightAt(x, z);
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
      panel: "build",
      objRot: 0,
      buyRoom: null,
      buyFunc: null,
      held: null,
      roomRows: [],
      myBlueprints: userBlueprints.list(),
      savedAt: saves.get("slot")?.savedAt ?? null,
      autosavedAt: null,
      naming: null,
      villagePanel: "lots",
      pathWidth: 2,
      businesses: [],
      bizFocus: null,
      mtnPanel: "trails",
      trailWidth: 20,
      trailGlade: false,
      trailKind: "ski",
      liftBase: null,
      skiFocus: null,
      trailRows: [],
      liftRows: [],
      skiIssues: [],
      guest: null,
      resortOpen: false,
      speed: 0,
      simV: 0,
      overlay: "none",
      stats: new URLSearchParams(location.search).has("perf"),
    };
    this.setupScene();
    this.world.sim ??= newSim(this.world);
    this.world.sim.speed = 0; // always open paused
    this.sim = new Sim(this.world, this.world.sim);
    this.simDay = this.sim.state.day;
    this.guestsView = new GuestsView(this.scene, this.world);
    this.guestsView.setSeason(this.season); // M9 render
    this.sound.attachUnlock();
    this.lastMoney = this.world.money;
    this.lastAlerts = this.sim.state.alerts?.length ?? 0;
    this.overlayView = new OverlayView(this.scene);
    this.world.onChange((kinds, lots) => {
      if (kinds.has("terrain")) (updateTerrainMesh(this.terrainMesh, this.world), this.rebuildWater()); // M9 render: lakes follow the ground
      if (kinds.has("paths") || kinds.has("terrain")) this.rebuildPaths();
      if (kinds.has("trails") || kinds.has("lifts")) {
        this.rebuildSki();
        this.refreshSki();
      }
      for (const id of lots) this.rebuildLot(id);
      this.refreshLotLines();
      this.syncState();
      this.refreshRooms();
      this.scheduleBusinesses();
      this.scheduleAutosave();
    });
    this.bindInput();
    this.resize();
    window.addEventListener("resize", () => this.resize());
    this.renderer.setAnimationLoop(() => this.frame());
    this.refreshBusinesses();
    this.refreshSki();
  }

  // ------------------------------------------------------------------ simulation (M6)
  setSpeed(speed: SimState["speed"]): void {
    if (speed !== this.sim.state.speed) this.sound.play("click");
    this.sim.state.speed = speed;
    this.set({ speed });
  }
  setStats(on = !this.state.stats): void {
    this.set({ stats: on });
  }
  private soundTick(dt: number): void {
    this.soundTimer += dt;
    if (this.soundTimer < 0.25) return;
    this.soundTimer = 0;
    const st = this.sim.state;
    // money coming in, alerts, the season's end
    if (this.world.money - this.lastMoney >= 100 && st.speed !== 0) this.sound.play("cash");
    this.lastMoney = this.world.money;
    const al = st.alerts ?? [];
    if (al.length < this.lastAlerts) this.lastAlerts = 0;
    for (const a of al.slice(this.lastAlerts)) this.sound.play(a.kind === "season" ? "season" : a.bad ? "alertBad" : "alert");
    this.lastAlerts = al.length;
    // ambience around where the camera is looking
    const t = this.rig.target,
      min = this.sim.minute(),
      d = this.world.catalog.economy.day;
    const lo = this.state.mode === "mountain" ? 25 : 12;
    const guestsNear = countNear(st.guests.filter((g) => g.act.k !== "gone" && g.act.k !== "sleep"), t.x, t.z, Math.min(80, Math.max(lo, this.rig.dist * 0.5)));
    const [lOpen, lClose] = st.season?.kind === "summer" ? this.sim.liftHours() : [d.liftsOpen, d.liftsClose];
    const liftsRunning = st.speed !== 0 && min >= lOpen && min < lClose;
    const running = [...this.world.lifts.values()].filter((l) => !st.liftOps?.[l.id]?.closed && !st.liftOps?.[l.id]?.broken);
    const zoomFade = 1 - Math.min(1, Math.max(0, (this.rig.dist - 60) / 600));
    const liftNear = liftsRunning ? liftProximity(running, t.x, t.z, 40 + this.rig.dist * 0.25) * zoomFade : 0;
    // M9: summer ambience (lake lapping, bikes going by)
    const season = seasonOf(st),
      summer = season === "summer";
    const waterNear = summer ? waterProximity((x, z) => this.world.terrain.groundAt(Math.floor(x), Math.floor(z)) === GROUND.water, t.x, t.z, Math.min(40, 20 + this.rig.dist * 0.1)) * zoomFade : 0;
    const bikesNear = summer ? ridersNear(st.guests, (id) => this.world.trails.get(id)?.kind === "bike", t.x, t.z, Math.min(80, Math.max(lo, this.rig.dist * 0.5))) : 0;
    this.sound.ambience({ weather: st.weather?.kind ?? null, wind: st.weather?.wind ?? 0, minute: st.weather ? min : 600, mode: this.state.mode, guestsNear, liftNear, speed: st.speed, paused: st.speed === 0 || st.showReport != null, season, temp: st.weather?.tempHigh, waterNear, bikesNear });
  }
  setOverlay(kind: OverlayKind): void {
    this.set({ overlay: kind });
    this.refreshOverlay();
  }
  private refreshOverlay(): void {
    this.overlayTimer = 0;
    if (this.state.overlay !== "none" && !overlayInSeason(this.state.overlay, seasonOf(this.sim.state))) this.set({ overlay: "none" });
    this.overlayView.update(this.state.overlay, this.sim.ski(), this.sim.state, (x, z) => this.world.heightAt(x, z), this.world.trails);
  }
  /** Change resort operations (maintenance, avalanche control, snowmaking, season pass price). */
  setOps(change: Partial<Ops>): void {
    const s = this.sim.state;
    s.ops = { ...(s.ops ?? { maintenance: 1, avalancheControl: true, seasonPass: this.world.catalog.weather.seasonPass.default, snowmaking: true }), ...change };
    this.set({ simV: this.state.simV + 1 });
    this.scheduleAutosave();
  }
  dismissReport(): void {
    this.sim.state.showReport = null;
    this.set({ simV: this.state.simV + 1 });
  }
  selectGuest(id: number | null): void {
    this.guestsView.highlight(id);
    this.set({ guest: id });
  }
  toggleResort(open = !this.state.resortOpen): void {
    this.set({ resortOpen: open });
  }
  /** Readable names for lifts, trails and businesses (guest activity text). */
  simNames() {
    const places = this.sim.places();
    return {
      lift: (id: string) => this.world.lifts.get(id)?.name ?? "a lift",
      trail: (id: string) => this.world.trails.get(id)?.name ?? "a run",
      place: (id: string) => places.find((p) => p.id === id)?.name ?? "a business",
    };
  }
  private tickSim(dt: number): void {
    if (this.sim.state.showReport != null && this.sim.state.speed !== 0) this.setSpeed(0); // season over: paused while the report is up
    const ts = performance.now();
    const n = this.sim.advance(dt);
    const tg = performance.now();
    this.drawGuests();
    this.perf.sim += (tg - ts - this.perf.sim) * 0.05;
    this.perf.guests += (performance.now() - tg - this.perf.guests) * 0.05;
    this.soundTick(dt);
    this.overlayTimer += dt;
    if (this.state.overlay !== "none" && this.overlayTimer > 0.3) this.refreshOverlay();
    // chairs move with the clock (riders travel at the same speed); stopped when paused or the lifts are closed
    const min = this.sim.minute(),
      day = this.world.catalog.economy.day;
    if (n && min >= day.liftsOpen && min < day.liftsClose) this.carrierTravel += dt * TICKS_PER_SECOND[this.sim.state.speed] * this.world.catalog.economy.tickSeconds;
    for (const c of this.carrierMeshes) {
      const off = ((this.carrierTravel * c.speed) % c.spacing) * c.sign;
      c.mesh.position.set(c.dir[0] * off, c.dir[1] * off, c.dir[2] * off);
    }
    if (!n) return;
    this.simUi += dt;
    if (this.sim.state.day !== this.simDay) {
      this.simDay = this.sim.state.day;
      this.autosave();
    }
    if (this.simUi >= 0.25) {
      this.simUi = 0;
      const sel = this.state.guest !== null && !this.sim.guest(this.state.guest) ? { guest: null } : {};
      this.set({ money: this.world.money, simV: this.state.simV + 1, ...sel });
    }
  }
  private guestPose(g: Guest): GuestPose {
    switch (g.act.k) {
      case "ski": // M9 render: riders on a bike trail are on a bike
        return this.season === "summer" && this.world.trails.get(g.act.trail)?.kind === "bike" ? "bike" : "ski";
      case "slide":
        return this.season === "summer" ? "walk" : "ski"; // M9 render: sightseers come back down on foot
      case "ride":
        return "ride";
      case "walk":
      case "mwalk":
      case "hike": // M9 render: hikers walk the trail (x/z from the sim, heading from their movement)
        return "walk";
      default:
        return "stand";
    }
  }
  private guestPos(g: Guest, f: number): GuestPos | null {
    const a = g.act;
    if (a.k === "gone" || a.k === "sleep") return null;
    const ski = this.sim.ski();
    if (a.k === "use" && this.sim.caches().byId.get(a.place)?.biz.building) return null; // inside
    let x = (g.px ?? g.x) + (g.x - (g.px ?? g.x)) * f,
      z = (g.pz ?? g.z) + (g.z - (g.pz ?? g.z)) * f;
    let y: number;
    if (a.k === "ride" && ski.lifts.has(a.lift)) {
      const lift = ski.lifts.get(a.lift)!;
      const p = liftPoint(ski, a.lift, Math.min(1, a.t + (f * this.world.catalog.economy.tickSeconds) / Math.max(10, lift.rideTime)));
      (x = p.x), (z = p.z), (y = p.y);
      this.headings.set(g.id, p.heading);
      return { x, y, z, heading: p.heading };
    }
    if (g.level === null) {
      y = this.world.heightAt(x, z);
      // M9 render: hikers and riders stand on the raised trail ribbon, not under it
      const tk = a.k === "hike" || a.k === "ski" ? this.world.trails.get(a.trail)?.kind : undefined;
      if (tk === "hike" || tk === "bike") y += trailTop(tk, this.season) - 0.05;
    } else {
      const lot = this.world.lotAtTile(Math.floor(x), Math.floor(z));
      const inside = lot && (g.level !== 0 || this.world.floors.has(floorKey(0, Math.floor(x), Math.floor(z), 0)));
      if (inside && this.state.mode !== "lot") return null; // under a roof: hidden from outside
      if (inside && lot && (this.state.lotId !== lot.id || g.level > this.state.level)) return null;
      y = inside && lot ? levelBase(lot, g.level) : this.world.terrain.heightAt(Math.max(0, Math.min(255, x)), Math.max(0, Math.min(255, z)));
    }
    const dx = g.x - (g.px ?? g.x),
      dz = g.z - (g.pz ?? g.z);
    let h = this.headings.get(g.id) ?? 0;
    if (Math.abs(dx) + Math.abs(dz) > 1e-3) {
      h = headingOf(dx, dz);
      this.headings.set(g.id, h);
    }
    return { x, y, z, heading: h };
  }
  private drawGuests(): void {
    const f = this.sim.frac;
    this.guestsView.update(this.sim.state.guests, (g) => this.guestPos(g, f), (g) => this.guestPose(g), performance.now() / 1000);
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
  toast(msg: string, ms = 2600): void {
    this.set({ toast: msg });
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.set({ toast: null }), ms);
  }

  // ------------------------------------------------------------------ public actions (UI)
  setTool(tool: ToolId, item?: string | null): void {
    this.sound.play("click");
    if (tool !== "hand") this.dropHeld();
    this.clearPlan();
    if (this.state.mode === "mountain") {
      this.set({ tool, item: item !== undefined ? item : DEFAULT_ITEM[tool], liftBase: null });
      return;
    }
    const panel: Panel =
      this.state.mode === "village"
        ? this.state.panel
        : tool === "buy" || tool === "hand"
          ? "buy"
          : tool === "blueprint" || tool === "capture"
            ? "blueprints"
            : tool === "select" || tool === "sell" || tool === "eyedropper"
              ? this.state.panel
              : "build";
    this.set({ tool, item: item !== undefined ? item : DEFAULT_ITEM[tool], panel });
  }
  setItem(item: string | null): void {
    this.set({ item });
  }
  /** Bottom panel: Build tools, Buy catalog, Blueprints, Rooms. */
  setPanel(panel: Panel): void {
    this.sound.play("click");
    const tool: ToolId = panel === "build" ? "room" : panel === "buy" ? "buy" : panel === "blueprints" ? "blueprint" : "select";
    if (panel === "business") this.refreshBusinesses();
    this.dropHeld();
    this.clearPlan();
    this.set({ panel, tool, item: DEFAULT_ITEM[tool] });
    this.refreshRooms();
  }
  setBuyFilter(p: { room?: string | null; func?: string | null }): void {
    this.set({ buyRoom: p.room !== undefined ? p.room : this.state.buyRoom, buyFunc: p.func !== undefined ? p.func : this.state.buyFunc });
  }
  rotateObj(dir: 1 | -1 = 1): void {
    this.set({ objRot: ((this.state.objRot + dir + 4) % 4) as 0 | 1 | 2 | 3 });
  }
  setRoomType(roomId: string, typeId: string | null): void {
    const lot = this.activeLot();
    if (!lot) return;
    const p = planSetRoomType(this.world, lot.id, roomId, typeId);
    if (p.cmd) this.exec(p.cmd);
  }
  recolorHeld(sw: number): void {
    const id = this.state.held;
    if (!id) return;
    const p = planRecolorObject(this.world, id, sw);
    if (p.cmd) this.exec(p.cmd);
  }
  /** Look up a blueprint by id: starters first, then the player's own. */
  blueprint(id: string): Blueprint | undefined {
    return STARTERS.find((b) => b.id === id) ?? this.state.myBlueprints.find((b) => b.id === id);
  }
  deleteBlueprint(id: string): void {
    userBlueprints.remove(id);
    this.set({ myBlueprints: userBlueprints.list() });
  }
  /** Save the game into the browser's save slot. */
  saveGame(): boolean {
    const s = serializeWorld(this.world, "Saved game");
    const ok = saves.put("slot", s);
    if (ok) this.set({ savedAt: s.savedAt });
    this.toast(ok ? "Game saved." : "Couldn't save: the browser's storage is full or blocked.");
    return ok;
  }
  exportSave() {
    return serializeWorld(this.world, "Exported game");
  }
  /** Off for throwaway worlds (the ?bench=1 reference scene) so they never replace the player's autosave. */
  autosaveEnabled = true;
  private scheduleAutosave(): void {
    if (!this.autosaveEnabled) return;
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = window.setTimeout(() => this.autosave(), 1500);
  }
  autosave(): void {
    if (!this.autosaveEnabled) return;
    const s = serializeWorld(this.world, "Autosave");
    if (saves.put("autosave", s)) this.set({ autosavedAt: s.savedAt });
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
    this.refreshRooms();
  }
  rotate(dir: 1 | -1): void {
    this.rig.rotateStep(dir);
  }
  /** R: rotate the stairs direction, roof ridge, or the object / blueprint being placed. */
  rotateItem(): void {
    if (["buy", "hand", "blueprint"].includes(this.state.tool)) this.rotateObj(1);
    else if (this.state.tool === "stairs") this.set({ dir: ((this.state.dir + 1) % 4) as Dir });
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
    this.sound.play("click");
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
    this.refreshRooms();
    this.refreshBusinesses();
  }
  exitToVillage(): void {
    if (this.state.mode === "mountain") return this.leaveMountain();
    const id = this.state.lotId;
    this.dropHeld();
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
    this.refreshRooms();
    this.set({ villagePanel: "lots", bizFocus: null });
    this.refreshBusinesses();
  }
  // ------------------------------------------------------------------ mountain: actions
  enterMountain(): void {
    this.sound.play("click");
    if (this.state.mode === "lot") this.exitToVillage();
    this.clearPlan();
    this.set({ mode: "mountain", tool: this.state.mtnPanel === "lifts" ? "lift" : this.state.mtnPanel === "trails" ? "trail" : "select", item: this.state.mtnPanel === "lifts" ? this.state.item && this.world.catalog.lifts.some((l) => l.id === this.state.item) ? this.state.item : "double" : null, liftBase: null, lotId: null });
    this.rig.bounds = { x0: MX0 + 60, z0: MZ0 + 40, x1: MX1 - 60, z1: 120 };
    this.rig.minDist = 20;
    this.rig.maxDist = 900;
    // look up the mountain from the village (north), low enough to see the slopes rise
    this.rig.setYaw(0);
    this.rig.pitch = 0.5;
    this.rig.focus(128, -175, 720);
    this.refreshLotLines();
    for (const l of this.bizLabels) l.el.style.display = "none";
    this.refreshSki();
  }
  leaveMountain(): void {
    this.clearPlan();
    this.set({ mode: "village", tool: "select", item: null, liftBase: null, skiFocus: null });
    this.rig.bounds = { x0: 0, z0: 0, x1: 256, z1: 256 };
    this.rig.minDist = 8;
    this.rig.maxDist = 320;
    this.rig.setYaw(Math.PI / 4);
    this.rig.pitch = 0.75;
    this.rig.focus(128, 140, 300);
    this.refreshSki();
    this.refreshBusinesses();
  }
  setMtnPanel(panel: MountainPanel): void {
    this.clearPlan();
    const tool: ToolId = panel === "trails" ? "trail" : panel === "lifts" ? "lift" : "select";
    this.set({ mtnPanel: panel, tool, item: tool === "lift" ? (this.world.catalog.lifts.some((l) => l.id === this.state.item) ? this.state.item : "double") : null, liftBase: null });
  }
  setTrailWidth(n: number): void {
    this.set({ trailWidth: n, tool: "trail" });
  }
  setTrailGlade(on: boolean): void {
    this.set({ trailGlade: on, tool: "trail" });
  }
  /** M9: paint ski runs, hiking trails or bike trails (each kind has its own widths; the width snaps to the kind's default). */
  setTrailKind(kind: TrailKind): void {
    const T = this.world.catalog.trails;
    const widths = kind === "ski" ? T.widths : T[kind].widths;
    const w = widths.includes(this.state.trailWidth) ? this.state.trailWidth : widths[Math.min(1, widths.length - 1)];
    this.set({ trailKind: kind, trailWidth: w, tool: "trail" });
  }
  setTrailSettings(id: string, change: TrailChange): void {
    const p = planTrailSettings(this.world, id, change);
    if (p.cmd) this.exec(p.cmd);
    else if (p.issues[0] && p.issues[0] !== "No change.") this.toast(p.issues[0]);
  }
  renameLift(id: string, name: string): void {
    const p = planRenameLift(this.world, id, name);
    if (p.cmd) this.exec(p.cmd);
  }
  sellSki(kind: "trail" | "lift", id: string): void {
    const p = kind === "trail" ? planSellTrail(this.world, id) : planSellLift(this.world, id);
    if (p.cmd && this.exec(p.cmd)) {
      this.set({ skiFocus: null });
      this.toast(`${p.cmd.label} (refund ${money(-p.cost)})`);
    }
  }
  focusSki(kind: "trail" | "lift", id: string): void {
    this.set({ skiFocus: { kind, id }, mtnPanel: kind === "trail" ? "trails" : "lifts" });
    const t = kind === "trail" ? this.world.trails.get(id)?.points[0] : this.world.lifts.get(id)?.base;
    if (t && this.state.mode === "mountain") this.rig.focus(t.x, t.z + 120, Math.max(this.rig.dist, 260));
  }
  /** Rows, network issues and floating labels for the mountain panels. */
  refreshSki(): void {
    const net = skiNetwork(this.world);
    const count = (k: "trailId" | "liftId", id: string) => net.issues.filter((i) => i[k] === id && i.severity !== "tip").length;
    const trailRows: TrailRow[] = [...this.world.trails.values()].map((t) => ({
      id: t.id,
      name: t.name,
      stats: net.stats.get(t.id) ?? trailStats(this.world, t), // hiking trails aren't in the ski network
      kind: t.kind ?? "ski",
      groom: t.groom,
      snow: t.snow,
      glade: t.glade,
      width: t.width,
      override: !!t.rating,
      from: net.trailLinks.get(t.id)?.from ?? [],
      to: net.trailLinks.get(t.id)?.to ?? [],
      issues: count("trailId", t.id),
    }));
    const liftRows: LiftRow[] = [...this.world.lifts.values()].map((l) => ({
      id: l.id,
      name: l.name,
      def: l.def,
      stats: liftStats(this.world, this.world.catalog.lift(l.def), l.base, l.top, l.towers),
      down: net.liftLinks.get(l.id)!.down,
      up: net.liftLinks.get(l.id)!.up,
      issues: count("liftId", l.id),
    }));
    const focus = this.state.skiFocus;
    const stillThere = focus && (focus.kind === "trail" ? this.world.trails.has(focus.id) : this.world.lifts.has(focus.id));
    this.set({ trailRows, liftRows, skiIssues: net.issues, skiFocus: stillThere ? focus : null });
    for (const l of this.skiLabels) l.el.remove();
    this.skiLabels = [];
    if (this.state.mode !== "mountain") return;
    const sym: Record<string, string> = { circle: "●", square: "■", diamond: "◆", "double-diamond": "◆◆" };
    for (const r of trailRows) {
      const t = this.world.trails.get(r.id)!;
      const rating = this.world.catalog.rating(r.stats.rating);
      const el = document.createElement("div");
      el.className = "ski-label trail " + rating.id + (r.issues ? " warn" : "");
      el.dataset.testid = "ski-label";
      el.innerHTML = `<b style="color:${rating.id === "black" || rating.id === "double" ? "#111" : rating.color}">${sym[rating.sign]}</b> ${escapeHtml(t.name)}${r.issues ? ' <b class="badge warn">⚠</b>' : ""}`;
      el.onclick = () => this.focusSki("trail", r.id);
      this.labelBox.appendChild(el);
      const p = t.points[Math.floor(t.points.length / 2)]; // halfway down, clear of the busy top station
      this.skiLabels.push({ el, x: p.x, y: this.world.heightAt(p.x, p.z) + 6, z: p.z });
    }
    for (const r of liftRows) {
      const l = this.world.lifts.get(r.id)!;
      const el = document.createElement("div");
      el.className = "ski-label lift" + (r.issues ? " warn" : "");
      el.dataset.testid = "ski-label";
      el.innerHTML = `🚡 ${escapeHtml(l.name)}${r.issues ? ' <b class="badge warn">⚠</b>' : ""}`;
      el.onclick = () => this.focusSki("lift", r.id);
      this.labelBox.appendChild(el);
      this.skiLabels.push({ el, x: l.base.x, y: this.world.heightAt(l.base.x, l.base.z) + 10, z: l.base.z });
    }
  }
  /** Test/debug hook: screen position of a world point on the ground (mountain or village). */
  worldToScreen(x: number, z: number, h = 0): { x: number; y: number } {
    this.rig.settle();
    const v = new THREE.Vector3(x, this.world.heightAt(x, z) + h, z).project(this.rig.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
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
    if (this.history.undo(this.world)) (this.toast(`Undid: ${this.history.peekRedo()?.label}`), this.sound.play("undo"));
    this.syncState();
  }
  redo(): void {
    const label = this.history.peekRedo()?.label;
    if (this.history.redo(this.world)) (this.toast(`Redid: ${label}`), this.sound.play("undo"));
    else if (label) (this.toast("Not enough money to redo that."), this.sound.play("error"));
    this.syncState();
  }
  private exec(c: Command): boolean {
    if (!this.history.exec(this.world, c)) {
      this.toast(`Not enough money: that costs ${money(c.cost)}.`);
      this.sound.play("error");
      return false;
    }
    this.sound.play(this.sfxFor(c));
    this.syncState();
    return true;
  }
  /** Which sound an edit makes, from what it was and the tool in use. */
  private sfxFor(c: Command): SfxName {
    if (c.cost < 0) return "sell";
    const t = this.state.tool as string;
    if (this.state.mode === "mountain") return t === "trail" ? "trail" : t === "lift" ? "lift" : "click";
    if (t === "wall" || t === "room" || t === "roof" || t === "stairs") return "wall";
    if (t === "sell") return "sell";
    return "place";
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
    const hemi = new THREE.HemisphereLight("#dcecff", "#f3e6d4", 1.7);
    s.add(hemi);
    const sun = new THREE.DirectionalLight("#ffe3bd", 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    s.add(sun, sun.target);
    this.sun = sun;
    this.weatherView = new WeatherView(s, { sun, hemi });
    this.season = seasonOf(this.world.sim); // M9 render: a loaded summer save is built summer from the start
    this.terrainMesh = buildTerrainMesh(this.world);
    const sur = buildSurroundings(this.world.terrain, this.world.seed, this.season);
    this.surroundings = sur;
    const forest = buildForest(this.world);
    this.villageForest = forest;
    this.mountainMesh = buildMountainMesh(this.world);
    this.scenery = [sur, forest, this.mountainMesh];
    s.add(this.terrainMesh, sur, forest, this.mountainMesh);
    this.lotLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 }));
    s.add(this.lotLines, this.lotFill, this.ghost);
    this.refreshLotLines();
    for (const l of this.world.lots) this.rebuildLot(l.id);
    this.rebuildLot(COMMONS);
    this.rebuildPaths();
    this.rebuildSki();
    this.rebuildWater();
  }

  // M9 render: lakes (flat water in summer, ice in winter), rebuilt when the ground changes
  private rebuildWater(): void {
    if (this.waterMesh) this.scenery = this.scenery.filter((o) => o !== this.waterMesh);
    disposeWater(this.waterMesh);
    this.waterMesh = buildWaterMesh(this.world.terrain, this.season, this.world.seed);
    if (!this.waterMesh) return;
    this.scene.add(this.waterMesh);
    this.scenery.push(this.waterMesh);
  }

  // M9 render: when the season changes, recolour the scene in place (terrain and mountain colours, valley walls, pines,
  // trails, snowy roofs, lakes, guest clothes). No reload; timed in seasonSwitchMs.
  private applySeason(): void {
    const season = seasonOf(this.sim.state);
    if (season === this.season) return;
    const t0 = performance.now();
    this.season = season;
    updateTerrainMesh(this.terrainMesh, this.world);
    setMountainSeason(this.mountainMesh, season);
    setSurroundingsSeason(this.surroundings, season);
    this.rebuildSki(); // trail looks by season; the forests are rebuilt with or without snow caps
    this.rebuildWater();
    for (const l of this.world.lots) if (lotHasSeasonalRoof(this.world, l)) this.rebuildLot(l.id);
    this.guestsView.setSeason(season);
    this.seasonSwitchMs = performance.now() - t0;
  }

  // ------------------------------------------------------------------ mountain: meshes
  /** Trails, lifts and both forests (trees are cleared along runs and lift lines). */
  private rebuildSki(): void {
    if (this.skiMesh) {
      this.scene.remove(this.skiMesh);
      this.skiMesh.geometry.dispose();
      this.skiMesh = null;
    }
    const mb = new MeshBuilder();
    for (const t of this.world.trails.values()) buildTrail(mb, this.world, t);
    for (const m of this.carrierMeshes) (this.scene.remove(m.mesh), m.mesh.geometry.dispose());
    this.carrierMeshes = [];
    for (const l of this.world.lifts.values()) {
      const mv: CarrierLines = { up: new MeshBuilder(), down: new MeshBuilder(), spacing: 10, dir: [0, 0, 0], slope: 1 };
      buildLift(mb, this.world, l, { movers: mv });
      const ride = liftStats(this.world, this.world.catalog.lift(l.def), l.base, l.top, l.towers).rideTime;
      const speed = (Math.hypot(l.top.x - l.base.x, l.top.z - l.base.z) / Math.max(10, ride)) * 1; // horizontal m per game second
      for (const [b, sign] of [[mv.up, 1], [mv.down, -1]] as const) {
        if (b.empty) continue;
        const mesh = new THREE.Mesh(b.geometry(), this.lotMat);
        mesh.castShadow = true;
        mesh.name = "carriers";
        this.scene.add(mesh);
        this.carrierMeshes.push({ mesh, dir: mv.dir, spacing: mv.spacing, sign, speed });
      }
    }
    if (!mb.empty) {
      this.skiMesh = new THREE.Mesh(mb.geometry(), this.lotMat);
      this.skiMesh.castShadow = this.skiMesh.receiveShadow = true;
      this.skiMesh.name = "ski";
      this.scene.add(this.skiMesh);
    }
    for (const which of ["mountain", "village"] as const) {
      const old = which === "mountain" ? this.mountainForest : this.villageForest;
      if (old) {
        this.scene.remove(old);
        disposeGroup(old);
        this.scenery = this.scenery.filter((o) => o !== old);
      }
      const f = which === "mountain" ? buildMountainForest(this.world) : buildForest(this.world);
      if (which === "mountain") this.mountainForest = f;
      else this.villageForest = f;
      this.scene.add(f);
      this.scenery.push(f);
    }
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
    if (id === COMMONS) {
      // public land: outdoor objects that aren't on any lot
      const mb = new MeshBuilder();
      const hidden = this.state?.held ? new Set([this.state.held]) : new Set<string>();
      for (const o of this.world.objects.values()) if (this.world.lotAtTile(o.x, o.y)) hidden.add(o.id);
      buildLotObjects(mb, this.world, lot, (l) => l === 0, hidden);
      if (mb.empty) return;
      const m = new THREE.Mesh(mb.geometry(), this.lotMat);
      m.castShadow = m.receiveShadow = true;
      m.name = "commons";
      this.scene.add(m);
      this.lotMeshes.set(id, m);
      return;
    }
    const geo = buildLotMesh(this.world, lot, {
      view: active ? this.state.wallView : "up",
      camDir: this.rig.forwardXZ(),
      activeLevel: active ? this.state.level : null,
      hidden: this.state?.held ? new Set([this.state.held]) : undefined,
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

  private rebuildPaths(): void {
    if (this.pathMesh) {
      this.scene.remove(this.pathMesh);
      this.pathMesh.geometry.dispose();
      this.pathMesh = null;
    }
    const mb = new MeshBuilder();
    buildPathMesh(mb, this.world);
    if (mb.empty) return;
    this.pathMesh = new THREE.Mesh(mb.geometry(), this.lotMat);
    this.pathMesh.receiveShadow = true;
    this.pathMesh.name = "paths";
    this.scene.add(this.pathMesh);
  }

  // ------------------------------------------------------------------ businesses: list + labels
  private scheduleBusinesses(): void {
    clearTimeout(this.bizTimer);
    this.bizTimer = window.setTimeout(() => this.refreshBusinesses(), 120);
  }
  refreshBusinesses(): void {
    if (!this.state) return;
    const lotMode = this.state.mode === "lot" && this.state.lotId !== null;
    const v = villageBusinesses(this.world, lotMode ? this.state.lotId! : undefined);
    this.set({ businesses: v.businesses });
    for (const l of this.bizLabels) l.el.remove();
    this.bizLabels = [];
    for (const b of v.businesses) {
      const lot = this.world.lot(b.at.lotId) ?? this.world.commons;
      const n = issueCounts(b.issues);
      const el = document.createElement("div");
      el.className = "biz-label" + (n.error ? " error" : n.warn ? " warn" : " ok");
      el.dataset.testid = "biz-label";
      el.dataset.biz = b.def.id;
      const badge = n.error ? `<b class="badge error">⛔ ${n.error}</b>` : n.warn ? `<b class="badge warn">⚠ ${n.warn}</b>` : `<b class="badge ok">✓</b>`;
      el.innerHTML = `<span class="ic">${b.def.icon}</span> ${escapeHtml(b.def.name)}${b.tier ? ` <i>${escapeHtml(b.tier)}</i>` : ""} ${badge}`;
      el.title = [b.name, ...b.issues.map((i) => `${i.severity === "error" ? "⛔" : i.severity === "warn" ? "⚠" : "💡"} ${i.text}`)].join("\n");
      el.onclick = () => this.focusBusiness(b.key);
      this.labelBox.appendChild(el);
      this.bizLabels.push({ el, x: b.at.x, z: b.at.y, lotId: lot.id, top: b.building ? b.at.level : null });
    }
  }
  /** Open the Businesses panel on one business. */
  focusBusiness(key: string): void {
    const b = this.state.businesses.find((x) => x.key === key);
    if (!b) return;
    if (this.state.mode === "lot") this.set({ panel: "business", tool: "select", item: null, bizFocus: key });
    else this.set({ villagePanel: "business", tool: "select", item: null, bizFocus: key });
  }
  setBizSettings(key: string, change: Partial<BizSettings>): void {
    const b = this.state.businesses.find((x) => x.key === key);
    if (!b) return;
    const p = planBizSettings(this.world, b, change);
    if (p.cmd) this.exec(p.cmd);
  }
  setVillagePanel(panel: VillagePanel): void {
    this.clearPlan();
    const tool: ToolId = panel === "paths" ? "path" : panel === "outdoor" ? "buy" : "select";
    this.set({ villagePanel: panel, tool, item: panel === "paths" ? this.state.item?.startsWith("path-") ? this.state.item : "path-cobble" : panel === "outdoor" ? null : null });
  }
  setPathWidth(n: number): void {
    this.set({ pathWidth: Math.max(1, Math.min(4, n)) });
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

  /** Frame timing (ms, smoothed) for the performance pass: total JS per frame, and its parts. Read by the perf test. */
  readonly perf = { frame: 0, sim: 0, guests: 0, render: 0, labels: 0, frames: 0 };
  private frame(): void {
    const now = performance.now();
    const raw = (now - this.last) / 1000;
    const dt = Math.min(0.1, raw);
    this.last = now;
    const sp = this.rig.dist * 0.9 * dt;
    if (this.keys.has("w") || this.keys.has("arrowup")) this.rig.move(sp, 0);
    if (this.keys.has("s") || this.keys.has("arrowdown")) this.rig.move(-sp, 0);
    if (this.keys.has("a") || this.keys.has("arrowleft")) this.rig.move(0, -sp);
    if (this.keys.has("d") || this.keys.has("arrowright")) this.rig.move(0, sp);
    this.rig.update(dt);
    this.tickSim(Math.min(1, raw)); // the clock keeps game time on slow computers (up to 1 s of catch-up per frame)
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
    // weather and time of day (before the first tick of a new game: the plain midday look)
    const st = this.sim.state;
    const fresh = !st.weather;
    this.applySeason(); // M9 render
    this.weatherView.paused = st.speed === 0;
    this.weatherView.setWeather(fresh ? null : st.weather!, fresh ? 600 : this.sim.minute(), this.season);
    this.weatherView.update(dt, this.rig.camera, this.rig.target, this.rig.dist);
    const t1 = performance.now();
    this.renderer.render(this.scene, this.rig.camera);
    const t2 = performance.now();
    this.placeLabels();
    const t3 = performance.now();
    const p = this.perf,
      k = 0.05;
    p.render += (t2 - t1 - p.render) * k;
    p.labels += (t3 - t2 - p.labels) * k;
    p.frame += (t3 - now - p.frame) * k;
    p.frames++;
  }

  // ------------------------------------------------------------------ rooms: types + floating labels
  private refreshRooms(): void {
    const lot = this.activeLot();
    for (const l of this.labels) l.el.remove();
    this.labels = [];
    if (!lot || !this.state) {
      if (this.state?.roomRows.length) this.set({ roomRows: [] });
      return;
    }
    const level = this.state.level;
    const infos = classifyRooms(this.world, lot, level);
    const types = this.world.catalog.roomTypes;
    const rows: RoomRow[] = infos.map((i) => ({
      id: i.room.id,
      area: i.room.area,
      type: i.type?.id ?? null,
      typeName: i.type?.name ?? "No type",
      detected: i.detected?.id ?? null,
      chosen: i.chosen,
      ok: !!i.type && !i.needs.length,
      hint: roomHint(i, types),
      objects: i.objects.length,
    }));
    this.set({ roomRows: rows });
    const base = levelBase(lot, level);
    infos.forEach((i, n) => {
      const el = document.createElement("div");
      el.className = "room-label" + (rows[n].type ? (rows[n].ok ? " ok" : " warn") : " none");
      el.textContent = rows[n].type ? rows[n].typeName : "Room";
      el.title = rows[n].hint;
      el.dataset.testid = "room-label";
      this.labelBox.appendChild(el);
      // anchor: the middle of the room's bounding box, nudged to a tile that is actually in the room
      const b = i.room.bbox;
      this.labels.push({ el, x: (b.x0 + b.x1) / 2, y: base + 1.4, z: (b.y0 + b.y1) / 2 });
    });
  }
  private placeLabels(): void {
    const r0 = this.canvas.getBoundingClientRect();
    const v0 = new THREE.Vector3();
    for (const l of this.bizLabels) {
      // buildings: just above the highest storey you can see (in lot view, the level you're on); amenities: above the ground
      let y: number;
      if (l.top !== null) {
        const lot = this.world.lot(l.lotId)!;
        const lv = this.state.mode === "lot" && this.state.wallView !== "up" ? Math.min(l.top, this.state.level) : l.top;
        y = levelBase(lot, lv) + LEVEL_HEIGHT + (lv === l.top ? 2.2 : 0.6);
      } else y = this.world.terrain.heightAt(l.x, l.z) + 2.6;
      v0.set(l.x, y, l.z).project(this.rig.camera);
      const off = v0.z > 1 || Math.abs(v0.x) > 1.05 || Math.abs(v0.y) > 1.05 || this.state.mode === "mountain";
      l.el.style.display = off ? "none" : "";
      const sy = Math.max(r0.top + 72, r0.top + ((1 - v0.y) / 2) * r0.height); // never under the top bar
      l.el.style.transform = `translate(${r0.left + ((v0.x + 1) / 2) * r0.width}px, ${sy}px) translate(-50%, -100%)`;
    }
    const clickable = this.state.tool === "select" ? "auto" : "none"; // labels mustn't swallow a trail stroke or lift click
    for (const l of this.skiLabels) {
      v0.set(l.x, l.y, l.z).project(this.rig.camera);
      const off = v0.z > 1 || Math.abs(v0.x) > 1.05 || Math.abs(v0.y) > 1.05;
      l.el.style.display = off ? "none" : "";
      l.el.style.pointerEvents = clickable;
      const sy = Math.max(r0.top + 72, r0.top + ((1 - v0.y) / 2) * r0.height);
      l.el.style.transform = `translate(${r0.left + ((v0.x + 1) / 2) * r0.width}px, ${sy}px) translate(-50%, -100%)`;
    }
    if (!this.labels.length) return;
    const show = this.state.mode === "lot" ? "" : "none";
    const r = this.canvas.getBoundingClientRect();
    const v = new THREE.Vector3();
    for (const l of this.labels) {
      v.set(l.x, l.y, l.z).project(this.rig.camera);
      const off = v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1;
      l.el.style.display = off ? "none" : show;
      l.el.style.transform = `translate(${r.left + ((v.x + 1) / 2) * r.width}px, ${r.top + ((1 - v.y) / 2) * r.height}px) translate(-50%, -50%)`;
    }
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
  /** Ground under the cursor anywhere: the mountain or the village terrain. */
  private pickGround(e: Ptr): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.ndc(e), this.rig.camera);
    const hits = this.raycaster.intersectObjects([this.mountainMesh, this.terrainMesh], true);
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
      if (!lot && e.button === 0 && this.state.mode === "village") {
        const p = this.pickTerrain(e);
        if (p) {
          start = { x: Math.round(p.x), y: Math.round(p.z) };
          startTile = { x: Math.floor(p.x), y: Math.floor(p.z) };
          startF = p.clone();
        }
      }
      if (lot && e.button === 0) {
        const p = this.state.tool === "terrain" ? this.pickTerrain(e) : this.rayPlane(e, this.base(lot));
        if (p) {
          start = { x: Math.round(p.x), y: Math.round(p.z) };
          startTile = { x: Math.floor(p.x), y: Math.floor(p.z) };
          startF = p.clone();
        }
      }
      this.drag = { button: e.button, x: e.clientX, y: e.clientY, start, startTile, startF, moved: false };
      if (this.state.mode === "mountain" && e.button === 0 && this.state.tool === "trail") {
        const p = this.pickGround(e);
        this.skiStroke = p ? [{ x: p.x, z: p.z }] : null;
      }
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
      if (!d.moved && this.state.tool === "select") {
        this.raycaster.setFromCamera(this.ndc(e), this.rig.camera);
        const gid = this.guestsView.pick(this.raycaster);
        if (gid !== null) return this.selectGuest(gid);
      }
      if (this.state.mode === "mountain") return this.clickMountain(e, d);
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
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || el?.isContentEditable) return;
      // Enter/Space on a focused button presses that button (not "pause")
      if ((e.key === " " || e.key === "Enter") && (tag === "BUTTON" || el?.getAttribute?.("role") === "button")) return;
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
      if (k === " ") {
        e.preventDefault();
        this.setSpeed(this.sim.state.speed === 0 ? 1 : 0);
        return;
      }
      if (e.key === "F3") {
        e.preventDefault();
        this.setStats();
        return;
      }
      if (k === "1" || k === "2" || k === "3" || k === "4") {
        this.setSpeed(([1, 3, 10, 100] as const)[Number(k) - 1]);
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
      } else if (k === "delete" || k === "backspace") {
        if (this.state.held) this.sellHeld();
      } else if (k === "escape") {
        if (this.state.held) {
          this.dropHeld();
          this.clearPlan();
        } else if (this.state.mode === "mountain") {
          if (this.state.liftBase) {
            this.set({ liftBase: null });
            this.clearPlan();
          } else if (this.state.tool !== "select") this.setMtnPanel("network");
          else this.leaveMountain();
        } else if (this.state.mode === "lot" && this.state.tool === "select") this.exitToVillage();
        else if (this.state.mode === "village") this.setVillagePanel("lots");
        else this.setTool("select");
      } else if (k === "m" && this.state.mode !== "lot") {
        this.state.mode === "mountain" ? this.leaveMountain() : this.enterMountain();
      } else if (k === "tab") {
        e.preventDefault();
        if (this.state.mode !== "village") this.exitToVillage();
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
    const lot = this.activeLot() ?? (this.state.mode !== "lot" ? this.world.commons : null);
    if (!plan || !lot) {
      this.set({ preview: null });
      return;
    }
    const bad = !plan.cmd || plan.cost > this.world.money;
    const mb = new MeshBuilder();
    const c = col(bad ? "#e5534b" : "#59c27a");
    for (const w of plan.newWalls) {
      const h = w.kind === "full" ? 3 : 1;
      const base = levelBase(lot, w.level);
      const a: V3 = [w.a.x, base, w.a.y],
        b: V3 = [w.b.x, base, w.b.y];
      const d = v3.sub(b, a);
      const len = Math.hypot(d[0], d[2]);
      const n: V3 = [d[2] / len, 0, -d[0] / len];
      mb.box(v3.add(a, v3.mul(n, -WALL_T / 2)), d, [0, h, 0], v3.mul(n, WALL_T), c);
    }
    for (const k of plan.newFloors) {
      const f = parseFloorKey(k);
      const y = levelBase(lot, f.level) + 0.05;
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
    if (st.mode === "mountain") return this.hoverMountain(e);
    if (st.mode === "village") {
      if (st.tool === "path" || st.tool === "buy" || (st.tool === "sell" && st.villagePanel !== "lots")) return this.hoverVillage(e);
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
        const obj = this.pickObject(e, lot);
        if (obj) {
          this.showPlan(planSellObject(this.world, obj.id), e, () => this.outlineObject(lot, obj, "#e5534b"));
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
      case "buy": {
        if (!st.item) {
          this.clearPlan();
          break;
        }
        const def = this.world.catalog.object(parseRef(st.item).id);
        const { x, y, rot } = this.anchor(lot, def, this.surfacePoint(e, lot) ?? p, st.objRot, e);
        const plan = planPlaceObject(this.world, lot.id, st.item, level, x, y, rot);
        this.showPlan(plan, e, (bad) => plan.obj && this.ghostObject(lot, plan.obj, def, bad));
        break;
      }
      case "hand": {
        if (st.held) {
          const o = this.world.objects.get(st.held);
          if (!o) {
            this.set({ held: null });
            break;
          }
          const def = this.world.catalog.object(o.def);
          const { x, y, rot } = this.anchor(lot, def, this.surfacePoint(e, lot) ?? p, st.objRot, e);
          const plan = planMoveObject(this.world, o.id, level, x, y, rot);
          const shown = plan.obj ?? { ...o, x, y, rot };
          this.showPlan(plan.issues[0] === "It's already there." ? { ...plan, issues: ["Click to put it back."] } : plan.cmd ? { ...plan, issues: [] } : plan, e, (bad) =>
            this.ghostObject(lot, shown, def, bad && plan.issues[0] !== "It's already there."),
          );
          if (plan.cmd) this.set({ preview: { x: e.clientX, y: e.clientY, text: "Click to put it here (free)", bad: false } });
        } else {
          const o = this.pickObject(e, lot);
          this.clearPlan();
          if (o) {
            this.outlineObject(lot, o, "#2b6cb0");
            this.set({ preview: { x: e.clientX, y: e.clientY, text: `${this.world.catalog.object(o.def).name}: click to pick up`, bad: false } });
          }
        }
        break;
      }
      case "blueprint": {
        const bp = st.item ? this.blueprint(st.item) : undefined;
        if (!bp) {
          this.clearPlan();
          break;
        }
        const [bw, bh] = st.objRot % 2 ? [bp.h, bp.w] : [bp.w, bp.h];
        const plan = planPlaceBlueprint(this.world, lot.id, bp, pt.x - Math.floor(bw / 2), pt.y - Math.floor(bh / 2), st.objRot);
        this.showPlan(plan, e, (bad) => {
          if (!plan.placed) return;
          const c = bad ? "#e5534b" : "#59c27a";
          if (bad) {
            // draw the outline of what didn't fit
            this.ghostMesh((mb) => {
              for (const w of plan.placed!.walls) {
                const b0 = levelBase(lot, w.level);
                const a: V3 = [w.a.x, b0, w.a.y],
                  b: V3 = [w.b.x, b0, w.b.y];
                const d = v3.sub(b, a);
                const len = Math.hypot(d[0], d[2]);
                const n: V3 = [d[2] / len, 0, -d[0] / len];
                mb.box(v3.add(a, v3.mul(n, -WALL_T / 2)), d, [0, 3, 0], v3.mul(n, WALL_T), col(c));
              }
            });
          }
          for (const o of plan.placed.objects) this.ghostObject(lot, o, this.world.catalog.object(o.def), bad);
        });
        break;
      }
      case "capture": {
        if (d?.start && d.moved) {
          const x0 = Math.min(d.start.x, pt.x),
            y0 = Math.min(d.start.y, pt.y),
            x1 = Math.max(d.start.x, pt.x),
            y1 = Math.max(d.start.y, pt.y);
          this.ghost.clear();
          const tiles: { x: number; y: number }[] = [];
          for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) tiles.push({ x, y });
          this.highlightTiles(lot, tiles, "#2b6cb0", 0.08);
          this.set({ preview: { x: e.clientX, y: e.clientY, text: `${x1 - x0} × ${y1 - y0} m: let go to save as a blueprint`, bad: false } });
        } else {
          this.clearPlan();
          this.cursorMarker(lot, pt);
          this.set({ preview: { x: e.clientX, y: e.clientY, text: "Drag a box around a building", bad: false } });
        }
        break;
      }
      default:
        this.clearPlan();
    }
  }

  // ------------------------------------------------------------------ mountain tools: trails, lifts, selling
  private hoverMountain(e: Ptr): void {
    const st = this.state;
    const p = this.pickGround(e);
    if (!p) return this.clearPlan();
    const here = { x: p.x, z: p.z };
    if (st.tool === "trail") {
      const stroke = this.skiStroke;
      if (stroke && this.drag?.button === 0) {
        const last = stroke[stroke.length - 1];
        if (Math.hypot(here.x - last.x, here.z - last.z) >= 3) stroke.push(here);
        if (stroke.length < 2) return;
        const plan = planTrail(this.world, stroke, { width: st.trailWidth, glade: st.trailGlade, kind: st.trailKind });
        this.showPlan(plan, e, (bad) => {
          if (plan.trail) this.ghostMesh((mb) => buildTrail(mb, this.world, plan.trail!, { ghost: bad ? "#e5534b" : this.world.catalog.rating(plan.stats!.rating).color }));
        });
        if (plan.stats && plan.cmd) {
          const r = this.world.catalog.rating(plan.stats.rating);
          this.set({ preview: { x: e.clientX, y: e.clientY, text: `${r.name} (${Math.round(plan.stats.p90)}°) · ${Math.round(plan.stats.length)} m · ${money(plan.cost)}`, bad: plan.cost > this.world.money } });
        }
        return;
      }
      this.set({ preview: { x: e.clientX, y: e.clientY, text: "Drag down the slope to paint a trail", bad: false } });
      return;
    }
    if (st.tool === "lift" && st.item) {
      if (!st.liftBase) {
        this.ghost.clear();
        this.set({ preview: { x: e.clientX, y: e.clientY, text: "Click to place the bottom station", bad: false } });
        return;
      }
      const plan = planLift(this.world, st.item, st.liftBase, here);
      this.showPlan(plan, e, (bad) => plan.lift && this.ghostMesh((mb) => buildLift(mb, this.world, plan.lift!, { ghost: bad ? "#e5534b" : "#59c27a" })));
      if (plan.cmd && plan.stats)
        this.set({ preview: { x: e.clientX, y: e.clientY, text: `${Math.round(plan.stats.length)} m, rises ${Math.round(plan.stats.rise)} m · ${plan.stats.towers} towers · ${money(plan.cost)}`, bad: plan.cost > this.world.money } });
      return;
    }
    if (st.tool === "sell" || st.tool === "select") {
      const l = liftAt(this.world, here);
      const t = l ? undefined : trailAt(this.world, here);
      if (!l && !t) return this.clearPlan();
      if (st.tool === "select") {
        this.ghost.clear();
        this.set({ preview: { x: e.clientX, y: e.clientY, text: l ? l.name : t!.name, bad: false } });
        return;
      }
      const plan = l ? planSellLift(this.world, l.id) : planSellTrail(this.world, t!.id);
      this.showPlan(plan, e, () => this.ghostMesh((mb) => (l ? buildLift(mb, this.world, l, { ghost: "#e5534b" }) : buildTrail(mb, this.world, t!, { ghost: "#e5534b" }))));
    }
  }
  private clickMountain(e: PointerEvent, d: { moved: boolean }): void {
    const st = this.state;
    const p = this.pickGround(e);
    if (st.tool === "trail") {
      const stroke = this.skiStroke;
      this.skiStroke = null;
      const plan = this.plan;
      this.clearPlan();
      if (!stroke || stroke.length < 2 || !d.moved) return this.toast("Drag down the slope to paint a trail.");
      if (plan?.cmd) {
        if (this.exec(plan.cmd)) this.toast(`${plan.cmd.label}: ${money(plan.cost)}`);
      } else if (plan?.issues.length) this.toast(plan.issues[0]);
      return;
    }
    if (!p) return;
    const here = { x: p.x, z: p.z };
    if (st.tool === "lift" && st.item) {
      if (!st.liftBase) {
        this.set({ liftBase: here });
        return;
      }
      const plan = planLift(this.world, st.item, st.liftBase, here);
      if (plan.cmd) {
        if (this.exec(plan.cmd)) {
          this.set({ liftBase: null });
          this.toast(`${plan.cmd.label}: ${money(plan.cost)}`);
          this.clearPlan();
        }
      } else this.toast(plan.issues[0] ?? "Can't build a lift there.");
      return;
    }
    if (st.tool === "sell") {
      const plan = this.plan;
      if (plan?.cmd) this.exec(plan.cmd);
      this.clearPlan();
      this.hoverMountain(e);
      return;
    }
    if (st.tool === "select" && !d.moved) {
      const l = liftAt(this.world, here);
      const t = l ? undefined : trailAt(this.world, here);
      if (l) this.focusSki("lift", l.id);
      else if (t) this.focusSki("trail", t.id);
    }
  }

  // ------------------------------------------------------------------ village tools: paths, outdoor objects, selling outdoor things
  private hoverVillage(e: Ptr): void {
    const st = this.state;
    const p = this.pickTerrain(e);
    if (!p) return this.clearPlan();
    const tile = { x: Math.floor(p.x), y: Math.floor(p.z) };
    const d = this.drag && this.drag.button === 0 ? this.drag : null;
    if (st.tool === "path") {
      const w = st.pathWidth;
      const a = d?.startTile ?? tile;
      const tiles = tileRun(a, tile, w);
      const plan = planPaths(this.world, tiles, st.item === "erase" ? null : st.item);
      this.showPlan(plan, e, (bad) => this.highlightGround(plan.tiles?.length ? plan.tiles : tiles, bad ? "#e5534b" : st.item === "erase" ? "#e5a54b" : "#59c27a"));
      return;
    }
    if (st.tool === "sell") {
      const o = this.pickObjectVillage(e);
      if (!o) return this.clearPlan();
      const lot = this.world.ownerLot(o.x, o.y);
      this.showPlan(planSellObject(this.world, o.id), e, () => this.outlineObject(lot, o, "#e5534b"));
      return;
    }
    if (st.tool === "buy" && st.item) {
      const def = this.world.catalog.object(parseRef(st.item).id);
      const [W, D] = footprint(def, st.objRot);
      const x = Math.round(p.x - W / 2),
        y = Math.round(p.z - D / 2);
      const lot = this.world.ownerLot(x, y);
      const plan = planPlaceObject(this.world, lot.id, st.item, 0, x, y, st.objRot);
      this.showPlan(plan, e, (bad) => plan.obj && this.ghostObject(lot, plan.obj, def, bad));
    }
  }
  private highlightGround(tiles: GP[], colour: string): void {
    this.ghostMesh((mb) => {
      const t = this.world.terrain;
      const c = col(colour);
      for (const g of tiles) {
        const h = (x: number, y: number) => t.heightAt(x, y) + 0.12;
        const a: V3 = [g.x + 0.04, h(g.x, g.y), g.y + 0.04],
          b: V3 = [g.x + 0.96, h(g.x + 1, g.y), g.y + 0.04],
          cc: V3 = [g.x + 0.96, h(g.x + 1, g.y + 1), g.y + 0.96],
          dd: V3 = [g.x + 0.04, h(g.x, g.y + 1), g.y + 0.96];
        mb.triOut(a, b, cc, c, [0, 1, 0]);
        mb.triOut(a, cc, dd, c, [0, 1, 0]);
      }
    });
  }
  /** Outdoor objects (any lot or the commons) under the cursor, for village-view selling. */
  private pickObjectVillage(e: Ptr): PlacedObject | undefined {
    this.raycaster.setFromCamera(this.ndc(e), this.rig.camera);
    let best: PlacedObject | undefined,
      bd = Infinity;
    const hit = new THREE.Vector3();
    for (const o of this.world.objects.values()) {
      if (o.level !== 0) continue;
      const def = this.world.catalog.object(o.def);
      if (!def.outdoor) continue;
      const lot = this.world.ownerLot(o.x, o.y);
      const box = this.objectBox(lot, o, def);
      if (def.h < 0.15) box.max.y = box.min.y + 0.15;
      if (this.raycaster.ray.intersectBox(box, hit) && hit.distanceTo(this.raycaster.ray.origin) < bd) {
        bd = hit.distanceTo(this.raycaster.ray.origin);
        best = o;
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ objects: anchoring, ghosts, picking
  /** Where an object goes for a cursor position: centred on the cursor; wall objects turn to face away from the nearest wall. */
  private anchor(lot: Lot, def: ObjectDef, p: THREE.Vector3, rot: 0 | 1 | 2 | 3, e?: Ptr): { x: number; y: number; rot: 0 | 1 | 2 | 3 } {
    if (def.place === "wall" && e) {
      // pointing at a wall: hang it on the side you're looking at
      const hit = this.pickWall(e, lot, 0.6);
      if (hit) {
        const { a, b } = parseWallKey(hit.key);
        let tile: GP | null = null,
          r: 0 | 1 | 2 | 3 = 0;
        if (a.y === b.y) [tile, r] = hit.side === "pos" ? [{ x: Math.min(a.x, b.x), y: a.y - 1 }, 2] : [{ x: Math.min(a.x, b.x), y: a.y }, 0];
        else if (a.x === b.x) [tile, r] = hit.side === "pos" ? [{ x: a.x, y: Math.min(a.y, b.y) }, 3] : [{ x: a.x - 1, y: Math.min(a.y, b.y) }, 1];
        if (tile) {
          const [W, D] = footprint(def, r);
          return { x: r % 2 ? tile.x : tile.x - Math.floor((W - 1) / 2), y: r % 2 ? tile.y - Math.floor((D - 1) / 2) : tile.y, rot: r };
        }
      }
    }
    if (def.place === "wall") {
      const tx = Math.floor(p.x),
        ty = Math.floor(p.z);
      const fx = p.x - tx,
        fy = p.z - ty;
      const lv = this.state.level;
      const full = (a: GP, b: GP) => this.world.walls.get(wallKey(lv, a, b))?.kind === "full";
      // candidate walls around the cursor tile, nearest edge first: N -> faces south (0), W -> east (3), S -> north (2), E -> west (1)
      const cands: [number, 0 | 1 | 2 | 3][] = [];
      if (full({ x: tx, y: ty }, { x: tx + 1, y: ty })) cands.push([fy, 0]);
      if (full({ x: tx, y: ty }, { x: tx, y: ty + 1 })) cands.push([fx, 3]);
      if (full({ x: tx, y: ty + 1 }, { x: tx + 1, y: ty + 1 })) cands.push([1 - fy, 2]);
      if (full({ x: tx + 1, y: ty }, { x: tx + 1, y: ty + 1 })) cands.push([1 - fx, 1]);
      cands.sort((a, b) => a[0] - b[0]);
      const r = cands.length ? cands[0][1] : rot;
      const [W, D] = footprint(def, r);
      // wide wall objects extend along the wall from the cursor tile
      return { x: r % 2 ? tx : tx - Math.floor((W - 1) / 2), y: r % 2 ? ty - Math.floor((D - 1) / 2) : ty, rot: r };
    }
    const [W, D] = footprint(def, rot);
    void lot;
    return { x: Math.round(p.x - W / 2), y: Math.round(p.z - D / 2), rot };
  }
  /** Where the cursor ray first meets something built on the active level (floor, furniture top), if anywhere. */
  private surfacePoint(e: Ptr, lot: Lot): THREE.Vector3 | null {
    const mesh = this.lotMeshes.get(lot.id);
    if (!mesh) return null;
    this.raycaster.setFromCamera(this.ndc(e), this.rig.camera);
    const base = this.base(lot);
    for (const h of this.raycaster.intersectObject(mesh)) {
      if (h.point.y < base - 0.05) continue;
      if (h.point.y > base + 2.6) continue; // walls / ceiling lamps: look further
      // only horizontal-ish surfaces count (floors, table tops), not wall faces
      if (h.face && Math.abs(h.face.normal.y) < 0.7) continue;
      return h.point;
    }
    return null;
  }
  private ghostObject(lot: Lot, o: Pick<PlacedObject, "x" | "y" | "rot" | "level" | "id" | "sw">, def: ObjectDef, bad: boolean): void {
    const mb = new MeshBuilder();
    const sw = def.swatches[Math.min(o.sw, def.swatches.length - 1)];
    buildObjectModel(mb, def, sw, objectPose(this.world, lot, o, def), bad ? "#e5534b" : undefined);
    if (mb.empty) return;
    const m = new THREE.Mesh(mb.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: bad ? 0.55 : 0.8 }));
    this.ghost.add(m);
    this.outlineObject(lot, o, bad ? "#e5534b" : "#59c27a", def);
  }
  /** World-space box of a placed object (for picking and outlines). */
  private objectBox(lot: Lot, o: Pick<PlacedObject, "x" | "y" | "rot" | "level" | "id">, def: ObjectDef): THREE.Box3 {
    const pose = objectPose(this.world, lot, o, def);
    const [W, D] = footprint(def, o.rot);
    const box = new THREE.Box3(new THREE.Vector3(o.x, pose.y, o.y), new THREE.Vector3(o.x + W, pose.y + def.h, o.y + D));
    if (def.place === "wall") {
      // only the strip against the wall
      const f = [[0, 1], [-1, 0], [0, -1], [1, 0]][o.rot];
      if (f[1] > 0) box.max.z = box.min.z + 0.45;
      if (f[1] < 0) box.min.z = box.max.z - 0.45;
      if (f[0] > 0) box.max.x = box.min.x + 0.45;
      if (f[0] < 0) box.min.x = box.max.x - 0.45;
    }
    return box;
  }
  private outlineObject(lot: Lot, o: Pick<PlacedObject, "x" | "y" | "rot" | "level" | "id">, colour: string, def = this.world.catalog.object((o as PlacedObject).def)): void {
    const b = this.objectBox(lot, o, def);
    const g = new THREE.Box3Helper(b, new THREE.Color(colour));
    this.ghost.add(g);
  }
  /** The object under the cursor on the active level (nearest along the view ray). */
  private pickObject(e: Ptr, lot: Lot): PlacedObject | undefined {
    this.raycaster.setFromCamera(this.ndc(e), this.rig.camera);
    const ray = this.raycaster.ray;
    let best: PlacedObject | undefined,
      bd = Infinity;
    const hit = new THREE.Vector3();
    for (const o of this.world.objects.values()) {
      if (o.level !== this.state.level || o.x < lot.x || o.y < lot.y || o.x >= lot.x + lot.w || o.y >= lot.y + lot.h) continue;
      const def = this.world.catalog.object(o.def);
      const box = this.objectBox(lot, o, def);
      if (def.h < 0.15) box.max.y = box.min.y + 0.15; // rugs: give them some thickness to click
      if (!ray.intersectBox(box, hit)) continue;
      // smaller things on top win ties (a lamp on a table)
      const d = hit.distanceTo(ray.origin) + (def.place === "counter" ? -0.3 : def.place === "rug" ? 0.5 : 0);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }
  private dropHeld(): void {
    if (!this.state?.held) return;
    const id = this.state.held;
    this.set({ held: null });
    const lot = this.activeLot();
    if (lot) this.rebuildLot(lot.id);
    void id;
  }
  /** Delete key / Sell button while carrying: sell it. */
  sellHeld(): void {
    const id = this.state.held;
    if (!id) return;
    const p = planSellObject(this.world, id);
    this.set({ held: null });
    if (p.cmd && this.exec(p.cmd)) this.toast(`Sold for ${money(-p.cost)}.`);
    this.clearPlan();
  }

  // ------------------------------------------------------------------ terrain strokes (one undo step per drag)
  /** Ground cover a ground stroke paints: the picked swatch, or water / grass for the M9 lake and drain modes. */
  private groundIndex(): number {
    const m = this.state.terrain.mode;
    return m === "lake" ? GROUND.water : m === "drain" ? GROUND.grass : Number(this.state.item ?? 0);
  }
  private beginStroke(lot: Lot, p: THREE.Vector3): void {
    const paint = GROUND_MODES.includes(this.state.terrain.mode);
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
      const mode = this.state.terrain.mode as Exclude<TerrainMode, "paint" | "lake" | "drain">;
      const next = brushHeights(this.world, lot, p.x, p.z, r, mode, s.after, s.flatten, terrainLocked(this.world, lot));
      for (const [i, v] of next) {
        if (!s.before.has(i)) s.before.set(i, t.heights[i]);
        t.heights[i] = v; // live preview; the command re-applies it
      }
      s.after = next;
    } else {
      const gi = this.groundIndex();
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
      plan = planGroundChange(this.world, lot.id, ground, this.groundIndex());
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
    const ob = this.pickObject(e, lot);
    if (ob) {
      this.setTool("buy", objRef(ob));
      this.set({ objRot: ob.rot });
      return this.toast(`Picked ${this.world.catalog.object(ob.def).name}`);
    }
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
    if (st.mode === "village" && (st.tool === "path" || st.tool === "buy" || (st.tool === "sell" && st.villagePanel !== "lots"))) {
      const plan = this.plan;
      if (plan?.cmd) {
        if (plan.cost > this.world.money) this.toast(`Not enough money: that costs ${money(plan.cost)}.`);
        else this.exec(plan.cmd);
      } else if (plan?.issues.length) this.toast(plan.issues[0]);
      this.clearPlan();
      this.hoverVillage(e);
      return;
    }
    if (st.mode === "village") {
      if (d.moved) return;
      const l = this.pickLot(e);
      this.selectLot(l?.id ?? null);
      return;
    }
    const lot = this.activeLot();
    if (st.tool === "capture" && lot && d.start) {
      const p = this.rayPlane(e, this.base(lot));
      if (p && d.moved) this.captureArea(lot, d.start, { x: Math.round(p.x), y: Math.round(p.z) });
      this.clearPlan();
      return;
    }
    if (st.tool === "hand" && lot && !st.held) {
      const o = this.pickObject(e, lot);
      if (o) {
        this.set({ held: o.id, objRot: o.rot });
        this.rebuildLot(lot.id);
      }
      this.hover(e);
      return;
    }
    const plan = this.plan;
    if (st.tool === "hand" && st.held && plan?.issues[0] === "Click to put it back.") {
      this.dropHeld();
      this.clearPlan();
      return;
    }
    if (plan?.cmd) {
      if (plan.cost > this.world.money) this.toast(`Not enough money: that costs ${money(plan.cost)}.`);
      else if (this.exec(plan.cmd)) {
        if (st.tool === "hand") this.dropHeld();
        if (st.tool === "blueprint") this.toast("Built! Press Ctrl+Z to undo.");
      }
    } else if (plan?.issues.length) this.toast(plan.issues[0]);
    this.clearPlan();
    this.hover(e);
  }

  /** Save everything inside the dragged rectangle as a new blueprint. */
  private captureArea(lot: Lot, a: GP, b: GP): void {
    const r = { x0: Math.max(lot.x, Math.min(a.x, b.x)), y0: Math.max(lot.y, Math.min(a.y, b.y)), x1: Math.min(lot.x + lot.w, Math.max(a.x, b.x)), y1: Math.min(lot.y + lot.h, Math.max(a.y, b.y)) };
    if (r.x1 - r.x0 < 1 || r.y1 - r.y0 < 1) return this.toast("Drag a bigger box around the building.");
    const draft = captureBlueprint(this.world, r, "draft");
    if (!draft.walls.length && !draft.objects.length) return this.toast("There's nothing inside that box to save.");
    this.draft = draft;
    this.set({ naming: { suggestion: `My building ${this.state.myBlueprints.length + 1}`, size: `${draft.w} × ${draft.h} m` } });
  }
  /** Finish "Save a building": name it (null = cancel). */
  nameBlueprint(name: string | null): void {
    const draft = this.draft;
    this.draft = null;
    this.set({ naming: null });
    if (!draft || !name?.trim()) return;
    const bp = { ...draft, name: name.trim(), id: `my-${Date.now().toString(36)}` };
    if (!userBlueprints.add(bp)) return this.toast("Couldn't save the blueprint: the browser's storage is full.");
    this.set({ myBlueprints: userBlueprints.list(), tool: "blueprint", item: bp.id, objRot: 0 });
    this.toast(`Saved "${bp.name}". Click to place copies of it.`);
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


function escapeHtml(t: unknown): string {
  return String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
