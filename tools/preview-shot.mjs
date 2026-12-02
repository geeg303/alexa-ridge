// Screenshot the object preview page: node tools/preview-shot.mjs out.png "file=core&sw=0" [port]
// Needs the dev server running on that port (default 5175): npx vite --port 5175 --host 127.0.0.1
import { chromium } from "@playwright/test";
const [out = "preview.png", query = "", port = "5175"] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
await page.goto(`http://127.0.0.1:${port}/?preview=objects&${query}`);
await page.waitForFunction(() => window.__previewReady, null, { timeout: 60000 });
await page.waitForTimeout(300);
await page.screenshot({ path: out });
console.log(await page.textContent("#preview-status"));
if (errors.length) console.log("PAGE ERRORS:\n" + errors.join("\n"));
await browser.close();
