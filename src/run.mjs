// One run: render each state's design, open its app page, measure every mark on both sides,
// then write the viewer (index.html), one board PNG per state and report.json.
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inspect, loadChromium, measure, settle } from "./browser.mjs";
import { renderArtboard } from "./dc.mjs";
import { outline } from "./outline.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VIEWER = path.join(HERE, "ui", "viewer.html");

// A side's box: the joined boxes of its selectors, or a spot placed next to them.
async function measureSide(page, side) {
  if (!side.selectors.length) return null;
  const m = await measure(page, side.selectors);
  if (!m.box || !side.place) return m;
  const b = m.box, gap = side.gap;
  const w = side.w ?? (side.place === "below" || side.place === "above" ? b.w : 120);
  const h = side.h ?? (side.place === "below" || side.place === "above" ? 22 : b.h);
  const box = {
    below: { x: b.x, y: b.y + b.h + gap, w, h },
    above: { x: b.x, y: b.y - gap - h, w, h },
    right: { x: b.x + b.w + gap, y: b.y, w, h },
    left: { x: b.x - gap - w, y: b.y, w, h },
  }[side.place];
  return { ...m, box };
}

// The login command prints JSON with `cookie` (and `cookieName`), or the bare cookie value.
function loginCookie(login) {
  const out = execSync(login.command, { cwd: login.cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  let value = out, name = login.cookie;
  try {
    const json = JSON.parse(out);
    value = json.cookie ?? json.value;
    name = name ?? json.cookieName ?? json.name;
  } catch {}
  if (!value || !name) throw new Error(`app.login: "${login.command}" gave no cookie (and the spec names no app.login.cookie)`);
  return { name, value };
}

// A local file is shown relative to the repository, so boards don't carry the machine's paths.
function shownUrl(root) {
  return (url) => (url?.startsWith("file:") ? path.relative(root, fileURLToPath(url)) : url);
}

export async function run(spec, { base, cookie, only, boards = true } = {}) {
  base = base ?? process.env.MOCKDIFF_BASE ?? spec.app.base;
  const shown = shownUrl(spec.root);
  const states = only ? spec.states.filter((s) => only.includes(s.id)) : spec.states;
  if (!states.length) throw new Error(`no state matches ${only.join(", ")}; the spec has ${spec.states.map((s) => s.id).join(", ")}`);
  if (states.some((s) => s.app.path) && !base) throw new Error("app paths need a base URL: app.base in the spec, --base or MOCKDIFF_BASE");

  if (cookie && !spec.app.login?.cookie) throw new Error("--cookie needs app.login.cookie in the spec to name the cookie");
  const session = cookie ? { name: spec.app.login.cookie, value: cookie } : spec.app.login ? loginCookie(spec.app.login) : null;

  fs.mkdirSync(spec.out, { recursive: true });
  const chromium = loadChromium(spec.root);
  const browser = await chromium.launch();
  const warnings = [];
  const notices = [];
  const result = [];
  try {
    for (const state of states) {
      const dir = path.join(spec.out, state.id);
      fs.mkdirSync(dir, { recursive: true });

      // Design side.
      // A Claude Design artboard is rendered to design.html; any other HTML file is opened where
      // it is, so its relative links still resolve.
      const source = fs.readFileSync(state.design.file, "utf8");
      const artboard = /<x-dc>/.test(source);
      const art = artboard
        ? renderArtboard(source, { props: state.design.props, blobs: spec.design.blobs, dir: path.dirname(state.design.file) })
        : { html: null, props: {}, preview: null, missingBlobs: [] };
      for (const id of art.missingBlobs) notices.push(`${state.id}: design image /_blob/${id} has no local file (design.blobs); drawn empty`);
      const viewport = state.viewport ?? art.preview ?? { width: 1440, height: 900 };
      const designHtml = artboard ? path.join(dir, "design.html") : state.design.file;
      if (artboard) fs.writeFileSync(designHtml, art.html);
      const designPage = await browser.newPage({ viewport, deviceScaleFactor: 1 });
      await designPage.goto(pathToFileURL(designHtml).href);
      if (state.design.waitFor) await designPage.locator(state.design.waitFor).first().waitFor({ timeout: 15_000 });
      await settle(designPage, 500);
      const designPng = await designPage.screenshot({ path: path.join(dir, "design.png"), fullPage: true });
      const designSize = await designPage.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }));

      // App side.
      const url = state.app.url ?? new URL(state.app.path, base).toString();
      const context = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme: state.app.colorScheme, isMobile: state.app.phone, hasTouch: state.app.phone });
      if (session) await context.addCookies([{ name: session.name, value: session.value, url: new URL(url).origin, httpOnly: true, sameSite: "Lax" }]);
      const appPage = await context.newPage();
      const consoleErrors = [];
      appPage.on("pageerror", (e) => consoleErrors.push(String(e.message ?? e).slice(0, 300)));
      const response = await appPage.goto(url, { waitUntil: "load", timeout: 60_000 });
      await settle(appPage);
      for (const selector of state.app.clicks) {
        await appPage.locator(selector).first().click({ timeout: 10_000 });
        await settle(appPage);
      }
      if (state.app.waitFor) await appPage.locator(state.app.waitFor).first().waitFor({ state: "visible", timeout: 15_000 });
      const landedOn = appPage.url() === url ? null : appPage.url();
      if (landedOn) warnings.push(`${state.id}: ${url} redirected to ${landedOn}`);
      if ((response?.status() ?? 200) >= 400) warnings.push(`${state.id}: ${url} answered ${response.status()}`);
      const appPng = await appPage.screenshot({ path: path.join(dir, "app.png"), fullPage: state.app.full });
      const appSize = state.app.full
        ? await appPage.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }))
        : { w: viewport.width, h: viewport.height };

      // What's on each side, for picking selectors.
      fs.writeFileSync(path.join(dir, "design.outline.json"), JSON.stringify(await outline(designPage), null, 0).replace(/\},\{/g, "},\n{"));
      fs.writeFileSync(path.join(dir, "app.outline.json"), JSON.stringify(await outline(appPage), null, 0).replace(/\},\{/g, "},\n{"));

      // Marks.
      const marks = [];
      for (const mark of state.marks) {
        const d = await measureSide(designPage, mark.design);
        const a = await measureSide(appPage, mark.app);
        for (const [name, m, sd] of [["design", d, mark.design], ["app", a, mark.app]]) {
          if (!m) continue;
          for (const e of m.errors) warnings.push(`${state.id} #${mark.n} ${name}: ${e}`);
          if (!m.box) warnings.push(`${state.id} #${mark.n} ${mark.title}: nothing visible on the ${name} side matches ${sd.selectors.join(" | ")}`);
        }
        // What each marked element is and how it looks; a placed spot (`near`) has no element.
        const info = {
          design: mark.design.selectors.length && !mark.design.place ? await inspect(designPage, mark.design.selectors) : null,
          app: mark.app.selectors.length && !mark.app.place ? await inspect(appPage, mark.app.selectors) : null,
        };
        marks.push({
          ...mark,
          info,
          design: d?.box ?? null,
          app: a?.box ?? null,
          found: { design: d?.count ?? null, app: a?.count ?? null },
          selectors: { design: mark.design.selectors, app: mark.app.selectors },
        });
      }
      await designPage.close();
      await context.close();

      result.push({
        id: state.id,
        title: state.title,
        viewport,
        design: { img: `data:image/png;base64,${designPng.toString("base64")}`, w: designSize.w, h: designSize.h, source: state.design.label, props: art.props },
        app: { img: `data:image/png;base64,${appPng.toString("base64")}`, w: appSize.w, h: appSize.h, url: shown(url), landedOn: landedOn && shown(landedOn), consoleErrors },
        marks,
      });
      // Everything about this state but the pictures, for `mockdiff brief`.
      fs.writeFileSync(
        path.join(dir, "marks.json"),
        JSON.stringify({
          spec: path.relative(spec.root, spec.file),
          state: { id: state.id, title: state.title, viewport, design: { file: path.relative(spec.root, state.design.file), props: art.props, w: designSize.w, h: designSize.h }, app: { url: shown(url), w: appSize.w, h: appSize.h } },
          generated: new Date().toISOString(),
          marks,
        }, null, 2),
      );
    }

    const data = { title: spec.title, name: spec.name, spec: path.relative(spec.root, spec.file), generated: new Date().toISOString(), states: result, warnings: [...warnings, ...notices] };
    const html = fs.readFileSync(VIEWER, "utf8").replace("/*MOCKDIFF_DATA*/null", () => JSON.stringify(data).replace(/</g, "\\u003c"));
    const index = path.join(spec.out, "index.html");
    fs.writeFileSync(index, html);

    const pngs = [];
    if (boards) {
      for (const state of result) {
        const page = await browser.newPage({ viewport: { width: 1800, height: 1000 }, deviceScaleFactor: 1 });
        await page.goto(`${pathToFileURL(index).href}#board=${state.id}`);
        await page.waitForSelector("[data-ready]", { timeout: 15_000 });
        await settle(page, 200);
        const file = path.join(spec.out, `${spec.name}-${state.id}.png`);
        await page.screenshot({ path: file, fullPage: true });
        pngs.push(file);
        await page.close();
      }
    }

    const report = {
      ok: warnings.length === 0,
      html: index,
      boards: pngs,
      states: result.map((s) => ({
        id: s.id,
        url: shown(s.app.url),
        marks: s.marks.map((m) => ({ n: m.n, title: m.title, type: m.type, status: m.status, design: m.found.design, app: m.found.app })),
      })),
      warnings,
      notices,
    };
    fs.writeFileSync(path.join(spec.out, "report.json"), JSON.stringify(report, null, 2));
    return report;
  } finally {
    await browser.close();
  }
}
