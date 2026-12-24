// M8 procedural sound: every effect, ambience layer and the music bed is synthesized with WebAudio (no audio files).
// M9 adds the summer: birds, insects and crickets, rain and thunder, water lapping, bike freewheels, two summer music cues.
// The AudioContext is created lazily by unlock() on the first user gesture (browsers block audio before one). Without
// WebAudio (node/vitest, odd browsers) every method is a silent no-op and nothing ever throws.
import type { SeasonKind, WeatherKind } from "../core/sim/types";

export type SfxName =
  | "click"
  | "place"
  | "wall"
  | "sell"
  | "cash"
  | "error"
  | "undo"
  | "lift"
  | "trail"
  | "alert"
  | "alertBad"
  | "season"
  | "splash";
export const SFX_NAMES: readonly SfxName[] = ["click", "place", "wall", "sell", "cash", "error", "undo", "lift", "trail", "alert", "alertBad", "season", "splash"];

export type SoundMode = "village" | "lot" | "mountain";
export interface AmbienceState {
  weather: WeatherKind | null;
  wind: number; // km/h
  minute: number; // minute of the day 0..1440
  mode: SoundMode;
  guestsNear: number; // guests around the camera target
  liftNear: number; // 0..1 proximity of a running lift
  speed: number; // SimState.speed
  paused: boolean;
  // ---- M9 (all optional: without them it sounds like winter, as before)
  season?: SeasonKind; // absent = winter
  temp?: number; // deg C now (summer insects like heat)
  waterNear?: number; // 0..1 proximity of open water (lake lapping, summer only)
  bikesNear?: number; // riders on bike trails around the camera target
}

export interface SoundSettings {
  master: number; // 0..1
  sfx: number; // 0..1
  ambience: number; // 0..1
  music: number; // 0..1 (0 = music off)
  muted: boolean;
}
export const SOUND_KEY = "alexa-ridge-sound";
export const DEFAULT_SOUND: SoundSettings = { master: 0.7, sfx: 0.8, ambience: 0.6, music: 0.4, muted: false };

export type StorageLike = Pick<Storage, "getItem" | "setItem">;

// ------------------------------------------------------------------ pure helpers (unit-tested)
const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

function defaultStorage(): StorageLike | null {
  try {
    const s = (globalThis as { localStorage?: StorageLike }).localStorage;
    return s && typeof s.getItem === "function" ? s : null;
  } catch {
    return null; // e.g. sandboxed iframes throw on access
  }
}

/** Settings from storage, falling back to the defaults field by field (bad JSON, missing storage, junk values). */
export function loadSettings(storage: StorageLike | null = defaultStorage()): SoundSettings {
  const out = { ...DEFAULT_SOUND };
  if (!storage) return out;
  try {
    const raw = storage.getItem(SOUND_KEY);
    if (!raw) return out;
    const v = JSON.parse(raw) as Partial<Record<keyof SoundSettings, unknown>>;
    for (const k of ["master", "sfx", "ambience", "music"] as const) if (typeof v[k] === "number" && Number.isFinite(v[k])) out[k] = clamp01(v[k] as number);
    if (typeof v.muted === "boolean") out.muted = v.muted;
  } catch {
    /* defaults */
  }
  return out;
}
export function saveSettings(s: SoundSettings, storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SOUND_KEY, JSON.stringify({ master: s.master, sfx: s.sfx, ambience: s.ambience, music: s.music, muted: s.muted }));
    return true;
  } catch {
    return false; // quota / private mode
  }
}

const WIND_KIND: Record<WeatherKind, number> = { clear: 0.45, cloudy: 0.6, snow: 0.75, storm: 1, warm: 0.35, rain: 0.6, thunder: 0.9, heat: 0.25 };
const WIND_FLOOR: Record<WeatherKind, number> = { clear: 0.04, cloudy: 0.07, snow: 0.1, storm: 0.3, warm: 0.03, rain: 0.08, thunder: 0.2, heat: 0.02 };
const WIND_MODE: Record<SoundMode, number> = { mountain: 1, village: 0.55, lot: 0.4 };
/** Wind layer loudness 0..1: stronger wind, stormier weather and the exposed mountain are louder. Summer is calmer. */
export function windGain(kind: WeatherKind | null, wind: number, mode: SoundMode, season?: SeasonKind): number {
  const k = kind ?? "clear";
  const w = clamp01((Number.isFinite(wind) ? wind : 0) / 70);
  const sum = season === "summer" ? (k === "thunder" ? 0.85 : 0.6) : 1;
  return clamp01((WIND_FLOOR[k] + (1 - WIND_FLOOR[k]) * Math.sqrt(w) * WIND_KIND[k]) * WIND_MODE[mode] * sum);
}

/** Village murmur loudness 0..1: grows (and saturates) with nearby guests, much quieter at night. */
export function chatterGain(guestsNear: number, minute: number): number {
  const n = Number.isFinite(guestsNear) ? Math.max(0, guestsNear) : 0;
  if (n <= 0) return 0;
  const crowd = 1 - Math.exp(-n / 14);
  const m = ((minute % 1440) + 1440) % 1440;
  // full 08:00..19:00, fades over an hour either side, 25% at night
  const ramp = (a: number, b: number) => clamp01((m - a) / (b - a));
  const day = Math.min(ramp(420, 480), 1 - ramp(1140, 1260));
  return clamp01(crowd * (0.25 + 0.75 * day));
}

