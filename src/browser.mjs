// Playwright comes from the project being checked when it has it (so its browsers are already
// installed), else from wherever mockdiff itself can resolve it.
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
  throw new Error("mockdiff needs Playwright: add playwright to the project (npm i -D playwright && npx playwright install chromium)");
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

const STYLE_PROPS = [
  "fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "textTransform",
  "color", "backgroundColor", "borderTopWidth", "borderTopStyle", "borderTopColor", "borderRadius",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "boxShadow", "textDecorationLine",
];

// The first visible element matching the selectors: its tag, text and the computed styles that
// make up how it looks, for saying what differs between two sides.
export async function inspect(page, selectors) {
  for (const selector of Array.isArray(selectors) ? selectors : [selectors]) {
    let el;
    try {
      el = (await page.locator(selector).all())[0];
    } catch {
      continue;
    }
    if (!el || !(await el.isVisible().catch(() => false))) continue;
    return el.evaluate((node, props) => {
      const hex = (c) => {
        const m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
        if (!m) return c;
        if (m[4] !== undefined && Number(m[4]) === 0) return "transparent";
        const h = "#" + [m[1], m[2], m[3]].map((v) => Math.round(Number(v)).toString(16).padStart(2, "0")).join("").toUpperCase();
        return m[4] !== undefined && Number(m[4]) < 1 ? `${h} at ${Math.round(Number(m[4]) * 100)}%` : h;
      };
      const read = (el) => {
        const cs = getComputedStyle(el);
        const out = {};
        for (const p of props) {
          let v = cs[p];
          if (/color/i.test(p)) v = hex(v);
          if (p === "fontFamily") v = v.split(",")[0].replace(/["']/g, "").trim();
          if (p === "boxShadow") v = v === "none" ? "none" : v.replace(/rgba?\([^)]*\)/g, hex).slice(0, 120);
          out[p] = v;
        }
        return out;
      };
      // Type is read where the words are: the first element that holds text itself.
      const ownText = (el) => [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
      let textEl = node;
      if (!ownText(node) && !/^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName)) {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT);
        for (let el = walker.nextNode(); el; el = walker.nextNode()) if (ownText(el)) { textEl = el; break; }
      }
      const styles = read(node);
      const textStyles = textEl === node ? styles : read(textEl);
      const text = (node.innerText ?? node.value ?? node.textContent ?? "").replace(/[ \t]+/g, " ").trim().slice(0, 300);
      return {
        tag: node.tagName.toLowerCase(),
        text: text || node.value || "",
        label: node.getAttribute("aria-label") ?? node.getAttribute("placeholder") ?? null,
        textTag: textEl.tagName.toLowerCase(),
        styles,
        textStyles,
      };
    }, STYLE_PROPS);
  }
  return null;
}
