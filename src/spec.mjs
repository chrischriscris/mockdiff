// A spec names one design artboard and one app page per state, and the marks between them.
// See the README for the format. Paths in a spec are relative to the spec file, except `out`,
// which is relative to the repository the spec is in.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import path from "node:path";

export const TYPES = ["different", "missing", "extra", "bug"];
export const STATUSES = ["open", "fixed", "intended", "wontfix"];
export const SHAPES = ["auto", "ring", "box"];

function fail(file, where, message) {
  throw new Error(`${file}: ${where}: ${message}`);
}

const selectorList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
export const PLACES = ["below", "above", "right", "left"];

// A mark's side: a selector, a list of them (their boxes are joined), or
// { near: selector(s), place: "below" | "above" | "right" | "left", w?, h?, gap? } for a spot
// next to an element, which is how a missing piece is pointed at where it should be.
function side(v, file, at) {
  if (v == null) return { selectors: [], place: null };
  if (typeof v === "string" || Array.isArray(v)) return { selectors: selectorList(v), place: null };
  if (typeof v !== "object" || !v.near) fail(file, at, "a selector, a list of selectors, or { near, place }");
  if (!PLACES.includes(v.place ?? "below")) fail(file, `${at}.place`, `one of ${PLACES.join(", ")}`);
  return { selectors: selectorList(v.near), place: v.place ?? "below", w: v.w ?? null, h: v.h ?? null, gap: v.gap ?? 6 };
}

export function repoRoot(dir) {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return dir;
  }
}

export function loadSpec(file) {
  const abs = path.resolve(file);
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(abs, "utf8"));
  } catch (error) {
    throw new Error(`${file}: ${error.code === "ENOENT" ? "no such file" : error.message}`);
  }
  raw.design ??= {};
  const dir = path.dirname(abs);
  const root = repoRoot(dir);
  const rel = (p) => (p == null ? null : path.resolve(dir, p));
  const name = raw.name ?? path.basename(abs).replace(/\.json$/, "");

  if (!raw.design?.file && !(raw.states ?? []).every((s) => s.design?.file)) fail(file, "design.file", "an artboard is required, here or in each state's design.file");
  if (!Array.isArray(raw.states) || raw.states.length === 0) fail(file, "states", "at least one state is required");

  const viewport = raw.viewport ?? null;
  const states = raw.states.map((s, i) => {
    const where = `states[${i}]`;
    if (!s.id || !/^[\w-]+$/.test(s.id)) fail(file, `${where}.id`, "a short id (letters, digits, - or _) is required");
    if (!s.app?.path && !s.app?.url && !s.app?.file) fail(file, `${where}.app`, "path (on app.base), url or file is required");
    const marks = (s.marks ?? []).map((m, j) => {
      const at = `${where}.marks[${j}]`;
      if (!m.title) fail(file, `${at}.title`, "required");
      const type = m.type ?? "different";
      const status = m.status ?? "open";
      const shape = m.shape ?? "auto";
      if (!TYPES.includes(type)) fail(file, `${at}.type`, `one of ${TYPES.join(", ")}`);
      if (!STATUSES.includes(status)) fail(file, `${at}.status`, `one of ${STATUSES.join(", ")}`);
      if (!SHAPES.includes(shape)) fail(file, `${at}.shape`, `one of ${SHAPES.join(", ")}`);
      if (m.missing && !["design", "app"].includes(m.missing)) fail(file, `${at}.missing`, `"design" or "app"`);
      const design = side(m.design, file, `${at}.design`), app = side(m.app, file, `${at}.app`);
      if (!design.selectors.length && !app.selectors.length) fail(file, at, "needs a design or app selector");
      return { n: j + 1, title: m.title, note: m.note ?? "", type, status, shape, missing: m.missing ?? null, pad: m.pad ?? 10, design, app };
    });
    return {
      id: s.id,
      title: s.title ?? s.id,
      viewport: s.viewport ?? viewport,
      design: {
        file: rel(s.design?.file ?? raw.design.file),
        label: s.design?.label ?? (s.design?.file ? path.basename(s.design.file).replace(/\.dc\.html$/, "") : raw.design?.label ?? path.basename(raw.design.file)),
        props: s.design?.props ?? {},
        waitFor: s.design?.waitFor ?? null,
      },
      app: {
        path: s.app.path ?? null,
        url: s.app.url ?? (s.app.file ? pathToFileURL(rel(s.app.file)).href + (s.app.query ?? "") : null),
        clicks: selectorList(s.app.click),
        waitFor: s.app.waitFor ?? null,
        full: Boolean(s.app.full),
        colorScheme: s.app.colorScheme ?? "light",
        phone: Boolean(s.app.phone),
      },
      marks,
    };
  });

  const login = raw.app?.login ?? null;
  return {
    file: abs,
    dir,
    root,
    name,
    title: raw.title ?? name,
    out: path.join(path.resolve(root, raw.out ?? ".mockdiff"), name),
    design: {
      blobs: Object.fromEntries(Object.entries(raw.design.blobs ?? {}).map(([id, p]) => [id, rel(p)])),
    },
    app: {
      base: raw.app?.base ?? null,
      login: login && {
        command: login.command,
        cwd: login.cwd ? rel(login.cwd) : root,
        cookie: login.cookie ?? null,
      },
    },
    states,
  };
}