/** Piecewise-linear curve through [minute, value] points over the day (minute wraps at 1440). */
function dayCurve(pts: [number, number][], minute: number): number {
  const m = (((Number.isFinite(minute) ? minute : 600) % 1440) + 1440) % 1440;
  for (let i = 1; i < pts.length; i++) {
    const [a, va] = pts[i - 1],
      [b, vb] = pts[i];
    if (m <= b) return b > a ? va + ((vb - va) * (m - a)) / (b - a) : vb;
  }
  return pts[pts.length - 1][1];
}
// birds: a dawn chorus, quieter at midday, a little evening song
const BIRD_DAY: [number, number][] = [[0, 0], [300, 0], [360, 1], [540, 1], [690, 0.45], [1080, 0.45], [1140, 0.55], [1260, 0], [1440, 0]];
// cicadas: the hot middle of the day
const INSECT_DAY: [number, number][] = [[0, 0], [600, 0], [720, 0.7], [840, 1], [1080, 1], [1200, 0.2], [1260, 0], [1440, 0]];
// crickets: from dusk through the night
const CRICKET_DAY: [number, number][] = [[0, 0.8], [240, 0.5], [330, 0], [1140, 0], [1230, 1], [1440, 0.8]];
const BIRD_KIND: Partial<Record<WeatherKind, number>> = { clear: 1, warm: 1, heat: 0.7, cloudy: 0.7, rain: 0.2, thunder: 0.05 };
const INSECT_KIND: Partial<Record<WeatherKind, number>> = { heat: 1, clear: 0.55, warm: 0.55, cloudy: 0.25 };
const CRICKET_KIND: Partial<Record<WeatherKind, number>> = { clear: 1, warm: 1, heat: 1, cloudy: 0.9, rain: 0.25 };
const RAIN_KIND: Partial<Record<WeatherKind, number>> = { rain: 0.5, thunder: 0.85 };
/** Mean thunder rumbles per second on a thunderstorm day (about one every 18 s). */
export const THUNDER_RATE = 1 / 18;

/** Loudness 0..1 of each summer layer (and the thunder rate per second) for an ambience state. All 0 in winter, except
 *  rain and thunder, which follow the weather kind alone (winter never has those kinds). */
export interface SummerMix {
  birds: number;
  insects: number;
  crickets: number;
  rain: number;
  water: number;
  bikes: number;
  thunderRate: number;
}
export function summerMix(st: Pick<AmbienceState, "weather" | "minute" | "mode" | "season" | "temp" | "waterNear" | "bikesNear">): SummerMix {
  const k = st.weather ?? "clear";
  const lot = st.mode === "lot";
  const rain = clamp01((RAIN_KIND[k] ?? 0) * (lot ? 0.75 : 1));
  const thunderRate = k === "thunder" ? THUNDER_RATE : 0;
  if (st.season !== "summer") return { birds: 0, insects: 0, crickets: 0, rain, water: 0, bikes: 0, thunderRate };
  const mode = (m: number, l: number) => (st.mode === "mountain" ? m : lot ? l : 1);
  const heat = st.temp === undefined || !Number.isFinite(st.temp) ? 1 : 0.4 + 0.6 * clamp01((st.temp - 16) / 12);
  const n = Number.isFinite(st.bikesNear) ? Math.max(0, st.bikesNear ?? 0) : 0;
  return {
    birds: clamp01(dayCurve(BIRD_DAY, st.minute) * (BIRD_KIND[k] ?? 0.5) * mode(0.8, 0.6)),
    insects: clamp01(dayCurve(INSECT_DAY, st.minute) * (INSECT_KIND[k] ?? 0) * heat * mode(0.7, 0.5)),
    crickets: clamp01(dayCurve(CRICKET_DAY, st.minute) * (CRICKET_KIND[k] ?? 0) * mode(0.8, 0.6)),
    rain,
    water: clamp01(clamp01(st.waterNear ?? 0) * (rain > 0 ? 0.7 : 1) * mode(0.8, 0.5)),
    bikes: clamp01((1 - Math.exp(-n / 3)) * mode(1, 0.4)),
    thunderRate,
  };
}

/** Cheap waterNear: 1 at open water, falling to 0 at `range` m. `isWater(x, z)` tests one 1 m tile; samples every `step` m. */
export function waterProximity(isWater: (x: number, z: number) => boolean, tx: number, tz: number, range: number, step = 2): number {
  if (!(range > 0) || !Number.isFinite(tx) || !Number.isFinite(tz)) return 0;
  let best = Infinity;
  const st = Math.max(0.5, step);
  for (let dz = -range; dz <= range; dz += st)
    for (let dx = -range; dx <= range; dx += st) {
      const d = Math.hypot(dx, dz);
      if (d < best && d <= range && isWater(Math.floor(tx + dx), Math.floor(tz + dz))) best = d;
    }
  return best < range ? 1 - best / range : 0;
}
/** Cheap bikesNear: guests riding a bike trail (act "ski" on a trail `isBike` accepts) within `radius` m. */
export function ridersNear(guests: Iterable<{ x: number; z: number; act: { k: string; trail?: string } }>, isBike: (trail: string) => boolean, tx: number, tz: number, radius: number, cap = 30): number {
  const out: { x: number; z: number }[] = [];
  for (const g of guests) if (g.act.k === "ski" && g.act.trail && isBike(g.act.trail)) out.push(g);
  return countNear(out, tx, tz, radius, cap);
}

