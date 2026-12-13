//! Rendering and pixel buffer API for WASM.

use wasm_bindgen::prelude::*;

use super::bindings::AsciiEditor;
use crate::core::ascii_export::ExportOptions;
use crate::render::{border_ink, box_drawing};
use crate::wasm::render_bridge::{
    export_ascii, get_dirty_render_commands, get_render_commands, get_render_commands_full,
    needs_redraw, request_full_redraw,
};

#[wasm_bindgen]
impl AsciiEditor {
    /// Exports the composited visible canvas layers as a raw ASCII text string.
    #[wasm_bindgen(js_name = exportAscii)]
    pub fn export_ascii(&self) -> String {
        // Composite all visible layers so export matches what users expect from multi-layer docs.
        export_ascii(&self.composite_visible_grid())
    }

    /// Exports the composited visible canvas layers as an SVG vector image string.
    #[wasm_bindgen(js_name = exportSvg)]
    pub fn export_svg(&self) -> String {
        let composite = self.composite_visible_grid();
        let grid_width = composite.width();
        let grid_height = composite.height();

        let char_width = self.renderer.metrics().char_width;
        let line_height = self.renderer.metrics().line_height;

        let svg_width = grid_width as f64 * char_width;
        let svg_height = grid_height as f64 * line_height;

        let mut svg = String::new();
        svg.push_str(&format!(
            r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {svg_width} {svg_height}" width="{svg_width}" height="{svg_height}">"##
        ));

        // Background
        svg.push_str(&format!(
            r##"<rect width="{svg_width}" height="{svg_height}" fill="{background}" />"##,
            background = self.theme.background
        ));

        // Group with shared styling
        svg.push_str(&format!(
            r##"<g fill="{foreground}" font-family="JetBrains Mono, Fira Code, Consolas, monospace" font-size="{size}px">"##,
            foreground = self.theme.foreground,
            size = self.renderer.metrics().size
        ));

        for y in 0..grid_height {
            for x in 0..grid_width {
                if let Some(cell) = composite.get(x as i32, y as i32) {
                    if cell.is_visible() {
                        let px = x as f64 * char_width;
                        let py = y as f64 * line_height;
                        // Box-drawing glyphs are primitives, not text: no font
                        // size is both tall enough to bridge a row and narrow
                        // enough to stay on its stem axis. Dogfood ISSUE-001.
                        // The ascii style is contextual: only a `-`/`|`/`+` that
                        // connects to a border neighbour becomes geometry.
                        let geometry =
                            border_ink::geometry_char_in_grid(&composite, x as i32, y as i32)
                                .and_then(|g| {
                                    box_drawing::svg_rects_for(g, px, py, char_width, line_height)
                                });
                        let rects = geometry.or_else(|| {
                            box_drawing::svg_rects_for(cell.ch, px, py, char_width, line_height)
                        });
                        match rects {
                            Some(rects) => svg.push_str(&rects),
                            None => {
                                let escaped = escape_xml_char(cell.ch);
                                svg.push_str(&format!(
                                    r##"<text x="{px}" y="{py}" dominant-baseline="hanging">{escaped}</text>"##
                                ));
                            }
                        }
                    }
                }
            }
        }

        svg.push_str("</g></svg>");
        svg
    }

    /// Selection-aware export for the OS clipboard (selection region or trimmed full grid).
    #[wasm_bindgen(js_name = exportForCopy)]
    pub fn export_for_copy_public(&self) -> String {
        self.export_for_copy()
    }

    /// Export the copy scope with explicit whitespace and character-fidelity options.
    #[wasm_bindgen(js_name = exportForCopyWithOptions)]
    pub fn export_for_copy_with_options_public(
        &self,
        trim_trailing_whitespace: bool,
        enforce_bounding_box: bool,
        convert_unicode_to_ascii: bool,
    ) -> String {
        let options = ExportOptions {
            trim_borders: true,
            line_numbers: false,
            max_width: 0,
            trim_trailing_whitespace,
            enforce_bounding_box,
            convert_unicode_to_ascii,
        };
        self.export_for_copy_with_options(&options)
    }

    /// Serialize diagram to JSON (`.asc` format).
    #[wasm_bindgen(js_name = serializeDocument)]
    pub fn serialize_document(&self) -> String {
        self.serialize_document_impl()
    }

    /// Load diagram from JSON (`.asc` format). Returns false on parse/schema errors.
    #[wasm_bindgen(js_name = loadDocument)]
    pub fn load_document(&mut self, json: String) -> bool {
        self.load_document_impl(&json)
    }

