// Playwright comes from the project being checked when it has it (so its browsers are already
// installed), else from wherever redline itself can resolve it.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

export function loadChromium(projectDir) {
  for (const base of [projectDir, process.cwd(), HERE]) {
    const require = createRequire(path.join(base, "package.json"));
    for (const name of ["playwright", "@playwright/test", "playwright-core"]) {
      try {
        return require(name).chromium;
      } catch {}
    }
  }
  throw new Error("redline needs Playwright: add playwright to the project (npm i -D playwright && npx playwright install chromium)");
}

// Lets client-side data fetches finish. A dev server's HMR socket is not network activity, so
// networkidle is reachable; capped so a polling page still gets its shot.
export async function settle(page, extraMs = 300) {
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(extraMs);
}

// The union box of every visible element matching any of the selectors, in page pixels
// (the page is at scroll 0 when measured). Returns { box, count, errors }.
export async function measure(page, selectors) {
  const list = Array.isArray(selectors) ? selectors : [selectors];
  let box = null;
  let count = 0;
  const errors = [];
  for (const selector of list) {
    try {
      for (const el of await page.locator(selector).all()) {
        const b = await el.boundingBox();
        if (!b || b.width === 0 || b.height === 0) continue;
        count++;
        box = box
          ? (() => {
              const x = Math.min(box.x, b.x), y = Math.min(box.y, b.y);
              return { x, y, w: Math.max(box.x + box.w, b.x + b.width) - x, h: Math.max(box.y + box.h, b.y + b.height) - y };
            })()
          : { x: b.x, y: b.y, w: b.width, h: b.height };
      }
    } catch (error) {
      errors.push(`${selector}: ${error.message.split("\n")[0]}`);
    }
  }
  const round = (n) => Math.round(n * 10) / 10;
  return { box: box && { x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h) }, count, errors };
}
