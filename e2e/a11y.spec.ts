import { expect, test } from "@playwright/test";
// M9.5 accessibility: catalog cards are reachable and pressable from the keyboard, Space on a focused control presses it
// (instead of pausing the game), and every button has a name a screen reader can say.

test("catalog cards work from the keyboard; every button has an accessible name", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__alexa?.game);
  await page.getByTestId("to-mountain").click();
  await page.getByTestId("mpanel-lifts").click();
  const card = page.getByTestId("liftdef-quad");
  await expect(card).toHaveAttribute("tabindex", "0");
  await expect(card).toHaveAttribute("aria-pressed", "false");
  const speed = await page.evaluate(() => (window as any).__alexa.game.sim.state.speed);
  await card.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => (window as any).__alexa.game.state.tool)).toBe("lift");
  await expect(card).toHaveAttribute("aria-pressed", "true");
  // Space on another card selects it and doesn't pause the game
  const other = page.locator('[data-testid^="liftdef-"]:not([data-testid="liftdef-quad"])').first();
  const otherId = ((await other.getAttribute("data-testid")) ?? "").replace("liftdef-", "");
  await other.focus();
  await page.keyboard.press(" ");
  await expect.poll(() => page.evaluate(() => (window as any).__alexa.game.state.item)).toBe(otherId);
  expect(await page.evaluate(() => (window as any).__alexa.game.sim.state.speed)).toBe(speed);

  // every visible button (and role=button) has a name: text with letters, an aria-label, or a title
  const unnamed = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button, [role="button"]')]
      .filter((b) => b.offsetParent !== null)
      .filter((b) => !/[A-Za-z]{2,}/.test(b.textContent ?? "") && !b.getAttribute("aria-label") && !b.getAttribute("title"))
      .map((b) => b.outerHTML.slice(0, 80)),
  );
  expect(unnamed).toEqual([]);
  expect(errors).toEqual([]);
});
