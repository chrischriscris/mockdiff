# mockdiff for agents

mockdiff compares a design with the built app. A **spec** (JSON) lists the **states** (screens), and each state lists **marks**: one difference each, named by a selector on each side. Marks are numbered per state, so a mark is always "STATE N", for example `cart 6`.

There are two jobs: fixing a mark, and writing the marks for a page.

## Fix a mark

You were given something like "Fix mockdiff mark cart #6" or "fix list 7".

1. **Read the brief:** `mockdiff brief cart 6`. Add the spec path first if more than one spec has a state with that id. The brief has the note, the app page, the design file, close-up crops of both sides, the styles that differ, and where the code probably is.
2. **Look at both crops** before you change anything. The paths are under *Close-ups*. The note is a summary; the crops are what has to match.
3. **Change only what this mark is about.** Styles listed as differing *across the whole page* (usually the font or text colour) belong to the page, not to this mark. Data is allowed to differ, such as names, amounts or dates.
4. **Check:**
   - `mockdiff run <spec> --state cart` exits 0.
   - `mockdiff brief cart 6` again shows an app crop that matches the design crop.
5. **Record it** with `mockdiff status cart 6 fixed`. If the difference turns out to be on purpose, use `intended` instead, and say why.

If the run needs a signed-in app, the spec's `app.login.command` does that. Use `--cookie VALUE` if you already have a session, and `--base URL` if the app runs on another port.

## Write the marks for a page

1. **Add a state with no marks** to the spec ([format](docs/spec.md)): the design file and props, the app path, and any clicks needed to reach the screen.
2. **Run it:** `mockdiff run <spec> --state ID --no-png`. Then open `<out>/<spec>/ID/design.png` and `app.png` and compare them yourself.
3. **Pick selectors from the outlines.** `ID/design.outline.json` and `ID/app.outline.json` list every heading, control and piece of text with a suggested `selector` and its box. For anything inside a table, there is also a position-based `cell` selector.
4. **Write one mark per difference.**
   - `title`: a few words.
   - `note`: says what each side does, as "Design: … App: …".
   - `type`: `different`, `missing`, `extra` or `bug`.
   - Selectors for both sides.
5. **Run again until the output has no `warnings`.** A warning means a selector matched nothing or the page misbehaved. Then open the viewer (`index.html`) or a board PNG and check that every shape sits on the right thing.

Selectors that last:
- On the app side, select by role, label or position, never by data. Use `role=row >> nth=1 >> role=cell >> nth=1`, not `role=cell[name="Cedar Grove HOA"]`.
- Inputs don't match `text=`. Use `role=textbox[name="…"]`.
- When the same text appears more than once, scope it: `main >> text="Total"`, or `>> nth=0`.
- For something the app lacks, use `"missing": "app"` with a `near` placement, so the shape shows where it should go.

## What a run returns

`mockdiff run` prints JSON and also writes it to `<out>/<spec>/report.json`:

```jsonc
{
  "ok": true,                         // false: a selector matched nothing, or a page redirected or failed
  "html": ".../index.html",           // the viewer
  "boards": [".../checkout-cart.png"],
  "states": [{ "id": "cart", "url": "...", "marks": [{ "n": 1, "title": "Heading", "design": 1, "app": 1 }] }],
  "warnings": [],                     // things to fix in the spec or the app
  "notices": [],                      // things that don't fail the run, such as design images with no local copy
  "hub": "~/.mockdiff/index.html"
}
```

`hub` is the path of the machine-wide hub page, which every run and `status` change rebuilds. Tests and scripts can set `MOCKDIFF_HOME` to keep it elsewhere.

In `marks`, `design` and `app` count the elements each selector matched. The exit codes:
- `0`: everything was found.
- `1`: there are warnings.
- `2`: bad arguments or a bad spec.

## Try it here

This repository has a worked example: [`examples/checkout`](examples/checkout). It has a design, a built page with eight deliberate differences, and a spec that marks them.

```sh
bin/mockdiff.mjs run examples/checkout/mockdiff/checkout.json
bin/mockdiff.mjs brief cart 6
```

## Working on mockdiff itself

- Run the tests with `bun test`.
- The code:
  - `src/run.mjs` captures both sides and places the marks.
  - `src/dc.mjs` renders the artboards.
  - `src/brief.mjs` writes the briefs.
  - `src/ui/viewer.html` is the viewer, one file with no dependencies.
  - `src/hub.mjs` and `src/ui/hub.html` make the hub.
- To remake the README pictures, run `MOCKDIFF_HOME=.mockdiff/hub bin/mockdiff.mjs run examples/checkout/mockdiff/checkout.json`, then `node docs/shots.mjs`.
