#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadChromium, settle } from "../src/browser.mjs";
import { renderArtboard } from "../src/dc.mjs";
import { brief, briefMarkdown } from "../src/brief.mjs";
import { resolveSpec } from "../src/find.mjs";
import { buildHub, recordRun } from "../src/hub.mjs";
import { run } from "../src/run.mjs";
import { STATUSES, loadSpec } from "../src/spec.mjs";

const HELP = `mockdiff: where a built page drifts from its design.

  mockdiff run [spec.json] [STATE]... [--base URL] [--cookie VALUE] [--no-png] [--open]
      render each state's design, screenshot its app page, ring every mark on both sides,
      and write a viewer (index.html), one PNG board per state and report.json
  mockdiff brief [spec.json] STATE N [--json]
      everything needed to fix mark N of STATE: the note, close-up crops of both sides, the
      styles that differ, where the code probably is, and how to check the fix
  mockdiff status [spec.json] STATE N open|fixed|intended|wontfix
      record a mark's status in the spec

  The spec can be left out when exactly one spec in this repository (a .json file in a folder
  named mockdiff, or *.mockdiff.json) has the state: mockdiff brief list 7
  mockdiff hub [--open]
      rebuild ~/.mockdiff/index.html, the page listing every spec run on this machine (every
      run and status change rebuilds it too; MOCKDIFF_HOME moves it)
  mockdiff render <artboard.dc.html> [--props JSON] [--width PX --height PX] [--out DIR]
      render a Claude Design artboard to static HTML and a PNG, nothing else

  --base URL     the app's origin, for states given as paths (else app.base or MOCKDIFF_BASE)
  --cookie V     session cookie value instead of running app.login.command
  --state ID     only this state (repeatable)
  --no-png       skip the PNG boards
  --open         open the viewer when done

Output is JSON on stdout; the exit code is 1 when a mark wasn't found or a page misbehaved.`;

const argv = process.argv.slice(2);
const flags = { state: [] };
const positional = [];
const VALUE = new Set(["base", "cookie", "state", "props", "width", "height", "out"]);
for (let i = 0; i < argv.length; i++) {
  const m = argv[i].match(/^--([\w-]+)(?:=(.*))?$/);
  if (!m) {
    positional.push(argv[i]);
    continue;
  }
  const [, name, inline] = m;
  if (VALUE.has(name)) {
    const value = inline ?? argv[++i];
    if (value === undefined) die(`--${name} needs a value`);
    if (name === "state") flags.state.push(value);
    else flags[name] = value;
  } else flags[name] = true;
}

function die(message) {
  console.error(`mockdiff: ${message}`);
  process.exit(2);
}

const open = (file) => spawn(process.platform === "darwin" ? "open" : "xdg-open", [file], { stdio: "ignore", detached: true }).unref();

const [command, target] = positional;
try {
  if (!command || flags.help || flags.h || command === "help") {
    console.log(HELP);
  } else if (command === "run") {
    if (!target) die("run needs a spec file or a state; see mockdiff --help");
    const { file, rest } = resolveSpec(positional.slice(1));
    const spec = loadSpec(file);
    const only = [...flags.state, ...rest];
    const report = await run(spec, {
      base: flags.base,
      cookie: flags.cookie,
      only: only.length ? only : null,
      boards: !flags["no-png"],
    });
    report.hub = recordRun(spec, report).hub;
    console.log(JSON.stringify(report, null, 2));
    if (flags.open) open(report.html);
    process.exitCode = report.ok ? 0 : 1;
  } else if (command === "brief") {
    const { file, rest } = resolveSpec(positional.slice(1));
    const [stateId, n] = rest;
    if (!stateId || !Number(n)) die("brief needs a state and a mark number: mockdiff brief list 7");
    const spec = loadSpec(file);
    const b = await brief(spec, stateId, Number(n));
    const specArg = path.relative(process.cwd(), spec.file);
    console.log(flags.json ? JSON.stringify(b, null, 2) : briefMarkdown(b, specArg));
  } else if (command === "status") {
    const { file, rest } = resolveSpec(positional.slice(1));
    const [stateId, n, status] = rest;
    if (!stateId || !Number(n) || !STATUSES.includes(status)) die(`status needs a state, a mark number and one of ${STATUSES.join(", ")}`);
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    const state = raw.states.find((s) => s.id === stateId);
    const mark = state?.marks?.[Number(n) - 1];
    if (!mark) die(`${stateId} has no mark ${n}`);
    const was = mark.status ?? "open";
    if (status === "open") delete mark.status;
    else mark.status = status;
    fs.writeFileSync(file, JSON.stringify(raw, null, 2) + "\n");
    buildHub();
    console.log(JSON.stringify({ ok: true, spec: path.relative(process.cwd(), file), state: stateId, n: Number(n), title: mark.title, was, now: status }));
  } else if (command === "hub") {
    const hub = buildHub();
    console.log(JSON.stringify({ ok: true, ...hub }));
    if (flags.open) open(hub.hub);
  } else if (command === "render") {
    if (!target) die("render needs an artboard file");
    const props = flags.props ? JSON.parse(flags.props) : {};
    const art = renderArtboard(fs.readFileSync(target, "utf8"), { props, dir: path.dirname(path.resolve(target)) });
    const out = path.resolve(flags.out ?? ".");
    fs.mkdirSync(out, { recursive: true });
    const name = path.basename(target).replace(/\.dc\.html$|\.html$/, "") + (Object.keys(props).length ? "-" + Object.values(props).join("-") : "");
    const html = path.join(out, `${name}.html`);
    fs.writeFileSync(html, art.html);
    const viewport = {
      width: Number(flags.width ?? art.preview?.width ?? 1440),
      height: Number(flags.height ?? art.preview?.height ?? 900),
    };
    const browser = await loadChromium(process.cwd()).launch();
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
    await page.goto(pathToFileURL(html).href);
    await settle(page, 500);
    const png = path.join(out, `${name}.png`);
    await page.screenshot({ path: png, fullPage: true });
    await browser.close();
    console.log(JSON.stringify({ ok: true, html, png, props: art.props, viewport, missingBlobs: art.missingBlobs }, null, 2));
  } else {
    die(`unknown command ${command}; see mockdiff --help`);
  }
} catch (error) {
  die(error.message);
}
