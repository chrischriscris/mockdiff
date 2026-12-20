// Renders a Claude Design artboard (.dc.html) to static HTML without the canvas runtime.
//
// An artboard is <x-dc> markup with an optional <helmet> (fonts, styles), {{ expr }} holes,
// <sc-if value="{{ expr }}"> and <sc-for list="{{ expr }}" as="name"> blocks, and a
// <script type="text/x-dc"> holding `class Component extends DCLogic { renderVals() {…} }`.
// Its data-props attribute declares the props (with defaults) and $preview, the canvas size.
// Rendering = renderVals() for the given props, then the template evaluated against it.
import fs from "node:fs";
import path from "node:path";

const TRANSPARENT = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

export function parseArtboard(source) {
  const xdc = source.match(/<x-dc>([\s\S]*?)<\/x-dc>/);
  if (!xdc) throw new Error("not a Claude Design artboard: no <x-dc> element");
  const helmetMatch = xdc[1].match(/<helmet>([\s\S]*?)<\/helmet>/);
  const helmet = helmetMatch ? helmetMatch[1] : "";
  const template = helmetMatch ? xdc[1].slice(helmetMatch.index + helmetMatch[0].length) : xdc[1];
  const script = source.match(/<script type="text\/x-dc"([^>]*)>([\s\S]*?)<\/script>/);
  const propsAttr = script?.[1].match(/data-props='([^']*)'/);
  const schema = propsAttr ? JSON.parse(propsAttr[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&")) : {};
  const { $preview, ...props } = schema;
  const defaults = Object.fromEntries(Object.entries(props).map(([k, v]) => [k, v?.default]));
  return { helmet, template, code: script?.[2] ?? "", props, defaults, preview: $preview ?? null };
}

class DCLogic {
  constructor(props) {
    this.props = props;
    this.state = {};
  }
  setState() {}
}

export function componentValues(code, props) {
  if (!code.trim()) return {};
  const Component = new Function("DCLogic", `${code}\nreturn typeof Component === "undefined" ? null : Component;`)(DCLogic);
  if (!Component) throw new Error("the artboard's script defines no Component class");
  const instance = new Component(props);
  return typeof instance.renderVals === "function" ? (instance.renderVals() ?? {}) : {};
}

const IDENT = /^[A-Za-z_$][\w$]*$/;

export function evaluate(expr, scope) {
  const keys = Object.keys(scope).filter((k) => IDENT.test(k));
  try {
    return new Function(...keys, `return (${expr});`)(...keys.map((k) => scope[k]));
  } catch (error) {
    throw new Error(`{{ ${expr} }}: ${error.message}`);
  }
}

const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function fill(text, scope) {
  return text.replace(/\{\{\s*([\s\S]*?)\s*\}\}/g, (_, expr) => {
    const value = evaluate(expr, scope);
    return typeof value === "function" || value == null || value === false ? "" : escape(String(value));
  });
}

// The close tag matching the open tag at `start`, counting nested tags of the same name.
function block(text, tag, start) {
  const openEnd = text.indexOf(">", start) + 1;
  const re = new RegExp(`<${tag}\\b|</${tag}>`, "g");
  re.lastIndex = openEnd;
  let depth = 1;
  for (let m; (m = re.exec(text)); ) {
    depth += m[0].startsWith("</") ? -1 : 1;
    if (depth === 0) return { attrs: text.slice(start, openEnd), body: text.slice(openEnd, m.index), end: m.index + m[0].length };
  }
  throw new Error(`unclosed <${tag}>`);
}

const attr = (attrs, name) => attrs.match(new RegExp(`\\b${name}="\\{\\{\\s*([\\s\\S]*?)\\s*\\}\\}"`))?.[1];

const camel = (k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

// <dc-import name="App7" screen="invoices" dark="{{ false }}"> renders App7.dc.html with those
// props. Plain attributes are strings, {{ }} ones are evaluated; hint-* attributes are the
// canvas's own and are ignored.
function importProps(attrs, scope) {
  const props = {};
  for (const [, key, value] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) {
    if (key === "name" || key.startsWith("hint-")) continue;
    const expr = value.match(/^\{\{\s*([\s\S]*?)\s*\}\}$/);
    props[camel(key)] = expr ? evaluate(expr[1], scope) : value;
  }
  return props;
}

export function renderTemplate(text, scope, ctx = null) {
  let out = "";
  for (;;) {
    const m = /<(sc-if|sc-for|dc-import)\b/.exec(text);
    if (!m) return out + fill(text, scope);
    out += fill(text.slice(0, m.index), scope);
    if (m[1] === "dc-import") {
      const tag = text.slice(m.index).match(/^<dc-import\b([^>]*?)\/?>(\s*<\/dc-import>)?/);
      const name = tag[1].match(/\bname="([^"]+)"/)?.[1];
      if (!ctx?.load) throw new Error(`<dc-import name="${name}">: imports need the artboard's folder`);
      out += renderComponent(ctx.load(name), importProps(tag[1], scope), ctx, name);
      text = text.slice(m.index + tag[0].length);
      continue;
    }
    const b = block(text, m[1], m.index);
    if (m[1] === "sc-if") {
      if (evaluate(attr(b.attrs, "value") ?? "false", scope)) out += renderTemplate(b.body, scope, ctx);
    } else {
      const list = evaluate(attr(b.attrs, "list") ?? "[]", scope) ?? [];
      const as = b.attrs.match(/\bas="(\w+)"/)?.[1] ?? "item";
      for (const item of list) out += renderTemplate(b.body, { ...scope, [as]: item }, ctx);
    }
    text = text.slice(b.end);
  }
}

// One component's markup for the given props; its helmet goes into ctx.helmets once.
function renderComponent(source, props, ctx, name = "artboard") {
  const art = parseArtboard(source);
  if (ctx.depth > 8) throw new Error(`<dc-import name="${name}">: imports nest too deep`);
  if (!ctx.helmets.includes(art.helmet)) ctx.helmets.push(art.helmet);
  const values = componentValues(art.code, { ...art.defaults, ...props });
  ctx.depth++;
  try {
    return renderTemplate(art.template, values, ctx);
  } finally {
    ctx.depth--;
  }
}

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".gif": "image/gif" };

