import { test, type Page } from "@playwright/test";

// Visual check (not part of the normal test run): SHOWCASE=1 npx playwright test showcase
// Builds sample buildings that use every M1 + M2 feature, then saves screenshots to test-results/.
test.skip(!process.env.SHOWCASE, "set SHOWCASE=1 to run");

const run = (page: Page, fn: string) => page.evaluate(fn);
const shot = async (page: Page, name: string, js: string, wait = 1300) => {
  await run(page, `(() => { const g = window.__alexa.game; ${js} })()`);
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `test-results/${name}.png` });
};

test("showcase screenshots", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.waitForFunction(() => !!(window as any).__alexa?.game);
  await run(
    page,
    `(() => {
    const { game, world } = window.__alexa;
    const P = window.__alexaPlan;
    world.money = 5e6;
    const lot = world.lots.find((l) => l.owned);
    game.selectLot(lot.id); game.enterLot(lot.id);
    const ex = (p) => { if (!p.cmd) throw new Error(p.issues.join(';')); game.history.exec(world, p.cmd); };
    const x = lot.x + 3, y = lot.y + 3;
    // --- chalet: 2 storeys + balcony + stairs + gable roof
    ex(P.planFoundation(world, lot.id, 0.5));
    ex(P.planRoom(world, lot.id, 0, {x, y}, {x: x + 8, y: y + 6}, 'wall-plaster', 'floor-oak'));
    ex(P.planWalls(world, lot.id, 0, {x: x + 4, y}, {x: x + 4, y: y + 6}, 'wall-plaster'));
    ex(P.planRoom(world, lot.id, 1, {x, y}, {x: x + 8, y: y + 6}, 'wall-plaster', 'floor-pine'));
    ex(P.planFloorRect(world, lot.id, 1, {x, y: y + 6}, {x: x + 7, y: y + 7}, 'floor-deck'));
    ex(P.planWalls(world, lot.id, 1, {x, y: y + 6}, {x, y: y + 8}, 'rail-wood'));
    ex(P.planWalls(world, lot.id, 1, {x, y: y + 8}, {x: x + 8, y: y + 8}, 'rail-wood'));
    ex(P.planWalls(world, lot.id, 1, {x: x + 8, y: y + 8}, {x: x + 8, y: y + 6}, 'rail-wood'));
    // outside coverings: ground floor Bavarian painted, upstairs half-timbering
    const outside = (level, ref) => {
      const rm = P.planPaintWalls;
      const sides = [];
      for (const w of world.walls.values()) {
        if (w.level !== level || w.kind === 'fence') continue;
        if (w.a.y === y && w.b.y === y) sides.push([w.key, 'pos']);
        if (w.a.y === y + 6 && w.b.y === y + 6) sides.push([w.key, 'neg']);
        if (w.a.x === x && w.b.x === x) sides.push([w.key, 'neg']);
        if (w.a.x === x + 8 && w.b.x === x + 8) sides.push([w.key, 'pos']);
      }
      ex(rm(world, lot.id, sides, ref));
    };
    outside(0, 'wc-bavarian@0'); outside(1, 'wc-halftimber@0');
    ex(P.planPaintRoom(world, lot.id, 0, x + 1, y + 1, 0, 'wc-log@0'));
    ex(P.planPaintRoom(world, lot.id, 0, x + 6, y + 1, 0, 'wc-damask@0'));
    ex(P.planPaintRoom(world, lot.id, 1, x + 2, y + 2, 0, 'wc-pine-v@0'));
    const wk = (lv, a, b) => P.wallKey(lv, a, b);
    for (const i of [1, 6]) ex(P.planOpening(world, lot.id, wk(0, {x: x + i, y: y + 6}, {x: x + i + 1, y: y + 6}), 'win-shutters', true));
    ex(P.planOpening(world, lot.id, wk(0, {x: x + 3, y: y + 6}, {x: x + 4, y: y + 6}), 'door-arched', true));
    ex(P.planOpening(world, lot.id, wk(1, {x: x + 2, y: y + 6}, {x: x + 3, y: y + 6}), 'door-french', true));
    ex(P.planOpening(world, lot.id, wk(1, {x: x + 6, y: y + 6}, {x: x + 7, y: y + 6}), 'win-arched', true));
    ex(P.planStair(world, lot.id, 0, x + 5, y + 5, 0, 'stairs-pine'));
    ex(P.planAutoRoof(world, lot.id, { type: 'gable', pitch: 38, material: 'roof-snow@0', eave: 0.6 }));
    // --- roof sampler: 5 little huts with the other roof types
    const types = [['hip','roof-slate@0'],['mansard','roof-shingle@1'],['aframe','roof-metal@0'],['shed','roof-shake@0'],['flat','roof-tarpaper@0']];
    types.forEach(([t, m], i) => {
      const hx = x + 11 + (i % 3) * 5, hy = y + (i < 3 ? 0 : 6);
      if (hx + 4 > lot.x + lot.w || hy + 4 > lot.y + lot.h) return;
      ex(P.planRoom(world, lot.id, 0, {x: hx, y: hy}, {x: hx + 4, y: hy + 4}, i % 2 ? 'wall-log' : 'wall-stone', 'floor-slate'));
      ex(P.planOpening(world, lot.id, wk(0, {x: hx + 1, y: hy + 4}, {x: hx + 2, y: hy + 4}), 'door-pine', true));
      ex(P.planRoof(world, lot.id, 0, {x: hx, y: hy}, {x: hx + 4, y: hy + 4}, { type: t, pitch: t === 'aframe' ? 60 : t === 'flat' ? 0 : t === 'shed' ? 20 : 32, material: m, eave: t === 'flat' ? 0 : 0.4, ridge: 'x' }));
    });
    // terrain: a little hill and some gravel
    let acc = new Map(); for (let i = 0; i < 6; i++) acc = P.brushHeights(world, lot, lot.x + 3, lot.y + lot.h - 4, 3, 'raise', acc, 0);
    ex(P.planTerrainStroke(world, lot.id, new Map(), acc, 'Raise'));
    ex(P.planGroundPaint(world, lot.id, x + 4, y + 10, 2.5, 3));
    game.setWallView('up'); game.setLevel(1);
    game.rig.focus(x + 8, y + 6, 34); game.rig.pitch = 0.45; game.rig.setYaw(0.25);
  })()`,
  );
  await page.waitForTimeout(1600);
  await page.screenshot({ path: "test-results/m2-front.png" });
  await shot(page, "m2-back", "g.rig.setYaw(Math.PI + 0.5);");
  await shot(page, "m2-cutaway", "g.rig.setYaw(0.5); g.rig.pitch = 0.95; g.rig.dist = 26; g.setLevel(0); g.setWallView('cutaway');");
  await shot(page, "m2-upstairs", "g.setLevel(1);");
  await shot(page, "m2-basement", "g.setLevel(-1);");
  await shot(page, "m2-village", "g.setLevel(0); g.exitToVillage(); g.rig.pitch = 0.5; g.rig.dist = 120;", 1800);
});