// pentatonic chord voicings, semitones from the root
const BRIGHT: number[][] = [
  [0, 7, 14, 16], // C G D E
  [-3, 4, 9, 14], // A E A D
  [-5, 2, 7, 16], // G D G E
  [-8, 4, 7, 12], // E E G C
];
const DARK: number[][] = [
  [0, 7, 12, 15], // A E A C
  [-2, 5, 10, 15], // G D G C
  [-7, 3, 10, 12], // D C G A
  [-9, 3, 7, 10], // C C E G
];
const ROOT: Record<WeatherKind, number> = { clear: 130.81, warm: 146.83, cloudy: 123.47, snow: 110, storm: 98, rain: 116.54, thunder: 98, heat: 146.83 };
// M9 summer cues. Sunny: a brighter major bed (I V vi IV in D). Rain and evening: soft major sevenths in C.
const SUMMER_SUN: number[][] = [
  [0, 4, 7, 14], // D F# A E
  [-5, 2, 7, 11], // A E A C#
  [-3, 4, 9, 12], // B F# B D
  [-7, 0, 5, 9], // G D G B
];
const SUMMER_SOFT: number[][] = [
  [0, 7, 11, 16], // C G B E
  [-7, 0, 4, 9], // F C E A
  [-3, 4, 7, 12], // A E G C
  [2, 9, 12, 16], // D A C E
];
const SUMMER_ROOT: Partial<Record<WeatherKind, number>> = { clear: 146.83, heat: 146.83, warm: 146.83, cloudy: 130.81 };
const SOFT_ROOT = 130.81;

/** Which music cue plays: winter bright/dark (M8), summer sun or summer soft (rain, evening and night). Thunder and
 *  storms are dark in any season. */
export type MusicCue = "bright" | "dark" | "summer" | "summerSoft";
export function musicCue(kind: WeatherKind | null, season?: SeasonKind, minute = 720): MusicCue {
  const k = kind ?? "clear";
  if (k === "storm" || k === "snow" || k === "thunder") return "dark";
  if (season !== "summer") return "bright";
  const m = (((Number.isFinite(minute) ? minute : 720) % 1440) + 1440) % 1440;
  if (k === "rain" || m >= 1140 || m < 360) return "summerSoft";
  return "summer";
}
/** The music bed's chord for a step (changes every ~8 s): note frequencies in Hz, darker and lower in storms. */
export function musicChord(step: number, kind: WeatherKind | null, season?: SeasonKind, minute = 720): number[] {
  const k = kind ?? "clear";
  const cue = musicCue(k, season, minute);
  const set = cue === "dark" ? DARK : cue === "summer" ? SUMMER_SUN : cue === "summerSoft" ? SUMMER_SOFT : BRIGHT;
  const root = cue === "summer" ? (SUMMER_ROOT[k] ?? SUMMER_ROOT.clear!) : cue === "summerSoft" ? SOFT_ROOT : ROOT[k];
  const i = ((Math.floor(step) % set.length) + set.length) % set.length;
  return set[i].map((s) => root * Math.pow(2, s / 12));
}
/** Music bed tone colour for a cue: low-pass cutoff (Hz) and loudness (1 = M8 level). */
export function cueTone(cue: MusicCue, kind: WeatherKind | null): { lowpass: number; vol: number } {
  if (cue === "dark") return { lowpass: 700, vol: 1 };
  if (cue === "summerSoft") return { lowpass: 950, vol: 0.8 };
  if (cue === "summer") return { lowpass: kind === "cloudy" ? 1400 : 2000, vol: 1 };
  return { lowpass: kind === "cloudy" ? 1100 : 1600, vol: 1 };
}

/** Minimum gap between two plays of the same effect (seconds). */
export const SFX_GAP: Record<SfxName, number> = {
  click: 1 / 12,
  place: 1 / 12,
  wall: 1 / 12,
  sell: 1 / 8,
  cash: 0.25,
  error: 0.2,
  undo: 1 / 10,
  lift: 0.2,
  trail: 1 / 10,
  alert: 0.4,
  alertBad: 0.4,
  season: 1.5,
  splash: 0.15,
};
/** Throttle: true (and records `now`, seconds) when `name` may play again; false while it's too soon. */
export function throttleOk(lastTimes: Record<string, number>, name: string, now: number): boolean {
  const gap = SFX_GAP[name as SfxName] ?? 1 / 12;
  const last = lastTimes[name];
  if (last !== undefined && now - last < gap && now >= last) return false;
  lastTimes[name] = now;
  return true;
}

/** Cheap guestsNear: guests within `radius` metres (XZ) of the camera target, stopping early at `cap`. */
export function countNear(points: Iterable<{ x: number; z: number }>, tx: number, tz: number, radius: number, cap = 60): number {
  const r2 = radius * radius;
  let n = 0;
  for (const p of points) {
    const dx = p.x - tx,
      dz = p.z - tz;
    if (dx * dx + dz * dz <= r2 && ++n >= cap) break;
  }
  return n;
}
/** Cheap liftNear: 1 at a lift line (base..top segment, XZ), falling to 0 at `range` metres. */
export function liftProximity(lifts: Iterable<{ base: { x: number; z: number }; top: { x: number; z: number } }>, tx: number, tz: number, range: number): number {
  let best = Infinity;
  for (const l of lifts) {
    const ax = l.base.x,
      az = l.base.z,
      bx = l.top.x - ax,
      bz = l.top.z - az;
    const len2 = bx * bx + bz * bz;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((tx - ax) * bx + (tz - az) * bz) / len2)) : 0;
    const dx = tx - (ax + bx * t),
      dz = tz - (az + bz * t);
    best = Math.min(best, Math.sqrt(dx * dx + dz * dz));
  }
  return range > 0 && best < range ? 1 - best / range : 0;
}

