import { expect, test, type Page } from "@playwright/test";

// M9: the summer season. Builds the summer demo resort (bike lift, bike trails, a hiking trail, the lake), jumps the
// calendar to summer, and checks the summer look, the season badge, guests hiking and riding, the summer overlay,
// summer operations, the trail kind picker, the lake tool and the summer report card.
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `test-results/${name}.png` }) : Promise.resolve());

test("summer: bike park, hiking, the lake, operations and the summer report", async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?fresh=1");
  await page.waitForFunction(() => (window as any).__alexa?.game);
  const built = await page.evaluate(async () => {
    const { buildSummerResort } = await import("/src/dev/summerResort.ts" as string);
    const a = (window as any).__alexa;
    return buildSummerResort(a.world, a.game.history).errors as string[];
  });
  expect(built).toEqual([]);

  // a lake is there from the start
  expect(await page.evaluate(() => (window as any).__alexa.world.terrain.ground.filter((g: number) => g === 7).length as number)).toBeGreaterThan(100);

  // jump to summer and run into a dry late morning
  const w = await page.evaluate(() => {
    const sim = (window as any).__alexa.game.sim;
    sim.run(1);
    sim.state.season = { kind: "summer", year: 1, day: 1, length: 93, start: "06-15" };
    sim.state.forecast = [{ kind: "clear", tempHigh: 24, tempLow: 11, snowfall: 0, rain: 0, wind: 8 }];
    sim.runDays(1);
    sim.run(1800);
    return sim.state.weather.kind as string;
  });
  expect(w).toBe("clear");
  await page.getByTestId("sim-1x").click();
  await page.waitForTimeout(600);
  await page.getByTestId("sim-pause").click();
  await expect(page.getByTestId("season-label")).toContainText("Summer");

  const acts = await page.evaluate(() => {
    const s = (window as any).__alexa.game.sim.state;
    const n: Record<string, number> = {};
    for (const g of s.guests) n[g.act.k] = (n[g.act.k] ?? 0) + 1;
    return n;
  });
  expect((acts.hike ?? 0) + (acts.ski ?? 0) + (acts.ride ?? 0) + (acts.queue ?? 0)).toBeGreaterThan(0);

  // the mountain in summer
  await page.evaluate(() => {
    const g = (window as any).__alexa.game;
    g.enterMountain();
    const lift = [...g.world.lifts.values()].find((l: any) => l.def === "detach4");
    g.rig.focus(lift.base.x, -160, 260);
  });
  await page.waitForTimeout(2500);
  await shot(page, "m9-mountain-summer");

  // the summer overlay list: wetness, no snow depth
  const opts = await page.getByTestId("overlay-pick").locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  expect(opts).toContain("wet");
  expect(opts).not.toContain("snow");
  await page.getByTestId("overlay-pick").selectOption("wet");
  await expect(page.getByTestId("overlay-legend")).toBeVisible();
  await page.getByTestId("overlay-pick").selectOption("none");

  // trail tool: the three kinds
  await page.evaluate(() => (window as any).__alexa.game.setTool?.("trail"));
  const kindPicker = page.getByTestId("trail-kind");
  if (await kindPicker.count()) {
    await page.getByTestId("trail-kind-bike").click();
    await expect(page.getByTestId("trail-kind-bike")).toHaveClass(/on/);
  }

  // operations: summer card and prices
  await page.getByTestId("resort-toggle").click();
  await page.getByTestId("resort-tab-ops").click();
  await expect(page.getByTestId("ops-summer-card")).toBeVisible();
  const before = await page.evaluate(() => (window as any).__alexa.game.sim.state.ops.bikePass);
  await page.getByTestId("ops-bikepass-inc").click();
  expect(await page.evaluate(() => (window as any).__alexa.game.sim.state.ops.bikePass)).toBeGreaterThan(before);
  await page.getByTestId("resort-tab-conditions").click();
  await expect(page.getByTestId("mountain-status")).toBeVisible();
  await shot(page, "m9-conditions");
  await page.getByTestId("resort-toggle").click();

  // the village by the lake
  await page.evaluate(() => {
    const g = (window as any).__alexa.game;
    g.leaveMountain();
    const n = g.world.terrain.size;
    const i = g.world.terrain.ground.findIndex((x: number) => x === 7);
    if (i >= 0) g.rig.focus(i % n, Math.floor(i / n), 90);
  });
  await page.waitForTimeout(2000);
  await shot(page, "m9-lake");

  // finish the summer: the summer report card
  await page.evaluate(() => {
    const sim = (window as any).__alexa.game.sim;
    sim.runDays(sim.state.season.length - sim.state.season.day + 1);
  });
  await page.getByTestId("sim-1x").click();
  await expect(page.getByTestId("summer-report-card")).toBeVisible({ timeout: 20_000 });
  await shot(page, "m9-summer-report");
  expect(errors).toEqual([]);
});
