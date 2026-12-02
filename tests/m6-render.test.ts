import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { catalog } from "../src/core/catalog";
import type { Guest } from "../src/core/sim/types";
import { bodyKind, GuestsView, headingOf, skinOf, trianglesPerGuest, type GuestPose } from "../src/render/guests";

const guest = (id: number, act: Guest["act"] = { k: "idle", until: 0 }): Guest =>
  ({ id, name: "T", arch: "family", skill: 0, act, x: id * 3, z: 5, level: 0 }) as unknown as Guest;

describe("guest renderer", () => {
  it("helpers are deterministic and consistent", () => {
    expect(headingOf(0, 1)).toBeCloseTo(0);
    expect(headingOf(1, 0)).toBeCloseTo(Math.PI / 2);
    expect(skinOf(42)).toBe(skinOf(42));
    expect(bodyKind("ride")).toBe(2);
    for (const p of ["stand", "walk", "ski", "sit", "ride"] as GuestPose[]) expect(trianglesPerGuest(p)).toBeLessThanOrEqual(82);
  });

  it("places, hides and picks guests", () => {
    const scene = new THREE.Scene();
    const v = new GuestsView(scene, { catalog });
    const gs = [guest(1), guest(2, { k: "sleep" }), guest(3), guest(4)];
    const pose = (g: Guest): GuestPose => (g.id === 3 ? "ski" : g.id === 4 ? "ride" : "walk");
    v.highlight(3);
    v.update(gs, (g) => (g.id === 4 ? null : { x: g.x, y: 0, z: g.z, heading: 0 }), pose, 1);
    const count = (n: string) => (scene.getObjectByName(n) as THREE.InstancedMesh).count;
    expect(count("guest-heads")).toBe(2);
    expect(count("guest-skis")).toBe(1);
    expect(scene.getObjectByName("guest-marker")!.visible).toBe(true);
    const rc = new THREE.Raycaster(new THREE.Vector3(9, 30, 5), new THREE.Vector3(0, -1, 0));
    expect(v.pick(rc)).toBe(3);
    const miss = new THREE.Raycaster(new THREE.Vector3(50, 30, 50), new THREE.Vector3(0, -1, 0));
    expect(v.pick(miss)).toBe(null);
    v.dispose();
    expect(scene.children.length).toBe(0);
  });
});
