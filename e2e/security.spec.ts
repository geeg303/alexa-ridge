import { expect, test } from "@playwright/test";
// Security fixes from the Dec 25 scan, in the browser.
// Finding 4: opening a shared ?bench=1 link must not replace the visitor's game or autosave.
// Finding 3: importing a crafted save file must not crash the game in the mountain view.

const AUTOSAVE = "alexa-ridge:autosave";

test("a ?bench=1 link leaves the visitor's autosave alone", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/?fresh=1");
  await page.waitForFunction(() => (window as any).__alexa?.game);
  // make the player's own game: autosave it with a marker money value
  await page.evaluate(() => {
    const g = (window as any).__alexa.game;
    g.world.money = 4_242_424;
    g.autosave();
  });
  const before = await page.evaluate((k) => localStorage.getItem(k), AUTOSAVE);
  expect(before).toContain("4242424");

  await page.goto("/?bench=1");
  await page.waitForFunction(() => (window as any).__alexa?.game?.world?.lots?.filter((l: any) => l.owned).length > 10, null, { timeout: 180_000 });
  await page.waitForTimeout(2500); // longer than the 1.5 s autosave debounce
  await page.evaluate(() => (window as any).__alexa.game.autosave()); // even an explicit call is a no-op
  expect(await page.evaluate((k) => localStorage.getItem(k), AUTOSAVE)).toBe(before);

  // and the visitor's own game is still there on a normal visit
  await page.goto("/");
  await page.waitForFunction(() => (window as any).__alexa?.game);
  expect(await page.evaluate(() => (window as any).__alexa.game.world.money)).toBe(4_242_424);
});

test("importing a crafted save with a bad trail doesn't crash the mountain view", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?fresh=1");
  await page.waitForFunction(() => (window as any).__alexa?.game);
  const save = await page.evaluate(() => {
    const s = (window as any).__alexa.serialize();
    s.trails = [
      { id: "t-evil", name: 1337, points: [], width: 20, glade: false, groom: false, snow: false },
      { id: "t-evil2", name: "ok", points: [{ x: 1, z: -500 }, null], width: 20, glade: false, groom: false, snow: false },
    ];
    s.money = 7_777_777; // marker: tells the reloaded page apart from the one before the import
    return s;
  });
  await page.getByTestId("game-menu").click();
  // importing reloads the page; wait for that load, then for the imported game (the marker money)
  await Promise.all([
    page.waitForEvent("load"),
    page.getByTestId("import-file").setInputFiles({ name: "evil.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(save)) }),
  ]);
  await page.waitForFunction(() => (window as any).__alexa?.game?.world?.money === 7_777_777);
  await page.evaluate(() => (window as any).__alexa.game.enterMountain());
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as any).__alexa.game.world.trails.size)).toBe(0);
  // (the "item(s) were skipped" toast only shows for 2.6 s, too short to assert reliably on slow CI;
  // the warnings themselves are covered by tests/security.test.ts)
  expect(errors).toEqual([]);
});

// M9.5: an autosave this version can't load (here: one "from a newer version") is copied aside before the new game's
// first autosave replaces it, and the player is told where it went.
test("an autosave that can't be loaded is kept, and the player is told", async ({ page }) => {
  await page.goto("/?fresh=1");
  await page.waitForFunction(() => (window as any).__alexa?.game);
  const raw = await page.evaluate((k) => {
    const s = (window as any).__alexa.serialize();
    s.version = 99;
    s.money = 6_060_606;
    const text = JSON.stringify(s);
    localStorage.setItem(k, text);
    return text;
  }, AUTOSAVE);
  await page.goto("/");
  await page.waitForFunction(() => (window as any).__alexa?.game);
  // the toast names the copy (it stays up 15 s; read it from the game state, not the DOM animation)
  const toast = await page.waitForFunction(() => {
    const t = (window as any).__alexa.game.state.toast as string | null;
    return t && t.includes("couldn't be loaded") ? t : null;
  });
  const note = (await toast.jsonValue()) as string;
  const kept = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("alexa-ridge:autosave-corrupt-")));
  expect(kept.length).toBe(1);
  expect(note).toContain(kept[0]);
  expect(await page.evaluate((k) => localStorage.getItem(k), kept[0])).toBe(raw);
  // the new game autosaves over the old key, but the copy is untouched
  await page.evaluate(() => (window as any).__alexa.game.autosave());
  expect(await page.evaluate((k) => localStorage.getItem(k), AUTOSAVE)).not.toBe(raw);
  expect(await page.evaluate((k) => localStorage.getItem(k), kept[0])).toBe(raw);
  await page.evaluate(() => localStorage.clear());
});
