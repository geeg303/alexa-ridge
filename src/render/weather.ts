// Weather + time-of-day look: sky/fog/light by weather kind and hour, and falling snow particles.
import * as THREE from "three";
import type { WeatherDay, WeatherKind } from "../core/sim/types";

// ------------------------------------------------------------------ pure helpers

/** Sky (background) and fog colours per weather kind at full daylight. "clear" is the game's default look. */
const SKY: Record<WeatherKind, string> = {
  clear: "#bcd6ee",
  cloudy: "#a9b5c2",
  snow: "#c3c8ce",
  storm: "#666e78",
  warm: "#e2d3ae",
  rain: "#9aa6b2",
  thunder: "#5c6470",
  heat: "#d9dfe6",
};
const FOG: Record<WeatherKind, string> = {
  clear: "#cfe0f0",
  cloudy: "#b9c3cd",
  snow: "#ced3d8",
  storm: "#79818a",
  warm: "#ecdfc2",
  rain: "#aab4be",
  thunder: "#6f7781",
  heat: "#e6e6dc",
};
/** Sun strength relative to a clear midday. */
const SUN_K: Record<WeatherKind, number> = { clear: 1, cloudy: 0.55, snow: 0.35, storm: 0.14, warm: 1.05, rain: 0.3, thunder: 0.18, heat: 1.1 };
/** Sky (hemisphere) light strength relative to a clear midday. */
const HEMI_K: Record<WeatherKind, number> = { clear: 1, cloudy: 0.95, snow: 0.9, storm: 0.72, warm: 1, rain: 0.85, thunder: 0.75, heat: 1 };
/** Fog thickness relative to clear (fog distances are divided by this). */
const FOG_K: Record<WeatherKind, number> = { clear: 1, cloudy: 1.25, snow: 2, storm: 3.6, warm: 0.95, rain: 1.8, thunder: 2.4, heat: 1.2 };

const NIGHT_SKY = "#1b2638";
const NIGHT_FOG = "#243046";
const DUSK_SKY = "#53689a";
const GOLD_SKY = "#f2c08a";
const MORNING_SKY = "#e8d6c6";
const SUN_GOLD = "#ffae63";
const SUN_MORNING = "#ffd2a6";
const HEMI_NIGHT = "#8ea4d4";

