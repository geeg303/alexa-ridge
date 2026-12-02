// M8 sound: pure helpers, settings persistence, and the Sound engine run against a strict fake AudioContext
// (throws on the things real browsers reject) plus the no-WebAudio path that node/vitest gives us.
import { describe, expect, it } from "vitest";
import {
  chatterGain,
  countNear,
  DEFAULT_SOUND,
  liftProximity,
  loadSettings,
  musicChord,
  saveSettings,
  SFX_NAMES,
  Sound,
  SOUND_KEY,
  throttleOk,
  windGain,
  type AmbienceState,
  type StorageLike,
} from "../src/audio/sound";

class FakeStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.has(k) ? this.data.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

const AMB: AmbienceState = { weather: "clear", wind: 10, minute: 720, mode: "village", guestsNear: 10, liftNear: 0, speed: 1, paused: false };

describe("pure helpers", () => {
  it("windGain: storms, strong wind and the mountain are louder; always 0..1", () => {
    expect(windGain("storm", 60, "mountain")).toBeGreaterThan(windGain("clear", 60, "mountain"));
    expect(windGain("clear", 60, "mountain")).toBeGreaterThan(windGain("clear", 5, "mountain"));
    expect(windGain("snow", 30, "mountain")).toBeGreaterThan(windGain("snow", 30, "village"));
    expect(windGain("snow", 30, "village")).toBeGreaterThan(windGain("snow", 30, "lot"));
    expect(windGain("storm", 0, "village")).toBeGreaterThan(0); // storms always howl a bit
    expect(windGain(null, 20, "village")).toBe(windGain("clear", 20, "village"));
    for (const k of ["clear", "cloudy", "snow", "storm", "warm"] as const)
      for (const w of [-5, 0, 40, 500, NaN]) for (const m of ["village", "lot", "mountain"] as const) {
        const g = windGain(k, w, m);
        expect(g).toBeGreaterThanOrEqual(0);
        expect(g).toBeLessThanOrEqual(1);
      }
  });

  it("chatterGain: zero without guests, grows and saturates, quiet at night", () => {
    expect(chatterGain(0, 720)).toBe(0);
    expect(chatterGain(-3, 720)).toBe(0);
    expect(chatterGain(20, 720)).toBeGreaterThan(chatterGain(5, 720));
    expect(chatterGain(10000, 720)).toBeLessThanOrEqual(1);
    expect(chatterGain(10000, 720)).toBeGreaterThan(0.95);
    expect(chatterGain(30, 120)).toBeLessThan(chatterGain(30, 720) * 0.4); // 02:00
    expect(chatterGain(30, 1380)).toBeLessThan(chatterGain(30, 720) * 0.4); // 23:00
    expect(chatterGain(30, 720 + 1440)).toBeCloseTo(chatterGain(30, 720)); // wraps
  });

  it("musicChord: 4 pentatonic notes, cycles every 4 steps, lower in storms", () => {
    const c = musicChord(0, "clear");
    expect(c).toHaveLength(4);
    expect(musicChord(4, "clear")).toEqual(c);
    expect(musicChord(-1, "clear")).toEqual(musicChord(3, "clear"));
    expect(musicChord(1, "clear")).not.toEqual(c);
    expect(musicChord(0, null)).toEqual(c);
    const avg = (a: number[]) => a.reduce((t, v) => t + v, 0) / a.length;
    for (let s = 0; s < 4; s++) expect(avg(musicChord(s, "storm"))).toBeLessThan(avg(musicChord(s, "clear")));
    // every note is in C major pentatonic (C D E G A) for clear days
    for (let s = 0; s < 4; s++)
      for (const f of musicChord(s, "clear")) {
        const pc = (((Math.round(12 * Math.log2(f / 130.81)) % 12) + 12) % 12);
        expect([0, 2, 4, 7, 9]).toContain(pc);
      }
    for (const k of ["clear", "cloudy", "snow", "storm", "warm"] as const) for (const f of musicChord(2, k)) expect(f).toBeGreaterThan(40);
  });

  it("throttleOk: same effect at most ~12/s, independent per name", () => {
    const last: Record<string, number> = {};
    expect(throttleOk(last, "click", 1)).toBe(true);
    expect(throttleOk(last, "click", 1.02)).toBe(false);
    expect(throttleOk(last, "place", 1.02)).toBe(true);
    expect(throttleOk(last, "click", 1 + 1 / 12 + 0.001)).toBe(true);
    let n = 0;
    for (let t = 10; t < 11; t += 0.001) if (throttleOk(last, "wall", t)) n++;
    expect(n).toBeLessThanOrEqual(12);
    expect(n).toBeGreaterThanOrEqual(10);
    // cash bursts are coalesced harder
    let c = 0;
    for (let t = 20; t < 21; t += 0.01) if (throttleOk(last, "cash", t)) c++;
    expect(c).toBeLessThanOrEqual(4);
  });

  it("countNear / liftProximity", () => {
    const pts = [{ x: 0, z: 0 }, { x: 3, z: 4 }, { x: 30, z: 0 }];
    expect(countNear(pts, 0, 0, 5)).toBe(2);
    expect(countNear(pts, 0, 0, 100, 2)).toBe(2);
    const lifts = [{ base: { x: 0, z: 0 }, top: { x: 0, z: -100 } }];
    expect(liftProximity(lifts, 0, -50, 80)).toBe(1);
    expect(liftProximity(lifts, 40, -50, 80)).toBeCloseTo(0.5);
    expect(liftProximity(lifts, 0, 40, 80)).toBeCloseTo(0.5); // past the base station
    expect(liftProximity(lifts, 200, 0, 80)).toBe(0);
    expect(liftProximity([], 0, 0, 80)).toBe(0);
  });
});

