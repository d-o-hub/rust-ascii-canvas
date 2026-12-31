# ASCII Canvas Editor

An **ASCII diagram editor** built with Rust and WebAssembly, with a dark/light UI inspired by Figma and a WASM pixel-buffer rendering path.

## Features

- 🎨 **8 Drawing Tools**: Rectangle, Line, Arrow, Diamond, Text, Freehand, Select, Eraser
- ✋ **Select Tool**: Click and drag to select regions, move selected objects, and see blue highlights
- 🖼️ **6 Border Styles**: Single, Double, Heavy, Rounded, ASCII, Dotted
- 🔠 **Dynamic Font Atlas**: High-fidelity character rendering using frontend rasterization (JetBrains Mono)
- ↩️ **Full Undo/Redo**: Command pattern with configurable history depth
- 🔍 **Zoom & Pan**: Mouse wheel zoom, `+` / `-` keyboard zoom, Space+drag panning
- 📋 **One-Click Copy**: Selection-aware ASCII export with CRLF for Windows editors
- 💾 **Save / Load**: Compatible `.asc` JSON documents + local auto-save
- 🗂 **Named Local Drafts**: Keep multiple diagrams, import as a new draft, and see save/conflict status
- 🖼 **PNG & SVG Export**: Download the rendered canvas as an image or vector SVG
- 📚 **Layers**: Named layers with rename, visibility, lock, reorder, delete, merge + composite export
- 📐 **Custom Grid Size**: Responsive initial dimensions, viewport-only resizing, and confirmed manual cropping
- ⌨️ **Keyboard-First**: Full keyboard shortcut support
- 🎨 **Dark + Light Theme**: Figma-inspired UI with theme switcher
- ⚡ **WASM Rendering**: Dirty-region rasterization and a reusable pixel buffer
- 📦 **Offline-First**: Works offline after first load; local drafts stay in this browser and are not durable backups

## Quick Start

### Prerequisites

