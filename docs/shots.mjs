// Remakes the README's pictures from the checkout example:
//   MOCKDIFF_HOME=.mockdiff/hub mockdiff run examples/checkout/mockdiff/checkout.json && node docs/shots.mjs
// (MOCKDIFF_HOME keeps the hub picture to the example, not every spec on this machine.)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "docs", "img");
const run = path.join(root, ".mockdiff", "checkout");
const viewer = pathToFileURL(path.join(run, "index.html")).href;

const browser = await chromium.launch();
const shots = [
  { name: "viewer", hash: "#state=cart&mode=side&n=6", hover: '.view[data-view="app"] .badge[data-n="4"]' },
  { name: "slider", hash: "#state=cart&mode=slider" },
];
for (const s of shots) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 860 }, colorScheme: s.scheme ?? "light", deviceScaleFactor: 1 });
  await page.goto(viewer + s.hash);
  await page.waitForSelector("[data-ready]");
  await page.waitForTimeout(700);
  if (s.hover) {
    await page.locator(s.hover).hover();
    await page.waitForTimeout(250);
  }
  await page.screenshot({ path: path.join(out, `${s.name}.png`) });
  await page.close();
}
const hub = await browser.newPage({ viewport: { width: 1440, height: 760 }, deviceScaleFactor: 1 });
await hub.goto(pathToFileURL(path.join(root, ".mockdiff", "hub", "index.html")).href);
await hub.waitForSelector("[data-ready]");
await hub.waitForTimeout(700);
await hub.screenshot({ path: path.join(out, "hub.png") });
await browser.close();
fs.copyFileSync(path.join(run, "checkout-cart.png"), path.join(out, "board.png"));
for (const side of ["design", "app"]) fs.copyFileSync(path.join(run, "cart", "brief", `6-${side}.png`), path.join(out, `crop-${side}.png`));
console.log("docs/img updated");
