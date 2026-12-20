# The spec format

Each page gets one JSON file. mockdiff finds specs on its own when they sit in a folder named `mockdiff/` or end in `.mockdiff.json`. Paths in a spec are relative to the spec file. The one exception is `out`, which is relative to the repository.

```jsonc
{
  "title": "Invoices",                               // shown in the viewer and on the boards
  "out": ".run/mockdiff",                            // default .mockdiff; one folder per spec inside it
  "viewport": { "width": 1440, "height": 900 },      // default: the artboard's own size, else 1440×900

  "design": {
    "file": "artboards/Invoices.dc.html",            // a Claude Design artboard, or any HTML file
    "label": "Final design · Invoices",              // shown over the design side
    "blobs": { "14194e87…": "../../public/logo.svg" } // canvas uploads (/_blob/<id>), which only the canvas serves
  },

  "app": {
    "base": "http://localhost:3000",                 // for states given as paths; --base or MOCKDIFF_BASE override it
    "login": { "command": "scripts/dev login", "cookie": "session" }
  },

  "states": [ … ]
}
```

## Signing in

`app.login.command` runs from the repository root. It must print either a JSON object with a `cookie` field (and optionally `cookieName`), or the bare cookie value. mockdiff sets that cookie on the app's origin before it opens each page. To skip the command, pass `--cookie VALUE`.

## States

A state is one screen to compare: a design and the app page that should match it.

```jsonc
{
  "id": "draft",                          // what you type: mockdiff brief draft 3
  "title": "Draft invoice",
  "viewport": { "width": 390, "height": 844 },          // optional, per state

  "design": {
    "file": "artboards/InvoiceEditor.dc.html",          // optional: another design file for this state
    "props": { "variant": "draft" },                    // artboard props; the rest use the artboard's defaults
    "waitFor": null                                     // a selector to wait for
  },

  "app": {
    "path": "/en/invoices/328af939-…",    // on app.base. Or "url": "https://…", or "file": "../app/index.html"
    "click": ["role=button[name=\"Pay\"]"],             // clicked in order before the screenshot
    "waitFor": "text=\"Payment received\"",             // then wait for this
    "colorScheme": "dark",                              // light (default) or dark
    "phone": true,                                      // a mobile, touch browser
    "full": false                                       // capture the whole scrolled page
  },

  "marks": [ … ]
}
```

## Marks

```jsonc
{
  "title": "Numbering picker",
  "note": "Design: a picker showing the prefix with a chevron. App: a plain \"Default\" box.",
  "type": "different",         // different · missing · extra · bug
  "status": "open",            // open · fixed · intended · wontfix
  "design": "button:has-text(\"INV-\")",
  "app": "main >> text=\"Default\"",
  "shape": "auto",             // auto · ring · box
  "pad": 10                    // space between the element and the shape, in px
}
```

- **Numbering.** Marks are numbered in the order they're listed, separately for each state. That's why a request always names both the state and the number: "fix list 7".
- **A side** is a [Playwright selector](https://playwright.dev/docs/other-locators), or a list of selectors. With a list, one shape goes around all the matches together. Prefer roles and visible text: `role=button[name="Add line"]`, `text="Subtotal"`, `text=/^Quote Q-12/`. The `*.outline.json` files written by each run list candidate selectors for both sides.
- **Don't select app elements by their data.** A client's name, an invoice number or an amount changes with the database, and sometimes with the fix itself. For example, a cell's accessible name grows when a line is added under the name. Select table cells by position instead: `role=row >> nth=1 >> role=cell >> nth=1` is the first data row's second cell. The outline gives this form as `cell`. The design's data never changes, so text is fine on that side.
- **One side only.** Leave a side out when the element exists only on the other side. The legend then says "Only in the design" or "Only in the app".
- **Missing elements.** Point at where the element should be: `"missing": "app"` with `"app": { "near": "text=\"Subtotal\"", "place": "above", "w": 140, "h": 18 }`. This draws a dashed shape labelled *missing* in that spot. `place` is `below`, `above`, `right` or `left`. `w`, `h` and `gap` set its size and its distance from the `near` element.
- **Shapes.** `auto` draws a ring around something small, and a rounded box around anything large or wide.
- **Statuses.** A mark marked `fixed` stays in the spec as a record. It drops off the boards, which list it on one line underneath. `intended` and `wontfix` record a difference that stays on purpose. Change a status with `mockdiff status STATE N fixed`.

## Design files

- **A Claude Design artboard** (`.dc.html`) is rendered without the canvas. mockdiff runs the artboard's `renderVals()` for the state's `props`, then fills in `{{ }}`, `<sc-if>`, `<sc-for>` and `<dc-import>`. `<dc-import>` loads `<Name>.dc.html` from the same folder. Interactive state (`setState`) is ignored, so what renders is each set of props' first frame.
- **Any other HTML file** is opened where it is, so its relative links still work.
