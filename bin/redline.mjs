#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadChromium, settle } from "../src/browser.mjs";
import { renderArtboard } from "../src/dc.mjs";
import { run } from "../src/run.mjs";
import { loadSpec } from "../src/spec.mjs";

const HELP = `redline: where a built page drifts from its design.

  redline run <spec.json> [--state ID]... [--base URL] [--cookie VALUE] [--no-png] [--open]
      render each state's design, screenshot its app page, ring every mark on both sides,
      and write a viewer (index.html), one PNG board per state and report.json
  redline render <artboard.dc.html> [--props JSON] [--width PX --height PX] [--out DIR]
      render a Claude Design artboard to static HTML and a PNG, nothing else

  --base URL     the app's origin, for states given as paths (else app.base or REDLINE_BASE)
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
  console.error(`redline: ${message}`);
  process.exit(2);
}

const open = (file) => spawn(process.platform === "darwin" ? "open" : "xdg-open", [file], { stdio: "ignore", detached: true }).unref();

const [command, target] = positional;
try {
  if (!command || flags.help || flags.h || command === "help") {
    console.log(HELP);
  } else if (command === "run") {
    if (!target) die("run needs a spec file; see redline --help");
    const spec = loadSpec(target);
    const report = await run(spec, {
      base: flags.base,
      cookie: flags.cookie,
      only: flags.state.length ? flags.state : null,
      boards: !flags["no-png"],
    });
    console.log(JSON.stringify(report, null, 2));
    if (flags.open) open(report.html);
    process.exitCode = report.ok ? 0 : 1;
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
    die(`unknown command ${command}; see redline --help`);
  }
} catch (error) {
  die(error.message);
}
