import { expect, test, type Page } from "@playwright/test";

// M7: weather, snow and the season. Builds the small demo resort, runs days until it snows, checks the weather badge,
// the snow overlay, the conditions board, operations, reports, and the end-of-season report.
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `test-results/${name}.png` }) : Promise.resolve());

test("a snowy day, overlays, conditions, operations and the season report", async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("/?fresh=1");
  await page.waitForFunction(() => (window as any).__alexa?.game);
  const errors = await page.evaluate(async () => {
    const { buildDemoResort } = await import("/src/dev/demoResort.ts" as string);
    const a = (window as any).__alexa;
    return buildDemoResort(a.world, a.game.history).errors as string[];
  });
  expect(errors).toEqual([]);

  // run whole days (fast-forward, not frame-bound) until a snowy morning, then on to late morning
  const kind = await page.evaluate(() => {
    const sim = (window as any).__alexa.game.sim;
    sim.run(1);
    for (let i = 0; i < 30 && !["snow", "storm"].includes(sim.state.weather.kind); i++) sim.runDays(1);
    sim.run(1400);
    return sim.state.weather.kind as string;
  });
  expect(["snow", "storm"]).toContain(kind);
  await page.getByTestId("sim-1x").click();
  await page.waitForTimeout(500);
  await page.getByTestId("sim-pause").click();
  await expect(page.getByTestId("weather-badge")).toBeVisible();

  // the mountain in the snow
  await page.evaluate(() => {
    const g = (window as any).__alexa.game;
    g.enterMountain();
    const lift = [...g.world.lifts.values()][0];
    g.rig.focus(lift.base.x, -120, 200);
  });
  await page.waitForTimeout(2500);
  await shot(page, "m7-snowing");

  // overlays: snow depth, then avalanche risk
  await page.getByTestId("overlay-pick").selectOption("snow");
  await expect(page.getByTestId("overlay-legend")).toBeVisible();
  await page.waitForTimeout(800);
  await shot(page, "m7-overlay-snow");
  await page.getByTestId("overlay-pick").selectOption("lifts");
  await page.getByTestId("overlay-pick").selectOption("none");
  await expect(page.getByTestId("overlay-legend")).toHaveCount(0);

  // conditions board, operations, reports
  await page.getByTestId("resort-toggle").click();
  await page.getByTestId("resort-tab-conditions").click();
  await expect(page.getByTestId("mountain-status")).toBeVisible();
  await shot(page, "m7-conditions");
  await page.getByTestId("resort-tab-ops").click();
  await page.getByTestId("ops-maint-2").click();
  expect(await page.evaluate(() => (window as any).__alexa.game.sim.state.ops.maintenance)).toBe(2);
  await page.getByTestId("ops-pass-inc").click();
  expect(await page.evaluate(() => (window as any).__alexa.game.sim.state.ops.seasonPass)).toBeGreaterThan(699);
  await shot(page, "m7-operations");
  await page.getByTestId("resort-tab-reports").click();
  await expect(page.getByTestId("reports-tab")).toBeVisible();
  await shot(page, "m7-reports");

  // jump to the last days of the season and let it end: the season report appears
  await page.evaluate(() => {
    const sim = (window as any).__alexa.game.sim;
    sim.state.season.day = sim.state.season.length - 1;
    sim.runDays(2);
  });
  // un-pause (via the game: the report can already be covering the buttons once the UI refreshes)
  await page.evaluate(() => (window as any).__alexa.game.setSpeed(1));
  await expect(page.getByTestId("season-report")).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__alexa.game.sim.state.speed)).toBe(0); // the report pauses the game
  await page.waitForTimeout(800); // pop-in animation
  await shot(page, "m7-season-report");
  await page.getByTestId("season-report-close").click();
  await expect(page.getByTestId("season-report")).toHaveCount(0);
  const s = await page.evaluate(() => {
    const st = (window as any).__alexa.game.sim.state;
    return { year: st.season.year, kind: st.season.kind, reports: st.reports.length };
  });
  expect(s).toEqual({ year: 1, kind: "summer", reports: 1 }); // M9: summer follows the first winter
});