// Canvas uploads are served from /_blob/<id>, which only the canvas has. `blobs` maps an id to
// a local file; the rest become transparent images of the same box, listed in `missingBlobs`.
function inlineBlobs(html, blobs) {
  const missingBlobs = new Set();
  const out = html.replace(/(["'(])\/_blob\/([0-9a-f]+)/g, (_, quote, id) => {
    const file = blobs[id];
    if (!file) {
      missingBlobs.add(id);
      return quote + TRANSPARENT;
    }
    const mime = MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream";
    return `${quote}data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
  });
  return { html: out, missingBlobs: [...missingBlobs] };
}

// `dir` is the artboard's folder, where <dc-import name="X"> finds X.dc.html.
export function renderArtboard(source, { props = {}, blobs = {}, dir = null } = {}) {
  const art = parseArtboard(source);
  const merged = { ...art.defaults, ...props };
  const ctx = {
    helmets: [],
    depth: 0,
    load: dir && ((name) => {
      const file = path.join(dir, `${name}.dc.html`);
      if (!fs.existsSync(file)) throw new Error(`<dc-import name="${name}">: no ${name}.dc.html next to the artboard`);
      return fs.readFileSync(file, "utf8");
    }),
  };
  const body = renderComponent(source, merged, ctx);
  const page = `<!doctype html><html><head><meta charset="utf-8">${ctx.helmets.join("\n")}<style>html,body{margin:0}</style></head><body>${body}</body></html>`;
  const { html, missingBlobs } = inlineBlobs(page, blobs);
  return { html, props: merged, preview: art.preview, missingBlobs };
}
