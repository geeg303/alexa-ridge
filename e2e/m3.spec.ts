import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

// M3: furnish a café through the UI (buy, turn, wall art, counter items, hand tool, sell, room types), place a starter
// building, then save -> reload -> identical world, and export -> import -> identical world.
type Pt = { x: number; y: number };
const screen = (page: Page, x: number, y: number, h = 0) =>
  page.evaluate(([x, y, h]) => (window as any).__alexa.game.gridToScreen(x, y, h) as Pt, [x, y, h] as const);
const snapshot = (page: Page) =>
  page.evaluate(() => {
    const s = (window as any).__alexa.serialize();
    delete s.savedAt;
    return JSON.stringify(s);
  });
const objs = (page: Page) => page.evaluate(() => [...(window as any).__alexa.world.objects.values()].map((o: any) => `${o.def}@${o.sw}:${o.x},${o.y},${o.rot}`).sort());
async function drag(page: Page, a: Pt, b: Pt) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
  await page.mouse.up();
}
async function clickAt(page: Page, p: Pt) {
  await page.mouse.move(p.x - 3, p.y - 3);
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y);
}

test("furnish a café, save, reload, export and import", async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("dialog", (d) => d.accept());
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__alexa?.game);
  const lot = await page.evaluate(() => {
    const l = (window as any).__alexa.world.lots.find((x: any) => x.owned);
    (window as any).__alexa.game.selectLot(l.id);
    return { id: l.id, x: l.x, y: l.y, w: l.w, h: l.h };
  });
  await page.getByTestId("edit-lot").click();
  await page.waitForTimeout(500);
  const x0 = lot.x + 3,
    y0 = lot.y + 3;

  // an 8 x 6 room
  await page.getByTestId("tool-room").click();
  await drag(page, await screen(page, x0, y0), await screen(page, x0 + 8, y0 + 6));

  // Buy: a table, a chair facing it, a counter with a register, a painting on the north wall
  await page.getByTestId("panel-buy").click();
  await expect(page.getByTestId("buy-cards").locator(".card")).not.toHaveCount(0);
  await page.getByTestId("obj-table-dining-4").click();
  await clickAt(page, await screen(page, x0 + 3, y0 + 3.5)); // 2x1 table centred here -> tiles (x0+2..3, y0+3)
  await page.getByTestId("obj-chair-pine").click();
  await page.keyboard.press("r");
  await page.keyboard.press("r"); // rot 2: faces north, toward the table
  await clickAt(page, await screen(page, x0 + 2.5, y0 + 4.5));
  await page.getByTestId("buy-func-surfaces").click();
  await page.getByTestId("obj-counter-plain").click();
  await clickAt(page, await screen(page, x0 + 6.5, y0 + 1.5));
  await page.getByTestId("buy-func-electronics").click();
  await page.getByTestId("obj-register").click();
  await clickAt(page, await screen(page, x0 + 6.5, y0 + 1.5, 0.95));
  await page.getByTestId("buy-func-decor").click();
  await page.getByTestId("obj-art-landscape").click();
  await clickAt(page, await screen(page, x0 + 2.5, y0 + 0.15, 1.5)); // aim at the north wall, above the floor
  expect(await objs(page)).toEqual(
    [`table-dining-4@0:${x0 + 2},${y0 + 3},0`, `chair-pine@0:${x0 + 2},${y0 + 4},2`, `counter-plain@0:${x0 + 6},${y0 + 1},2`, `register@0:${x0 + 6},${y0 + 1},2`, `art-landscape@0:${x0 + 2},${y0},0`].sort(),
  );
  await expect(page.locator(".room-label")).toHaveText("Dining room");

  // Move tool: carry the chair one tile east, turn nothing
  await page.getByTestId("tool-hand").click();
  await clickAt(page, await screen(page, x0 + 2.5, y0 + 4.5, 0.5));
  await clickAt(page, await screen(page, x0 + 3.5, y0 + 4.5));
  expect((await objs(page)).some((o) => o.startsWith(`chair-pine@0:${x0 + 3},${y0 + 4},2`))).toBe(true);

  // Sell the register (refund) via the sell tool
  const before = await page.evaluate(() => (window as any).__alexa.world.money);
  await page.getByTestId("tool-sell-buy").click();
  await clickAt(page, await screen(page, x0 + 6.5, y0 + 1.5, 1.05));
  expect(await page.evaluate(() => (window as any).__alexa.world.money)).toBe(before + 450);
  await page.keyboard.press("Control+z");

  // Room types: pick "Bar" by hand
  await page.getByTestId("panel-rooms").click();
  await expect(page.getByTestId("room-row")).toHaveCount(1);
  await page.getByTestId("room-type").selectOption("bar");
  await expect(page.locator(".room-label")).toHaveText("Bar");

  // Blueprints: place the first starter building somewhere empty on the lot
  await page.getByTestId("panel-blueprints").click();
  const starters = await page.locator(".bpcards .card").count();
  expect(starters).toBeGreaterThanOrEqual(Number(process.env.MIN_STARTERS ?? 10));
  // Save our café as a blueprint
  await page.getByTestId("tool-capture").click();
  await drag(page, await screen(page, x0, y0), await screen(page, x0 + 8, y0 + 6));
  await page.getByTestId("name-input").fill("Corner café");
  await page.getByTestId("name-save").click();
  await expect(page.locator(".bpcards .card", { hasText: "Corner café" })).toHaveCount(1);
  // ...and place a turned copy of it further along the lot
  await page.keyboard.press("r");
  const wallsBefore = await page.evaluate(() => (window as any).__alexa.world.walls.size);
  await clickAt(page, await screen(page, lot.x + lot.w - 7, lot.y + 8)); // open ground behind the café, clear of the panel
  expect(await page.evaluate(() => (window as any).__alexa.world.walls.size)).toBe(wallsBefore * 2);

  // Save -> reload (continues from the autosave) -> identical
  await page.getByTestId("game-menu").click();
  await page.getByTestId("save-game").click();
  await page.waitForTimeout(1800); // autosave debounce
  const a = await snapshot(page);
  await page.reload();
  await page.waitForFunction(() => !!(window as any).__alexa?.game);
  expect(await snapshot(page)).toBe(a);

  // Load the manual save from the menu -> identical
  await page.getByTestId("game-menu").click();
  await page.getByTestId("load-game").click();
  await page.waitForFunction(() => !!(window as any).__alexa?.game);
  expect(await snapshot(page)).toBe(a);

  // Export -> new game -> import -> identical
  await page.getByTestId("game-menu").click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-game").click()]);
  const path = await dl.path();
  await page.getByTestId("game-menu").click();
  await page.getByTestId("new-game").click();
  await page.waitForFunction(() => !!(window as any).__alexa?.game);
  expect(await page.evaluate(() => (window as any).__alexa.world.objects.size)).toBe(0);
  await page.getByTestId("game-menu").click();
  await page.getByTestId("import-file").setInputFiles({ name: "save.json", mimeType: "application/json", buffer: readFileSync(path!) });
  await page.waitForFunction(() => (window as any).__alexa?.world?.objects?.size > 0);
  expect(await snapshot(page)).toBe(a);
  expect(errors).toEqual([]);
});