// ------------------------------------------------------------------ the engine
type Ctx = AudioContext;
export interface SoundOptions {
  /** storage for settings; null = don't persist (default: localStorage when present) */
  storage?: StorageLike | null;
  /** AudioContext factory (tests inject a fake); return null when unavailable */
  createContext?: () => Ctx | null;
}

function defaultContext(): Ctx | null {
  const g = globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const AC = g.AudioContext ?? g.webkitAudioContext;
  if (!AC) return null;
  try {
    return new AC({ latencyHint: "interactive" });
  } catch {
    return null;
  }
}

interface Layers {
  wind: GainNode;
  windBand: BiquadFilterNode;
  snow: GainNode;
  chatter: GainNode;
  chatterBand: BiquadFilterNode;
  chatterBand2: BiquadFilterNode;
  hum: GainNode;
  humFilter: BiquadFilterNode;
  // M9 summer
  rain: GainNode;
  water: GainNode;
  waterBand: BiquadFilterNode;
  insects: GainNode;
  crickets: GainNode;
  bikes: GainNode;
  bikeLfo: OscillatorNode;
  sources: AudioScheduledSourceNode[];
}

const MAX_VOICES = 28;
const EPS = 0.0001;

export class Sound {
  private s: SoundSettings;
  private storage: StorageLike | null;
  private makeCtx: () => Ctx | null;
  private ctx: Ctx | null = null;
  private failed = false;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private layers: Layers | null = null;
  private last: Record<string, number> = {};
  private voiceEnds: number[] = []; // end times of sounding sfx voices (not onended: that never fires on a suspended context)
  private listeners = new Set<() => void>();
  private nextChord = 0;
  private chordStep = 0;
  private nextClank = 0;
  private gust = 0;
  private nextBird = 0;
  private nextCoast = 0;
  private lastAmb = -1;
  private duck = 1;
  private detach: (() => void) | null = null;
  private disposed = false;

  constructor(opts: SoundOptions = {}) {
    this.storage = opts.storage === undefined ? defaultStorage() : opts.storage;
    this.makeCtx = opts.createContext ?? defaultContext;
    this.s = loadSettings(this.storage);
  }

  // ---------------------------------------------------------------- settings
  get settings(): SoundSettings {
    return { ...this.s };
  }
  /** True once an AudioContext exists (after unlock() in a browser with WebAudio). */
  get ready(): boolean {
    return !!this.ctx;
  }
  set(change: Partial<SoundSettings>): void {
    const n = { ...this.s };
    for (const k of ["master", "sfx", "ambience", "music"] as const) if (typeof change[k] === "number") n[k] = clamp01(change[k]!);
    if (typeof change.muted === "boolean") n.muted = change.muted;
    this.s = n;
    saveSettings(n, this.storage);
    this.applyLevels();
    for (const fn of this.listeners) fn();
  }
  setVolume(v: number): void {
    this.set({ master: v });
  }
  toggleMute(muted = !this.s.muted): void {
    this.set({ muted });
  }
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  // ---------------------------------------------------------------- lifecycle
  /** Create/resume the AudioContext. Call from a user gesture (click/keydown); safe to call repeatedly. */
  unlock(): void {
    if (this.disposed) return;
    try {
      if (!this.ctx && !this.failed) {
        const ctx = this.makeCtx();
        if (!ctx) {
          this.failed = true;
          return;
        }
        this.ctx = ctx;
        this.build(ctx);
      }
      if (this.ctx && this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
    } catch {
      this.failed = true;
      this.teardown();
    }
  }
  /** Unlock on the first pointer/key gesture on `target` (default: window). Returns a detach function. */
  attachUnlock(target: EventTarget | null = typeof window !== "undefined" ? window : null): () => void {
    if (!target || typeof target.addEventListener !== "function") return () => {};
    const on = () => {
      this.unlock();
      if (this.ctx && this.ctx.state !== "suspended") off();
    };
    const evs = ["pointerdown", "keydown", "touchend"];
    const off = () => {
      for (const e of evs) target.removeEventListener(e, on, true);
      this.detach = null;
    };
    for (const e of evs) target.addEventListener(e, on, true);
    this.detach?.();
    this.detach = off;
    return off;
  }
  dispose(): void {
    this.disposed = true;
    this.detach?.();
    this.listeners.clear();
    this.teardown();
  }
  private teardown(): void {
    const ctx = this.ctx;
    if (this.layers) for (const s of this.layers.sources) safe(() => s.stop());
    this.layers = null;
    this.ctx = this.master = this.sfxBus = this.ambBus = this.musicBus = null;
    this.noise = null;
    if (ctx) safe(() => void ctx.close().catch(() => {}));
  }

  private build(ctx: Ctx): void {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    comp.connect(ctx.destination);
    this.master = gain(ctx, 0, comp);
    this.sfxBus = gain(ctx, 0, this.master);
    this.ambBus = gain(ctx, 0, this.master);
    this.musicBus = gain(ctx, 0, this.master);
    // 2 s of white noise, shared by every noisy sound
    const len = Math.max(1, Math.floor(ctx.sampleRate * 2));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let seed = 0x2f6b1a3d;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      d[i] = (seed / 4294967296) * 2 - 1;
    }
    this.noise = buf;
    this.layers = this.buildLayers(ctx);
    this.nextChord = ctx.currentTime + 1.5;
    this.applyLevels();
  }

  private loopNoise(ctx: Ctx, offset: number): AudioBufferSourceNode {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start(ctx.currentTime, offset);
    return src;
  }

