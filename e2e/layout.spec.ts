import { test, expect } from "@playwright/test";
// The top bar must fit at the test viewport (1440 px) in every mode: the right-hand Game menu stays on screen.
test("topbar fits in every mode", async ({ page }) => {
  await page.goto("/?fresh=1");
  await page.waitForFunction(() => (window as any).__alexa?.game);
  for (const mode of ["village", "lot", "mountain"]) {
    await page.evaluate((m) => { const g = (window as any).__alexa.game; if (m === "lot") g.enterLot(g.world.lots.find((l: any) => l.owned).id); if (m === "mountain") g.enterMountain(); }, mode);
    await page.waitForTimeout(500);
    const b = await page.getByTestId("game-menu").boundingBox();
    console.log("MODE", mode, JSON.stringify(b));
    expect(b!.x + b!.width).toBeLessThanOrEqual(1440);
  }
});
