# mockdiff

**Find where a built page drifts from its design. Hand each difference to an agent to fix.**

mockdiff renders the design next to the running app, marks every difference on both sides, and writes a viewer you can step through. For each mark, it writes a brief an agent can act on.

![A mockdiff board: the design on the left, the app on the right, eight numbered marks and a legend](docs/img/board.png)

<sub>The bundled example: [`examples/checkout`](examples/checkout). Left: the design. Right: the built page. Every mark is numbered on both sides.</sub>

## What it does

1. **Renders both sides.** The design is a [Claude Design](#design-files) artboard or any HTML file. The app is a URL or a local file, signed in if needed.
2. **Marks differences by element, not by pixel.** A mark names the element on each side (`role=button[name="Pay"]`), so when the layout moves, the mark moves with it. If an element disappears, the run says so.
3. **Writes the outputs:** a self-contained viewer, one PNG board per state for a PR, and a brief per mark for an agent.

## Try it

```sh
git clone https://github.com/chrischriscris/mockdiff && cd mockdiff
bun install                        # or npm install
npx playwright install chromium    # once
bin/mockdiff.mjs run examples/checkout/mockdiff/checkout.json --open
```

To have `mockdiff` on your PATH, run `ln -s "$PWD/bin/mockdiff.mjs" ~/.local/bin/mockdiff`. The examples below assume you did.

## The viewer

![The viewer: design and app side by side, zoomed to the pay button, with a tooltip on the promo code mark](docs/img/viewer.png)

- **Hover** a mark to see its note. The same mark lights up on the other side.
- **Click** a mark, or its line in the legend, to zoom both sides to it. `j`/`k` step through the marks, `esc` zooms back out.
- There are three views: **Side by side**, **Slider** and **Overlay**. Overlay fades one side into the other or shows the pixel difference.
- **Open** hides marks that are fixed or accepted. `t` switches light and dark.
- The URL keeps your place, so a shared link opens on the same mark.

<details><summary>Slider view</summary>

![The slider view: design on the left of the line, app on the right](docs/img/slider.png)

</details>

## The hub

Every run also adds its spec to one page for the whole machine: `~/.mockdiff/index.html`. Open it with `mockdiff hub --open`. It groups specs by project, across repositories and worktrees. Each view shows its board, open marks by type, warnings and when it last ran. A view links into its viewer, and each spec has a copy button for its run command.

![The hub: totals, then each spec's views with their boards and open counts](docs/img/hub.png)

The hub reads each spec again whenever it's rebuilt, so `mockdiff status` updates its counts without a new run. Specs that no longer exist, such as those in a removed worktree, drop out on their own.

## Hand a mark to an agent

Every mark has a copy button, and each state has a **Copy open for an agent** button. The copied text is a short request to paste into any agent's chat:

```text
Fix mockdiff mark cart #6, "Pay button" (Checkout · Cart, page examples/checkout/app/index.html).
Design: a 48px blue pill that names the amount ("Pay $146.00"). App: a 44px dark navy button with 6px corners, "Pay now".
Run `mockdiff brief examples/checkout/mockdiff/checkout.json cart 6` first: …
```

`mockdiff brief cart 6` gives the agent the rest:

| Design crop | App crop |
| --- | --- |
| ![Design crop of the pay button](docs/img/crop-design.png) | ![App crop of the pay button](docs/img/crop-app.png) |

```text
| Style      | Design  | App     |
| ---------- | ------- | ------- |
| size       | 16px    | 15px    |
| background | #2B59C3 | #1F2A44 |
| radius     | 999px   | 6px     |
```

The brief also covers:
- **Where the code probably is:** the page file for the route (Next.js app router), the parts it imports, and where the app's text appears in the code, including through translation keys.
- **Styles that differ on most marks of the page,** such as the font or text colour, listed apart as page-wide rather than blamed on this mark.
- **When it's done:** the run passes, the new crop matches the design crop, and `mockdiff status cart 6 fixed` records the fix in the spec.

## Commands

| Command | What it does |
| --- | --- |
| `mockdiff run [spec] [STATE]…` | Screenshot both sides, place the marks, and write the viewer, PNG boards and `report.json` |
| `mockdiff brief [spec] STATE N` | Everything an agent needs to fix mark N. Add `--json` for JSON |
| `mockdiff status [spec] STATE N fixed` | Record a mark's status: `open`, `fixed`, `intended` or `wontfix` |
| `mockdiff hub [--open]` | Rebuild the hub page, `~/.mockdiff/index.html` |
| `mockdiff render Artboard.dc.html` | Render just the design to HTML and a PNG |

`run` options:
- `--base URL` points at another instance of the app.
- `--cookie VALUE` skips the login command.
- `--state ID` runs one state.
- `--no-png` skips the boards.
- `--open` opens the viewer.

You can leave the spec out of `brief` and `status`, and of `run` when you name a state, if exactly one spec in the repository has that state.

`run` prints JSON. It exits 1 when a mark matched nothing, the page redirected, or the page answered 4xx.

## A spec

One JSON file per page, kept in a `mockdiff/` folder or named `*.mockdiff.json`:

```jsonc
{
  "title": "Checkout",
  "design": { "file": "../design/Checkout.dc.html" },
  "app": { "base": "http://localhost:3000" },
  "states": [
    {
      "id": "cart",
      "design": { "props": { "variant": "cart" } },
      "app": { "path": "/checkout" },
      "marks": [
        {
          "title": "Pay button",
          "note": "Design: a blue pill naming the amount. App: a dark navy square button, \"Pay now\".",
          "design": "role=button[name=/^Pay/]",
          "app": "role=button[name=/^Pay/]"
        }
      ]
    }
  ]
}
```

The full format is in **[docs/spec.md](docs/spec.md)**. It covers sign-in, clicks before the screenshot, dark and phone captures, marks for missing elements, shapes, and statuses.

## For agents

**[AGENTS.md](AGENTS.md)** has two step-by-step guides: fixing a mark, and writing the marks for a new page.

## Design files

mockdiff renders Claude Design `.dc.html` artboards without the canvas. For each state's props, it runs the artboard's `renderVals()` and fills in its template (`{{ }}`, `<sc-if>`, `<sc-for>`, `<dc-import>`). Save the artboard next to the spec, so runs don't depend on the canvas and design changes show up in review.

## Not yet

- **Suggested marks:** compare text, controls and styles on both sides and propose marks to accept or dismiss.
- **Re-check on each run:** report which marks' styles now match.
- Arrows for "moved from here to there", and drawing marks in the viewer.
- Plain HTML or image files as the design side.

MIT licence.