  private buildLayers(ctx: Ctx): Layers {
    const amb = this.ambBus!;
    const sources: AudioScheduledSourceNode[] = [];
    // wind: noise -> band-pass (swept by gusts) -> low-pass
    const wind = gain(ctx, 0, amb);
    const windLow = filter(ctx, "lowpass", 1400, 0.5, wind);
    const windBand = filter(ctx, "bandpass", 500, 0.9, windLow);
    const wn = this.loopNoise(ctx, 0);
    wn.connect(windBand);
    sources.push(wn);
    // snowfall hush: soft low-passed noise
    const snow = gain(ctx, 0, amb);
    const snowLow = filter(ctx, "lowpass", 420, 0.3, snow);
    const sn = this.loopNoise(ctx, 0.7);
    sn.connect(snowLow);
    sources.push(sn);
    // village murmur: two wandering vowel-ish bands
    const chatter = gain(ctx, 0, amb);
    const chatterBand = filter(ctx, "bandpass", 650, 2.2, chatter);
    const chatterBand2 = filter(ctx, "bandpass", 1500, 3, chatter);
    const cn = this.loopNoise(ctx, 1.3);
    cn.connect(chatterBand);
    cn.connect(chatterBand2);
    sources.push(cn);
    // chairlift drone: detuned low saws, low-passed
    const hum = gain(ctx, 0, amb);
    const humFilter = filter(ctx, "lowpass", 160, 1.5, hum);
    for (const f of [49, 49.6, 98.3]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = f;
      const g = gain(ctx, f > 90 ? 0.25 : 0.5, humFilter);
      o.connect(g);
      o.start();
      sources.push(o);
    }
    // M9 rain: a bright patter band plus a low roar
    const rain = gain(ctx, 0, amb);
    const rainHi = filter(ctx, "bandpass", 3200, 0.6, rain);
    const rainLo = filter(ctx, "lowpass", 500, 0.4, gain(ctx, 0.6, rain));
    const rn = this.loopNoise(ctx, 0.4);
    rn.connect(rainHi);
    rn.connect(rainLo);
    sources.push(rn);
    // water lapping: low band noise; the tick swells it slowly
    const water = gain(ctx, 0, amb);
    const waterBand = filter(ctx, "bandpass", 380, 1.4, water);
    const wa = this.loopNoise(ctx, 1.1);
    wa.connect(waterBand);
    sources.push(wa);
    // cicadas: a narrow high band of noise, buzzed by a fast square LFO
    const insects = gain(ctx, 0, amb);
    const buzz = this.lfoGain(ctx, "square", 38, insects, sources);
    const ins = this.loopNoise(ctx, 1.7);
    ins.connect(filter(ctx, "bandpass", 5200, 9, buzz));
    sources.push(ins);
    // crickets: a high sine, pulsed fast, in slow chirp groups
    const crickets = gain(ctx, 0, amb);
    const groups = this.lfoGain(ctx, "square", 1.6, crickets, sources);
    const pulses = this.lfoGain(ctx, "square", 28, groups, sources);
    const cr = ctx.createOscillator();
    cr.type = "sine";
    cr.frequency.value = 4400;
    cr.connect(pulses);
    cr.start();
    sources.push(cr);
    // bike freewheel: clicky high noise gated by a square LFO whose rate falls as the wheel coasts
    const bikes = gain(ctx, 0, amb);
    const gate = gain(ctx, 0.5, bikes);
    const bikeLfo = ctx.createOscillator();
    bikeLfo.type = "square";
    bikeLfo.frequency.value = 12;
    bikeLfo.connect(gain(ctx, 0.5, gate.gain as unknown as AudioNode));
    bikeLfo.start();
    sources.push(bikeLfo);
    const bn = this.loopNoise(ctx, 0.2);
    bn.connect(filter(ctx, "bandpass", 4200, 2.5, gate));
    sources.push(bn);
    return { wind, windBand, snow, chatter, chatterBand, chatterBand2, hum, humFilter, rain, water, waterBand, insects, crickets, bikes, bikeLfo, sources };
  }
  /** A gain into `to` whose level swings 0..1 with an LFO (amplitude modulation). */
  private lfoGain(ctx: Ctx, type: OscillatorType, hz: number, to: AudioNode, sources: AudioScheduledSourceNode[]): GainNode {
    const g = gain(ctx, 0.5, to);
    const lfo = ctx.createOscillator();
    lfo.type = type;
    lfo.frequency.value = hz;
    lfo.connect(gain(ctx, 0.5, g.gain as unknown as AudioNode));
    lfo.start();
    sources.push(lfo);
    return g;
  }

  private applyLevels(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    safe(() => {
      const s = this.s;
      ramp(this.master!.gain, s.muted ? 0 : s.master, ctx.currentTime, 0.08);
      ramp(this.sfxBus!.gain, s.sfx, ctx.currentTime, 0.05);
      ramp(this.ambBus!.gain, s.ambience * this.duck, ctx.currentTime, 0.4);
      ramp(this.musicBus!.gain, s.music * 0.16 * this.duck, ctx.currentTime, 0.6);
    });
  }

  private canPlay(): boolean {
    return !!this.ctx && !this.s.muted && this.s.master > 0 && this.ctx.state === "running";
  }

