import { expect, test, type Page } from "@playwright/test";

// M5: in Mountain view build a chairlift from the village up the mountain (two clicks), paint three trails down from its
// top station through the UI, check their ratings and the ski-area summary, change a sign, add snowmaking, undo.
type Pt = { x: number; y: number };
const at = (page: Page, x: number, z: number, h = 0) =>
  page.evaluate(([x, z, h]) => (window as any).__alexa.game.worldToScreen(x, z, h) as Pt, [x, z, h] as const);
async function settle(page: Page) {
  let last = "";
  for (let i = 0; i < 100; i++) {
    const p = JSON.stringify(await at(page, 128, -200));
    if (p === last) return;
    last = p;
    await page.waitForTimeout(150);
  }
}
/** Hover until the placement preview shows, then click. */
async function placeAt(page: Page, p: Pt) {
  await page.mouse.move(p.x - 3, p.y - 3);
  await page.mouse.move(p.x, p.y);
  await expect(page.getByTestId("preview")).toBeVisible({ timeout: 20_000 });
  await page.mouse.click(p.x, p.y);
}
/** Paint a stroke through world points, top first. */
async function paint(page: Page, pts: { x: number; z: number }[]) {
  const scr: Pt[] = [];
  for (const p of pts) scr.push(await at(page, p.x, p.z));
  await page.mouse.move(scr[0].x, scr[0].y);
  await page.mouse.down();
  for (let i = 1; i < scr.length; i++) for (let k = 1; k <= 4; k++) await page.mouse.move(scr[i - 1].x + ((scr[i].x - scr[i - 1].x) * k) / 4, scr[i - 1].y + ((scr[i].y - scr[i - 1].y) * k) / 4);
  await page.mouse.up();
}
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `test-results/${name}.png` }) : Promise.resolve());

test.beforeEach(async ({ page }) => {
  if (process.env.SLOW) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.SLOW) });
  }
});

test("a chairlift and three rated trails in Mountain view", async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__alexa?.game);
  await page.evaluate(() => ((window as any).__alexa.world.money = 2_000_000)); // plenty for the test
  await page.getByTestId("to-mountain").click();
  await settle(page);
  await expect(page.getByTestId("mountain-bar")).toBeVisible();

  // Lifts: a fixed-grip quad from the village edge up the mountain
  await page.getByTestId("mpanel-lifts").click();
  await page.getByTestId("liftdef-quad").click();
  await placeAt(page, await at(page, 128, -26)); // bottom station
  await placeAt(page, await at(page, 128, -560)); // top station
  await expect.poll(() => page.evaluate(() => (window as any).__alexa.world.lifts.size), { timeout: 20_000 }).toBe(1);
  await expect(page.getByTestId("lift-list")).toContainText("Alpine Chair");

  // Trails: three runs from the top station, painted through the UI
  await page.getByTestId("mpanel-trails").click();
  await page.getByTestId("trailw-20").click();
  const ys = [-555, -470, -380, -290, -200, -110, -30];
  const runs = [
    ys.map((z, i) => ({ x: 128 + 40 * Math.sin((i / (ys.length - 1)) * Math.PI), z })),
    ys.map((z, i) => ({ x: 128 - 70 * Math.sin((i / (ys.length - 1)) * Math.PI), z })),
    ys.map((z, i) => ({ x: 128 + 110 * Math.sin((i / (ys.length - 1)) * Math.PI), z })),
  ];
  for (const r of runs) {
    await paint(page, r);
    await page.waitForTimeout(300);
  }
  await expect.poll(() => page.evaluate(() => (window as any).__alexa.world.trails.size), { timeout: 20_000 }).toBe(3);
  await expect(page.getByTestId("trail-list").locator(".mtnrow")).toHaveCount(3);

  // each trail's rating matches the rule (90th-percentile slope against the thresholds)
  const check = await page.evaluate(() => {
    const { world } = (window as any).__alexa;
    const P = (window as any).__alexaPlan;
    return [...world.trails.values()].map((t: any) => {
      const st = P.trailStats(world, t);
      const expected = st.effective < 15 ? "green" : st.effective < 25 ? "blue" : st.effective < 35 ? "black" : "double";
      return [st.auto, expected];
    });
  });
  for (const [got, want] of check) expect(got).toBe(want);

  // the ski area connects: every trail starts at the lift and ends at the village
  await page.getByTestId("mpanel-network").click();
  await expect(page.getByTestId("network-ok")).toBeVisible();
  await expect(page.getByTestId("network-panel")).toContainText("1 lifts");
  await shot(page, "m5-mountain");
  if (process.env.SHOTS) {
    // close-up of the top station for the release notes
    await page.evaluate(() => { const g = (window as any).__alexa.game; g.rig.setYaw(0.6); g.rig.pitch = 0.45; g.rig.focus(128, -530, 75); });
    await page.waitForTimeout(800);
    await shot(page, "m5-chairlift");
    await page.evaluate(() => { const g = (window as any).__alexa.game; g.rig.setYaw(0); g.rig.pitch = 0.5; g.rig.focus(128, -175, 720); });
    await settle(page);
  }

  // a trail's settings: re-sign it (warns if signed easier than it skis), snowmaking costs money, undo
  await page.getByTestId("mpanel-trails").click();
  await page.getByTestId("trail-list").locator(".mtnrow").first().click();
  await expect(page.getByTestId("trail-detail")).toBeVisible();
  const before = await page.evaluate(() => (window as any).__alexa.world.money);
  await page.getByTestId("trail-snow").check();
  await expect.poll(() => page.evaluate(() => (window as any).__alexa.world.money)).toBeLessThan(before);
  await page.getByTestId("trail-sign").selectOption("green");
  await shot(page, "m5-trail-panel");
  await page.getByTestId("undo").click();
  await page.getByTestId("undo").click();
  await expect.poll(() => page.evaluate(() => (window as any).__alexa.world.money)).toBe(before);

  // remove tool: hover the lift line and click -> refund
  await page.getByTestId("mtool-sell").click();
  // a point on the lift line that's on screen and clear of the panels (the camera moved to the trail we picked)
  let target: Pt | null = null;
  for (let z = -540; z <= -60 && !target; z += 30) {
    const q = await at(page, 128, z);
    if (q.y > 120 && q.y < 520 && q.x > 100 && q.x < 1340) target = q;
  }
  expect(target).not.toBeNull();
  await placeAt(page, target!);
  await expect.poll(() => page.evaluate(() => (window as any).__alexa.world.lifts.size)).toBe(0);
  await page.getByTestId("undo").click();
  await expect.poll(() => page.evaluate(() => (window as any).__alexa.world.lifts.size)).toBe(1);

  // back to the village and in again
  await page.getByTestId("to-village").click();
  await expect(page.getByTestId("village-bar")).toBeVisible();
  expect(errors).toEqual([]);
});
