// M9 sound: summer layers, thunder, water and bike helpers, the two summer music cues, and the engine running them
// against a small strict fake AudioContext (same rules as tests/m8-sound.test.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cueTone,
  musicChord,
  musicCue,
  ridersNear,
  SFX_NAMES,
  Sound,
  summerMix,
  THUNDER_RATE,
  waterProximity,
  windGain,
  type AmbienceState,
} from "../src/audio/sound";

const AMB: AmbienceState = { weather: "clear", wind: 10, minute: 720, mode: "village", guestsNear: 10, liftNear: 0, speed: 1, paused: false };
const SUM: AmbienceState = { ...AMB, season: "summer", temp: 22, waterNear: 0, bikesNear: 0 };
const mix = (p: Partial<AmbienceState>) => summerMix({ ...SUM, ...p });
const pc = (f: number, root: number) => (((Math.round(12 * Math.log2(f / root)) % 12) + 12) % 12);

describe("summer ambience mix", () => {
  it("winter (or no season) has no summer layers, whatever the extra inputs say", () => {
    for (const season of [undefined, "winter"] as const)
      for (const k of ["clear", "cloudy", "snow", "storm", "warm"] as const) {
        const m = summerMix({ ...AMB, weather: k, season, waterNear: 1, bikesNear: 20, temp: 30 });
        expect(m).toEqual({ birds: 0, insects: 0, crickets: 0, rain: 0, water: 0, bikes: 0, thunderRate: 0 });
      }
  });

  it("birds: dawn chorus loudest, quieter at midday, silent at night, hushed by rain", () => {
    const at = (minute: number) => mix({ minute }).birds;
    expect(at(420)).toBeGreaterThan(at(780));
    expect(at(780)).toBeGreaterThan(0.2);
    expect(at(120)).toBe(0);
    expect(at(1350)).toBe(0);
    expect(mix({ minute: 420, weather: "rain" }).birds).toBeLessThan(at(420) * 0.3);
    expect(mix({ minute: 420, weather: "thunder" }).birds).toBeLessThan(mix({ minute: 420, weather: "rain" }).birds);
    expect(mix({ minute: 420, mode: "lot" }).birds).toBeLessThan(at(420));
  });

  it("insects: hot afternoons, more in a heat wave, none in rain or at night", () => {
    const hot = mix({ minute: 900, weather: "heat", temp: 30 }).insects;
    expect(hot).toBeGreaterThan(0.8);
    expect(mix({ minute: 900, weather: "clear", temp: 22 }).insects).toBeLessThan(hot);
    expect(mix({ minute: 900, weather: "clear", temp: 12 }).insects).toBeLessThan(mix({ minute: 900, weather: "clear", temp: 26 }).insects);
    expect(mix({ minute: 900, weather: "rain" }).insects).toBe(0);
    expect(mix({ minute: 420, weather: "heat" }).insects).toBe(0);
    expect(mix({ minute: 60, weather: "heat" }).insects).toBe(0);
  });

  it("crickets: dusk and night, not by day; rain quiets them, storms stop them", () => {
    expect(mix({ minute: 720 }).crickets).toBe(0);
    expect(mix({ minute: 1260 }).crickets).toBeGreaterThan(0.9);
    expect(mix({ minute: 60 }).crickets).toBeGreaterThan(0.5);
    expect(mix({ minute: 1260, weather: "rain" }).crickets).toBeLessThan(0.3);
    expect(mix({ minute: 1260, weather: "thunder" }).crickets).toBe(0);
    expect(mix({ minute: 1260 + 1440 }).crickets).toBeCloseTo(mix({ minute: 1260 }).crickets);
  });

  it("rain bed by kind, thunder rumbles only on thunderstorm days", () => {
    expect(mix({ weather: "clear" }).rain).toBe(0);
    expect(mix({ weather: "rain" }).rain).toBeGreaterThan(0);
    expect(mix({ weather: "thunder" }).rain).toBeGreaterThan(mix({ weather: "rain" }).rain);
    expect(mix({ weather: "rain", mode: "lot" }).rain).toBeLessThan(mix({ weather: "rain" }).rain);
    expect(mix({ weather: "thunder" }).thunderRate).toBe(THUNDER_RATE);
    for (const k of ["clear", "cloudy", "rain", "heat"] as const) expect(mix({ weather: k }).thunderRate).toBe(0);
  });

  it("water lapping follows waterNear; bikes grow and saturate with riders nearby", () => {
    expect(mix({ waterNear: 0 }).water).toBe(0);
    expect(mix({ waterNear: 1 }).water).toBeGreaterThan(mix({ waterNear: 0.3 }).water);
    expect(mix({ waterNear: 5 }).water).toBeLessThanOrEqual(1);
    expect(mix({ bikesNear: 0 }).bikes).toBe(0);
    expect(mix({ bikesNear: 4 }).bikes).toBeGreaterThan(mix({ bikesNear: 1 }).bikes);
    expect(mix({ bikesNear: 1000 }).bikes).toBeLessThanOrEqual(1);
    expect(mix({ bikesNear: NaN }).bikes).toBe(0);
    for (const v of Object.values(mix({ minute: 420, weather: "heat", waterNear: 1, bikesNear: 50, temp: 40 }))) expect(v).toBeLessThanOrEqual(1);
  });

  it("summer wind is calmer than winter wind; winter unchanged", () => {
    expect(windGain("clear", 40, "mountain", "summer")).toBeLessThan(windGain("clear", 40, "mountain"));
    expect(windGain("clear", 40, "mountain", "winter")).toBe(windGain("clear", 40, "mountain"));
    expect(windGain("thunder", 40, "mountain", "summer")).toBeGreaterThan(windGain("clear", 40, "mountain", "summer"));
  });
});

