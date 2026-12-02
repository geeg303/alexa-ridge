import { test, type Page } from "@playwright/test";

// Visual check of M3 (not part of the normal run): SHOWCASE=1 npx playwright test showcase-m3
// Places every starter building across the owned lots and photographs them inside and out.
test.skip(!process.env.SHOWCASE, "set SHOWCASE=1 to run");

const run = (page: Page, fn: string) => page.evaluate(fn);
const shot = async (page: Page, name: string, js: string, wait = 1500) => {
  await run(page, `(() => { const g = window.__alexa.game; ${js} })()`);
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `test-results/${name}.png` });
};

test("M3 showcase screenshots", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__alexa?.game);
  const spots = await run(
    page,
    `(() => {
    const { game, world } = window.__alexa;
    const P = window.__alexaPlan;
    world.money = 5e7;
    // buy a block of lots and drop starters on them, two per lot where they fit
    const owned = world.lots.filter((l) => l.owned);
    const more = world.lots.filter((l) => !l.owned).sort((a, b) => Math.hypot(a.x - owned[0].x, a.y - owned[0].y) - Math.hypot(b.x - owned[0].x, b.y - owned[0].y)).slice(0, 6);
    for (const l of more) game.history.exec(world, P.planBuyLot(world, l.id).cmd);
    const lots = world.lots.filter((l) => l.owned);
    const out = [];
    let li = 0, cx = 2, cy = 2, rowH = 0;
    for (const bp of P.STARTERS) {
      let placed = false;
      while (!placed && li < lots.length) {
        const l = lots[li];
        if (cx + bp.w + 2 > l.w) { cx = 2; cy += rowH + 3; rowH = 0; }
        if (cy + bp.h + 2 > l.h) { li++; cx = 2; cy = 2; rowH = 0; continue; }
        const p = P.planPlaceBlueprint(world, l.id, bp, l.x + cx, l.y + cy, 0);
        if (p.cmd) { game.history.exec(world, p.cmd); out.push({ id: bp.id, lot: l.id, x: l.x + cx, y: l.y + cy, w: bp.w, h: bp.h }); placed = true; cx += bp.w + 3; rowH = Math.max(rowH, bp.h); }
        else { li++; cx = 2; cy = 2; rowH = 0; }
      }
    }
    return out;
  })()`,
  );
  console.log(JSON.stringify(spots));
  const only = process.env.ONLY?.split(",");
  for (const s of (spots as { id: string; lot: number; x: number; y: number; w: number; h: number }[]).filter((x) => !only || only.includes(x.id))) {
    await shot(page, `m3-${s.id}-out`, `g.exitToVillage(); g.selectLot(${s.lot}); g.enterLot(${s.lot}); g.setLevel(4); g.setWallView('up'); g.rig.focus(${s.x + s.w / 2}, ${s.y + s.h / 2}, ${Math.max(s.w, s.h) * 2.3 + 6}); g.rig.pitch = 0.5; g.rig.setYaw(0.5);`);
    await shot(page, `m3-${s.id}-in`, `g.setLevel(0); g.setWallView('cutaway'); g.rig.pitch = 1.0; g.rig.setYaw(0.6); g.rig.dist = ${Math.max(s.w, s.h) * 1.9 + 4};`);
    if (s.id === "starter-hotel" || s.id === "starter-dorm") await shot(page, `m3-${s.id}-up`, `g.setLevel(1);`);
  }
  // panels, on the café
  const cafe = (spots as { id: string; lot: number; x: number; y: number; w: number; h: number }[]).find((x) => x.id === "starter-cafe")!;
  await shot(page, "m3-panel-buy", `g.exitToVillage(); g.selectLot(${cafe.lot}); g.enterLot(${cafe.lot}); g.setLevel(0); g.setWallView('cutaway'); g.rig.focus(${cafe.x + 5}, ${cafe.y + 4}, 26); g.rig.pitch = 1.0; g.setPanel('buy'); g.setBuyFilter({ room: 'dining' });`);
  await page.getByTestId("obj-chair-pine").click();
  const p = await page.evaluate(([x, y]) => (window as any).__alexa.game.gridToScreen(x, y), [cafe.x + 8.5, cafe.y + 4.5]);
  await page.mouse.move(p.x - 2, p.y);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/m3-panel-buy-ghost.png" });
  await shot(page, "m3-panel-rooms", "g.setPanel('rooms');");
  await shot(page, "m3-panel-blueprints", "g.setPanel('blueprints');");
  await shot(page, "m3-village", "g.setLevel(0); g.exitToVillage(); g.rig.pitch = 0.6; g.rig.dist = 110;", 2500);
});