describe("settings", () => {
  it("round-trip through storage, defaults on junk", () => {
    const st = new FakeStorage();
    expect(loadSettings(st)).toEqual(DEFAULT_SOUND);
    saveSettings({ master: 0.3, sfx: 1, ambience: 0, music: 0.5, muted: true }, st);
    expect(loadSettings(st)).toEqual({ master: 0.3, sfx: 1, ambience: 0, music: 0.5, muted: true });
    st.setItem(SOUND_KEY, "{not json");
    expect(loadSettings(st)).toEqual(DEFAULT_SOUND);
    st.setItem(SOUND_KEY, JSON.stringify({ master: 7, sfx: "loud", muted: 1 }));
    expect(loadSettings(st)).toEqual({ ...DEFAULT_SOUND, master: 1 });
    expect(loadSettings(null)).toEqual(DEFAULT_SOUND);
    expect(saveSettings(DEFAULT_SOUND, null)).toBe(false);
  });
  it("throwing storage never breaks anything", () => {
    const bad: StorageLike = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(loadSettings(bad)).toEqual(DEFAULT_SOUND);
    expect(saveSettings(DEFAULT_SOUND, bad)).toBe(false);
    const s = new Sound({ storage: bad });
    expect(() => s.set({ master: 0.2 })).not.toThrow();
    expect(s.settings.master).toBe(0.2);
  });
  it("Sound.set clamps, persists and notifies", () => {
    const st = new FakeStorage();
    const s = new Sound({ storage: st, createContext: () => null });
    let calls = 0;
    const off = s.subscribe(() => calls++);
    s.set({ master: 2, sfx: -1 });
    s.toggleMute();
    expect(s.settings).toMatchObject({ master: 1, sfx: 0, muted: true });
    expect(calls).toBe(2);
    off();
    s.setVolume(0.5);
    expect(calls).toBe(2);
    expect(new Sound({ storage: st }).settings).toMatchObject({ master: 0.5, sfx: 0, muted: true });
  });
});

