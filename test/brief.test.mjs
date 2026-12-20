import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { routeFile, styleDiff } from "../src/brief.mjs";

const el = (tag, styles, textStyles) => ({ tag, styles: { borderTopStyle: "none", ...styles }, textStyles });

describe("styleDiff", () => {
  test("compares type from the elements holding the text", () => {
    const rows = styleDiff(el("span", { fontWeight: "700", paddingTop: "0px" }), el("td", { fontWeight: "400", paddingTop: "12px" }, { fontWeight: "400" }));
    expect(rows.map((r) => r.prop)).toEqual(["fontWeight"]);
  });
  test("compares box styles between elements of the same kind", () => {
    const rows = styleDiff(el("button", { backgroundColor: "#191919" }), el("button", { backgroundColor: "transparent" }));
    expect(rows).toEqual([{ prop: "backgroundColor", name: "background", design: "#191919", app: "transparent" }]);
  });
});

describe("routeFile", () => {
  test("finds the page under groups and dynamic segments", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mockdiff-"));
    const page = path.join(root, "app/[locale]/(routes)/invoices/[invoiceId]/page.tsx");
    fs.mkdirSync(path.dirname(page), { recursive: true });
    fs.writeFileSync(page, "");
    fs.mkdirSync(path.join(root, "app/[locale]/(routes)/invoices/new"), { recursive: true });
    fs.writeFileSync(path.join(root, "app/[locale]/(routes)/invoices/new/page.tsx"), "");
    expect(routeFile(root, "/en/invoices/abc-123")).toBe("app/[locale]/(routes)/invoices/[invoiceId]/page.tsx");
    expect(routeFile(root, "/en/invoices/new")).toBe("app/[locale]/(routes)/invoices/new/page.tsx");
    expect(routeFile(root, "/en/nothing")).toBe(null);
  });
});