- [Rust](https://rustup.rs/) (1.75+)
- `wasm32-unknown-unknown` Rust target and wasm-bindgen-cli **0.2.128** (see `mise.toml`)
- [Node.js](https://nodejs.org/) (22+) and pnpm **10.34.5** (pinned in both manifests)
- Python 3.10+ for the quality harness
- `do-harness` **0.5.0**; install with `bash scripts/install-do-harness.sh`

### Build

```shell
# Clone the repository
git clone https://github.com/d-o-hub/rust-ascii-canvas.git
cd rust-ascii-canvas

# Install both locked JS workspaces and build WASM + Web
pnpm install --frozen-lockfile
(cd web && pnpm install --frozen-lockfile)
npm run build

# Start dev server
npm run dev &
```

The editor will be available at `http://localhost:3003` (loopback only). To test on
a phone or another device on the LAN, use `npm run dev:lan` — see
[CONTRIBUTING.md](CONTRIBUTING.md) for why the default is loopback.

### Quality gates (agent + human)

```shell
npm run gate:fast   # Rust/web + retained harness/skill fixtures, fresh bindings
npm run gate:full   # + audits, Node WASM tests, valid/size-bounded WASM, production E2E
npm run harness:explain   # concise JSON sensor selection
npm run harness:feedback  # changed-sensor feedback, fail-fast JSON
npm run harness:status    # evidence freshness without executing sensors
```

Coding-agent harness: [`AGENTS.md`](AGENTS.md), [`agents-docs/harness.md`](agents-docs/harness.md), and the [`harness` skill](.agents/skills/harness/SKILL.md). Architecture layers: [`agents-docs/architecture.md`](agents-docs/architecture.md).

## Project Structure

```
ascii-canvas/
├── Cargo.toml              # Rust dependencies
├── package.json            # Root workspace config
├── src/
│   ├── lib.rs              # Library entry point
│   ├── core/               # Pure Rust logic (no WASM)
│   ├── render/             # Canvas rendering
│   ├── wasm/               # WASM bindings
│   ├── ui/                 # UI components
│   └── utils/              # Utilities
├── web/
│   ├── index.html          # HTML template
│   ├── style.css           # Theme styles (dark/light)
│   ├── main.ts             # TypeScript entry / orchestration
│   ├── clipboard.ts        # OS clipboard + CRLF
│   ├── persistence.ts      # Auto-save / .asc files
│   ├── exportPng.ts        # PNG download
│   ├── types.ts / constants.ts / utils.ts
│   ├── package.json        # Frontend config
│   └── vite.config.ts      # Vite build config
├── tests/                  # Rust integration tests
├── benches/                # Rust benchmarks
├── e2e/                    # Playwright E2E tests
├── playwright.config.ts    # Playwright config
└── mise.toml               # Development toolchain configuration
```

## Export a selection as SVG

Use Select to drag a rectangle, then choose **Selection SVG**. The download
includes visible layers and blank cells inside the rectangle. The original
**SVG** action still exports the whole grid.

## Local Drafts and Recovery

The **Local drafts** panel keeps up to 20 named diagrams in this browser, with
an overall shelf limit of 4 million serialized characters (browser quota may be
smaller). New, rename, switch, delete and **Save locally** operate on the shelf;
**Download backup** saves a portable `.asc` file. Importing a file creates a new
draft instead of replacing an existing one.

Use **Back up all** to save the current edit and download a local JSON file
containing every draft name and document snapshot. Undo history and browser
IDs stay local. If saving fails, the download stops to avoid a stale backup.
Use **Download .asc backup** to rescue the open diagram.

To verify a copy, open **Restore backup** in a separate browser profile and
choose the downloaded JSON. Check the names, proposed suffixes and slot count,
then confirm and open each restored diagram. Restore adds new drafts in one
write and keeps the selected draft open. Files must be at most 16 MB and fit
the remaining slots and storage budget. A fresh profile already has one
draft, so a full 20-draft bundle needs to be split into smaller bundles
before restore. Keep the original file until you verify the copies.

- Switching persists the current document before replacing it. A storage error
  leaves it open and displays **Save failed**; download a backup before reloading.
- The previous single-document autosave is migrated without deleting its original
  recovery copy. Draft metadata does not change the `.asc` v1 format.
- A clean tab receiving a saved shelf revision updates its document and snapshot
  history through `BroadcastChannel` (with the browser `storage` event as a
  fallback). A tab with unsaved work keeps that work and enters a conflict state
  instead of overwriting it. This is whole-document synchronization, not
  collaborative merging or a CRDT.
- Undo/redo snapshots survive page reloads within the bounded local history
  budget. Switching drafts starts a fresh in-session timeline; the selected
  draft's saved timeline is restored on a later reload. Browser storage is not
  an archival backup.
- Window resizing does not crop diagrams. Manual grid shrinking asks for
  confirmation because it crops outside cells and clears coordinate-based history.

## Select Tool

The Select tool (V) allows you to:
- **Click and drag** to create a selection rectangle
- **Click inside selection** and drag to **move** the selected content
- **Delete** selected region with `Delete` or `Backspace`
- **Copy** selected region to clipboard

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `V` | Select tool |
| `R` | Rectangle tool |
| `L` | Line tool |
| `A` | Arrow tool |
| `D` | Diamond tool |
| `T` | Text tool |
| `F` | Freehand tool |
| `E` | Eraser tool |
| `B` | Cycle Border Style |
| `Ctrl+Z` | Undo |
| `Ctrl+Shift+Z` / `Ctrl+Y` | Redo |
| `Ctrl+C` | Copy ASCII |
| `Ctrl+X` | Cut selected region |
| `Ctrl+V` | Paste from clipboard |
| `Ctrl+A` | Select all |
| `Delete/Backspace` | Delete selected region |
| `Space+Drag` | Pan canvas |
| `Scroll` | Zoom |
| `Escape` | Cancel/Deselect |

## Architecture

### Core Layer (Pure Rust)

The core layer contains all business logic with no WASM/web dependencies:

- **Grid Model**: Flat `Vec<Cell>` with O(1) index math
- **Tools**: Trait-based tool system with `ToolResult`
- **Commands**: Command pattern for atomic, undoable operations
- **History**: Ring buffer with configurable depth

### Render Layer

- **Canvas Renderer**: Converts grid to render commands
- **Dirty Rects**: Only redraws changed regions
- **Dynamic Font Atlas**: Rasterizes characters on the frontend and uploads alpha masks to WASM for pixel-perfect alignment
- **Font Metrics**: Precise 8x20 monospace character measurement

### WASM Layer

- **Bindings**: `AsciiEditor` class exposed to JavaScript
- **Events**: Pointer, keyboard, wheel event translation
- **Clipboard**: Async clipboard API integration

## API Reference

### `AsciiEditor`

```typescript
// Create editor
const editor = new AsciiEditor(width: number, height: number);

// Properties
editor.width: number;
editor.height: number;
editor.tool: string;
editor.zoom: number;
editor.pan: [number, number];
editor.canUndo: boolean;
editor.canRedo: boolean;
editor.needsRedraw: boolean;

// Methods
editor.setTool(name: string): void;
editor.setToolByShortcut(key: string): boolean;
editor.setBorderStyle(style: string): void;
editor.setZoom(zoom: number): void;
editor.setPan(x: number, y: number): void;
editor.setFontMetrics(charWidth: number, lineHeight: number, size: number): void;

// Events
editor.onPointerDown(x: number, y: number): EventResult;
editor.onPointerMove(x: number, y: number): EventResult;
editor.onPointerUp(x: number, y: number): EventResult;
editor.onKeyDown(key: string, ctrl: boolean, shift: boolean): EventResult;
editor.onKeyUp(key: string): void;
editor.onWheel(delta: number, x: number, y: number): EventResult;

// Actions
editor.undo(): boolean;
editor.redo(): boolean;
editor.clear(): void;
editor.exportAscii(): string;

// Rendering
editor.getRenderCommands(): RenderCommand[];
editor.getDirtyRenderCommands(): RenderCommand[];
editor.requestRedraw(): void;
```

### `EventResult`

```typescript
interface EventResult {
    needs_redraw: boolean;
    tool: string;
    can_undo: boolean;
    can_redo: boolean;
    should_copy: boolean;
    ascii: string | null;
}
```

## Testing

### Unit Tests (Rust)

```shell
npm run test:unit
```

### End-to-End Tests (Playwright)

```shell
npm run test:e2e
```

### Frontend Tests (Vitest)

```shell
cd web
npm test
```



## Deployment

### Netlify

This project is configured for one-click deployment to Netlify.

1. Connect your repository to Netlify.
2. The `netlify.toml` file automatically configures:
   - **Build command**: `npm run netlify:build`
   - **Publish directory**: `dist`
   - **Environment**: Node 22, Rust stable
3. Netlify will handle WASM MIME types and SPA routing automatically.

### Local Production Build

```shell
npm run build
```
The final static assets will be in the `dist/` directory.

### Library vs. App-Only Distribution

ASCII Canvas is designed and distributed exclusively as an **app-only** project (an end-user single-page web application).

While the project is organized with a Rust/WASM backend (`src/`) and a TypeScript frontend (`web/`), these components are tightly coupled and highly optimized specifically for this application (e.g., custom dirty-rect rendering and font atlas glyph rasterization).

Therefore:
- **No crates.io release**: The crate is not published to crates.io as a reusable Rust library.
- **No npm registry release**: The compiled WASM package is not published to the public npm registry as a reusable package.
- **Static Asset Deployment**: All standard deployments are done by hosting the static web assets from the `/dist` directory (for example, on Netlify or similar hosting platforms).

See [ADR-040 (App-Only Distribution)](plans/ADRs/040-app-only-distribution.md) for further technical context and rationale.

## Performance

- **Dirty-Rect Rendering**: Only redraws modified regions, significantly reducing CPU usage during edits.
- **Reusable Pixel Buffers**: Core rendering reuses its pixel buffer. Browser `ImageData` construction and upload still incur per-frame work; performance depends on document size and device.
- **SmallVec**: Stack allocation for small collections to avoid heap thrashing.
- **Optimized WASM**: LTO, stripping, and `opt-level = "z"` for minimum binary size.
- **Instrumentation**: `AsciiEditor` tracks `fullRenderCount` and `dirtyRenderCount` for performance auditing.
- **Atomic Strokes**: Each completed freehand/eraser gesture is one undo/redo step, regardless of its pointer-event count. Interrupted gestures are cancelled.

## Mobile Support

ASCII Canvas features a highly polished, fully optimized, responsive mobile UX with native-like features:

- **Adaptive Toolbar & Layout**: On mobile screens (≤ 768px), the main toolbar moves to the bottom for comfortable thumb reach.
- **Slide-Out Panels Drawer**: Triggered by the bottom **Menu (☰)** button, a side drawer slides in gracefully from the right. It provides full access to:
  - **Mobile Actions Grid**: Essential actions (Undo, Redo, Copy ASCII, Save Diagram, Load Diagram, Export PNG/SVG, Theme toggle, Help modal) arranged in a spacious 2-column grid.
  - **View & Zoom Controls**: Responsive buttons for Reset (1:1), Fit to View, Zoom In, and Zoom Out.
  - **Grid Size Inputs**: Adjust Cols and Rows with touch-friendly dimensions.
  - **Layers Panel**: Create, rename, hide, lock, reorder, merge, or delete layers directly.
- **Enhanced Touch Targets**: Touch targets across the entire interface (drawing tools, layers list buttons, action and zoom controls) are enlarged to at least **44px** (and **36px** for layer actions) to ensure high-accuracy tapping and comply with mobile usability guidelines.
- **Supported Touch Gestures**:
  - **Single-finger Drag**: Tap and drag on the canvas to draw shapes, lines, arrows, diamonds, freehand, or move selections.
  - **Two-finger Pinch-to-Zoom**: Pinch-in or pinch-out with two fingers anywhere on the canvas to zoom.
  - **Two-finger Drag-to-Pan**: Move two fingers together to pan/scroll across the grid.

## Browser Support

- Chrome 80+
- Firefox 75+
- Safari 14+
- Edge 80+

Requires:
- WebAssembly
- Clipboard API
- CSS Grid

## Development

### Build WASM (Development)

```bash
wasm-pack build --dev --target web
```

### Build WASM (Production)

```bash
wasm-pack build --release --target web
```

### Run Linter

```bash
cargo clippy -- -D warnings
cargo fmt --check
```

### Size Check

```shell
npm run check-size
```

## Troubleshooting

### WASM build fails with "cargo: command not found"
Ensure Rust is installed and `cargo` is in your PATH:
```bash
source ~/.cargo/env
```

### wasm-pack install fails
Try specifying the target explicitly:
```bash
wasm-pack build --target web
```

### Browser shows "WebAssembly not supported"
Ensure you're using a modern browser (Chrome 80+, Firefox 75+, Safari 14+, Edge 80+).

### Build errors about missing dependencies
```bash
cargo update
```

## License

MIT License

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Run tests: `cargo test`
5. Format code: `cargo fmt`
6. Submit a pull request

## Acknowledgments

- Inspired by [Monodraw](https://monodraw.helftone.com/) and [Figma](https://figma.com)
- Built with [wasm-bindgen](https://rustwasm.github.io/wasm-bindgen/)
- Font: [JetBrains Mono](https://www.jetbrains.com/lp/mono/)
