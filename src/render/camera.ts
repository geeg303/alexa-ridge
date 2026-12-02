// Sims-style camera: orbit around a ground target, 90-degree rotate steps (Q/E), pan, zoom, bounds.
import * as THREE from "three";

export interface Bounds {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  target = new THREE.Vector3(128, 0, 140);
  yaw = Math.PI / 4; // radians; camera sits at target + (sin(yaw), ., cos(yaw)) * dist
  pitch = 0.75; // radians above the horizon
  dist = 160;
  private yawGoal = this.yaw;
  minDist = 8;
  maxDist = 320;
  bounds: Bounds = { x0: 0, z0: 0, x1: 256, z1: 256 };
  groundHeight: (x: number, z: number) => number = () => 0;
  private moved = true;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(42, aspect, 0.5, 4000);
  }

  /** Jump to a yaw with no animation. */
  setYaw(y: number): void {
    this.yaw = this.yawGoal = y;
    this.moved = true;
  }
  rotateStep(dir: 1 | -1): void {
    this.yawGoal = Math.round((this.yawGoal - Math.PI / 4) / (Math.PI / 2)) * (Math.PI / 2) + Math.PI / 4 + (dir * Math.PI) / 2;
  }
  orbit(dx: number, dy: number): void {
    this.yaw -= dx * 0.006;
    this.yawGoal = this.yaw;
    this.pitch = Math.max(0.25, Math.min(1.45, this.pitch + dy * 0.005));
    this.moved = true;
  }
  pan(dx: number, dy: number): void {
    // screen-space pan scaled by distance
    const k = this.dist * 0.0016;
    const fx = -Math.sin(this.yaw),
      fz = -Math.cos(this.yaw); // forward on ground
    const rx = Math.cos(this.yaw),
      rz = -Math.sin(this.yaw); // right
    this.target.x += (-dx * rx + dy * fx) * k;
    this.target.z += (-dx * rz + dy * fz) * k;
    this.moved = true;
  }
  /** WASD: move along ground relative to view, metres. */
  move(forward: number, right: number): void {
    const fx = -Math.sin(this.yaw),
      fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw),
      rz = -Math.sin(this.yaw);
    this.target.x += fx * forward + rx * right;
    this.target.z += fz * forward + rz * right;
    this.moved = true;
  }
  zoom(factor: number): void {
    this.dist = Math.max(this.minDist, Math.min(this.maxDist, this.dist * factor));
    this.moved = true;
  }
  /** Fly to look at a point at a given distance. */
  focus(x: number, z: number, dist: number): void {
    this.target.set(x, this.target.y, z);
    this.dist = dist;
    this.moved = true;
  }

  /** Horizontal forward direction (camera -> target), for cutaway. */
  forwardXZ(): [number, number] {
    return [-Math.sin(this.yaw), -Math.cos(this.yaw)];
  }

  /** Finish any glide (rotation, height change) right now. Used by tests so screen positions are stable. */
  settle(): void {
    this.yaw = this.yawGoal;
    this.target.y = this.groundHeight(this.target.x, this.target.z);
    this.update(0);
    this.camera.updateMatrixWorld();
  }

  /** Returns true if the view changed this frame. */
  update(dt: number): boolean {
    let changed = this.moved;
    this.moved = false;
    const dy = this.yawGoal - this.yaw;
    if (Math.abs(dy) > 1e-4) {
      this.yaw += dy * Math.min(1, dt * 10);
      if (Math.abs(this.yawGoal - this.yaw) < 1e-3) this.yaw = this.yawGoal;
      changed = true;
    }
    const b = this.bounds;
    this.target.x = Math.max(b.x0, Math.min(b.x1, this.target.x));
    this.target.z = Math.max(b.z0, Math.min(b.z1, this.target.z));
    this.target.y += (this.groundHeight(this.target.x, this.target.z) - this.target.y) * Math.min(1, dt * 8);
    const c = Math.cos(this.pitch);
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * c * this.dist,
      this.target.y + Math.sin(this.pitch) * this.dist,
      this.target.z + Math.cos(this.yaw) * c * this.dist,
    );
    this.camera.lookAt(this.target);
    return changed;
  }
}
