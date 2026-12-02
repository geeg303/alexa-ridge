// Catalog thumbnails: each object rendered once into a small image (data URL), cached by "id@swatch".
import * as THREE from "three";
import type { Catalog } from "../core/catalog";
import { parseRef } from "../core/catalog";
import { MeshBuilder } from "./meshBuilder";
import { buildObjectModel } from "./objectModel";

const SIZE = 112;
let renderer: THREE.WebGLRenderer | null = null;
let failed = false;
const cache = new Map<string, string>();
const mat = new THREE.MeshLambertMaterial({ vertexColors: true });

function setup(): THREE.WebGLRenderer | null {
  if (renderer || failed) return renderer;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(SIZE, SIZE, false);
  } catch {
    failed = true;
  }
  return renderer;
}

export function objectThumb(cat: Catalog, ref: string): string {
  const hit = cache.get(ref);
  if (hit) return hit;
  const r = setup();
  if (!r) return "";
  const { def, sw } = cat.objLook(ref);
  const mb = new MeshBuilder();
  buildObjectModel(mb, def, sw, { x: 0, y: 0, z: 0, rot: 0 });
  const geo = mb.geometry();
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight("#f4f8ff", "#cbb9a0", 2.0));
  const sun = new THREE.DirectionalLight("#fff1dc", 1.8);
  sun.position.set(-3, 6, 5);
  scene.add(sun, new THREE.Mesh(geo, mat));
  const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 100);
  const radius = Math.max(size.x, size.y, size.z) * 0.62 + 0.05;
  const dist = radius / Math.sin((15 * Math.PI) / 180);
  cam.position.set(c.x + dist * 0.55, c.y + dist * 0.45, c.z + dist * 0.7);
  cam.lookAt(c);
  r.setClearColor(0x000000, 0);
  r.render(scene, cam);
  const url = r.domElement.toDataURL("image/png");
  geo.dispose();
  cache.set(ref, url);
  return url;
}

export { parseRef };