describe("waterProximity / ridersNear", () => {
  it("1 on the water, falls off with distance, 0 out of range", () => {
    const lake = (x: number, z: number) => x >= 100 && x < 110 && z >= 100 && z < 110;
    expect(waterProximity(lake, 105, 105, 30)).toBe(1);
    const mid = waterProximity(lake, 105, 125, 30);
    expect(mid).toBeGreaterThan(0.2);
    expect(mid).toBeLessThan(0.8);
    expect(waterProximity(lake, 105, 200, 30)).toBe(0);
    expect(waterProximity(() => false, 0, 0, 30)).toBe(0);
    expect(waterProximity(lake, NaN, 0, 30)).toBe(0);
  });
  it("counts only riders on bike trails", () => {
    const gs = [
      { x: 0, z: 0, act: { k: "ski", trail: "B1" } },
      { x: 2, z: 0, act: { k: "ski", trail: "S1" } },
      { x: 1, z: 1, act: { k: "hike", trail: "H1" } },
      { x: 300, z: 0, act: { k: "ski", trail: "B1" } },
      { x: 0, z: 1, act: { k: "walk" } },
    ];
    expect(ridersNear(gs, (id) => id.startsWith("B"), 0, 0, 20)).toBe(1);
    expect(ridersNear(gs, () => true, 0, 0, 20)).toBe(2);
  });
});

describe("summer music", () => {
  it("cue per season, weather and time of day", () => {
    expect(musicCue("clear")).toBe("bright");
    expect(musicCue("storm")).toBe("dark");
    expect(musicCue("clear", "winter")).toBe("bright");
    expect(musicCue("clear", "summer", 720)).toBe("summer");
    expect(musicCue("heat", "summer", 720)).toBe("summer");
    expect(musicCue("rain", "summer", 720)).toBe("summerSoft");
    expect(musicCue("clear", "summer", 1200)).toBe("summerSoft"); // evening
    expect(musicCue("clear", "summer", 200)).toBe("summerSoft"); // night
    expect(musicCue("thunder", "summer", 720)).toBe("dark");
    expect(musicCue(null, "summer")).toBe("summer");
  });

  it("winter chords unchanged; summer sun is D major, summer soft is C major", () => {
    for (let s = 0; s < 4; s++) {
      expect(musicChord(s, "clear", "winter")).toEqual(musicChord(s, "clear"));
      for (const f of musicChord(s, "clear", "summer", 720)) expect([0, 2, 4, 5, 7, 9, 11]).toContain(pc(f, 146.83));
      for (const f of musicChord(s, "rain", "summer", 720)) expect([0, 2, 4, 5, 7, 9, 11]).toContain(pc(f, 130.81));
    }
    // the sunny bed has a major third over the root on its first chord; it differs from the winter bed
    expect(musicChord(0, "clear", "summer").map((f) => pc(f, 146.83))).toContain(4);
    expect(musicChord(0, "clear", "summer")).not.toEqual(musicChord(0, "clear"));
    expect(musicChord(0, "clear", "summer", 1300)).toEqual(musicChord(0, "rain", "summer", 720));
    expect(musicChord(4, "clear", "summer")).toEqual(musicChord(0, "clear", "summer"));
  });

  it("thunderstorms are darker and lower, like winter storms; soft cue is softer", () => {
    const avg = (a: number[]) => a.reduce((t, v) => t + v, 0) / a.length;
    for (let s = 0; s < 4; s++) {
      expect(avg(musicChord(s, "thunder", "summer"))).toBeLessThan(avg(musicChord(s, "clear", "summer")));
      expect(musicChord(s, "thunder", "summer")).toEqual(musicChord(s, "storm"));
    }
    expect(cueTone("summerSoft", "rain").lowpass).toBeLessThan(cueTone("summer", "clear").lowpass);
    expect(cueTone("summerSoft", "rain").vol).toBeLessThan(1);
    expect(cueTone("dark", "thunder").lowpass).toBe(700);
    expect(cueTone("bright", "cloudy").lowpass).toBe(1100); // M8 values kept
    expect(cueTone("bright", "clear").lowpass).toBe(1600);
  });
});

