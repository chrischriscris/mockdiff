import { describe, expect, test } from "bun:test";
import { parseArtboard, renderArtboard, renderTemplate } from "../src/dc.mjs";

const artboard = (template, code, props = {}) => `<!doctype html><html><body>
<x-dc><helmet><style>.x{color:red}</style></helmet>${template}</x-dc>
<script type="text/x-dc" data-dc-script data-props='${JSON.stringify(props)}'>${code}</script></body></html>`;

describe("renderTemplate", () => {
  test("fills holes and escapes them", () => {
    expect(renderTemplate("<b>{{ a }}</b> {{ b + 1 }}", { a: "<x>", b: 1 })).toBe("<b>&lt;x&gt;</b> 2");
  });
  test("drops functions, null and false", () => {
    expect(renderTemplate("[{{ f }}][{{ n }}][{{ no }}]", { f: () => 1, n: null, no: false })).toBe("[][][]");
  });
  test("sc-if and nested sc-for", () => {
    const tpl = `<sc-if value="{{ show }}"><ul><sc-for list="{{ groups }}" as="g"><li>{{ g.name }}:<sc-for list="{{ g.items }}" as="i">{{ i }}</sc-for></li></sc-for></ul></sc-if><sc-if value="{{ !show }}">hidden</sc-if>`;
    const out = renderTemplate(tpl, { show: true, groups: [{ name: "a", items: [1, 2] }, { name: "b", items: [] }] });
    expect(out).toBe("<ul><li>a:12</li><li>b:</li></ul>");
  });
  test("nested sc-if of the same tag", () => {
    const tpl = `<sc-if value="{{ a }}">A<sc-if value="{{ b }}">B</sc-if>C</sc-if>D`;
    expect(renderTemplate(tpl, { a: true, b: false })).toBe("ACD");
    expect(renderTemplate(tpl, { a: false, b: true })).toBe("D");
  });
});

describe("renderArtboard", () => {
  const code = `class Component extends DCLogic { renderVals() { return { title: this.props.variant === "sent" ? "Sent" : "Draft" }; } }`;
  const props = { variant: { editor: "enum", options: ["draft", "sent"], default: "draft" }, $preview: { width: 800, height: 600 } };

  test("reads defaults and the preview size", () => {
    const art = parseArtboard(artboard("<h1>{{ title }}</h1>", code, props));
    expect(art.defaults).toEqual({ variant: "draft" });
    expect(art.preview).toEqual({ width: 800, height: 600 });
  });
  test("renders with defaults and with given props, keeping the helmet", () => {
    const src = artboard("<h1>{{ title }}</h1>", code, props);
    expect(renderArtboard(src).html).toContain("<h1>Draft</h1>");
    const sent = renderArtboard(src, { props: { variant: "sent" } });
    expect(sent.html).toContain("<h1>Sent</h1>");
    expect(sent.html).toContain(".x{color:red}");
  });
  test("canvas blobs without a local file become empty images", () => {
    const out = renderArtboard(artboard('<img src="/_blob/abc123">', code, props));
    expect(out.missingBlobs).toEqual(["abc123"]);
    expect(out.html).toContain('src="data:image/gif;base64,');
  });
  test("refuses a file that isn't an artboard", () => {
    expect(() => renderArtboard("<html></html>")).toThrow(/no <x-dc>/);
  });
});