    /// Returns the full list of drawing instructions/commands to render the entire canvas in JS.
    #[wasm_bindgen(js_name = getRenderCommands)]
    pub fn get_render_commands(&mut self) -> JsValue {
        self.full_render_count += 1;
        let has_preview = !self.preview_ops.is_empty();
        let has_selection = self.current_selection.is_some();

        if !has_preview && !has_selection {
            get_render_commands(&self.renderer, &self.state.grid)
        } else {
            get_render_commands_full(
                &self.renderer,
                &self.state.grid,
                &self.preview_ops,
                self.current_selection.as_ref(),
            )
        }
    }

    /// Returns only the drawing instructions/commands for regions of the canvas that have changed.
    #[wasm_bindgen(js_name = getDirtyRenderCommands)]
    pub fn get_dirty_render_commands(&mut self) -> JsValue {
        if self.dirty_tracker.needs_full_redraw() {
            self.full_render_count += 1;
        } else if !self.dirty_tracker.dirty_rect().is_empty() {
            self.dirty_render_count += 1;
        }

        get_dirty_render_commands(
            &mut self.renderer,
            &self.state.grid,
            &mut self.dirty_tracker,
        )
    }

    /// Returns the number of times a full render was requested and executed.
    #[wasm_bindgen(getter = fullRenderCount)]
    pub fn full_render_count(&self) -> u32 {
        self.full_render_count
    }

    /// Returns the number of times a partial/dirty rect render was requested and executed.
    #[wasm_bindgen(getter = dirtyRenderCount)]
    pub fn dirty_render_count(&self) -> u32 {
        self.dirty_render_count
    }

    /// Resets full and dirty render performance metric counters to zero.
    #[wasm_bindgen(js_name = resetPerformanceMetrics)]
    pub fn reset_performance_metrics(&mut self) {
        self.full_render_count = 0;
        self.dirty_render_count = 0;
    }

    /// Returns whether the canvas currently needs to be redrawn.
    #[wasm_bindgen(getter = needsRedraw)]
    pub fn needs_redraw(&self) -> bool {
        needs_redraw(&self.dirty_tracker)
    }

    /// Explicitly flags that the entire canvas needs to be redrawn on the next frame.
    #[wasm_bindgen(js_name = requestRedraw)]
    pub fn request_redraw(&mut self) {
        request_full_redraw(&mut self.dirty_tracker);
    }

    /// Resets the dirty rendering rect and flag status.
    #[wasm_bindgen(js_name = clearDirtyState)]
    pub fn clear_dirty_state(&mut self) {
        self.dirty_tracker.clear();
    }

    /// Updates the font atlas glyph data cache for a specific Unicode character.
    #[wasm_bindgen(js_name = updateFontAtlasGlyph)]
    pub fn update_font_atlas_glyph(&mut self, ch_code: u32, glyph_data: Vec<u8>) {
        if let Some(ch) = char::from_u32(ch_code) {
            self.font_atlas.update_glyph(ch, &glyph_data);
            self.dirty_tracker.request_full_redraw();
        }
    }

    /// Returns the pointer to the underlying raw pixel buffer (RGBA format).
    #[wasm_bindgen(js_name = getPixelBufferPtr)]
    pub fn get_pixel_buffer_ptr(&self) -> *const u8 {
        self.pixel_buffer.as_ptr()
    }

    /// Returns the length of the raw pixel buffer in bytes.
    #[wasm_bindgen(js_name = getPixelBufferLen)]
    pub fn get_pixel_buffer_len(&self) -> usize {
        self.pixel_buffer.len()
    }

