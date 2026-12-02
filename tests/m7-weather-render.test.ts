import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { WeatherDay, WeatherKind } from "../src/core/sim/types";
import { daylight, flakeCount, fogDensity, hemiIntensity, luminance, skyColor, sunIntensity, WeatherView } from "../src/render/weather";

const day = (kind: WeatherKind, snowfall = 0, wind = 15): WeatherDay => ({ kind, tempHigh: -3, tempLow: -9, snowfall, wind });
const KINDS: WeatherKind[] = ["clear", "cloudy", "snow", "storm", "warm"];

/** A scene set up like Engine.setupScene. */
function engineScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#bcd6ee");
  scene.fog = new THREE.Fog("#cfe0f0", 380, 1500);
  const hemi = new THREE.HemisphereLight("#dcecff", "#f3e6d4", 1.7);
  const sun = new THREE.DirectionalLight("#ffe3bd", 2.2);
  scene.add(hemi, sun);
  return { scene, hemi, sun };
}

describe("weather render helpers", () => {
  it("clear midday is the default sky", () => {
    expect(skyColor("clear", 600)).toBe("#bcd6ee");
    expect(sunIntensity("clear", 600)).toBe(1);
    expect(fogDensity("clear")).toBe(1);
  });

  it("storm is darker and foggier than clear; snow in between", () => {
    expect(luminance(skyColor("storm", 720))).toBeLessThan(luminance(skyColor("clear", 720)));
    expect(sunIntensity("storm", 720)).toBeLessThan(sunIntensity("snow", 720));
    expect(sunIntensity("snow", 720)).toBeLessThan(sunIntensity("cloudy", 720));
    expect(sunIntensity("cloudy", 720)).toBeLessThan(sunIntensity("clear", 720));
    expect(fogDensity("storm")).toBeGreaterThan(fogDensity("snow"));
    expect(fogDensity("snow")).toBeGreaterThan(fogDensity("clear"));
  });

  it("night is darker than noon, morning and dusk in between, still visible at night", () => {
    for (const k of KINDS) {
      expect(luminance(skyColor(k, 1290))).toBeLessThan(luminance(skyColor(k, 720)));
      expect(sunIntensity(k, 1290)).toBe(0);
      expect(sunIntensity(k, 480)).toBeLessThan(sunIntensity(k, 720));
      expect(sunIntensity(k, 1050)).toBeLessThan(sunIntensity(k, 720));
      expect(hemiIntensity(k, 1290)).toBeGreaterThan(0.3);
    }
    expect(daylight(480)).toBeGreaterThan(daylight(420));
    expect(daylight(1080)).toBeGreaterThan(daylight(1200));
  });

  it("golden afternoon is warmer than noon for clear skies", () => {
    const red = (h: string) => parseInt(h.slice(1, 3), 16) - parseInt(h.slice(5, 7), 16);
    expect(red(skyColor("clear", 1000))).toBeGreaterThan(red(skyColor("clear", 720)));
    expect(red(skyColor("warm", 720))).toBeGreaterThan(red(skyColor("clear", 720)));
  });

  it("flakeCount: none unless snowing, storm > snow, capped", () => {
    expect(flakeCount(null)).toBe(0);
    for (const k of ["clear", "cloudy", "warm"] as WeatherKind[]) expect(flakeCount(day(k, 3))).toBe(0);
    expect(flakeCount(day("snow", 5))).toBeGreaterThan(1000);
    expect(flakeCount(day("storm", 20))).toBeGreaterThan(flakeCount(day("snow", 100)));
    expect(flakeCount(day("storm", 500))).toBeLessThanOrEqual(3000);
  });
});

describe("WeatherView", () => {
  it("setWeather(null, 600) keeps the default look exactly", () => {
    const { scene, hemi, sun } = engineScene();
    const v = new WeatherView(scene, { sun, hemi });
    v.setWeather(null, 600);
    v.update(0.016, new THREE.PerspectiveCamera(), new THREE.Vector3(), 260);
    expect((scene.background as THREE.Color).getHexString()).toBe("bcd6ee");
    const fog = scene.fog as THREE.Fog;
    expect(fog.color.getHexString()).toBe("cfe0f0");
    expect([fog.near, fog.far]).toEqual([380, 1500]);
    expect(sun.intensity).toBe(2.2);
    expect(sun.color.getHexString()).toBe("ffe3bd");
    expect(hemi.intensity).toBe(1.7);
    expect(hemi.color.getHexString()).toBe("dcecff");
    expect(v.points.visible).toBe(false);
    v.dispose();
  });

  it("finds the hemisphere light itself, eases to a storm and shows snow", () => {
    const { scene, hemi, sun } = engineScene();
    const v = new WeatherView(scene, { sun });
    v.setWeather(null, 600);
    v.setWeather(day("storm", 40, 70), 600);
    const cam = new THREE.PerspectiveCamera();
    const target = new THREE.Vector3(10, 20, 30);
    v.update(0.1, cam, target, 260);
    expect(sun.intensity).toBeLessThan(2.2);
    expect(sun.intensity).toBeGreaterThan(2.2 * 0.14); // not snapped
    for (let i = 0; i < 60; i++) v.update(0.1, cam, target, 260);
    expect(sun.intensity).toBeCloseTo(2.2 * 0.14, 3);
    expect(hemi.intensity).toBeLessThan(1.7);
    expect((scene.fog as THREE.Fog).far).toBeLessThan(1500);
    expect(v.points.visible).toBe(true);
    expect(v.points.geometry.drawRange.count).toBe(flakeCount(day("storm", 40, 70)));
    // flakes stay inside the box around the target
    const p = v.points.geometry.getAttribute("position");
    for (let i = 0; i < v.points.geometry.drawRange.count; i += 97) {
      expect(Math.abs(p.getX(i) - target.x)).toBeLessThan(260 * 1.3);
      expect(p.getY(i)).toBeGreaterThanOrEqual(target.y - 6);
    }
    v.setWeather(day("clear"), 600);
    expect(v.points.visible).toBe(false);
    v.dispose();
    expect(sun.intensity).toBe(2.2);
    expect(scene.children.includes(v.points)).toBe(false);
  });
});
