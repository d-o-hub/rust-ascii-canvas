# ADR-048: Box-Drawing Glyphs Are Geometry, Not Font Ink

## Status

Accepted — chosen by the user on 2026-10-03 from the three routes put forward for
dogfood ISSUE-001 ([plans/FOLLOW_UPS.md](../FOLLOW_UPS.md), 2026-10-03 pass).
**Implementation:** #250 — `src/render/box_drawing.rs` as the single geometry
table, consumed by the canvas font atlas and the SVG exporter; the retained
rendered-border assertion is `e2e/box-drawing-continuity.spec.ts`. No document
format, WASM public surface, ruleset, release pin or required check changes.

## Context

A drawn rectangle exported correct ASCII — `│` on every border row — but *rendered*
with dashed left and right edges while top and bottom were solid, in the canvas,
in the PNG and in the SVG alike. Two independent mechanisms produced the same
defect:

- **Canvas / PNG.** `web/render.ts` rasterizes each font glyph at 13px (`RASTER_FONT_SIZE`)
  and places it in a 20px cell, so a `│` can only ever ink part of its own cell.
  Stacked down a column, the un-inked tail of each cell is a break in the border:
  the measured raster along the border column read `1x8, 0x5, 1x15, 0x5, 1x15…`
  (23 breaks) against a single unbroken `1x297` run across the top edge.
- **SVG.** `<text>` at `font-size=14px` on a 20px row pitch, so the glyph ink is
  ~18px tall and nine stacked `│` elements left eight ~2px gaps. Identical in
  Chromium, Firefox and WebKit, which rules out local font fallback: the problem
  is the relationship between glyph extent and cell pitch, not a missing font.

The two axes cannot both be satisfied by ink. A glyph tall enough to bridge a
20px row is a 20px-tall raster; the same glyph rotated to serve as a horizontal
stroke is 20px *wide*, so it cannot also be 8px wide and land on its own stem
column. No font size fixes a vertical dash without breaking the horizontal one,
and no font guarantees box-drawing glyphs whose strokes meet at cell boundaries.

## Decision

- **A single geometry table in Rust** — `src/render/box_drawing.rs` — defines the
  22 Unicode box-drawing glyphs the border styles are built from as
  axis-aligned rectangles in an 8×20 cell: the light, double and heavy weights
  each contribute two strokes and four corners (18), and `Rounded` contributes
  four corners drawn on the light stems (4). Both renderers consume it.
  Two hand-written geometry tables is how this bug would get fixed in one path
  and stay broken in the other.
- **The canvas path synthesizes, and refuses to be overridden.** `FontAtlas`
  fills those codepoints from the table at construction *and* in `update_glyph`,
  which ignores the browser's raster for a box-drawing codepoint. The atlas is
  the last word, because the upload path is exactly where the 13px-in-20px raster
  used to re-enter. `render_glyph_placeholder` lost its box-drawing arms, so the
  pre-font-load placeholder and the final glyph are the same geometry.
- **The SVG path emits primitives.** `export_svg` replaces the `<text>` element
  for those codepoints with `<rect>` elements scaled by the *cell's* pitch rather
  than the font's, inheriting the group's existing `fill`. Non-box glyphs keep
  `<text>`.
- **The stem axes are the measured font axes** — column 3 of 8, row 7 of 20 — so
  fixing continuity does not slide existing diagrams sideways.
- **`- | + *` are excluded.** `dotted` is the user's choice of a broken line, and
  `|` is also typed text: the atlas is keyed per codepoint, so synthesizing it
  would turn every pipe a user types into a full-height bar. The cost of that
  decision is measured, not assumed — an `ascii`-style rectangle renders
  `gaps: 14, longestGap: 8` on its vertical edge and `gaps: 19, longestGap: 4` on
  its horizontal one (Chromium, `devicePixelRatio: 1`, `maxBrightness: 199`, so
  real ink, not a mis-placed probe). The `ascii` border style therefore stays
  dashed on *both* axes after this change. That is a narrower defect than
  ISSUE-001 (which broke the default style) and it needs a different fix — see
  Consequences.
- **Rounded corners get a one-pixel chamfer.** 8×20 px cannot express an arc, and
  a faux curve reads as noise; the chamfer is what a box-drawing font manages at
  this size. `Rounded` must stay distinguishable from `Single`, which is asserted
  rather than assumed.

## Guard-rail boundaries

The `.asc` format, `exportAscii()`, clipboard semantics and the WASM public
surface are unchanged: documents still store characters, and only rendering
changes. **SVG output bytes do change** — box-drawing runs are `<rect>` elements
instead of `<text>` — so an SVG of the same document taken before this change is
not byte-equal to one taken after. Text in SVG remains text and stays searchable
and selectable; box-drawing runs become shapes. This is a user-visible artifact
change and is called out in the PR rather than buried.

## Alternatives

- **Rasterize the font at the full cell height.** Rejected: it changes metrics for
  every glyph in the atlas to fix 22 of them, and the source font's own
  box-drawing glyphs still do not meet at cell boundaries.
- **Match the line pitch to the font (e.g. a 15px cell).** Rejected: it relayouts
  the whole grid, changes PNG and SVG dimensions, and re-justifies the cell→column
  mapping existing documents depend on.
- **Draw borders in the TypeScript layer.** Rejected: a second geometry table, and
  it moves presentation maths away from the `core`/`render` boundary that already
  owns the cell model — plus it cannot reach the SVG exporter, which is Rust.

## Consequences

Stroke weight fidelity is bounded by the cell: a heavy line is two adjacent
pixels, not a true 2px-heavy stroke, and the rounded family is a chamfer. The
atlas now has a documented exception list, so a future "why doesn't my glyph
upload stick?" question has an answer in the module rather than in git history.
Both renderers inherit one table, so extending the covered set is a single edit.