    /// Renders the canvas layers and selection highlights into the pixel buffer, using dirty-rect optimization when possible.
    #[wasm_bindgen(js_name = renderToPixelBuffer)]
    pub fn render_to_pixel_buffer(&mut self) {
        let grid_width = self.state.grid.width();
        let grid_height = self.state.grid.height();
        let glyph_w = 8;
        let glyph_h = 20;
        let buffer_width = grid_width * glyph_w;
        let buffer_height = grid_height * glyph_h;

        let required_len = buffer_width * buffer_height * 4;
        let mut is_resized = false;
        if self.pixel_buffer.len() != required_len {
            self.pixel_buffer.resize(required_len, 0);
            is_resized = true;
        }

        let needs_full = self.dirty_tracker.needs_full_redraw() || is_resized;

        let mut dirty = if needs_full {
            crate::render::DirtyRect::full(grid_width, grid_height)
        } else {
            *self.dirty_tracker.dirty_rect()
        };

        dirty.clamp(grid_width, grid_height);

        if dirty.is_empty() {
            return;
        }

        let bg_color = parse_hex_color(&self.theme.background).unwrap_or([30, 30, 30, 255]);
        let fg_color = parse_hex_color(&self.theme.foreground).unwrap_or([212, 212, 212, 255]);

        // 1. Clear only the dirty pixel region to bg_color
        let py_start = dirty.y1 as usize * glyph_h;
        let py_end = (dirty.y2 as usize + 1) * glyph_h;
        let px_start = dirty.x1 as usize * glyph_w;
        let px_end = (dirty.x2 as usize + 1) * glyph_w;

        for py in py_start..py_end {
            let row_start_idx = (py * buffer_width + px_start) * 4;
            let row_end_idx = (py * buffer_width + px_end) * 4;
            for idx in (row_start_idx..row_end_idx).step_by(4) {
                debug_assert!(
                    idx + 3 < self.pixel_buffer.len(),
                    "Pixel index out of bounds in render_to_pixel_buffer clear"
                );
                if idx + 3 < self.pixel_buffer.len() {
                    self.pixel_buffer[idx] = bg_color[0];
                    self.pixel_buffer[idx + 1] = bg_color[1];
                    self.pixel_buffer[idx + 2] = bg_color[2];
                    self.pixel_buffer[idx + 3] = bg_color[3];
                }
            }
        }

        // 2. Render Selection Highlights if there is an active selection that intersects the dirty rect
        if let Some(ref sel) = self.current_selection {
            let (min_x, min_y, max_x, max_y) = sel.bounds();
            let highlight_color =
                parse_hex_color(&self.theme.selection).unwrap_or([38, 79, 120, 255]);

            let start_y = min_y.max(dirty.y1);
            let end_y = max_y.min(dirty.y2);
            let start_x = min_x.max(dirty.x1);
            let end_x = max_x.min(dirty.x2);

            for gy in start_y..=end_y {
                for gx in start_x..=end_x {
                    if self.state.grid.in_bounds(gx, gy) {
                        let sx = gx as usize * glyph_w;
                        let sy = gy as usize * glyph_h;

                        for y in 0..glyph_h {
                            let buffer_y = sy + y;
                            let buffer_row_start = (buffer_y * buffer_width + sx) * 4;
                            for x in 0..glyph_w {
                                let pixel_idx = buffer_row_start + x * 4;
                                debug_assert!(
                                    pixel_idx + 3 < self.pixel_buffer.len(),
                                    "Pixel index out of bounds in render_to_pixel_buffer highlight"
                                );
                                if pixel_idx + 3 < self.pixel_buffer.len() {
                                    self.pixel_buffer[pixel_idx] = highlight_color[0];
                                    self.pixel_buffer[pixel_idx + 1] = highlight_color[1];
                                    self.pixel_buffer[pixel_idx + 2] = highlight_color[2];
                                    self.pixel_buffer[pixel_idx + 3] = highlight_color[3];
                                }
                            }
                        }
                    }
                }
            }
        }

        // 3. Render grid composite glyphs that fall inside the dirty rect using sparse lookup
        for gy in dirty.y1..=dirty.y2 {
            for gx in dirty.x1..=dirty.x2 {
                let Some(ch) = self.visible_char_at(gx, gy) else {
                    continue;
                };
                let neighbours = border_ink::Neighbours {
                    left: self.visible_char_at(gx - 1, gy),
                    right: self.visible_char_at(gx + 1, gy),
                    up: self.visible_char_at(gx, gy - 1),
                    down: self.visible_char_at(gx, gy + 1),
                };
                let x = gx as usize * glyph_w;
                let y = gy as usize * glyph_h;
                match border_ink::geometry_char(ch, neighbours) {
                    Some(geometry) => {
                        let mask = box_drawing::rasterize(geometry)
                            .expect("border_ink returns glyphs from the geometry table");
                        self.font_atlas.render_mask(
                            &mut self.pixel_buffer,
                            buffer_width,
                            x,
                            y,
                            &mask,
                            fg_color,
                        );
                    }
                    None => self.font_atlas.render_glyph(
                        &mut self.pixel_buffer,
                        buffer_width,
                        x,
                        y,
                        ch,
                        fg_color,
                    ),
                }
            }
        }

        // 4. Render preview ops that fall inside the dirty rect. The preview
        // overlay takes part in the same inference, so an ascii drag does not
        // turn dashed on release.
        let preview_color = [86, 156, 214, 179]; // rgba(86, 156, 214, 0.7)
        let preview_draws: Vec<(i32, i32, char)> = self
            .preview_ops
            .iter()
            .filter(|op| op.cell.is_visible() && dirty.contains(op.x, op.y))
            .map(|op| (op.x, op.y, op.cell.ch))
            .collect();
        let preview_geometry: Vec<Option<char>> = {
            let at = |x: i32, y: i32| {
                self.preview_ops
                    .iter()
                    .find(|op| op.x == x && op.y == y && op.cell.is_visible())
                    .map(|op| op.cell.ch)
                    .or_else(|| self.visible_char_at(x, y))
            };
            preview_draws
                .iter()
                .map(|&(x, y, ch)| {
                    border_ink::geometry_char(
                        ch,
                        border_ink::Neighbours {
                            left: at(x - 1, y),
                            right: at(x + 1, y),
                            up: at(x, y - 1),
                            down: at(x, y + 1),
                        },
                    )
                })
                .collect()
        };
        for ((x, y, ch), geometry) in preview_draws.into_iter().zip(preview_geometry) {
            let px = x as usize * glyph_w;
            let py = y as usize * glyph_h;
            match geometry {
                Some(glyph) => {
                    let mask = box_drawing::rasterize(glyph)
                        .expect("border_ink returns glyphs from the geometry table");
                    self.font_atlas.render_mask(
                        &mut self.pixel_buffer,
                        buffer_width,
                        px,
                        py,
                        &mask,
                        preview_color,
                    );
                }
                None => self.font_atlas.render_glyph(
                    &mut self.pixel_buffer,
                    buffer_width,
                    px,
                    py,
                    ch,
                    preview_color,
                ),
            }
        }

        // Update metric counters to track if we did a full or dirty rect render
        if needs_full {
            self.full_render_count += 1;
        } else {
            self.dirty_render_count += 1;
        }
    }
}

