// Dev-only catalog preview: http://localhost:5173/?preview=objects  (options: &file=core &only=id1,id2 &sw=1 &cols=8 &yaw=0.6)
// Lays every object out on a grid with its name, for visual QA of the model recipes.
import * as THREE from "three";
import { catalog, validateCatalog } from "./core/catalog";
import { swatchColor } from "./core/objectDefs";
import { MeshBuilder, col } from "./render/meshBuilder";
import { buildObjectModel, rotatedSize } from "./render/objectModel";

export function runPreview(): void {
  const q = new URLSearchParams(location.search);
  const only = q.get("only")?.split(",").filter(Boolean);
  const file = q.get("file");
  const swi = Number(q.get("sw") ?? 0);
  const cols = Number(q.get("cols") ?? 8);
  const yaw = Number(q.get("yaw") ?? 0.6);
  const files = import.meta.glob("../data/objects/*.json", { eager: true, import: "default" }) as Record<string, { objects: { id: string }[] }>;
  let defs = catalog.objects;
  if (file) {
    const ids = new Set(Object.entries(files).find(([k]) => k.endsWith(`/${file}.json`))?.[1].objects.map((o) => o.id) ?? []);
    defs = defs.filter((d) => ids.has(d.id));
  }
  if (only) defs = defs.filter((d) => only.includes(d.id));

  document.body.innerHTML = "";
  document.body.style.cssText = "margin:0;overflow:hidden;background:#d9e6f2;font:12px system-ui,sans-serif";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "width:100vw;height:100vh;display:block";
  document.body.appendChild(canvas);
  const labels = document.createElement("div");
  labels.style.cssText = "position:fixed;inset:0;pointer-events:none";
  document.body.appendChild(labels);
  const errs = validateCatalog(catalog);
  const status = document.createElement("div");
  status.id = "preview-status";
  status.style.cssText = "position:fixed;left:8px;top:8px;background:#fff;padding:6px 8px;border-radius:6px;max-width:60vw;white-space:pre-wrap";
  status.textContent = `${defs.length} objects · catalog problems: ${errs.length}${errs.length ? "\n" + errs.slice(0, 20).join("\n") : ""}`;
  document.body.appendChild(status);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setSize(innerWidth, innerHeight, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#d9e6f2");
  scene.add(new THREE.HemisphereLight("#eef5ff", "#c9b9a2", 1.8));
  const sun = new THREE.DirectionalLight("#fff1dc", 2.0);
  sun.position.set(-6, 12, 9);
  scene.add(sun);

  const cell = 4.2;
  const mb = new MeshBuilder();
  const floor = new MeshBuilder();
  const spots: { x: number; z: number; h: number; name: string }[] = [];
  defs.forEach((d, i) => {
    const cx = (i % cols) * cell,
      cz = Math.floor(i / cols) * cell;
    const [W, D] = rotatedSize(d, 0);
    const x = cx - W / 2,
      z = cz - D / 2;
    // a little stage: floor pad, plus a wall behind wall objects, plus a table under counter objects
    floor.aabb([cx - 1.9, -0.05, cz - 1.9], [cx + 1.9, 0, cz + 1.9], col("#efe9df"));
    let y = 0;
    if (d.place === "wall") {
      floor.aabb([x - 0.2, 0, z - 0.14], [x + W + 0.2, 3, z], col("#cfc4b2"));
      y = d.elev ?? 1;
    } else if (d.place === "counter") {
      floor.aabb([x, 0, z], [x + W, 0.8, z + D], col("#8a6238"));
      y = 0.8;
    } else if (d.place === "ceiling") y = 3 - d.h;
    const sw = d.swatches[Math.min(swi, d.swatches.length - 1)];
    buildObjectModel(mb, d, sw, { x, y, z, rot: 0 });
    spots.push({ x: cx, z: cz + 1.9, h: 0, name: `${d.name} (${d.id}) ${d.size.join("x")} ${d.place}${d.swatches.length > 1 ? ` · ${d.swatches.length} sw` : ""}` });
    void swatchColor;
  });
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  if (!mb.empty) scene.add(new THREE.Mesh(mb.geometry(), mat));
  if (!floor.empty) scene.add(new THREE.Mesh(floor.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true })));

  const rows = Math.ceil(defs.length / cols);
  const midX = ((Math.min(cols, defs.length) - 1) * cell) / 2,
    midZ = ((rows - 1) * cell) / 2;
  const span = Math.max(Math.min(cols, defs.length) * cell, rows * cell * 1.6);
  const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.1, 2000);
  const dist = span * 0.8 + 4;
  camera.position.set(midX + Math.sin(yaw) * dist * 0.55, dist * 0.62, midZ + Math.cos(yaw) * dist * 0.75);
  camera.lookAt(midX, 0.5, midZ);
  renderer.render(scene, camera);
  for (const s of spots) {
    const v = new THREE.Vector3(s.x, s.h, s.z).project(camera);
    const el = document.createElement("div");
    el.textContent = s.name;
    el.style.cssText = `position:absolute;left:${((v.x + 1) / 2) * innerWidth}px;top:${((1 - v.y) / 2) * innerHeight}px;transform:translate(-50%,0);background:rgba(255,255,255,.85);padding:1px 4px;border-radius:4px;font-size:${defs.length > 24 ? 9 : 11}px;white-space:nowrap`;
    labels.appendChild(el);
  }
  (window as unknown as { __previewReady: boolean }).__previewReady = true;
}
