import { expect, test, type Page } from "@playwright/test";

// M8: the tutorial (started from Help), the help card, sound controls, frame stats, and the new content
// (the spa and outfitter starters, 258 objects, 21 doors/windows, 32+32 coverings).
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `test-results/${name}.png` }) : Promise.resolve());

test("tutorial, help, sound, stats and the new starter buildings", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/?fresh=1");
  await page.waitForFunction(() => (window as any).__alexa?.game);

  // content targets
  const counts = await page.evaluate(() => {
    const c = (window as any).__alexa.world.catalog;
    return { objects: c.objects.length, openings: c.openings.length, walls: c.wallCoverings.length, floors: c.floors.length };
  });
  expect(counts.objects).toBeGreaterThanOrEqual(250);
  expect(counts.openings).toBeGreaterThanOrEqual(20);
  expect(counts.walls).toBeGreaterThanOrEqual(32);
  expect(counts.floors).toBeGreaterThanOrEqual(32);

  // the tutorial doesn't start by itself in automated tests; start it from Help
  await expect(page.getByTestId("tutorial-card")).toHaveCount(0);
  await page.getByTestId("help-toggle").click();
  await expect(page.getByTestId("help-card")).toBeVisible();
  await shot(page, "m8-help");
  await page.getByTestId("help-restart-tutorial").click();
  await expect(page.getByTestId("tutorial-card")).toBeVisible();
  await expect(page.getByTestId("tutorial-progress")).toBeVisible();
  // step 1 is information only
  await page.getByTestId("tutorial-next").click();
  // step 2: select your lot -> step 3: enter it (auto-advances from real game state)
  await page.evaluate(() => {
    const g = (window as any).__alexa.game;
    const lot = g.world.lots.find((l: any) => l.owned);
    g.selectLot(lot.id);
  });
  await expect(page.getByTestId("tutorial-card")).toContainText(/build on|enter/i, { timeout: 10_000 });
  await expect(page.getByTestId("tutorial-spotlight")).toBeVisible();
  await shot(page, "m8-tutorial");
  await page.getByTestId("edit-lot").click();
  await expect(page.getByTestId("tutorial-card")).toContainText(/room/i, { timeout: 10_000 });
  await page.getByTestId("tutorial-skip").click();
  await expect(page.getByTestId("tutorial-card")).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("alexa-ridge:tutorial") ?? "{}").dismissed)).toBe(true);

  // the new starters, placed through the Blueprints tab's data (both detected as businesses)
  const placed = await page.evaluate(() => {
    const a = (window as any).__alexa;
    const P = (window as any).__alexaPlan;
    const lot = a.world.lots.find((l: any) => l.owned);
    const spa = P.STARTERS.find((b: any) => b.id === "starter-spa");
    const shop = P.STARTERS.find((b: any) => b.id === "starter-outfitter");
    const r1 = P.planPlaceBlueprint(a.world, lot.id, spa, lot.x + 2, lot.y + 2, 0);
    const ok1 = !!r1.cmd && a.game.history.exec(a.world, r1.cmd);
    const r2 = P.planPlaceBlueprint(a.world, lot.id, shop, lot.x + 2, lot.y + 16, 0);
    const ok2 = !!r2.cmd && a.game.history.exec(a.world, r2.cmd);
    return { ok1, ok2, issues: [...r1.issues, ...r2.issues], starters: P.STARTERS.length };
  });
  expect(placed.issues).toEqual([]);
  expect(placed).toMatchObject({ ok1: true, ok2: true });
  expect(placed.starters).toBeGreaterThanOrEqual(12);
  await page.getByTestId("panel-business").click();
  await expect(page.locator(".biz-label")).toHaveCount(2, { timeout: 20_000 });
  await page.waitForTimeout(800);
  await shot(page, "m8-new-starters");

  // sound controls (silent in headless; must not throw) and frame stats
  await page.getByTestId("sound-toggle").click();
  await expect(page.getByTestId("sound-master")).toBeVisible();
  await page.getByTestId("sound-mute").check();
  await shot(page, "m8-sound");
  await page.getByTestId("sound-toggle").click();
  await page.keyboard.press("F3");
  await expect(page.getByTestId("stats")).toBeVisible();
  await page.keyboard.press("2");
  expect(await page.evaluate(() => (window as any).__alexa.game.sim.state.speed)).toBe(3);
  await page.keyboard.press("F3");
  await expect(page.getByTestId("stats")).toHaveCount(0);
});