/// Escapes special XML/SVG characters in text elements.
fn escape_xml_char(c: char) -> String {
    match c {
        '<' => "&lt;".to_string(),
        '>' => "&gt;".to_string(),
        '&' => "&amp;".to_string(),
        '"' => "&quot;".to_string(),
        '\'' => "&apos;".to_string(),
        _ => c.to_string(),
    }
}

/// Helper function to parse hex color string into [r, g, b, a] bytes.
pub(crate) fn parse_hex_color(hex: &str) -> Option<[u8; 4]> {
    let hex = hex.trim_start_matches('#');
    if hex.len() == 6 {
        let r = u8::from_str_radix(&hex[0..2], 16).ok()?;
        let g = u8::from_str_radix(&hex[2..4], 16).ok()?;
        let b = u8::from_str_radix(&hex[4..6], 16).ok()?;
        Some([r, g, b, 255])
    } else if hex.len() == 8 {
        let r = u8::from_str_radix(&hex[0..2], 16).ok()?;
        let g = u8::from_str_radix(&hex[2..4], 16).ok()?;
        let b = u8::from_str_radix(&hex[4..6], 16).ok()?;
        let a = u8::from_str_radix(&hex[6..8], 16).ok()?;
        Some([r, g, b, a])
    } else {
        None
    }
}

impl AsciiEditor {
    /// Marks a cell as dirty for benchmarking purposes.
    pub fn mark_cell_dirty_for_bench(&mut self, x: i32, y: i32) {
        self.dirty_tracker.mark_dirty(x, y);
    }

    /// Topmost visible character at a cell across the layer stack.
    ///
    /// The `ascii` border inference needs the same composite the renderer
    /// draws, including neighbour cells, without allocating a full grid per
    /// frame.
    fn visible_char_at(&self, x: i32, y: i32) -> Option<char> {
        if !self.state.grid.in_bounds(x, y) {
            return None;
        }
        let active = self.layer_stack.active_index();
        for i in (0..self.layer_stack.len()).rev() {
            let layer = self
                .layer_stack
                .get(i)
                .expect("index comes from the stack length");
            if !layer.is_visible() {
                continue;
            }
            let grid = if i == active {
                &self.state.grid
            } else {
                layer.grid()
            };
            if let Some(cell) = grid.get(x, y) {
                if cell.is_visible() {
                    return Some(cell.ch);
                }
            }
        }
        None
    }
}
