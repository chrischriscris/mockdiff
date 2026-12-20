# mockdiff

Where a built page drifts from its design.

mockdiff renders a design artboard and the matching page of the running app side by side, rings every difference you've named on both, and writes a viewer that lets you walk through them. It also writes one PNG board per state for a PR.

Marks point at elements, not pixels: each one names what it's about on each side ("the action buttons", "the totals"), and mockdiff measures where that is on every run. When a layout shifts, the rings follow; when a selector stops matching, the run says so.

## Use

Requires Node 20+. Playwright comes from the project being checked when it has it, else from mockdiff's own dependency (`npx playwright install chromium` once).

```sh
mockdiff run docs/design/mockdiff/invoice-editor.json        # everything
mockdiff run spec.json --state draft --open                 # one state, then open the viewer
mockdiff brief list 7                                       # what an agent needs to fix mark 7 of "list"
mockdiff status list 7 fixed                                # record it
mockdiff run spec.json --base http://localhost:3005         # another instance of the app
mockdiff render Artboard.dc.html --props '{"variant":"sent"}' # just the design, as HTML + PNG
```

A run prints JSON (where the viewer and boards are, what each mark matched, and any problems) and exits 1 when a mark matched nothing or the page misbehaved (redirected, 4xx).

Output, under the spec's `out` folder:

| File | |
| --- | --- |
| `index.html` | The viewer, self-contained: open it, or attach it |
| `<name>-<state>.png` | One board per state: both sides, rings and the legend. For PRs |
| `report.json` | What the run printed |
| `<state>/design.png`, `app.png` | The raw screenshots |
| `<state>/design.html` | The rendered artboard |
| `<state>/design.outline.json`, `app.outline.json` | Every heading, control and text on each side with its box and a selector, for writing marks |

## Handing a mark to an agent

Every mark in the viewer has a copy button, and each view has **Copy open for an agent**. What's copied is a short message to paste into any agent's thread:

```
Fix mockdiff mark list #7, "Client cell" (Invoices · List, page /en/invoices).
Design: bold client name with a grey job line under it ("Heating repair"). App: the client name only, regular weight.
Run `mockdiff brief docs/design/mockdiff/invoices.json list 7` first: it has close-ups of the design and the app, …
```

`mockdiff brief list 7` is the rest of what the agent needs, from the last run:

- the note, the app page and the design board;
- the page file serving the route (Next.js app router) and the parts it imports;
- close-up crops of both sides with the mark drawn, to look at before changing anything;
- the styles that differ between the two elements (font, size, weight, color, background, border, padding, radius, shadow), type read from the element holding the words;
- where the app's words appear in the code, directly or through a translation key;
- when it's done: the run passes, the new crop matches, and `mockdiff status list 7 fixed` records it.

The spec can be left out of `run`, `brief` and `status` when exactly one spec in the repository (a .json file in a folder named `mockdiff`, or `*.mockdiff.json`) has that state. Mark numbers are per view, so a request always names both: "fix list 7".

## The viewer

- **Side by side**, **Slider** (drag a line between design and app) and **Overlay** (fade one into the other, or show their difference).
- Hover a mark for its note; its twin on the other side lights up.
- Click a mark, or its line in the legend, to zoom both sides to it. `j` / `k` step through, `esc` zooms back out.
- **All** / **Open** hides what's been fixed or accepted.
- Light and dark (`t`), and a single column at phone width.
- The URL keeps the state, view and selected mark, so a link opens where you were.

## The spec

One JSON file per page. Paths are relative to the spec, except `out`, which is relative to its repository.

```jsonc
{
  "title": "Invoice editor",
  "out": ".run/mockdiff",
  "viewport": { "width": 1440, "height": 1320 },     // else the artboard's own size
  "design": {
    "file": "artboards/InvoiceEditor.dc.html",       // a Claude Design artboard
    "label": "Final design · InvoiceEditor",
    "blobs": { "14194e87…": "../../public/logo.svg" } // canvas uploads, which only the canvas serves
  },
  "app": {
    "base": "http://localhost:3000",                  // --base or MOCKDIFF_BASE override it
    "login": { "command": "scripts/fw login", "cookie": "fw-session" }
  },
  "states": [
    {
      "id": "draft",
      "title": "Draft invoice",
      "design": { "props": { "variant": "draft" } },
      "app": { "path": "/en/invoices/328af939-…", "click": [], "waitFor": null, "full": false },
      "marks": [ … ]
    }
  ]
}
```

`app.login.command` runs from the repository root and prints either JSON with a `cookie` field (and `cookieName`) or the bare cookie value. `--cookie VALUE` skips it.

### Marks

```jsonc
{
  "title": "Numbering picker",
  "note": "Design: a picker showing the prefix with a chevron. App: a plain \"Default\" box.",
  "type": "different",          // different · missing · extra · bug
  "status": "open",             // open · fixed · intended · wontfix
  "design": "button:has-text(\"INV-\")",
  "app": "main >> text=\"Default\""
}
```

- A side is a Playwright selector, or a list of them (the ring goes around all of them together). Prefer roles and text: `role=button[name="Add line"]`, `text="Subtotal"`, `text=/^Quote Q-12/`. The outline files list candidates.
- On the app side, don't select by data: a client's name, an invoice number or an amount changes with the database and with the fix itself (a cell's accessible name grows when a line is added under the name). Select by structure instead: `role=row >> nth=1 >> role=cell >> nth=1` is the first row's second cell, and the outline files give that form as `cell` for everything in a table. The design's data never changes, so text is fine there.
- Leave a side out when the thing only exists on the other one; the legend says "Only in the design".
- For something missing, point at where it should be: `"missing": "app"` with `"app": { "near": "text=\"412 Maple St…\"", "place": "below", "w": 110 }` draws a dashed ring with *missing* in that spot. `place` is `below`, `above`, `right` or `left`; `w`, `h` and `gap` size it.
- The shape is a ring around something small and a rounded box around a large area; `"shape": "ring"` or `"box"` forces one. `"pad"` sets the space around the element (10 by default).
- Marks are numbered in the order they're listed. Marked `fixed`, they stay in the spec as a record and drop off the board, which lists them on one line underneath.

### Design artboards

mockdiff renders Claude Design `.dc.html` artboards without the canvas: it runs the artboard's `renderVals()` for the state's `props` (on top of the defaults the artboard declares) and evaluates its `{{ }}`, `<sc-if>` and `<sc-for>` template. Interactive state (`setState`) is ignored: what renders is each prop combination's first frame. Save the artboard next to the spec, so a run doesn't depend on the canvas and a change to the design shows up in review.

## Not yet

- Suggested marks: compare labels, headings, fields and styles on both sides and propose differences to accept or dismiss.
- Re-check: say on each run which marks' styles now match, so a fix can be confirmed without looking.
- Arrows ("this moved from here to there") and drawing marks in the viewer.
- Dark and phone captures of the app as part of one state.
- Fetching the artboard from the canvas instead of a saved copy.