  // ---------------------------------------------------------------- effects
  play(name: SfxName): void {
    try {
      if (!this.canPlay() || this.s.sfx <= 0 || this.busy()) return;
      const ctx = this.ctx!;
      if (!throttleOk(this.last, name, ctx.currentTime)) return;
      const t = ctx.currentTime + 0.005;
      switch (name) {
        case "click":
          this.tone(t, 1700, 1150, 0.035, 0.13, "triangle", 0.002);
          this.burst(t, 0.012, 0.05, "highpass", 3500, 3500, 0.7);
          break;
        case "place": // soft wooden thunk
          this.tone(t, 190, 85, 0.16, 0.5, "sine", 0.003);
          this.tone(t, 430, 300, 0.07, 0.14, "triangle", 0.002);
          this.burst(t, 0.045, 0.22, "bandpass", 900, 600, 1.5);
          break;
        case "wall": // scrape, then a knock
          this.burst(t, 0.17, 0.2, "bandpass", 1400, 600, 3, 0.02);
          this.tone(t + 0.13, 150, 80, 0.11, 0.38, "sine", 0.002);
          this.burst(t + 0.13, 0.04, 0.16, "bandpass", 700, 500, 2);
          break;
        case "sell": // reverse whoosh
          this.burst(t, 0.34, 0.26, "bandpass", 300, 3200, 1.2, 0.3);
          this.tone(t, 260, 820, 0.32, 0.06, "sine", 0.28);
          break;
        case "cash": // ka-ching
          this.burst(t, 0.02, 0.12, "bandpass", 4200, 4200, 2);
          this.burst(t + 0.03, 0.015, 0.1, "bandpass", 3000, 3000, 2);
          this.bell(t + 0.06, 1568, 0.16, 0.55);
          this.bell(t + 0.14, 2093, 0.14, 0.8);
          break;
        case "error": // low buzz, twice
          for (const d of [0, 0.15]) {
            this.tone(t + d, 110, 108, 0.12, 0.11, "square", 0.005, 650);
            this.tone(t + d, 116.5, 114, 0.12, 0.09, "sawtooth", 0.005, 650);
          }
          break;
        case "undo":
          this.tone(t, 880, 430, 0.13, 0.12, "triangle", 0.004);
          this.burst(t, 0.12, 0.06, "lowpass", 1800, 600, 0.7, 0.01);
          break;
        case "lift": // mechanical clunk-clunk
          this.tone(t, 95, 45, 0.22, 0.5, "sine", 0.002);
          this.burst(t, 0.12, 0.28, "bandpass", 320, 220, 2);
          this.tone(t, 540, 520, 0.05, 0.05, "square", 0.001, 2200);
          this.tone(t + 0.16, 80, 40, 0.2, 0.35, "sine", 0.002);
          this.burst(t + 0.16, 0.1, 0.2, "bandpass", 260, 200, 2);
          break;
        case "trail": // snow swish
          this.burst(t, 0.3, 0.22, "bandpass", 2600, 1100, 0.8, 0.08);
          this.burst(t + 0.05, 0.22, 0.08, "highpass", 5000, 3500, 0.7, 0.05);
          break;
        case "alert": // bright two-tone chime
          this.bell(t, 880, 0.16, 0.9);
          this.bell(t + 0.18, 1318.5, 0.15, 1.1);
          break;
        case "alertBad": // lower, falling chime
          this.bell(t, 523.25, 0.17, 0.9, 1.003);
          this.bell(t + 0.2, 392, 0.17, 1.2, 1.003);
          break;
        case "season": // short fanfare arpeggio
          [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
            const last = i === 3;
            this.tone(t + i * 0.11, f, f, last ? 1.1 : 0.28, 0.12, "triangle", 0.01);
            this.tone(t + i * 0.11, f * 2, f * 2, last ? 0.9 : 0.2, 0.035, "sine", 0.01);
          });
          for (const f of [261.63, 329.63, 392]) this.tone(t + 0.33, f, f, 1.2, 0.05, "sine", 0.08);
          break;
        case "splash": // water: a wet noise burst falling in pitch, then a few bubbles
          this.burst(t, 0.35, 0.3, "bandpass", 1800, 350, 0.9, 0.006);
          this.burst(t, 0.12, 0.12, "highpass", 4500, 2500, 0.7);
          this.tone(t + 0.06, 520, 900, 0.07, 0.06, "sine", 0.004);
          this.tone(t + 0.15, 700, 1250, 0.06, 0.05, "sine", 0.004);
          this.tone(t + 0.23, 600, 1050, 0.05, 0.035, "sine", 0.004);
          break;
      }
    } catch {
      /* never let sound break the game */
    }
  }

  private voice(node: AudioScheduledSourceNode, end: number): void {
    this.voiceEnds.push(end);
    node.stop(end);
  }
  /** Voices still sounding (drops finished ones). */
  private busy(): boolean {
    const now = this.ctx?.currentTime ?? 0;
    if (this.voiceEnds.length >= MAX_VOICES) this.voiceEnds = this.voiceEnds.filter((e) => e > now);
    return this.voiceEnds.length >= MAX_VOICES;
  }
  /** One oscillator with a percussive envelope and an optional pitch glide / low-pass. */
  private tone(t: number, f0: number, f1: number, dur: number, vol: number, type: OscillatorType, attack: number, lowpass?: number, bus?: AudioNode): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = envelope(ctx, t, attack, dur, vol, bus ?? this.sfxBus!);
    if (lowpass) o.connect(filter(ctx, "lowpass", lowpass, 0.7, g));
    else o.connect(g);
    o.start(t);
    this.voice(o, t + dur + 0.05);
  }
  /** Filtered noise burst with a swept filter. */
  private burst(t: number, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, q: number, attack = 0.002, bus?: AudioNode): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const g = envelope(ctx, t, attack, dur, vol, bus ?? this.sfxBus!);
    const fl = filter(ctx, type, f0, q, g);
    if (f1 !== f0) fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    src.connect(fl);
    src.start(t, Math.random() * 1.5);
    this.voice(src, t + dur + 0.05);
  }
  /** Bell: fundamental plus a couple of inharmonic partials, long decay. */
  private bell(t: number, f: number, vol: number, dur: number, detune = 1): void {
    this.tone(t, f, f * (detune === 1 ? 1 : 1 / detune), dur, vol, "sine", 0.004);
    this.tone(t, f * 2.76, f * 2.76, dur * 0.5, vol * 0.3, "sine", 0.002);
    this.tone(t, f * 5.4, f * 5.4, dur * 0.25, vol * 0.12, "sine", 0.001);
  }

  // ---------------------------------------------------------------- ambience + music
  /** Update the continuous layers; call a few times a second. */
  ambience(st: AmbienceState): void {
    try {
      const ctx = this.ctx,
        L = this.layers;
      if (!ctx || !L || ctx.state !== "running") return;
      const now = ctx.currentTime;
      const paused = st.paused || st.speed === 0;
      const duck = paused ? 0.3 : 1;
      if (duck !== this.duck) {
        this.duck = duck;
        this.applyLevels();
      }
      const kind = st.weather ?? "clear";
      // wind with slow random gusts
      this.gust += (Math.random() - 0.5) * 0.35;
      this.gust *= 0.9;
      const wg = windGain(st.weather, st.wind, st.mode, st.season);
      const gust = Math.max(-0.4, Math.min(0.6, this.gust + 0.18 * Math.sin(now * 0.37) + 0.1 * Math.sin(now * 1.13)));
      ramp(L.wind.gain, 0.55 * wg * (1 + gust * 0.6), now, 0.6);
      ramp(L.windBand.frequency, 260 + 900 * wg + 300 * gust, now, 0.8);
      // snowfall hush
      const snowAmt = kind === "storm" ? 0.55 : kind === "snow" ? 0.4 : 0;
      ramp(L.snow.gain, snowAmt * (st.mode === "lot" ? 0.6 : 1), now, 1.5);
      // chatter: jittery gain and wandering formants
      const cg = chatterGain(st.guestsNear, st.minute) * (st.mode === "mountain" ? 0.5 : 1);
      ramp(L.chatter.gain, cg * 0.5 * (0.65 + 0.6 * Math.random()), now, 0.18);
      ramp(L.chatterBand.frequency, 480 + 420 * Math.random(), now, 0.15);
      ramp(L.chatterBand2.frequency, 1150 + 700 * Math.random(), now, 0.15);
      // chairlift drone + periodic soft clank (towers / chairs passing the sheave)
      const ln = clamp01(st.liftNear);
      ramp(L.hum.gain, 0.22 * ln * (paused ? 0.5 : 1), now, 0.5);
      ramp(L.humFilter.frequency, 120 + 120 * ln, now, 0.5);
      if (ln > 0.05 && !paused && this.s.sfx > 0) {
        if (now >= this.nextClank) {
          this.clank(now + 0.01, ln);
          const sp = Math.max(1, Math.min(st.speed || 1, 10));
          this.nextClank = now + Math.max(0.7, 2.6 / Math.sqrt(sp)) * (0.85 + 0.3 * Math.random());
        }
      } else this.nextClank = Math.max(this.nextClank, now + 0.5);
      // M9 summer layers (all silent in winter)
      const sm = summerMix(st);
      const dt = this.lastAmb >= 0 && now > this.lastAmb ? Math.min(2, now - this.lastAmb) : 0;
      this.lastAmb = now;
      ramp(L.rain.gain, 0.5 * sm.rain, now, 1.2);
      ramp(L.water.gain, 0.3 * sm.water * (0.55 + 0.35 * Math.sin(now * 1.1) + 0.25 * Math.random()), now, 0.35);
      ramp(L.waterBand.frequency, 300 + 220 * Math.random(), now, 0.3);
      ramp(L.insects.gain, 0.1 * sm.insects * (0.8 + 0.3 * Math.sin(now * 0.21)), now, 1.2);
      ramp(L.crickets.gain, 0.05 * sm.crickets, now, 1.5);
      if (!paused && sm.birds > 0.02) {
        if (now >= this.nextBird) {
          this.bird(now + 0.02, sm.birds);
          this.nextBird = now + (0.5 + 2.5 * Math.random()) / (0.3 + sm.birds);
        }
      } else this.nextBird = Math.max(this.nextBird, now + 0.5);
      if (!paused && sm.bikes > 0.02) {
        if (now >= this.nextCoast) {
          this.coast(now + 0.02, sm.bikes);
          this.nextCoast = now + (1.5 + 4 * Math.random()) / (0.3 + sm.bikes);
        }
      } else this.nextCoast = Math.max(this.nextCoast, now + 0.5);
      if (!paused && sm.thunderRate > 0 && dt > 0 && Math.random() < 1 - Math.exp(-sm.thunderRate * dt)) this.rumble(now + 0.05);
      // generative music bed
      if (now >= this.nextChord) {
        if (this.s.music > 0 && !this.s.muted) this.chord(now + 0.05, musicChord(this.chordStep, st.weather, st.season, st.minute), musicCue(st.weather, st.season, st.minute), kind);
        this.chordStep++;
        this.nextChord = now + 8;
      }
    } catch {
      /* ignore */
    }
  }

  private clank(t: number, ln: number): void {
    if (this.busy()) return;
    const ctx = this.ctx!;
    const vol = 0.12 * ln;
    // through the ambience bus so it follows the ambience slider and pause duck
    const bus = this.ambBus!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const g = envelope(ctx, t, 0.002, 0.09, vol, bus);
    src.connect(filter(ctx, "bandpass", 380, 2.5, g));
    src.start(t, Math.random());
    this.voice(src, t + 0.15);
    this.tone(t, 160, 110, 0.12, vol * 1.4, "sine", 0.002, undefined, bus);
    this.tone(t + 0.07, 140, 100, 0.1, vol, "sine", 0.002, undefined, bus);
  }

  /** Room for `n` more ambience voices while leaving headroom for effects. */
  private ambRoom(n: number): boolean {
    const now = this.ctx?.currentTime ?? 0;
    if (this.voiceEnds.length + n > MAX_VOICES - 8) this.voiceEnds = this.voiceEnds.filter((e) => e > now);
    return this.voiceEnds.length + n <= MAX_VOICES - 8;
  }
  /** A bird: a few quick up-sweeps (chirps) or a short trill, at a random pitch. */
  private bird(t: number, g: number): void {
    const trill = Math.random() < 0.35;
    const n = trill ? 4 + Math.floor(Math.random() * 3) : 1 + Math.floor(Math.random() * 3);
    if (!this.ambRoom(n)) return;
    const bus = this.ambBus!;
    const base = 2200 + Math.random() * 2600;
    const vol = 0.045 * g * (0.6 + 0.6 * Math.random());
    for (let i = 0; i < n; i++) {
      if (trill) {
        const f = base * (i % 2 ? 1.12 : 1);
        this.tone(t + i * 0.07, f, f * 0.96, 0.05, vol * 0.8, "sine", 0.004, undefined, bus);
      } else {
        const f = base * (0.9 + 0.2 * Math.random());
        this.tone(t + i * (0.12 + Math.random() * 0.08), f, f * 1.35, 0.08, vol, "sine", 0.006, undefined, bus);
      }
    }
  }
  /** A bike coasting past: the freewheel ticks fast, slows and fades. */
  private coast(t: number, g: number): void {
    const L = this.layers!;
    const len = 0.6 + Math.random() * 0.9;
    L.bikes.gain.setTargetAtTime(0.07 * g * (0.6 + 0.5 * Math.random()), t, 0.08);
    L.bikes.gain.setTargetAtTime(0, t + len, 0.35);
    L.bikeLfo.frequency.setTargetAtTime(14 + 6 * Math.random(), t, 0.02);
    L.bikeLfo.frequency.setTargetAtTime(6, t + 0.1, len * 0.6);
  }
  /** Distant thunder: low-passed noise with a slow swell and a long decay; sometimes a near crack first. */
  private rumble(t: number): void {
    if (!this.ambRoom(3)) return;
    const bus = this.ambBus!;
    const near = Math.random() < 0.3;
    const dur = 4 + Math.random() * 3;
    if (near) this.burst(t, 0.25, 0.22, "highpass", 2500, 900, 0.7, 0.003, bus);
    this.burst(t + (near ? 0.05 : 0), dur, near ? 0.6 : 0.4, "lowpass", near ? 500 : 320, 70, 0.8, 0.25 + Math.random() * 0.4, bus);
    this.burst(t + 0.3, dur * 0.8, 0.3, "bandpass", 90, 60, 1.2, 0.5, bus);
  }

  private chord(t: number, freqs: number[], cue: MusicCue, kind: WeatherKind): void {
    const ctx = this.ctx!;
    const tone = cueTone(cue, kind);
    const out = filter(ctx, "lowpass", tone.lowpass, 0.4, gain(ctx, tone.vol, this.musicBus!));
    const dur = 11; // overlaps the next chord (every 8 s)
    freqs.forEach((f, i) => {
      for (const [type, det, vol] of [
        ["sine", 0, 0.22],
        ["triangle", 5, 0.1],
      ] as [OscillatorType, number, number][]) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = f;
        o.detune.value = det + (i - 1.5) * 1.5;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vol / freqs.length, t + 3 + i * 0.25);
        g.gain.setValueAtTime(vol / freqs.length, t + 6);
        g.gain.linearRampToValueAtTime(0, t + dur);
        g.connect(out);
        o.connect(g);
        o.start(t);
        o.stop(t + dur + 0.1);
      }
    });
  }
}