**What is still not covered, and why it stayed out.** Two classes, both
pre-existing and both narrower than ISSUE-001:

- The junction glyphs — `├ ┤ ┬ ┴ ┼` and the mixed-weight tees — are not in the
  table, so a document that contains one dashes vertically in the SVG exactly as
  ISSUE-001 did. Adding them would fix only one of the two paths: the atlas
  indexes ASCII 32..127 plus a fixed box-and-symbol list
  (`src/render/font_renderer.rs:80-89`) that contains no junction, and
  `render_glyph` falls back to `'?'` for any glyph missing from the atlas
  (`font_renderer.rs:109-112`), so a pasted `┼` renders as `?` on the canvas
  whatever the geometry table says. The honest fix changes **both** sets in one
  commit.
- The `ascii` border style, per the measurement above. A per-codepoint atlas
  cannot make `|` a border in one cell and typed text in another, so this one
  needs a border-aware render path, not a table entry.

Neither is folded into this PR, because each is a wider artifact-visible change
than border continuity. Both are recorded as follow-ups in
[FOLLOW_UPS.md](../FOLLOW_UPS.md).

## Addendum (2026-12-13): junction coverage closed

The first bullet above no longer applies. Commit `4b81b5f` added the five light
junctions (`├ ┤ ┬ ┴ ┼`) and the seven mixed-weight tees to `box_drawing::SPECS`
**and** to both atlas sets (`FontAtlas::new`'s fixed list and
`web/render.ts:uploadFontAtlas`), which is the "both sets in one commit" change
the bullet said was missing. What remained was evidence, not code: the retained
canvas assertion now pastes the five junctions and checks that each glyph's stem
axes are inked end to end (`e2e/box-drawing-continuity.spec.ts`), and
`src/wasm/helpers_tests.rs` asserts the SVG emits `<rect>` geometry for all five.
The second bullet (`ascii` border style) and the wider note — any character
outside the atlas set still renders as `?` — are unchanged. Note also why neither was caught earlier:
`e2e/tools-drawing.spec.ts:399` "All border styles draw correctly" **asserted
nothing** — it selected all six styles, drew a rectangle for each and
screenshotted. A test named as coverage for the thing that broke cannot be the
reason it went unnoticed. (That sensor gap was closed in #262: the test is now
six per-style assertions on `e2e/border-profile.ts`, including the `ascii`
dashing measured above.)

## Verification

- `src/render/box_drawing.rs` — 12 tests: full-cell coverage per axis, corners
  reach only the edges they join, one shared stem axis, double weight draws two
  strokes, rounded differs from square, nothing drawn outside the cell, and the
  SVG path scaling at an arbitrary pitch plus its fallbacks.
- `src/render/font_renderer.rs` — 4 new tests, including
  `uploading_a_font_raster_cannot_break_a_box_drawing_glyph`: feeding the atlas
  the exact rows-2..17 mask that caused ISSUE-001 leaves the atlas byte-equal to
  a fresh one.
- `src/wasm/helpers_tests.rs` — the old `test_export_svg`, which asserted a box
  character inside `<text>`, became two tests stating the new contract: the box
  is geometry with no `<text>` and no `dominant-baseline`, and an ordinary glyph
  still exports as `>A</text>`.
- `e2e/box-drawing-continuity.spec.ts` — asserts the user-visible invariant (a
  rendered border is one unbroken line) by sampling the canvas, with the
  horizontal edge as the control. 18/18 across Chromium, Firefox, WebKit,
  Pixel 5, iPhone 12 and iPad Air.
- Mutation evidence, one per renderer:
  - *Canvas* — with only the atlas's synthesis override removed, the vertical
    edge reads `gaps: 13, longestGap: 5` on Chromium while the horizontal
    control still passes — the original defect, reproduced from the test.
  - *SVG* — reverting `export_svg` to its pre-fix `<text>`-only branch turns
    `test_export_svg_draws_the_box_as_geometry` red while
    `test_export_svg_keeps_text_for_ordinary_glyphs` stays green, and the
    failure message prints the defect verbatim: `<text x="0" y="0" …>┌</text>`,
    `<text x="8.4" y="0" …>─</text>` … at `font-size="14px"` on a 20px pitch.

## Addendum (2026-12-13): the `ascii` border style is contextual, not raster

This closes the second bullet under Consequences. `-`, `|` and `+` still have no
entry in `SPECS` — `rects_for` returns `None` for them, so a typed pipe keeps its
font glyph. What changed is where the decision is made: `src/render/border_ink.rs`
treats a `-`/`|`/`+` cell as border ink only when an ascii border neighbour
connects to it, maps the inferred arms back to the table glyph with the same
topology (`+` with down and right arms is `┌`), and both the canvas pixel buffer
and the SVG exporter render that glyph through the existing geometry. The lookup
is `box_drawing::glyph_for_arms`, so `SPECS` stays the only place the shapes are
written down. The `.asc`
format is unchanged: the neighbour test is what survives a reload, because the
characters are the only record. Mixed styles are not inferred — an ascii `-` next
to a Unicode `│` keeps its font glyph.

Coverage moved with the behaviour: the per-style assertion in
`e2e/tools-drawing.spec.ts` now expects `ascii` to be continuous on both axes
(it previously pinned the measured break count), `dotted` keeps its `gaps > 0`
pin, and `src/wasm/pixel_export_tests.rs` asserts an unbroken canvas buffer on
both axes plus that a lone typed pipe is not a stem. Mutation check: making
`geometry_char` return `None` for every cell turns the `ascii` browser assertion
red and green again after restore.