/** Piecewise-linear interpolation over sorted [x, y] keys (clamped at the ends). */
function curve(keys: readonly (readonly [number, number])[], x: number): number {
  if (x <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [x1, y1] = keys[i];
    if (x <= x1) {
      const [x0, y0] = keys[i - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return keys[keys.length - 1][1];
}
const wrapMin = (m: number): number => ((m % 1440) + 1440) % 1440;

/** Daylight 0 (night) .. 1 (full day). Full day from 10:00 to 15:00, so the default 10:00 look is untouched. */
export function daylight(minute: number): number {
  return curve(
    [
      [360, 0],
      [420, 0.35],
      [480, 0.75],
      [600, 1],
      [900, 1],
      [1020, 0.72],
      [1080, 0.42],
      [1200, 0.04],
      [1260, 0],
    ],
    wrapMin(minute),
  );
}
/** Golden-hour weight (peaks 16:00-17:00). */
export function goldenHour(minute: number): number {
  return curve(
    [
      [900, 0],
      [960, 0.8],
      [1020, 1],
      [1080, 0.5],
      [1140, 0],
    ],
    wrapMin(minute),
  );
}
/** Dusk-blue weight (after ~18:00). */
function duskWeight(minute: number): number {
  return curve(
    [
      [1050, 0],
      [1110, 0.7],
      [1170, 0.9],
      [1260, 0],
    ],
    wrapMin(minute),
  );
}
/** Morning tint weight (around 7:00-8:00). */
function morningWeight(minute: number): number {
  return curve(
    [
      [390, 0],
      [450, 0.6],
      [520, 0.25],
      [600, 0],
    ],
    wrapMin(minute),
  );
}

const hexToRgb = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const rgbToHex = (c: readonly number[]): string =>
  "#" + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
/** sRGB-space mix of two hex colours; returns `a` unchanged when t <= 0. */
export function mixHex(a: string, b: string, t: number): string {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const x = hexToRgb(a),
    y = hexToRgb(b);
  return rgbToHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t));
}
/** Relative brightness 0..1 of a hex colour (for tests / UI). */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function tintByHour(day: string, minute: number, night: string, tint: number): string {
  const d = daylight(minute);
  let c = mixHex(day, MORNING_SKY, morningWeight(minute) * 0.35 * tint);
  c = mixHex(c, GOLD_SKY, goldenHour(minute) * 0.45 * tint);
  c = mixHex(c, DUSK_SKY, duskWeight(minute) * 0.6);
  return mixHex(c, night, 1 - d);
}

/** Background sky colour for a weather kind at a minute of the day. clear @ 10:00-15:00 = the default sky. */
export function skyColor(kind: WeatherKind, minute: number): string {
  return tintByHour(SKY[kind], minute, NIGHT_SKY, kind === "storm" ? 0.3 : kind === "clear" || kind === "warm" ? 1 : 0.6);
}
/** Fog colour for a weather kind at a minute of the day. clear @ 10:00-15:00 = the default fog. */
export function fogColor(kind: WeatherKind, minute: number): string {
  return tintByHour(FOG[kind], minute, NIGHT_FOG, kind === "storm" ? 0.3 : kind === "clear" || kind === "warm" ? 1 : 0.6);
}
/** Sun strength relative to a clear midday (1 = the default sun). 0 at night. */
export function sunIntensity(kind: WeatherKind, minute: number): number {
  return SUN_K[kind] * daylight(minute);
}
/** Sky light strength relative to a clear midday; kept >= ~0.36 at night so the player can still see and build. */
export function hemiIntensity(kind: WeatherKind, minute: number): number {
  return HEMI_K[kind] * (0.5 + 0.5 * daylight(minute));
}
/** Fog thickness relative to clear (1). Fog near/far distances are divided by it; FogExp2 density is multiplied. */
export function fogDensity(kind: WeatherKind): number {
  return FOG_K[kind];
}
/** Snow flakes to draw: 0 unless it is snowing; storms draw more than snow days. Max 3000. */
export function flakeCount(w: WeatherDay | null | undefined): number {
  if (!w) return 0;
  const f = Math.max(0, w.snowfall || 0);
  if (w.kind === "snow") return Math.round(1400 + Math.min(1, f / 22) * 700); // 1400..2100
  if (w.kind === "storm") return Math.round(2600 + Math.min(1, f / 55) * 400); // 2600..3000
  return 0;
}
export const MAX_FLAKES = 3000;

// ------------------------------------------------------------------ view

interface Look {
  sky: THREE.Color;
  fog: THREE.Color;
  fogK: number;
  sun: number;
  sunColor: THREE.Color;
  hemi: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  amb: number;
}
const newLook = (): Look => ({
  sky: new THREE.Color(),
  fog: new THREE.Color(),
  fogK: 1,
  sun: 1,
  sunColor: new THREE.Color(),
  hemi: 1,
  hemiSky: new THREE.Color(),
  hemiGround: new THREE.Color(),
  amb: 1,
});

/** Applies weather + time-of-day to the scene's sky, fog and lights, and draws falling snow. */
export class WeatherView {
  readonly points: THREE.Points;
  private sun: THREE.DirectionalLight;
  private ambient: THREE.Light | null;
  private hemi: THREE.HemisphereLight | null;
  private base: {
    sky: THREE.Color | null;
    fog: THREE.Color | null;
    fogNear: number;
    fogFar: number;
    fogDensity: number;
    sun: number;
    sunColor: THREE.Color;
    hemi: number;
    hemiSky: THREE.Color;
    hemiGround: THREE.Color;
    amb: number;
  };
  private cur = newLook();
  private tgt = newLook();
  private started = false;
  private settled = true;
  private key = "";
  private weather: WeatherDay | null = null;
  private count = 0;
  private pos: Float32Array;
  private phase: Float32Array;
  private time = 0;
  private seeded = false;
  private lastSize = 0;
  private tmp = new THREE.Color();

  constructor(
    private scene: THREE.Scene,
    opts: { sun: THREE.DirectionalLight; ambient?: THREE.Light; hemi?: THREE.HemisphereLight },
  ) {
    this.sun = opts.sun;
    this.ambient = opts.ambient ?? null;
    this.hemi = opts.hemi ?? (scene.children.find((c) => (c as THREE.HemisphereLight).isHemisphereLight) as THREE.HemisphereLight | undefined) ?? null;
    const fog = scene.fog;
    this.base = {
      sky: scene.background instanceof THREE.Color ? scene.background.clone() : null,
      fog: fog ? fog.color.clone() : null,
      fogNear: fog instanceof THREE.Fog ? fog.near : 0,
      fogFar: fog instanceof THREE.Fog ? fog.far : 0,
      fogDensity: fog instanceof THREE.FogExp2 ? fog.density : 0,
      sun: this.sun.intensity,
      sunColor: this.sun.color.clone(),
      hemi: this.hemi?.intensity ?? 0,
      hemiSky: this.hemi ? this.hemi.color.clone() : new THREE.Color(),
      hemiGround: this.hemi ? this.hemi.groundColor.clone() : new THREE.Color(),
      amb: this.ambient?.intensity ?? 0,
    };
    this.pos = new Float32Array(MAX_FLAKES * 3);
    this.phase = new Float32Array(MAX_FLAKES);
    for (let i = 0; i < MAX_FLAKES; i++) this.phase[i] = Math.random() * Math.PI * 2;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    const m = new THREE.PointsMaterial({ color: "#ffffff", size: 1, sizeAttenuation: true, transparent: true, opacity: 0.85, depthWrite: false });
    this.points = new THREE.Points(g, m);
    this.points.name = "snowfall";
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 10;
    scene.add(this.points);
  }

  /** Sets the target look. Call whenever the weather or the clock changes (calling every frame is fine). */
  setWeather(w: WeatherDay | null, minuteOfDay: number): void {
    this.weather = w;
    const n = flakeCount(w);
    if (n !== this.count) {
      this.count = n;
      this.points.geometry.setDrawRange(0, n);
      this.points.visible = n > 0;
    }
    const kind: WeatherKind = w?.kind ?? "clear";
    const minute = Math.round(wrapMin(minuteOfDay));
    const key = kind + ":" + minute;
    if (key === this.key) return;
    this.key = key;
    this.computeTarget(kind, minute);
    if (!this.started) {
      this.started = true;
      this.copyLook(this.cur, this.tgt);
      this.apply();
      this.settled = true;
    } else this.settled = false;
  }

  /** Per frame: eases the look towards its target (~2 s) and animates snow around the camera target. */
  update(dt: number, camera: THREE.Camera, target: THREE.Vector3, dist: number): void {
    void camera;
    if (!this.settled) {
      const k = 1 - Math.exp(-dt * 2.2);
      const c = this.cur,
        t = this.tgt;
      c.sky.lerp(t.sky, k);
      c.fog.lerp(t.fog, k);
      c.sunColor.lerp(t.sunColor, k);
      c.hemiSky.lerp(t.hemiSky, k);
      c.hemiGround.lerp(t.hemiGround, k);
      c.fogK += (t.fogK - c.fogK) * k;
      c.sun += (t.sun - c.sun) * k;
      c.hemi += (t.hemi - c.hemi) * k;
      c.amb += (t.amb - c.amb) * k;
      if (this.close()) {
        this.copyLook(c, t);
        this.settled = true;
      }
      this.apply();
    }
    if (this.count > 0) this.animateSnow(dt, target, dist);
  }

  /** Removes the snow and restores the scene's original sky, fog and lights. */
  dispose(): void {
    this.scene.remove(this.points);
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
    const b = this.base;
    if (b.sky && this.scene.background instanceof THREE.Color) this.scene.background.copy(b.sky);
    const fog = this.scene.fog;
    if (fog && b.fog) {
      fog.color.copy(b.fog);
      if (fog instanceof THREE.Fog) {
        fog.near = b.fogNear;
        fog.far = b.fogFar;
      } else if (fog instanceof THREE.FogExp2) fog.density = b.fogDensity;
    }
    this.sun.intensity = b.sun;
    this.sun.color.copy(b.sunColor);
    if (this.hemi) {
      this.hemi.intensity = b.hemi;
      this.hemi.color.copy(b.hemiSky);
      this.hemi.groundColor.copy(b.hemiGround);
    }
    if (this.ambient) this.ambient.intensity = b.amb;
  }

  // ---------------------------------------------------------------- internals
  private computeTarget(kind: WeatherKind, minute: number): void {
    const b = this.base,
      t = this.tgt;
    // clear at full daylight keeps the engine's exact base colours (default look unchanged)
    const plain = kind === "clear" && daylight(minute) >= 1 && goldenHour(minute) <= 0 && morningWeight(minute) <= 0 && duskWeight(minute) <= 0;
    if (plain && b.sky) t.sky.copy(b.sky);
    else t.sky.set(skyColor(kind, minute));
    if (plain && b.fog) t.fog.copy(b.fog);
    else t.fog.set(fogColor(kind, minute));
    t.fogK = fogDensity(kind);
    t.sun = b.sun * sunIntensity(kind, minute);
    const gold = goldenHour(minute) * (kind === "storm" ? 0.2 : kind === "snow" || kind === "cloudy" ? 0.5 : 1);
    t.sunColor.copy(b.sunColor);
    if (gold > 0) t.sunColor.lerp(this.tmp.set(SUN_GOLD), gold * 0.7);
    const mw = morningWeight(minute);
    if (mw > 0) t.sunColor.lerp(this.tmp.set(SUN_MORNING), mw * 0.5);
    const hk = hemiIntensity(kind, minute);
    t.hemi = b.hemi * hk;
    t.amb = b.amb * hk;
    const night = 1 - daylight(minute);
    t.hemiSky.copy(b.hemiSky);
    t.hemiGround.copy(b.hemiGround);
    if (night > 0) {
      t.hemiSky.lerp(this.tmp.set(HEMI_NIGHT), night * 0.6);
      t.hemiGround.lerp(this.tmp.set(HEMI_NIGHT), night * 0.45);
    }
    if (gold > 0) t.hemiGround.lerp(this.tmp.set(GOLD_SKY), gold * 0.25);
    if (kind === "storm" || kind === "snow" || kind === "cloudy") {
      const grey = kind === "storm" ? 0.5 : kind === "snow" ? 0.3 : 0.2; // flatter light: hemisphere colours greyer
      t.hemiSky.lerp(this.tmp.set("#c8ccd2"), grey);
      t.hemiGround.lerp(this.tmp.set("#c8ccd2"), grey);
    }
  }

  private copyLook(a: Look, b: Look): void {
    a.sky.copy(b.sky);
    a.fog.copy(b.fog);
    a.sunColor.copy(b.sunColor);
    a.hemiSky.copy(b.hemiSky);
    a.hemiGround.copy(b.hemiGround);
    a.fogK = b.fogK;
    a.sun = b.sun;
    a.hemi = b.hemi;
    a.amb = b.amb;
  }

  private close(): boolean {
    const c = this.cur,
      t = this.tgt,
      e = 0.002;
    const cd = (x: THREE.Color, y: THREE.Color): boolean => Math.abs(x.r - y.r) < e && Math.abs(x.g - y.g) < e && Math.abs(x.b - y.b) < e;
    return (
      cd(c.sky, t.sky) &&
      cd(c.fog, t.fog) &&
      cd(c.sunColor, t.sunColor) &&
      cd(c.hemiSky, t.hemiSky) &&
      cd(c.hemiGround, t.hemiGround) &&
      Math.abs(c.fogK - t.fogK) < 0.005 &&
      Math.abs(c.sun - t.sun) < 0.005 &&
      Math.abs(c.hemi - t.hemi) < 0.005 &&
      Math.abs(c.amb - t.amb) < 0.005
    );
  }

  private apply(): void {
    const c = this.cur,
      b = this.base,
      s = this.scene;
    if (b.sky && s.background instanceof THREE.Color) s.background.copy(c.sky);
    const fog = s.fog;
    if (fog && b.fog) {
      fog.color.copy(c.fog);
      if (fog instanceof THREE.Fog) {
        fog.near = b.fogNear / c.fogK;
        fog.far = b.fogFar / c.fogK;
      } else if (fog instanceof THREE.FogExp2) fog.density = b.fogDensity * c.fogK;
    }
    this.sun.intensity = c.sun;
    this.sun.color.copy(c.sunColor);
    if (this.hemi) {
      this.hemi.intensity = c.hemi;
      this.hemi.color.copy(c.hemiSky);
      this.hemi.groundColor.copy(c.hemiGround);
    }
    if (this.ambient) this.ambient.intensity = c.amb;
  }

  private animateSnow(dt: number, target: THREE.Vector3, dist: number): void {
    const storm = this.weather?.kind === "storm";
    const size = Math.min(700, Math.max(80, dist * 1.3)); // box width
    const half = size / 2;
    const height = size * 0.6;
    const floor = target.y - 5;
    const top = floor + height;
    const p = this.pos,
      n = this.count;
    const rand = Math.random;
    if (!this.seeded || Math.abs(size - this.lastSize) > this.lastSize * 0.6) {
      for (let i = 0; i < MAX_FLAKES; i++) {
        p[i * 3] = target.x + (rand() - 0.5) * size;
        p[i * 3 + 1] = floor + rand() * height;
        p[i * 3 + 2] = target.z + (rand() - 0.5) * size;
      }
      this.seeded = true;
      this.lastSize = size;
    }
    this.time += dt;
    const wind = (this.weather?.wind ?? 10) * (storm ? 0.22 : 0.12); // km/h -> drift units/s
    const ang = 0.6 + Math.sin(this.time * 0.07) * 0.4; // slowly veering wind direction
    const wx = Math.cos(ang) * wind,
      wz = Math.sin(ang) * wind;
    const fall = (storm ? 9 : 3.2) * Math.max(1, size / 260) ** 0.5;
    const sway = storm ? 0.6 : 1.2;
    const tt = this.time * 1.3;
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const ph = this.phase[i];
      let x = p[j] + (wx + Math.sin(tt + ph) * sway) * dt;
      let y = p[j + 1] - fall * (0.75 + 0.5 * ((ph * 7) % 1)) * dt;
      let z = p[j + 2] + (wz + Math.cos(tt * 0.8 + ph) * sway) * dt;
      // toroidal wrap around the target keeps flakes in the box without them sliding with the camera
      const dx = x - target.x,
        dz = z - target.z;
      if (dx > half) x -= size;
      else if (dx < -half) x += size;
      if (dz > half) z -= size;
      else if (dz < -half) z += size;
      if (y < floor || y > top + 1) {
        y = top - rand() * height * 0.1;
        x = target.x + (rand() - 0.5) * size;
        z = target.z + (rand() - 0.5) * size;
      }
      p[j] = x;
      p[j + 1] = y;
      p[j + 2] = z;
    }
    const attr = this.points.geometry.getAttribute("position") as THREE.BufferAttribute;
    attr.needsUpdate = true;
    const mat = this.points.material as THREE.PointsMaterial;
    mat.size = Math.min(3, Math.max(0.3, dist * 0.0045)) * (storm ? 1.15 : 1);
  }
}
