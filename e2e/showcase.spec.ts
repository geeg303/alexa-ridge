import { test, type Page } from "@playwright/test";

// Visual check (not part of the normal test run): SHOWCASE=1 npx playwright test showcase
// Builds a sample chalet with every door/window type, a diagonal wing and fences, then saves screenshots.
test.skip(!process.env.SHOWCASE, "set SHOWCASE=1 to run");

const run = (page: Page, fn: string) => page.evaluate(fn);

test("showcase screenshots", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__alexa?.game);
  await run(
    page,
    `(() => {
    const { game, world } = window.__alexa;
    const P = window.__alexaPlan;
    const lot = world.lots.find((l) => l.owned);
    game.selectLot(lot.id); game.enterLot(lot.id);
    const x = lot.x + 4, y = lot.y + 4;
    const ex = (p) => { if (!p.cmd) throw new Error(p.issues.join(';')); game.history.exec(world, p.cmd); };
    ex(P.planRoom(world, lot.id, 0, {x, y}, {x: x + 10, y: y + 6}, 'wall-plaster', 'floor-oak'));
    ex(P.planWalls(world, lot.id, 0, {x: x + 5, y}, {x: x + 5, y: y + 6}, 'wall-plaster'));
    ex(P.planFloorRect(world, lot.id, 0, {x: x + 6, y: y}, {x: x + 9, y: y + 5}, 'floor-checker'));
    // diagonal wing
    ex(P.planWalls(world, lot.id, 0, {x: x + 10, y: y + 1}, {x: x + 13, y: y + 4}, 'wall-log'));
    ex(P.planWalls(world, lot.id, 0, {x: x + 13, y: y + 4}, {x: x + 11, y: y + 6}, 'wall-log'));
    ex(P.planWalls(world, lot.id, 0, {x: x + 11, y: y + 6}, {x: x + 10, y: y + 6}, 'wall-log'));
    // fences + half wall patio
    ex(P.planWalls(world, lot.id, 0, {x: x, y: y + 6}, {x: x, y: y + 10}, 'fence-picket'));
    ex(P.planWalls(world, lot.id, 0, {x: x, y: y + 10}, {x: x + 6, y: y + 10}, 'fence-splitrail'));
    ex(P.planWalls(world, lot.id, 0, {x: x + 6, y: y + 10}, {x: x + 10, y: y + 10}, 'fence-iron'));
    ex(P.planWalls(world, lot.id, 0, {x: x + 10, y: y + 10}, {x: x + 10, y: y + 6}, 'half-timber'));
    ex(P.planFloorRect(world, lot.id, 0, {x: x, y: y + 6}, {x: x + 9, y: y + 9}, 'floor-pavers'));
    // openings along the south wall (y+6) and north wall (y)
    const wk = (a, b) => world.walls.get(P.wallKey(0, a, b)) ? P.wallKey(0, a, b) : null;
    const south = ['door-pine','win-small','door-double',null,'win-tall','door-french',null,'win-arched','win-shutters'];
    let i = 0;
    for (const id of south) { if (id) { const p = P.planOpening(world, lot.id, wk({x: x + i, y: y + 6}, {x: x + i + 1, y: y + 6}), id, true); if (p.cmd) game.history.exec(world, p.cmd); } i += id && world.catalog.opening(id).width === 2 ? 2 : 1; }
    const north = ['door-arched','win-picture',null,'door-sliding',null,'win-round','door-barn'];
    i = 0;
    for (const id of north) { if (id) { const p = P.planOpening(world, lot.id, wk({x: x + i, y}, {x: x + i + 1, y}), id, false); if (p.cmd) game.history.exec(world, p.cmd); } i += id && world.catalog.opening(id).width === 2 ? 2 : 1; }
    game.setWallView('up');
    game.rig.focus(x + 6, y + 6, 26); game.rig.pitch = 0.55; game.rig.setYaw(0.35);
  })()`,
  );
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "test-results/showcase-south.png" });
  await run(page, `(() => { const g = window.__alexa.game; g.rig.setYaw(Math.PI + 0.35); g.setWallView('up'); })()`);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: "test-results/showcase-north.png" });
  await run(page, `(() => { const g = window.__alexa.game; g.rig.setYaw(0.6); g.rig.pitch = 0.9; g.setWallView('cutaway'); })()`);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: "test-results/showcase-cutaway.png" });
  await run(page, `(() => { const g = window.__alexa.game; g.exitToVillage(); g.rig.pitch = 0.6; g.rig.dist = 260; })()`);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "test-results/showcase-village.png" });
});
