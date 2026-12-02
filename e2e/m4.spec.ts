import { expect, test, type Page } from "@playwright/test";

// M4: place a starter hotel, see it detected as a business with a label, break it (sell the register-free lobby door) and see the
// warning, run it (price, staff), then in village view lay a path and build an ice rink on public land.
type Pt = { x: number; y: number };
const screen = (page: Page, x: number, y: number, h = 0) =>
  page.evaluate(([x, y, h]) => (window as any).__alexa.game.gridToScreen(x, y, h) as Pt, [x, y, h] as const);
/** Wait until the camera stops gliding (the same grid point stays at the same screen spot for a few frames). */
async function settle(page: Page) {
  let last = "";
  for (let i = 0; i < 100; i++) {
    const p = JSON.stringify(await screen(page, 0, 0));
    if (p === last) return;
    last = p;
    await page.waitForTimeout(150);
  }
}
async function drag(page: Page, a: Pt, b: Pt) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
  await page.mouse.up();
}
/** Hover until the placement preview (cost tooltip) shows, then click: on a slow machine the click must not beat the hover. */
async function placeAt(page: Page, p: Pt) {
  await page.mouse.move(p.x - 3, p.y - 3);
  await page.mouse.move(p.x, p.y);
  await expect(page.getByTestId("preview")).toBeVisible({ timeout: 20_000 });
  await page.mouse.click(p.x, p.y);
}
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `test-results/${name}.png` }) : Promise.resolve());

test.beforeEach(async ({ page }) => {
  // Optional: mimic a slow CI machine locally with SLOW=4 npx playwright test m4
  if (process.env.SLOW) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.SLOW) });
  }
});

test("a hotel business, its settings, a village path and an ice rink", async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__alexa?.game);
  const lot = await page.evaluate(() => {
    const l = (window as any).__alexa.world.lots.find((x: any) => x.owned);
    (window as any).__alexa.game.selectLot(l.id);
    return { id: l.id, x: l.x, y: l.y, w: l.w, h: l.h };
  });
  await page.getByTestId("edit-lot").click();
  await settle(page);

  // Businesses tab is empty at first
  await page.getByTestId("panel-business").click();
  await expect(page.getByTestId("biz-panel")).toContainText("No businesses yet");

  // Place the starter hotel
  await page.getByTestId("panel-blueprints").click();
  await page.getByTestId("bp-starter-hotel").click();
  await placeAt(page, await screen(page, lot.x + 8, lot.y + 7));
  await expect(page.locator(".biz-label[data-biz=hotel]")).toHaveCount(1, { timeout: 20_000 });

  // It's a hotel, with settings
  await page.getByTestId("panel-business").click();
  await expect(page.getByTestId("biz-hotel")).toBeVisible();
  await expect(page.getByTestId("biz-detail")).toContainText("Hotel");
  await expect(page.getByTestId("biz-ok")).toBeVisible();
  await expect(page.getByTestId("price")).toHaveText("$190");
  await page.getByTestId("price-up").click();
  await expect(page.getByTestId("price")).toHaveText("$200");
  // fire both housekeepers -> understaffed warning; undo brings them back
  await page.getByTestId("staff-housekeeper-down").click();
  await page.getByTestId("staff-housekeeper-down").click();
  await expect(page.getByTestId("biz-issues")).toContainText("Understaffed");
  await expect(page.locator(".biz-label.warn")).toHaveCount(1);
  const box = await page.locator(".biz-label").boundingBox();
  expect(box!.y).toBeGreaterThan(40); // on screen, below the top bar
  await shot(page, "m4-hotel-panel");
  await page.getByTestId("undo").click();
  await page.getByTestId("undo").click();
  await expect(page.getByTestId("biz-ok")).toBeVisible();

  // Village: a path from the street to the lot, and an ice rink on public land beside it
  await page.getByTestId("to-village").click();
  await settle(page);
  const spot = await page.evaluate(([lx, ly]) => {
    const w = (window as any).__alexa.world;
    // open public land north of our lot (beyond the street), 8 x 7 tiles clear of lots
    for (let y = ly - 9; y > ly - 40; y--) {
      let ok = true;
      for (let j = 0; j < 7 && ok; j++) for (let i = 0; i < 8 && ok; i++) if (w.lotAtTile(lx + 4 + i, y + j)) ok = false;
      if (ok) return { x: lx + 4, y };
    }
    return null;
  }, [lot.x, lot.y] as const);
  expect(spot).not.toBeNull();
  await page.getByTestId("vpanel-paths").click();
  await page.getByTestId("path-path-cobble").click();
  const before = await page.evaluate(() => (window as any).__alexa.world.money);
  await drag(page, await screen(page, spot!.x + 0.5, spot!.y + 5.5), await screen(page, spot!.x + 7.5, spot!.y + 5.5));
  const paths = await page.evaluate(() => (window as any).__alexa.world.paths.size);
  expect(paths).toBeGreaterThanOrEqual(14); // 8 x 2
  expect(await page.evaluate(() => (window as any).__alexa.world.money)).toBe(before - paths * 30);

  await page.getByTestId("vpanel-outdoor").click();
  await page.getByTestId("obj-rink-ice").click();
  await placeAt(page, await screen(page, spot!.x + 3, spot!.y + 2));
  await expect(page.locator(".biz-label[data-biz=rink]")).toHaveCount(1, { timeout: 20_000 });
  await page.getByTestId("vpanel-business").click();
  await expect(page.getByTestId("biz-rink")).toBeVisible();
  await expect(page.getByTestId("biz-hotel")).toBeVisible();
  await shot(page, "m4-village");
  expect(errors).toEqual([]);
});
