import { expect, test, type Page } from "@playwright/test";

// M6: a small resort (café, hotel, rental, ticket office, a quad with three runs and a carpet) comes alive: run the
// clock, guests arrive and ski, money moves, the Resort panel shows the day, and clicking a guest opens their card.
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `test-results/${name}.png` }) : Promise.resolve());
const sim = (page: Page) =>
  page.evaluate(() => {
    const s = (window as any).__alexa.game.sim.state;
    return {
      day: s.day as number,
      tick: s.tick as number,
      onSite: s.guests.filter((g: any) => g.act.k !== "gone").length as number,
      skiing: s.guests.filter((g: any) => g.act.k === "ski" || g.act.k === "ride").length as number,
      income: Object.values(s.today.income as Record<string, number>).reduce((t, v) => t + v, 0),
    };
  });

test("guests arrive, ride, ski and spend money", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/?fresh=1");
  await page.waitForFunction(() => (window as any).__alexa?.game);
  const errors = await page.evaluate(async () => {
    const { buildDemoResort } = await import("/src/dev/demoResort.ts" as string);
    const a = (window as any).__alexa;
    return buildDemoResort(a.world, a.game.history).errors as string[];
  });
  expect(errors).toEqual([]);
  const money0 = await page.evaluate(() => (window as any).__alexa.world.money as number);

  // the clock starts paused at 8:00 on day 1
  await expect(page.getByTestId("sim-time")).toContainText("8:00");
  // the speed buttons run the clock...
  await page.getByTestId("sim-10x").click();
  await expect.poll(async () => (await sim(page)).tick, { timeout: 60_000 }).toBeGreaterThan(20);
  await page.getByTestId("sim-pause").click();
  // ...then fast-forward to mid-morning (10:30) without waiting on the frame rate (software GL on CI is slow)
  await page.evaluate(() => {
    const sim = (window as any).__alexa.game.sim;
    sim.run(Math.max(0, 1500 - sim.state.tick));
  });
  expect((await sim(page)).skiing).toBeGreaterThan(5);
  await page.getByTestId("sim-1x").click();
  const st = await sim(page);
  expect(st.onSite).toBeGreaterThan(10);
  expect(st.income).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => (window as any).__alexa.world.money as number)).toBeGreaterThan(money0);

  // the mountain with skiers on it
  await page.getByTestId("sim-pause").click();
  await page.evaluate(() => {
    const g = (window as any).__alexa.game;
    g.enterMountain();
  });
  await page.evaluate(() => {
    const g = (window as any).__alexa.game;
    const lift = [...g.world.lifts.values()][0];
    g.rig.focus(lift.base.x, -60, 110);
  });
  await page.waitForTimeout(1500);
  await shot(page, "m6-mountain");
  await page.evaluate(() => {
    const g = (window as any).__alexa.game;
    const lift = [...g.world.lifts.values()][0];
    g.rig.focus(lift.base.x + 10, lift.base.z - 4, 45);
  });
  await page.waitForTimeout(1500);
  await shot(page, "m6-lift-base");

  // Resort panel: overview, money, guests; click a guest -> inspector
  await page.getByTestId("resort-toggle").click();
  await expect(page.getByTestId("resort-panel")).toBeVisible();
  await expect(page.getByTestId("ov-arrivals")).toBeVisible();
  await page.getByTestId("resort-tab-money").click();
  await expect(page.getByTestId("resort-money")).toContainText("Lift tickets");
  await shot(page, "m6-money");
  await page.getByTestId("resort-tab-guests").click();
  const row = page.locator("[data-testid^=guest-row-]").first();
  await row.click();
  await expect(page.getByTestId("guest-inspector")).toBeVisible();
  await expect(page.getByTestId("guest-activity")).not.toBeEmpty();
  await shot(page, "m6-guest");
  await page.getByTestId("guest-inspector-close").click();
  await expect(page.getByTestId("guest-inspector")).toHaveCount(0);

  // the village with guests walking between buildings
  await page.getByTestId("resort-toggle").click();
  await page.evaluate(() => {
    const g = (window as any).__alexa.game;
    g.leaveMountain();
    const l = g.world.lots.filter((x: any) => x.owned).sort((p: any, q: any) => p.id - q.id)[0];
    g.rig.focus(l.x + 16, l.y + 14, 60);
  });
  await page.getByTestId("sim-1x").click();
  await page.waitForTimeout(2500);
  await page.getByTestId("sim-pause").click();
  await page.waitForTimeout(800);
  await shot(page, "m6-village");

  // the sim is saved with the game
  const saved = await page.evaluate(() => (window as any).__alexa.serialize().sim?.guests?.length ?? -1);
  expect(saved).toBeGreaterThan(0);
});