// ------------------------------------------------------------------ node helpers
function safe(fn: () => void): void {
  try {
    fn();
  } catch {
    /* ignore */
  }
}
function gain(ctx: Ctx, v: number, to: AudioNode): GainNode {
  const g = ctx.createGain();
  g.gain.value = v;
  g.connect(to);
  return g;
}
function filter(ctx: Ctx, type: BiquadFilterType, f: number, q: number, to: AudioNode): BiquadFilterNode {
  const fl = ctx.createBiquadFilter();
  fl.type = type;
  fl.frequency.value = f;
  fl.Q.value = q;
  fl.connect(to);
  return fl;
}
/** Gain node with attack then exponential decay to silence over `dur`. */
function envelope(ctx: Ctx, t: number, attack: number, dur: number, vol: number, to: AudioNode): GainNode {
  const g = ctx.createGain();
  const p = g.gain;
  const v = Math.max(EPS * 2, vol);
  p.setValueAtTime(EPS, t);
  p.exponentialRampToValueAtTime(v, t + Math.max(0.001, attack));
  p.exponentialRampToValueAtTime(EPS, t + Math.max(attack + 0.01, dur));
  p.setValueAtTime(0, t + dur + 0.01);
  g.connect(to);
  return g;
}
/** Smoothly glide a param toward `v` (time constant `tc` seconds). */
function ramp(p: AudioParam, v: number, now: number, tc: number): void {
  if (!Number.isFinite(v)) return;
  // a new setTarget event glides on from the current value (no cancel: that would jump back on some browsers)
  p.setTargetAtTime(v, now, tc);
}