// ------------------------------------------------------------------ minimal strict fake WebAudio
class P {
  value = 0;
  private chk(v: number, t: number) {
    if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0) throw new RangeError(`bad ${v} @ ${t}`);
  }
  setValueAtTime(v: number, t: number) {
    this.chk(v, t);
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.chk(v, t);
  }
  exponentialRampToValueAtTime(v: number, t: number) {
    this.chk(v, t);
    if (v <= 0) throw new RangeError("exp to <= 0");
  }
  setTargetAtTime(v: number, t: number, tc: number) {
    this.chk(v, t);
    if (!(tc > 0)) throw new RangeError("tc");
  }
}
class N {
  connect(n: unknown) {
    return n;
  }
  disconnect() {}
}
class Src extends N {
  started = false;
  start(t = 0) {
    if (this.started || !Number.isFinite(t)) throw new Error("start");
    this.started = true;
  }
  stop(t = 0) {
    if (!this.started || !Number.isFinite(t)) throw new Error("stop");
  }
}
class Ctx {
  currentTime = 0;
  sampleRate = 8000;
  state = "suspended";
  destination = new N();
  osc = 0;
  noise = 0;
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  close() {
    this.state = "closed";
    return Promise.resolve();
  }
  createGain() {
    return Object.assign(new N(), { gain: new P() });
  }
  createBiquadFilter() {
    return Object.assign(new N(), { type: "lowpass", frequency: new P(), Q: new P() });
  }
  createDynamicsCompressor() {
    return Object.assign(new N(), { threshold: new P(), ratio: new P(), attack: new P(), release: new P() });
  }
  createOscillator() {
    this.osc++;
    return Object.assign(new Src(), { type: "sine", frequency: new P(), detune: new P() });
  }
  createBufferSource() {
    this.noise++;
    return Object.assign(new Src(), { buffer: null as unknown, loop: false });
  }
  createBuffer(_c: number, len: number) {
    const d = new Float32Array(len);
    return { getChannelData: () => d };
  }
}

describe("Sound engine in summer", () => {
  it("has a splash effect", async () => {
    expect(SFX_NAMES).toContain("splash");
    const ctx = new Ctx();
    const s = new Sound({ storage: null, createContext: () => ctx as unknown as AudioContext });
    s.unlock();
    await Promise.resolve();
    ctx.currentTime = 3;
    const n = ctx.noise + ctx.osc;
    expect(() => s.play("splash")).not.toThrow();
    expect(ctx.noise + ctx.osc).toBeGreaterThan(n);
  });

  afterEach(() => vi.restoreAllMocks());
  it("runs summer ambience (birds, bikes, thunder) without invalid automation", async () => {
    let seed = 12345; // seeded Math.random so the thunder count is deterministic
    vi.spyOn(Math, "random").mockImplementation(() => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296));
    const ctx = new Ctx();
    const s = new Sound({ storage: null, createContext: () => ctx as unknown as AudioContext });
    s.unlock();
    await Promise.resolve();
    const kinds = ["clear", "cloudy", "rain", "thunder", "heat"] as const;
    const osc0 = ctx.osc,
      noise0 = ctx.noise;
    for (let i = 0; i < 600; i++) {
      ctx.currentTime += 0.25;
      const st: AmbienceState = {
        ...SUM,
        weather: kinds[Math.floor(i / 120)],
        minute: 360 + ((i * 3) % 1000),
        mode: (["village", "lot", "mountain"] as const)[i % 3],
        waterNear: (i % 7) / 6,
        bikesNear: i % 9,
        temp: 10 + (i % 25),
        paused: i % 80 > 76,
      };
      expect(() => s.ambience(st)).not.toThrow();
    }
    expect(ctx.osc).toBeGreaterThan(osc0 + 40); // bird chirps + chords
    expect(ctx.noise).toBeGreaterThan(noise0); // thunder rumbles
    // a long thunderstorm rumbles several times; a sunny day never does
    const t0 = ctx.noise;
    for (let i = 0; i < 400; i++) (ctx.currentTime += 0.25), s.ambience({ ...SUM, weather: "thunder", minute: 900 });
    expect(ctx.noise - t0).toBeGreaterThanOrEqual(4);
    const t1 = ctx.noise;
    for (let i = 0; i < 400; i++) (ctx.currentTime += 0.25), s.ambience({ ...SUM, weather: "clear", minute: 900 });
    expect(ctx.noise).toBe(t1);
    s.dispose();
    expect(() => s.ambience(SUM)).not.toThrow();
  });
});
