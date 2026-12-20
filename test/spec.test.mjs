import { describe, expect, test } from "bun:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSpec } from "../src/spec.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("loadSpec", () => {
  test("the checkout example loads, with local app files as file URLs", () => {
    const spec = loadSpec(path.join(root, "examples/checkout/mockdiff/checkout.json"));
    expect(spec.states.map((s) => s.id)).toEqual(["cart", "paid"]);
    const [cart, paid] = spec.states;
    expect(fileURLToPath(cart.app.url)).toBe(path.join(root, "examples/checkout/app/index.html"));
    expect(cart.marks).toHaveLength(8);
    expect(cart.marks[3].missing).toBe("app");
    expect(paid.app.clicks).toEqual(["role=button[name=/^Pay/]"]);
  });
});
