// Everything an agent needs to fix one mark: what differs, close-up crops of both sides, the
// styles that differ, where the code probably is, and how to check the fix.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadChromium } from "./browser.mjs";

const STYLE_NAMES = {
  fontFamily: "font", fontSize: "size", fontWeight: "weight", fontStyle: "style", lineHeight: "line height",
  letterSpacing: "letter spacing", textTransform: "case", color: "color", backgroundColor: "background",
  borderTopWidth: "border width", borderTopStyle: "border style", borderTopColor: "border color",
  borderRadius: "radius", paddingTop: "padding top", paddingRight: "padding right", paddingBottom: "padding bottom",
  paddingLeft: "padding left", boxShadow: "shadow", textDecorationLine: "decoration",
};

export function loadState(spec, stateId) {
  const file = path.join(spec.out, stateId, "marks.json");
  if (!fs.existsSync(file)) {
    throw new Error(`no run of ${stateId} yet (${path.relative(process.cwd(), file)}): run mockdiff run ${path.relative(process.cwd(), spec.file)} --state ${stateId} first`);
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

const TEXT_PROPS = new Set(["fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "textTransform", "color", "textDecorationLine"]);

// Type from the elements holding the words; box styles (background, border, padding, shadow) only
// between elements of the same kind, since a <span> against a <td> differs in padding by nature.
export function styleDiff(a, b) {
  if (!a?.styles || !b?.styles) return [];
  const sameKind = a.tag === b.tag || (/^(input|textarea|select)$/.test(a.tag) && /^(input|textarea|select)$/.test(b.tag));
  const rows = [];
  for (const [prop, name] of Object.entries(STYLE_NAMES)) {
    const text = TEXT_PROPS.has(prop);
    if (!text && !sameKind) continue;
    const d = (text ? a.textStyles ?? a.styles : a.styles)[prop];
    const x = (text ? b.textStyles ?? b.styles : b.styles)[prop];
    if (d === x) continue;
    if (prop.startsWith("borderTop") && a.styles.borderTopStyle === "none" && b.styles.borderTopStyle === "none") continue;
    rows.push({ prop, name, design: d, app: x });
  }
  return rows;
}

// Next.js app router: the page file that serves a URL path, if the project has one.
export function routeFile(root, urlPath) {
  const appDir = ["app", "src/app"].map((d) => path.join(root, d)).find((d) => fs.existsSync(d));
  if (!appDir) return null;
  const want = urlPath.split("?")[0].split("/").filter(Boolean);
  const walk = (dir, i) => {
    let best = null;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const name = entry.name;
      const sub = path.join(dir, name);
      if (/^\(.*\)$/.test(name)) {
        best ??= walk(sub, i);
      } else if (i < want.length && (name === want[i] || /^\[[^.\]]+\]$/.test(name))) {
        const found = walk(sub, i + 1);
        if (found && (!best || name === want[i])) best = found;
      } else if (/^\[\[?\.\.\./.test(name)) {
        best ??= walk(sub, want.length);
      }
    }
    if (i === want.length) {
      const page = ["page.tsx", "page.jsx", "page.ts", "page.js"].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f));
      if (page) return page;
    }
    return best;
  };
  const file = walk(appDir, 0);
  return file && path.relative(root, file);
}

function grep(root, needle, exclude) {
  try {
    const out = execFileSync("git", ["grep", "-n", "-I", "-F", "-e", needle, "--", ".", ...exclude.map((x) => `:!${x}`)], {
      cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 4 << 20,
    });
    return out.split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

// Paths of the keys in a translation file whose value is exactly `text`.
function translationKeys(file, text) {
  try {
    const json = JSON.parse(fs.readFileSync(file, "utf8"));
    const keys = [];
    const walk = (o, at) => {
      for (const [k, v] of Object.entries(o)) {
        if (typeof v === "string" && v.trim() === text) keys.push([...at, k]);
        else if (v && typeof v === "object") walk(v, [...at, k]);
      }
    };
    walk(json, []);
    return keys;
  } catch {
    return [];
  }
}

const looksLikeData = (s) => /^[\s$€£\d.,:/%·×x-]+$/.test(s) || /\d{3,}/.test(s);

// Where the app side's words appear in the code: directly, or through a translation key.
export function findSources(root, info, specDir) {
  const exclude = [".run", ".mockdiff", "node_modules", path.relative(root, specDir) || "__none__", "*.md", "CHANGELOG*"];
  const texts = new Set();
  for (const raw of [info?.label, ...(info?.text ?? "").split("\n")]) {
    const t = (raw ?? "").trim();
    if (t.length >= 3 && t.length <= 80 && !looksLikeData(t)) texts.add(t);
  }
  const hits = [];
  for (const text of [...texts].slice(0, 6)) {
    const lines = grep(root, text, exclude);
    const code = lines.filter((l) => !/\.json:/.test(l) && !/(^|\/)(seed|fixtures?|mocks?|tests?|__tests__|e2e)[^/]*\//i.test(l) && !/seed|fixture|mock/i.test(l.split(":")[0]));
    const json = [...new Set(lines.filter((l) => /\.json:/.test(l)).map((l) => l.split(":")[0]))];
    for (const l of code.slice(0, 5)) hits.push({ text, where: l.slice(0, 220) });
    for (const file of json.slice(0, 2)) {
      for (const key of translationKeys(path.join(root, file), text).slice(0, 2)) {
        // next-intl and similar call t("a.b") inside a namespace: try the key's tail, longest first.
        let used = [];
        for (let i = 0; i < key.length; i++) {
          const tail = key.slice(i).join(".");
          const found = grep(root, `"${tail}"`, [...exclude, "*.json"]).concat(grep(root, `'${tail}'`, [...exclude, "*.json"]));
          if (found.length && found.length <= 8) {
            used = found;
            break;
          }
        }
        hits.push({ text, where: `${file} → ${key.join(".")}`, used: used.slice(0, 4).map((l) => l.slice(0, 220)) });
      }
    }
  }
  return hits;
}

// A close-up of one side with the mark drawn on it.
async function crop(browser, png, size, mark, side, file) {
  const b = mark[side];
  if (!b) return null;
  const p = mark.pad ?? 10;
  const pad = 70;
  const x = Math.max(0, Math.floor(b.x - p - pad));
  const y = Math.max(0, Math.floor(b.y - p - pad));
  let w = Math.min(size.w - x, Math.ceil(b.w + 2 * (p + pad)));
  let h = Math.min(size.h - y, Math.ceil(b.h + 2 * (p + pad)));
  w = Math.max(Math.min(320, size.w - x), w);
  h = Math.max(Math.min(160, size.h - y), h);
  const dashed = mark.missing === side;
  const html = `<!doctype html><html><body style="margin:0"><div style="position:relative;width:${size.w}px;height:${size.h}px">
    <img src="${pathToFileURL(png).href}" style="display:block">
    <svg width="${size.w}" height="${size.h}" style="position:absolute;inset:0"><rect x="${b.x - p}" y="${b.y - p}" width="${b.w + 2 * p}" height="${b.h + 2 * p}" rx="8"
      fill="${dashed ? "rgba(226,35,35,.08)" : "none"}" stroke="#E22323" stroke-width="3" ${dashed ? 'stroke-dasharray="8 6"' : ""}/></svg></div></body></html>`;
  const tmp = file.replace(/\.png$/, ".html");
  fs.writeFileSync(tmp, html);
  const page = await browser.newPage({ viewport: { width: size.w, height: size.h }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(tmp).href);
  await page.evaluate(() => document.images[0].decode());
  await page.screenshot({ path: file, clip: { x, y, width: w, height: h } });
  await page.close();
  fs.rmSync(tmp);
  return file;
}

// The page's own local imports: where its parts are drawn.
export function pageImports(root, file) {
  if (!file) return [];
  const src = fs.readFileSync(path.join(root, file), "utf8");
  const out = [];
  for (const [, names, from] of src.matchAll(/import\s+(?:type\s+)?([^;]*?)\s+from\s+["']([^"']+)["']/g)) {
    if (!/^(@\/|\.\.?\/)/.test(from) || /^type\s/.test(names)) continue;
    const base = from.startsWith("@/") ? path.join(root, from.slice(2)) : path.resolve(path.dirname(path.join(root, file)), from);
    const hit = ["", ".tsx", ".ts", ".jsx", ".js", "/index.tsx", "/index.ts"].map((e) => base + e).find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
    if (hit && !/(^|\/)(lib|actions|types|hooks)\//.test(path.relative(root, hit))) out.push(`${names.replace(/\s+/g, " ").replace(/^\{ ?| ?\}$/g, "")} (${path.relative(root, hit)})`);
  }
  return out.slice(0, 12);
}

export async function brief(spec, stateId, n) {
  const saved = loadState(spec, stateId);
  const mark = saved.marks.find((m) => m.n === n);
  if (!mark) throw new Error(`${stateId} has marks 1–${saved.marks.length}, not ${n}`);
  const dir = path.join(spec.out, stateId);
  const outDir = path.join(dir, "brief");
  fs.mkdirSync(outDir, { recursive: true });

  const browser = await loadChromium(spec.root).launch();
  const crops = {};
  try {
    for (const side of ["design", "app"]) {
      const size = { w: saved.state[side].w, h: saved.state[side].h };
      crops[side] = await crop(browser, path.join(dir, `${side}.png`), size, mark, side, path.join(outDir, `${n}-${side}.png`));
    }
  } finally {
    await browser.close();
  }

  // An app page on a server maps to the route file serving it; a local page is its own file.
  const shownUrl = saved.state.app.url;
  const route = /^https?:/.test(shownUrl)
    ? routeFile(spec.root, new URL(shownUrl).pathname)
    : fs.existsSync(path.join(spec.root, shownUrl)) ? shownUrl : null;
  const sources = mark.app || mark.info?.app ? findSources(spec.root, mark.info?.app, spec.dir) : [];
  // A style that differs the same way on most marks of the page is the page's, not this mark's.
  const all = saved.marks.map((m) => styleDiff(m.info?.design, m.info?.app)).filter((d) => d.length);
  const key = (r) => `${r.prop}|${r.design}|${r.app}`;
  const counts = new Map();
  for (const d of all) for (const r of d) counts.set(key(r), (counts.get(key(r)) ?? 0) + 1);
  const pageWide = (r) => all.length >= 3 && counts.get(key(r)) / all.length >= 0.6;
  const diffs = styleDiff(mark.info?.design, mark.info?.app).map((r) => ({ ...r, pageWide: pageWide(r) }));
  return { spec: saved.spec, state: saved.state, generated: saved.generated, mark, crops, diffs, route, imports: pageImports(spec.root, route), sources };
}

const rel = (f) => (f ? path.relative(process.cwd(), f) : f);

export function briefMarkdown(b, specArg) {
  const m = b.mark;
  const L = [];
  L.push(`# ${b.state.title} #${m.n}: ${m.title}`);
  L.push("");
  L.push(`${m.type}${m.status !== "open" ? ` · ${m.status}` : ""}. ${m.note}`);
  L.push("");
  L.push(`- App page: ${b.state.app.url} (${b.state.viewport.width}×${b.state.viewport.height}${b.state.viewport.width < 600 ? ", phone" : ""})`);
  L.push(`- Design: ${b.state.design.file}${Object.keys(b.state.design.props ?? {}).length ? ` with ${JSON.stringify(b.state.design.props)}` : ""}`);
  if (b.route) L.push(`- Page file: ${b.route}`);
  if (b.imports?.length) L.push(`- It draws: ${b.imports.join(", ")}`);
  L.push(`- Captured: ${b.generated}`);
  L.push("");
  L.push("## Close-ups");
  L.push("");
  for (const side of ["design", "app"]) {
    if (b.crops[side]) L.push(`- ${side === "design" ? "Design" : "App"}: ${rel(b.crops[side])}${m.missing === side ? " (dashed: where it should be)" : ""}`);
    else L.push(`- ${side === "design" ? "Design" : "App"}: not on this side`);
  }
  L.push("");
  L.push("Read both images before changing anything: the note is a summary, the pictures are the reference.");
  const d = m.info?.design, a = m.info?.app;
  if (d || a) {
    L.push("");
    L.push("## Elements");
    L.push("");
    const what = (x) => `<${x.tag}>${x.textTag && x.textTag !== x.tag ? ` (text in <${x.textTag}>)` : ""} "${x.text.replace(/\n/g, " / ").slice(0, 140)}"`;
    if (d) L.push(`- Design: ${what(d)}`);
    if (a) L.push(`- App: ${what(a)}`);
    L.push(`- Selectors: design ${JSON.stringify(m.selectors.design)}, app ${JSON.stringify(m.selectors.app)}`);
    const own = b.diffs.filter((r) => !r.pageWide), wide = b.diffs.filter((r) => r.pageWide);
    if (own.length) {
      L.push("");
      L.push("| Style | Design | App |");
      L.push("| --- | --- | --- |");
      for (const r of own) L.push(`| ${r.name} | ${r.design} | ${r.app} |`);
      L.push("");
      L.push("Type comes from the element holding the text; box styles are compared only between elements of the same kind. For a group of elements, trust the crops.");
    } else if (d && a) {
      L.push("- The first matching elements look the same here; the difference is in layout or content, see the crops.");
    }
    if (wide.length) {
      L.push("");
      L.push(`Differs across the whole page, not this mark's to fix: ${wide.map((r) => `${r.name} ${r.design} vs ${r.app}`).join(", ")}.`);
    }
  }
  L.push("");
  L.push("## Where the code probably is");
  L.push("");
  if (!b.sources.length) L.push(b.route ? "- No text match (the app's words here are data); start from the page file and the parts it draws." : "- Nothing found by text or route.");
  for (const s of b.sources) {
    L.push(`- "${s.text}": ${s.where}`);
    for (const u of s.used ?? []) L.push(`  - used at ${u}`);
  }
  L.push("");
  L.push("## Done when");
  L.push("");
  L.push(`1. The app matches the design crop for this mark (structure and style; the data differs on purpose).`);
  L.push(`2. \`mockdiff run ${specArg} --state ${b.state.id}\` passes, and \`mockdiff brief ${specArg} ${b.state.id} ${m.n}\` shows the app crop matching the design.`);
  L.push(`3. \`mockdiff status ${specArg} ${b.state.id} ${m.n} fixed\` records it.`);
  L.push("");
  L.push("Change only what this mark is about. Other marks on the same page are separate work.");
  return L.join("\n");
}
