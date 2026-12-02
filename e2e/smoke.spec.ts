import { expect, test, type Page } from "@playwright/test";

// Smoke test: the game loads, you can enter your lot, drag out a room, place a door and a window, and undo/redo.

type Pt = { x: number; y: number };
const screen = (page: Page, x: number, y: number, h = 0) =>
  page.evaluate(([x, y, h]) => (window as any).__alexa.game.gridToScreen(x, y, h) as Pt, [x, y, h] as const);
const count = (page: Page) =>
  page.evaluate(() => {
    const w = (window as any).__alexa.world;
    return { walls: w.walls.size, openings: w.openings.size, floors: w.floors.size, money: w.money };
  });

async function drag(page: Page, a: Pt, b: Pt) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
  await page.mouse.up();
}

test("load, build a room, place a door and window, undo/redo", async ({ page }) => {
  test.setTimeout(180_000); // the first test also waits for Vite to compile the app; slow on one core
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/");
  await expect(page.getByText("Alexa Ridge").first()).toBeVisible();
  await page.waitForFunction(() => !!(window as any).__alexa?.game);

  // pick an owned lot and enter it
  const lot = await page.evaluate(() => {
    const l = (window as any).__alexa.world.lots.find((x: any) => x.owned);
    (window as any).__alexa.game.selectLot(l.id);
    return { id: l.id, x: l.x, y: l.y };
  });
  await page.getByTestId("edit-lot").click();
  await expect(page.getByTestId("build-panel")).toBeVisible();
  await page.waitForTimeout(800); // camera settles

  // room tool is the default: drag a 6 x 4 room
  await page.getByTestId("tool-room").click();
  const x0 = lot.x + 4,
    y0 = lot.y + 4;
  await drag(page, await screen(page, x0, y0), await screen(page, x0 + 6, y0 + 4));
  let c = await count(page);
  expect(c.walls).toBe(20);
  expect(c.floors).toBe(24 * 4);
  await expect(page.getByText("Ground floor: 1 room")).toBeVisible();

  // door in the south wall (y0+4), window in the east wall (x0+6); aim at 1.2 m up the wall
  await page.getByTestId("tool-door").click();
  const door = await screen(page, x0 + 2.5, y0 + 4, 1.2);
  await page.mouse.move(door.x, door.y);
  await page.mouse.click(door.x, door.y);
  await page.getByTestId("tool-window").click();
  const win = await screen(page, x0 + 6, y0 + 1.5, 1.2);
  await page.mouse.move(win.x, win.y);
  await page.mouse.click(win.x, win.y);
  c = await count(page);
  expect(c.openings).toBe(2);

  // undo / redo
  await page.keyboard.press("Control+z");
  expect((await count(page)).openings).toBe(1);
  await page.getByTestId("undo").click();
  expect((await count(page)).openings).toBe(0);
  await page.keyboard.press("Control+y");
  await page.getByTestId("redo").click();
  expect((await count(page)).openings).toBe(2);

  // cutaway modes render without errors
  for (const v of ["up", "down", "cutaway"]) await page.getByTestId(`walls-${v}`).click();
  await page.screenshot({ path: "test-results/smoke-room.png" });
  expect(errors).toEqual([]);
});