describe("Sound without WebAudio (node)", () => {
  it("constructs and every method is a safe no-op", () => {
    expect(typeof (globalThis as { AudioContext?: unknown }).AudioContext).toBe("undefined");
    const s = new Sound();
    expect(() => {
      s.unlock();
      s.unlock();
      for (const n of SFX_NAMES) s.play(n);
      s.ambience(AMB);
      s.ambience({ ...AMB, weather: null, paused: true });
      s.set({ music: 0 });
      s.attachUnlock(null)();
      s.dispose();
      s.play("click");
      s.ambience(AMB);
    }).not.toThrow();
    expect(s.ready).toBe(false);
  });
  it("a context factory that throws is swallowed", () => {
    const s = new Sound({
      storage: null,
      createContext: () => {
        throw new Error("no audio device");
      },
    });
    expect(() => (s.unlock(), s.play("cash"), s.ambience(AMB), s.dispose())).not.toThrow();
  });
});

// ------------------------------------------------------------------ strict fake WebAudio
class FakeParam {
  value: number;
  events: [string, number, number][] = [];
  constructor(v = 0) {
    this.value = v;
  }
  private chk(v: number, t: number) {
    if (!Number.isFinite(v) || !Number.isFinite(t)) throw new TypeError(`non-finite ${v} @ ${t}`);
    if (t < 0) throw new RangeError("negative time");
  }
  setValueAtTime(v: number, t: number) {
    this.chk(v, t);
    this.events.push(["set", v, t]);
    return this;
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.chk(v, t);
    this.events.push(["lin", v, t]);
    return this;
  }
  exponentialRampToValueAtTime(v: number, t: number) {
    this.chk(v, t);
    if (v <= 0) throw new RangeError("exponential ramp to <= 0");
    this.events.push(["exp", v, t]);
    return this;
  }
  setTargetAtTime(v: number, t: number, tc: number) {
    this.chk(v, t);
    if (!(tc > 0)) throw new RangeError("time constant");
    this.events.push(["target", v, t]);
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
}
class FakeNode {
  out: FakeNode[] = [];
  connect(n: FakeNode) {
    this.out.push(n);
    return n;
  }
  disconnect() {}
}
class FakeSource extends FakeNode {
  started = false;
  stopped = false;
  onended: (() => void) | null = null;
  start(t = 0) {
    if (this.started) throw new Error("start twice");
    if (!Number.isFinite(t)) throw new TypeError("start time");
    this.started = true;
  }
  stop(t = 0) {
    if (!this.started) throw new Error("stop before start");
    if (!Number.isFinite(t)) throw new TypeError("stop time");
    this.stopped = true;
  }
}
class FakeCtx {
  currentTime = 0;
  sampleRate = 8000;
  state: "suspended" | "running" | "closed" = "suspended";
  destination = new FakeNode();
  made: Record<string, number> = {};
  sources: FakeSource[] = [];
  private n(k: string) {
    this.made[k] = (this.made[k] ?? 0) + 1;
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  close() {
    this.state = "closed";
    return Promise.resolve();
  }
  createGain() {
    this.n("gain");
    return Object.assign(new FakeNode(), { gain: new FakeParam(1) });
  }
  createBiquadFilter() {
    this.n("filter");
    return Object.assign(new FakeNode(), { type: "lowpass", frequency: new FakeParam(350), Q: new FakeParam(1) });
  }
  createDynamicsCompressor() {
    return Object.assign(new FakeNode(), { threshold: new FakeParam(), ratio: new FakeParam(), attack: new FakeParam(), release: new FakeParam(), knee: new FakeParam() });
  }
  createOscillator() {
    this.n("osc");
    const o = Object.assign(new FakeSource(), { type: "sine", frequency: new FakeParam(440), detune: new FakeParam(0) });
    this.sources.push(o);
    return o;
  }
  createBufferSource() {
    this.n("noise");
    const o = Object.assign(new FakeSource(), { buffer: null as unknown, loop: false });
    this.sources.push(o);
    return o;
  }
  createBuffer(_ch: number, len: number, rate: number) {
    const d = new Float32Array(len);
    return { length: len, sampleRate: rate, getChannelData: () => d };
  }
}

function fakeSound() {
  const ctx = new FakeCtx();
  const s = new Sound({ storage: new FakeStorage(), createContext: () => ctx as unknown as AudioContext });
  s.unlock();
  return { s, ctx };
}

describe("Sound with a (strict fake) AudioContext", () => {
  it("unlock builds the graph once and resumes", async () => {
    const { s, ctx } = fakeSound();
    await Promise.resolve();
    expect(s.ready).toBe(true);
    expect(ctx.state).toBe("running");
    const osc = ctx.made.osc;
    s.unlock();
    expect(ctx.made.osc).toBe(osc); // not rebuilt
  });

  it("every effect synthesizes without invalid automation, and throttles repeats", async () => {
    const { s, ctx } = fakeSound();
    await Promise.resolve();
    for (const n of SFX_NAMES) {
      ctx.currentTime += 2;
      const before = ctx.sources.length;
      expect(() => s.play(n)).not.toThrow();
      expect(ctx.sources.length, n).toBeGreaterThan(before);
      for (const src of ctx.sources.slice(before)) expect(src.started && src.stopped, n).toBe(true);
    }
    ctx.currentTime += 2;
    const a = ctx.sources.length;
    s.play("click");
    const b = ctx.sources.length;
    s.play("click"); // same instant: throttled
    expect(ctx.sources.length).toBe(b);
    expect(b).toBeGreaterThan(a);
  });

  it("mute / zero effects volume silences effects", async () => {
    const { s, ctx } = fakeSound();
    await Promise.resolve();
    s.set({ muted: true });
    ctx.currentTime = 5;
    const a = ctx.sources.length;
    s.play("cash");
    expect(ctx.sources.length).toBe(a);
    s.set({ muted: false, sfx: 0 });
    s.play("cash");
    expect(ctx.sources.length).toBe(a);
  });

  it("ambience runs for every weather/mode, plays music chords and lift clanks, survives dispose", async () => {
    const { s, ctx } = fakeSound();
    await Promise.resolve();
    const kinds = [null, "clear", "cloudy", "snow", "storm", "warm"] as const;
    const modes = ["village", "lot", "mountain"] as const;
    const osc0 = ctx.made.osc;
    for (let i = 0; i < 240; i++) {
      ctx.currentTime += 0.25;
      const st: AmbienceState = {
        weather: kinds[i % kinds.length],
        wind: (i * 7) % 90,
        minute: (i * 37) % 1440,
        mode: modes[i % 3],
        guestsNear: i % 40,
        liftNear: (i % 10) / 9,
        speed: [1, 3, 10, 100][i % 4],
        paused: i % 50 > 45,
      };
      expect(() => s.ambience(st)).not.toThrow();
    }
    expect(ctx.made.osc).toBeGreaterThan(osc0 + 20); // chords + clanks were scheduled
    s.set({ music: 0, ambience: 0.2 });
    expect(() => s.ambience(AMB)).not.toThrow();
    s.dispose();
    expect(ctx.state).toBe("closed");
    expect(() => (s.play("click"), s.ambience(AMB), s.unlock())).not.toThrow();
    expect(s.ready).toBe(false);
  });

  it("no sound before the context is running (suspended context)", () => {
    const ctx = new FakeCtx();
    ctx.resume = () => new Promise(() => {}); // never resolves
    const s = new Sound({ storage: null, createContext: () => ctx as unknown as AudioContext });
    s.unlock();
    const a = ctx.sources.length;
    s.play("season");
    s.ambience(AMB);
    expect(ctx.sources.length).toBe(a);
  });

  it("attachUnlock unlocks on the first gesture", async () => {
    const ctx = new FakeCtx();
    const s = new Sound({ storage: null, createContext: () => ctx as unknown as AudioContext });
    const target = new EventTarget();
    s.attachUnlock(target);
    expect(s.ready).toBe(false);
    target.dispatchEvent(new Event("pointerdown"));
    expect(s.ready).toBe(true);
    s.dispose();
  });
});
