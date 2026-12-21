// The hub: one page listing every spec mockdiff has run on this machine, across repositories
// and worktrees, with each state's board and open marks. Runs are recorded in
// ~/.mockdiff/runs.json (MOCKDIFF_HOME moves it); the page is rebuilt after every run and
// status change, and reads each spec again so its counts are never older than the spec.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSpec } from "./spec.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE = path.join(HERE, "ui", "hub.html");

export const hubHome = () => process.env.MOCKDIFF_HOME ?? path.join(os.homedir(), ".mockdiff");
const registryFile = () => path.join(hubHome(), "runs.json");
export const hubFile = () => path.join(hubHome(), "index.html");

function git(cwd, args) {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

// A worktree's folder is named after its branch or a hash; the project is the main checkout's name.
function project(root) {
  const common = git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  return common ? path.basename(path.dirname(common)) : path.basename(root);
}

function readRegistry() {
  try {
    return JSON.parse(fs.readFileSync(registryFile(), "utf8"));
  } catch {
    return { runs: {} };
  }
}

function writeRegistry(registry) {
  fs.mkdirSync(hubHome(), { recursive: true });
  fs.writeFileSync(registryFile(), JSON.stringify(registry, null, 2));
}

// Called at the end of a run. A run of some states keeps what earlier runs recorded for the rest.
export function recordRun(spec, report) {
  const registry = readRegistry();
  const prev = registry.runs[spec.file] ?? { states: {} };
  const now = new Date().toISOString();
  const states = { ...prev.states };
  for (const s of report.states) {
    const board = report.boards.find((b) => b.endsWith(`${spec.name}-${s.id}.png`)) ?? prev.states[s.id]?.board ?? null;
    states[s.id] = { ranAt: now, board, warnings: report.warnings.filter((w) => w.startsWith(`${s.id}:`)).length };
  }
  registry.runs[spec.file] = {
    spec: spec.file,
    root: spec.root,
    project: project(spec.root),
    branch: git(spec.root, ["branch", "--show-current"]) || null,
    html: report.html,
    ranAt: now,
    states,
  };
  writeRegistry(registry);
  return buildHub();
}

// Every spec in the registry, read fresh. Specs that are gone (a removed worktree) drop out.
export function hubData() {
  const registry = readRegistry();
  const specs = [];
  let pruned = false;
  for (const [file, run] of Object.entries(registry.runs)) {
    if (!fs.existsSync(file)) {
      delete registry.runs[file];
      pruned = true;
      continue;
    }
    let spec;
    try {
      spec = loadSpec(file);
    } catch (error) {
      specs.push({ ...run, title: path.basename(file), error: error.message, states: [] });
      continue;
    }
    specs.push({
      spec: file,
      specRel: path.relative(run.root, file),
      root: run.root,
      project: run.project,
      branch: run.branch,
      title: spec.title,
      html: fs.existsSync(run.html) ? run.html : null,
      ranAt: run.ranAt,
      states: spec.states.map((s) => {
        const seen = run.states[s.id];
        const count = (status) => s.marks.filter((m) => m.status === status).length;
        return {
          id: s.id,
          title: s.title,
          marks: s.marks.length,
          open: count("open"),
          fixed: count("fixed"),
          accepted: count("intended") + count("wontfix"),
          types: Object.fromEntries(["different", "missing", "extra", "bug"].map((t) => [t, s.marks.filter((m) => m.status === "open" && m.type === t).length])),
          ranAt: seen?.ranAt ?? null,
          board: seen?.board && fs.existsSync(seen.board) ? seen.board : null,
          warnings: seen?.warnings ?? 0,
        };
      }),
    });
  }
  if (pruned) writeRegistry(registry);
  specs.sort((a, b) => a.project.localeCompare(b.project) || (b.ranAt ?? "").localeCompare(a.ranAt ?? ""));
  return { generated: new Date().toISOString(), home: hubHome(), specs };
}

export function buildHub() {
  const data = hubData();
  const html = fs.readFileSync(TEMPLATE, "utf8").replace("/*HUB_DATA*/null", () => JSON.stringify(data).replace(/</g, "\\u003c"));
  fs.mkdirSync(hubHome(), { recursive: true });
  fs.writeFileSync(hubFile(), html);
  return { hub: hubFile(), specs: data.specs.length };
}
