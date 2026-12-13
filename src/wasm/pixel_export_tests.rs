//! Clean export contract: same artwork, never editor overlays or state changes.

use super::AsciiEditor;
use crate::core::tools::DrawOp;

#[test]
fn clean_pixels_match_canvas_theme_atlas_and_visible_composite() {
    let mut editor = AsciiEditor::new(4, 2);
    editor.set_theme("Light".into());
    editor.update_font_atlas_glyph('A' as u32, vec![255; 160]);
    editor.commit_ops(&[DrawOp::new(0, 0, 'A')]);
    editor.add_layer();
    editor.commit_ops(&[DrawOp::new(1, 0, 'B')]);
    editor.add_layer();
    editor.commit_ops(&[DrawOp::new(0, 0, 'X')]);
    editor.set_layer_visible(2, false);
    editor.render_to_pixel_buffer();
    let expected = editor.pixel_buffer.clone();
    assert_eq!(editor.export_pixel_buffer(), expected);
    assert_eq!(expected.len(), 4 * 8 * 2 * 20 * 4);

    editor.set_selection_for_test(0, 0, 3, 1);
    editor.preview_ops = vec![DrawOp::new(2, 0, '#')];
    editor.request_redraw();
    editor.render_to_pixel_buffer();
    assert_ne!(editor.pixel_buffer, expected, "fixture must have overlays");
    let display_pixels = editor.pixel_buffer.clone();
    let document = editor.serialize_document();
    let metrics = (editor.full_render_count(), editor.dirty_render_count());
    let history = (editor.undo_count(), editor.redo_count());
    let selection = editor.current_selection.as_ref().map(|s| s.bounds());
    let needs_redraw = editor.needs_redraw();
    assert_eq!(editor.export_pixel_buffer(), expected);
    assert_eq!(editor.pixel_buffer, display_pixels);
    assert_eq!(editor.serialize_document(), document);
    assert_eq!(
        (editor.full_render_count(), editor.dirty_render_count()),
        metrics
    );
    assert_eq!((editor.undo_count(), editor.redo_count()), history);
    assert_eq!(
        editor.current_selection.as_ref().map(|s| s.bounds()),
        selection
    );
    assert_eq!(editor.preview_ops.len(), 1);
    assert_eq!(editor.needs_redraw(), needs_redraw);
}

fn luma_at(pixels: &[u8], width: usize, x: usize, y: usize) -> u32 {
    let i = (y * width + x) * 4;
    let r = pixels[i] as u32;
    let g = pixels[i + 1] as u32;
    let b = pixels[i + 2] as u32;
    (r + g + b) / 3
}

/// The `ascii` style stores `+ - |`, which the atlas treats as text. The
/// border-aware path must still render one unbroken line on both axes, in the
/// canvas buffer and in the clean export alike.
#[test]
fn ascii_border_is_continuous_on_both_axes() {
    let mut editor = AsciiEditor::new(8, 5);
    let ops = [
        (0, 0, '+'),
        (1, 0, '-'),
        (2, 0, '-'),
        (3, 0, '+'),
        (0, 1, '|'),
        (3, 1, '|'),
        (0, 2, '+'),
        (1, 2, '-'),
        (2, 2, '-'),
        (3, 2, '+'),
    ]
    .map(|(x, y, ch)| DrawOp::new(x, y, ch));
    editor.commit_ops(&ops);
    editor.render_to_pixel_buffer();

    let width = editor.state.grid.width() * 8;
    // The left border's vertical stem: from the top-left corner's crossbar down
    // to the bottom-left corner's crossbar.
    for y in 7..=47 {
        assert!(
            luma_at(&editor.pixel_buffer, width, 3, y) > 100,
            "left border row {y} is un-inked"
        );
    }
    // The top border's horizontal stem runs from the top-left corner's stem
    // (cell 0, column 3) to the top-right corner's stem (cell 3, column 27).
    // The corner cells have no arm towards the outside, so column 0 is empty.
    for x in 3..=27 {
        assert!(
            luma_at(&editor.pixel_buffer, width, x, 7) > 100,
            "top border column {x} is un-inked"
        );
    }
    assert_eq!(
        editor.export_pixel_buffer(),
        editor.pixel_buffer,
        "the clean export must use the same border-aware path"
    );
}

/// A typed pipe has no border neighbour, so it must keep the atlas glyph rather
/// than becoming a full-height synthesized stem.
#[test]
fn typed_pipe_stays_on_the_font_path() {
    let mut editor = AsciiEditor::new(8, 3);
    editor.commit_ops(&[DrawOp::new(2, 1, '|')]);
    editor.render_to_pixel_buffer();

    let width = editor.state.grid.width() * 8;
    let cell_x = 2 * 8;
    let cell_y = 20;
    let stem_rows = (0..20)
        .filter(|&dy| luma_at(&editor.pixel_buffer, width, cell_x + 3, cell_y + dy) > 100)
        .count();
    assert!(
        stem_rows < 20,
        "a lone pipe rendered as a border stem in {stem_rows} of 20 rows"
    );
}

#[test]
fn export_excludes_live_unfinished_stroke_without_cancelling_it() {
    let mut editor = AsciiEditor::new(4, 2);
    editor.commit_ops(&[DrawOp::new(0, 0, 'A')]);
    let expected = editor.export_pixel_buffer();
    editor.set_tool("freehand".into());
    editor.begin_stroke();
    editor.extend_stroke(&[DrawOp::new(0, 0, 'X'), DrawOp::new(1, 0, '#')]);
    assert_eq!(editor.export_pixel_buffer(), expected);
    assert_eq!(editor.state.grid.get(0, 0).unwrap().ch, 'X');
    assert!(editor.stroke.is_some());
    editor.finish_stroke();
    assert_ne!(editor.export_pixel_buffer(), expected);
}
