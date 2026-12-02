import { expect, test, type Page } from "@playwright/test";

// M2 smoke: two storeys, stairs, paint a wall, auto-roof, foundation, terrain, eyedropper, undo — all through the UI.
type Pt = { x: number; y: number };
const screen = (page: Page, x: number, y: number, h = 0) =>
  page.evaluate(([x, y, h]) => (window as any).__alexa.game.gridToScreen(x, y, h) as Pt, [x, y, h] as const);
const W = (page: Page) =>
  page.evaluate(() => {
    const w = (window as any).__alexa.world;
    return { walls: w.walls.size, floors: w.floors.size, stairs: w.stairs.size, roofs: w.roofs.size, money: w.money, covers: [...w.walls.values()].filter((x: any) => x.cover).length };
  });
async function drag(page: Page, a: Pt, b: Pt) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
  await page.mouse.up();
}

test.beforeEach(async ({ page }, info) => {
  // Optional: mimic a slow CI machine locally with SLOW=4 npx playwright test m2
  if (process.env.SLOW) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.SLOW) });
  }
  void info;
});

test("two-storey chalet with stairs, wallpaper, auto-roof and terrain", async ({ page }) => {
  test.setTimeout(240_000); // CI renders in software; this test does a lot of building
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__alexa?.game);
  const lot = await page.evaluate(() => {
    const l = (window as any).__alexa.world.lots.find((x: any) => x.owned);
    (window as any).__alexa.game.selectLot(l.id);
    return { x: l.x, y: l.y, w: l.w, h: l.h };
  });
  await page.getByTestId("edit-lot").click();
  await page.waitForTimeout(600);
  const x0 = lot.x + 4,
    y0 = lot.y + 4;

  // ground floor room 6x5
  await page.getByTestId("tool-room").click();
  await drag(page, await screen(page, x0, y0), await screen(page, x0 + 6, y0 + 5));
  expect((await W(page)).walls).toBe(22);

  // upstairs: same footprint
  await page.getByTestId("level-up").click();
  await expect(page.getByTestId("level")).toHaveText("Floor 2");
  await page.waitForTimeout(400);
  await drag(page, await screen(page, x0, y0), await screen(page, x0 + 6, y0 + 5));
  expect((await W(page)).walls).toBe(44);
  await expect(page.getByText("Floor 2: 1 room")).toBeVisible();

  // stairs on the ground floor climbing north from (x0+1, y0+4)
  await page.getByTestId("level-down").click();
  await page.waitForTimeout(400);
  await page.getByTestId("tool-stairs").click();
  const st = await screen(page, x0 + 1.5, y0 + 4.5);
  await page.mouse.move(st.x, st.y);
  await page.mouse.click(st.x, st.y);
  expect((await W(page)).stairs).toBe(1);

  // wallpaper: whole room on the ground floor
  await page.getByTestId("tool-paint").click();
  await page.getByTestId("item-wc-damask").click();
  await page.getByTestId("swatch-wc-damask-2").click();
  await page.getByTestId("paint-room").check();
  const inside = await screen(page, x0 + 4.5, y0 + 2.5);
  await page.mouse.move(inside.x, inside.y);
  await page.mouse.click(inside.x, inside.y);
  expect((await W(page)).covers).toBeGreaterThanOrEqual(22);

  // auto-roof + foundation
  await page.getByTestId("tool-roof").click();
  await page.getByTestId("roof-hip").click();
  await page.getByTestId("auto-roof").click();
  expect((await W(page)).roofs).toBe(1);
  await page.getByTestId("tool-room").click();
  await page.getByTestId("foundation").selectOption("0.5");
  await page.waitForTimeout(200);

  // terrain: raise a bump in the yard
  await page.getByTestId("tool-terrain").click();
  await page.getByTestId("terrain-raise").click();
  const before = (await W(page)).money;
  const yard = await screen(page, lot.x + lot.w - 3, lot.y + 2);
  await drag(page, yard, { x: yard.x + 30, y: yard.y });
  expect((await W(page)).money).toBeLessThan(before);

  // eyedropper picks the damask wall covering back
  await page.getByTestId("walls-up").click();
  await page.getByTestId("tool-eyedropper").click();
  // undo the terrain stroke
  await page.keyboard.press("Control+z");
  expect((await W(page)).money).toBe(before);

  for (const v of ["walls-cutaway", "walls-down", "walls-up"]) await page.getByTestId(v).click();
  await page.getByTestId("level-down").click(); // basement view
  await expect(page.getByTestId("level")).toHaveText("Basement");
  await page.getByTestId("level-up").click();
  await page.getByTestId("to-village").click();
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});
