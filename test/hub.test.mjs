import { afterAll, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSpec } from "../src/spec.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "mockdiff-hub-"));
process.env.MOCKDIFF_HOME = home;
const { hubData, recordRun } = await import("../src/hub.mjs");
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

describe("hub", () => {
  const spec = loadSpec(path.join(root, "examples/checkout/mockdiff/checkout.json"));
  const report = (ids) => ({ html: path.join(home, "index-of-run.html"), boards: [], warnings: ["cart: x matched nothing"], states: ids.map((id) => ({ id })) });

  test("a run is recorded with counts read from the spec, and the page is written", () => {
    const { hub } = recordRun(spec, report(["cart"]));
    expect(fs.readFileSync(hub, "utf8")).toContain('"title":"Checkout"');
    const [entry] = hubData().specs;
    expect(entry.project).toBe("mockdiff");
    const cart = entry.states.find((s) => s.id === "cart");
    expect(cart).toMatchObject({ marks: 8, open: 8, warnings: 1 });
    expect(cart.types).toMatchObject({ different: 4, missing: 3, bug: 1 });
    expect(entry.states.find((s) => s.id === "paid").ranAt).toBeNull();
  });

  test("a later run of one state keeps the others", () => {
    recordRun(spec, report(["paid"]));
    const [entry] = hubData().specs;
    expect(entry.states.every((s) => s.ranAt)).toBe(true);
  });

  test("specs that no longer exist drop out", () => {
    const file = path.join(home, "runs.json");
    const reg = JSON.parse(fs.readFileSync(file, "utf8"));
    reg.runs["/gone/mockdiff/x.json"] = { ...Object.values(reg.runs)[0], spec: "/gone/mockdiff/x.json" };
    fs.writeFileSync(file, JSON.stringify(reg));
    expect(hubData().specs).toHaveLength(1);
    expect(Object.keys(JSON.parse(fs.readFileSync(file, "utf8")).runs)).toHaveLength(1);
  });
});
