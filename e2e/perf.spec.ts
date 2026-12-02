import { expect, test, type Page } from "@playwright/test";

// M8 performance pass: the reference scene (30 built lots, ~500 guests) at 1x speed in the village and on the mountain.
// Software GL on CI is far slower than any real GPU, so this records the numbers (JS time per frame, draw calls,
// triangles) and checks loose budgets for the CPU side; the 60 fps target is about real hardware.
const PERF = process.env.PERF_OUT;
async function measure(page: Page, label: string) {
  await page.waitForTimeout(1500);
  const r = await page.evaluate(async () => {
    const g = (window as any).__alexa.game;
    const f0 = g.perf.frames;
    const t0 = performance.now();
    await new Promise((res) => setTimeout(res, 4000));
    const fps = ((g.perf.frames - f0) * 1000) / (performance.now() - t0);
    const info = g.renderer.info.render;
    return { fps: +fps.toFixed(1), frameMs: +g.perf.frame.toFixed(2), simMs: +g.perf.sim.toFixed(2), guestsMs: +g.perf.guests.toFixed(2), renderMs: +g.perf.render.toFixed(2), labelsMs: +g.perf.labels.toFixed(2), calls: info.calls, triangles: info.triangles };
  });
  console.log(`PERF ${label} ${JSON.stringify(r)}`);
  return r;
}

test("reference scene: 30 built lots and ~500 guests", async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("/?fresh=1");
  await page.waitForFunction(() => (window as any).__alexa?.game);
  const res = await page.evaluate(async () => {
    const { buildReferenceScene } = await import("/src/dev/referenceScene.ts" as string);
    const a = (window as any).__alexa;
    const r = buildReferenceScene(a.world, a.game.history, { sim: a.game.sim });
    return { built: r.built, errors: r.errors as string[], guests: a.game.sim.state.guests.filter((g: any) => g.act.k !== "gone").length };
  });
  console.log("scene", JSON.stringify(res));
  expect(res.errors).toEqual([]);
  expect(res.built).toBeGreaterThanOrEqual(30);
  expect(res.guests).toBeGreaterThanOrEqual(450);
  await page.getByTestId("sim-1x").click();
  await page.evaluate(() => {
    const g = (window as any).__alexa.game;
    const lots = g.world.lots.filter((l: any) => l.owned);
    const cx = lots.reduce((t: number, l: any) => t + l.x + l.w / 2, 0) / lots.length;
    const cz = lots.reduce((t: number, l: any) => t + l.y + l.h / 2, 0) / lots.length;
    g.rig.focus(cx, cz, 160);
    g.setStats(true);
  });
  const village = await measure(page, "village");
  if (process.env.SHOTS) await page.screenshot({ path: "test-results/m8-reference-village.png" });
  await page.evaluate(() => {
    const g = (window as any).__alexa.game;
    g.enterMountain();
  });
  const mountain = await measure(page, "mountain");
  if (process.env.SHOTS) await page.screenshot({ path: "test-results/m8-reference-mountain.png" });
  if (PERF) require("fs").writeFileSync(PERF, JSON.stringify({ village, mountain }, null, 2));
  // CPU budget for drawing guests and labels each frame (the sim's share depends on speed and on whatever else the
  // machine is running, so it's logged rather than asserted; alone at 1x it's well under 1 ms)
  for (const r of [village, mountain]) expect(r.guestsMs + r.labelsMs).toBeLessThan(10);
  expect(village.calls).toBeLessThan(300);
  expect(village.triangles).toBeLessThan(1_000_000);
});
