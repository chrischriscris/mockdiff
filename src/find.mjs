// `mockdiff brief list 7` without naming the spec: find the spec in this repository whose states
// include that id. Specs live in a folder named mockdiff, or are named *.mockdiff.json.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { repoRoot } from "./spec.mjs";

export function findSpecs(cwd = process.cwd()) {
  const root = repoRoot(cwd);
  let files = [];
  try {
    files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "*.json"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .split("\n")
      .filter((f) => /(^|\/)mockdiff\/[^/]+\.json$|\.mockdiff\.json$/.test(f));
  } catch {}
  return files
    .map((f) => path.join(root, f))
    .filter((f) => {
      try {
        return Array.isArray(JSON.parse(fs.readFileSync(f, "utf8")).states);
      } catch {
        return false;
      }
    });
}

// Resolves [spec] state into a spec file: an explicit .json first argument, else the one spec
// that has the state.
export function resolveSpec(args) {
  if (args[0]?.endsWith(".json")) return { file: args[0], rest: args.slice(1) };
  const stateId = args[0];
  const specs = findSpecs();
  const having = specs.filter((f) => JSON.parse(fs.readFileSync(f, "utf8")).states.some((s) => s.id === stateId));
  const rel = (f) => path.relative(process.cwd(), f);
  if (having.length === 1) return { file: having[0], rest: args };
  if (having.length > 1) throw new Error(`more than one spec has a state "${stateId}": ${having.map(rel).join(", ")}; name the spec first`);
  const ids = specs.flatMap((f) => JSON.parse(fs.readFileSync(f, "utf8")).states.map((s) => s.id));
  throw new Error(specs.length ? `no spec here has a state "${stateId}"; states: ${ids.join(", ")}` : "no mockdiff spec found in this repository; name the spec file first");
}
