# @rzymek/rally-the-troops-module

Shared toolchain, typings and helpers for writing [Rally the Troops](https://rally-the-troops.com) modules in TypeScript.

To start a module, copy the [module template](https://github.com/rtt-rzymek/rtt-module-template): it is a runnable
game built on this package, and its README covers the set-up, the file layout and the commands. This page is the
reference. The doc comments in the types have the details of each function.

| Import from `@rzymek/rally-the-troops-module` | For |
|---|---|
| `/vite` | `defineRttModule()`, the whole `vite.config.ts` |
| `/rules` | State types and helpers for the rules |
| `/rules/framework` | Ambient types of the rules framework |
| `/client` | Helpers for the play page |
| `/client/globals` | Ambient types of the RTT client |
| `/pieces` | Wooden pieces in cabinet projection, as SVG |
| `/testing` | Test helpers for vitest, and random playouts |
| `/map` | Map import, for build scripts |
| `/vassal` | Reading VASSAL modules; also the `rtt-vassal` command |
| `/rulebook` | `buildRulebook()`; also the `rtt-rulebook` command |
| `/tsconfig.json` | Base for `extends` |
| `node_modules/@rzymek/rally-the-troops-module/oxlint.base.json` | Base for `extends` in `.oxlintrc.json` |
| `node_modules/@rzymek/rally-the-troops-module/client/*.html` | Page partials, for `<load src="..."/>` |

## The rules of the bundle

`framework.js` is appended to `rules.js` after bundling, and links to your code **by name**. Neither tsc nor the bundler can see these go wrong:

- `G`, `L`, `R`, `V`, `P`, `ROLES`, `on_setup` and `on_view` must be declared at the top level of your rules code, in the rules bundle. That's why they live in your game and not here.
- Your own top-level names must not clash with the framework's, such as `log`, `action`, `call` or `roles`.
- `rules.js` must be self-contained. Code imported at runtime by both the rules and the client gets split into a separate chunk, which the server can't load, so the build fails. Share only types; give each side its own copy of anything else.

## Build

```ts
// vite.config.ts
import {defineRttModule} from '@rzymek/rally-the-troops-module/vite'

export default defineRttModule({name: 'my-game'})   // plugins: [...] adds Vite plugins
```

It builds `src/play/play.html`, `src/about.html`, `src/create.html` and `src/rules/index.ts` into
`$RTT_DIR/public/<name>/`, with the covers made from `cover.png` or `cover.jpg` and a copy of `public/`. `RTT_DIR` is
your rally-the-troops server directory.

## Rules: `/rules`

- `BaseGameState`, `FrameState`, `BaseViewState`, `StateDefinition`: the types of `G`, `L`, `V` and the entries of `P`.
- `rollDie(sides = 6)`: clears the undo stack, then rolls. Roll every die through it: otherwise a player can undo and
  roll again, and the server's fuzzer reports a `BadUndo`.
- `normalizeOptions(options)`: the create page's checkboxes and the fuzzer's booleans as booleans, for `on_setup`.
- `afterEachAction(state, hook)`: runs `hook` after every action handler of a state, e.g. to check for victory.
- `ref(kind, id, name)`: names something in the log so the client can link it, see [Log references](#log-references).
- `createOffsetHexGrid({columns, rows, shifted, isOnMap?, format?})`: the usual wargame map, flat-topped hexes in
  columns with every other one shifted by half a hex. Gives `hexes`, `neighbors`, `distance`, `step`, `sideKey` and
  `point`. Ids are `"CCRR"` (`HEX_FORMATS.fourDigit`, the default) or `"C.RR"` (`HEX_FORMATS.dotted`); `shifted` says
  which columns sit half a hex further towards the higher rows.
- `reachable(graph, starts, mp, {cost, canStop?, oneSpaceRule?})`: the cheapest cost of every space a unit can get to,
  on a hex grid or anything with `neighbors()`. `pathTo(reach, space)` gives the way there.

## Client: `/client`

- `actionFor(verbs, argument)`: the first verb the view offers for the argument: what a click on it means right now.
- `add_main_menu_item_link_newtab(text, url)`: a main menu link that opens in a new tab, e.g. to the rules.
- `hideStaleArgumentButtons(verb)`: hides buttons of `action_button_with_argument` for arguments no longer offered;
  call it after drawing them.
- `createLogRenderer(options)`, `parseLogLine(text)`, `plainText(text)`: see [Log references](#log-references).
- `svgElement(name, attributes, parent?)` creates an SVG element, `ensureLayer(id, {before})` gets or creates a `<g>`.
- `createHexCenterLocator(templateCenter)`: hex centres on a map of `<use>` elements.
- `createSvgPieceAt(center, piece)` and `sortCabinetOrder(layer)`: place and order [wooden pieces](#wooden-pieces-pieces).
- `escapeHtml(text)`: for `on_prompt`, which returns HTML.

Of the page partials, `head.html` declares the hooks a game assigns (`on_init`, `on_update`, `on_log`, and the optional
`on_prompt`, `on_reply`, `on_init_log` and `on_pie`), so assign them bare: `on_prompt = ...`. `aside.html` has a
`#turn_info` div for a line or two about the turn, hidden while empty. `head.html` also puts each side, its player and its stat
on one line in the side bar (`client.css` takes two).

### Log references

The rules write `ref("p", piece.id, piece.name)`, which gives `{p:3:1st Guards}`. On the client:

```ts
on_log = createLogRenderer({
  targets: {
    p: id => [...document.querySelectorAll(`[data-piece="${id}"]`)],
    s: id => [document.getElementById(id)].filter(it => it !== null),
  },
  lineClasses: [[/\beliminated\b/, "loss"]],      // a class for the line, by what it says
  wordClasses: [[/\b(Red|Blue)\b/g, "side"]],     // a span with a class, around words
})
```

A line's leading `.class ` tokens become classes of the line (`.h1 Turn 3`), `*bold*` is bold, and a reference shows
its name in a `span.ref.ref-<kind>`: hovering it puts `log-focus` on the kind's targets, clicking pans the map to the
first one. Don't `ref` a piece the reader may not identify: its id gives it away (write "a block" instead).
`parseLogLine(text)` is the parser alone.

## Tests: `/testing`

```ts
beforeEach(() => stubFramework({random: () => 3}))
```

The set, map, array and object helpers and `shuffle` are the framework's real code, the control flow is spies, and
`random`, which `shuffle` draws from, throws unless you supply it. Call `vi.unstubAllGlobals()` if a later test
needs a clean slate.

- `offered(state)`: what a state's prompt offers: actions by verb, buttons and text.
- `gotoRecorder(L, P)`: a `goto` that resets the local scope, records the state's name and runs its `_begin`.
- `frameworkNameClashes(rulesDir)`: the rules' top-level names that would replace one of the framework's. Nothing else
  notices these:

```ts
it("clashes with no framework name", () => expect(frameworkNameClashes(new URL("./", import.meta.url).pathname)).toEqual([]))
```

- `playRandomGames()` plays the built `rules.js` with random actions, never Undo, and returns the games, with their
  result and final state. Unlike the server's fuzzer, a script can then count what happened in the logs:

```ts
import {playRandomGames} from "@rzymek/rally-the-troops-module/testing"

const games = playRandomGames({
  rulesPath: `${process.env.RTT_DIR}/public/my-game/rules.js`,
  games: 20,
  options: game => ({some_option: game % 2 === 1}),
})
for (const game of games) console.log(game.scenario, game.steps, game.result ?? "unfinished", game.message)
```

## Wooden pieces: `/pieces`

`pieces` is a typed port of the RTT server's `tools/cabinet.js`, and draws the same SVG. It doesn't touch the DOM or the file system, so it runs in the browser or in a build script.

```ts
import {cuboid, drawPiece, outlinePiece} from "@rzymek/rally-the-troops-module/pieces"
import {createSvgPieceAt, sortCabinetOrder} from "@rzymek/rally-the-troops-module/client"

const block = cuboid(20, 20, 40)                  // top face 20 x 20, 40 deep
const french = drawPiece(block, "#56b4e9")        // {svg, width, height, footprint}
const selected = outlinePiece(block, "#0ff")      // put it under the piece
const fireStone = drawPiece(cuboid(105, 20, 20), "#ad262e", {lean: "left"})

layer.append(createSvgPieceAt(hexCenter("A01.B02"), french))
sortCabinetOrder(layer)                           // nearer pieces on top
```

The shapes are `cuboid`, `cylinder`, `cone`, `polygon`, `hexagon`, `octagon`, `star`, `prism` and `prismFromSvgPath`. Pass `symbol` to draw SVG markup on the top face. `footprint` is the box of the face the piece stands on. `createSvgPieceAt` centres that box on the point, and for CSS it gives the negative margins that verdun's `play.css` uses.

## Map import: `/map`

For build scripts in Node, not for the bundles.

`importAreas(svgText, {parser, layer = "areas", minBorder = 8})` does the whole import: every path, polygon or rect
of the layer (a `<g>` with that id or Inkscape label), transforms applied, with its id, label and anchor, and the
borders between the areas that share at least `minBorder` of it (touching at a corner doesn't count), with their
middle points. Pass a DOMParser, e.g. `new DOMParser()` from `@xmldom/xmldom`.

`readMapSvg(svgText)` reads a module's map.svg without a DOM: the viewBox size, each space's anchor (`data-anchor`,
or a hex `<use>`'s translate) and the hex outline.

`contains`, `distanceToSegment` and `anchorOf` (the point deepest inside a polygon, where pieces go) measure polygons.

## VASSAL modules: `/vassal`

A game's VASSAL module (`.vmod`) often has what you would otherwise measure, draw or type: the hex grid, area polygons,
the spaces of a point-to-point map, both sides of every counter, and set-ups. `rtt-vassal` reads it:

```sh
pnpm exec rtt-vassal resources/game.vmod                      # boards, grids, zones, regions, set-ups
pnpm exec rtt-vassal resources/game.vmod --pieces             # the pieces and their images
pnpm exec rtt-vassal resources/game.vmod --save "Scenario 1"  # a set-up: each piece's place, position and image
pnpm exec rtt-vassal resources/game.vmod --areas "Main Map" --zones "^Area" --scale 0.5 --image public/images/map.jpg
```

`--areas` writes a board's zones to `resources/map-areas.svg`, for `importAreas()`: corners that neighbours share are
snapped together (`--snap`). It doesn't overwrite one that exists without `--force`. `--json` prints the pieces with
their layers and markers. Take images and charts out with `unzip`.

From a script, `readVassalModule(file)` gives the same as data, `readSave(name)` a set-up, `locate(module, save, piece)`
where a piece is, and `hexAt(board, point)` the hex there. Things to know:

- A piece's name for a place is the zone's, the hex's or the nearest region's. On a hex border it is the nearest hex,
  where VASSAL may say its neighbour. Sideways grids (pointy-topped hexes) are read, but their hexes are not named, nor
  are places on a map window laid out from several boards.
- Traits that come from a prototype are not read, only the prototype's name; `traits` has all others as VASSAL wrote them.
- Where the module and the printed game disagree, the printed game is right.

## Rulebook: `/rulebook`

The official modules publish their rules as an HTML page, not a PDF: each page is an image of the PDF page
without its text, with the text laid over it as HTML, so it can be searched, selected and translated, and stays sharp
when zoomed. `rtt-rulebook` makes one from your PDF. It needs `pdftohtml` (poppler-utils) and Ghostscript.

```sh
pnpm exec rtt-rulebook resources/rules.pdf --title "My Game - Rules"
```

This writes `public/info/rules.html` and `rules1.jpg`, `rules2.jpg`, ... next to it; Vite copies `public` to the
build, so link to `/my-game/info/rules.html` from `about.html` and the play page's menu. Commit the output, so building
the module doesn't need the PDF tools. `--out`, `--name`, `--dpi` (150) and `--quality` (80) change the defaults; run
it again when the PDF changes, and it removes the images of pages that are gone.

The text is set in Source Serif, or Source Sans for fonts with sans-like names, which the RTT server provides, and each
line is stretched to its width in the PDF so it stays on the artwork. To use other fonts, call `buildRulebook()` from a
script with `fontFamily` (a PDF font to a CSS font-family) and `css` (for `@font-face` rules).

## Working on this package

`pnpm check:types` type-checks it. `pnpm test` also builds `test/fixture` and plays it through the real framework,
which guards the rules of the bundle.

To release, bump `version` in `package.json`, commit, then push a matching tag. The `Publish to npm` workflow checks,
tests and publishes it.

```sh
git tag v0.1.1 && git push origin master v0.1.1
```
