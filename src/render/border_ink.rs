//! Contextual geometry for the `ascii` border style.
//!
//! `-`, `|` and `+` are ordinary text, so [`crate::render::box_drawing`] never synthesizes them
//! from the codepoint alone; that would restyle every typed pipe. The `ascii`
//! style stores exactly those characters, and after an `.asc` round-trip they are
//! the only record of the border, so the renderer decides from the neighbourhood:
//! a cell that connects to another ascii border character is border ink, and a
//! cell with no connected neighbour keeps its font glyph.
//!
//! The geometry stays in one place. This module maps an inferred arm set back to
//! the glyph with the same topology (`+` with down and right arms is `┌`), so the
//! canvas and the SVG exporter consume [`box_drawing`] exactly as they do for the
//! Unicode styles. Both render paths go through [`geometry_char`].
//!
//! Mixed styles are deliberately not inferred: an ascii `-` next to a Unicode
//! `│` keeps its font glyph. That is the pre-existing behaviour; this module only
//! closes the measured `ascii` rectangle defect.

use crate::core::grid::Grid;

const UP: u8 = 1;
const DOWN: u8 = 2;
const LEFT: u8 = 4;
const RIGHT: u8 = 8;

/// The four orthogonal neighbours of a cell.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Neighbours {
    /// Character to the left.
    pub left: Option<char>,
    /// Character to the right.
    pub right: Option<char>,
    /// Character above.
    pub up: Option<char>,
    /// Character below.
    pub down: Option<char>,
}

/// Arms a participating character can supply, or `None` if it is not ascii border ink.
fn arms_of(ch: char) -> Option<u8> {
    match ch {
        '-' => Some(LEFT | RIGHT),
        '|' => Some(UP | DOWN),
        '+' => Some(UP | DOWN | LEFT | RIGHT),
        _ => None,
    }
}

/// The glyph with the same arm topology, or `None` for a shape the table lacks.
///
/// A single arm is intentionally absent: an ascii border normally ends in a `+`
/// corner, and synthesizing a stub where the table has no glyph would invent
/// geometry. Those cells keep their font glyph.
fn char_for_arms(arms: u8) -> Option<char> {
    if arms == (LEFT | RIGHT) {
        Some('─')
    } else if arms == (UP | DOWN) {
        Some('│')
    } else if arms == (DOWN | RIGHT) {
        Some('┌')
    } else if arms == (DOWN | LEFT) {
        Some('┐')
    } else if arms == (UP | RIGHT) {
        Some('└')
    } else if arms == (UP | LEFT) {
        Some('┘')
    } else if arms == (UP | DOWN | RIGHT) {
        Some('├')
    } else if arms == (UP | DOWN | LEFT) {
        Some('┤')
    } else if arms == (DOWN | LEFT | RIGHT) {
        Some('┬')
    } else if arms == (UP | LEFT | RIGHT) {
        Some('┴')
    } else if arms == (UP | DOWN | LEFT | RIGHT) {
        Some('┼')
    } else {
        None
    }
}

/// The glyph to synthesize for an ascii border cell, from its four neighbours.
///
/// Each neighbour contributes an arm only when it is itself ascii border ink
/// pointing back at this cell. `None` means "keep the font glyph": either the
/// character is not part of the ascii style, the cell has no border neighbour, or
/// the resulting shape has no glyph in the geometry table.
pub fn geometry_char(ch: char, neighbours: Neighbours) -> Option<char> {
    let own = arms_of(ch)?;
    let mut arms = 0;

    if own & UP != 0
        && neighbours
            .up
            .and_then(arms_of)
            .is_some_and(|a| a & DOWN != 0)
    {
        arms |= UP;
    }
    if own & DOWN != 0
        && neighbours
            .down
            .and_then(arms_of)
            .is_some_and(|a| a & UP != 0)
    {
        arms |= DOWN;
    }
    if own & LEFT != 0
        && neighbours
            .left
            .and_then(arms_of)
            .is_some_and(|a| a & RIGHT != 0)
    {
        arms |= LEFT;
    }
    if own & RIGHT != 0
        && neighbours
            .right
            .and_then(arms_of)
            .is_some_and(|a| a & LEFT != 0)
    {
        arms |= RIGHT;
    }

    char_for_arms(arms)
}

/// [`geometry_char`] for a cell in a grid, skipping invisible cells.
pub fn geometry_char_in_grid(grid: &Grid, x: i32, y: i32) -> Option<char> {
    let cell = grid.get(x, y)?;
    if !cell.is_visible() {
        return None;
    }
    let at = |dx: i32, dy: i32| {
        grid.get(x + dx, y + dy)
            .filter(|c| c.is_visible())
            .map(|c| c.ch)
    };
    geometry_char(
        cell.ch,
        Neighbours {
            left: at(-1, 0),
            right: at(1, 0),
            up: at(0, -1),
            down: at(0, 1),
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn n(
        left: Option<char>,
        right: Option<char>,
        up: Option<char>,
        down: Option<char>,
    ) -> Neighbours {
        Neighbours {
            left,
            right,
            up,
            down,
        }
    }

    #[test]
    fn ascii_corner_takes_only_its_connected_arms() {
        // +-
        // |
        assert_eq!(
            geometry_char('+', n(None, Some('-'), None, Some('|'))),
            Some('┌')
        );
        // -+
        //  |
        assert_eq!(
            geometry_char('+', n(Some('-'), None, None, Some('|'))),
            Some('┐')
        );
    }

    #[test]
    fn ascii_edges_and_junctions_map_to_their_topology() {
        assert_eq!(
            geometry_char('-', n(Some('+'), Some('+'), None, None)),
            Some('─')
        );
        assert_eq!(
            geometry_char('|', n(None, None, Some('+'), Some('+'))),
            Some('│')
        );
        assert_eq!(
            geometry_char('+', n(Some('-'), Some('-'), Some('|'), Some('|'))),
            Some('┼')
        );
    }

    #[test]
    fn typed_ascii_text_keeps_its_font_glyph() {
        assert_eq!(geometry_char('|', Neighbours::default()), None);
        assert_eq!(geometry_char('-', Neighbours::default()), None);
        assert_eq!(geometry_char('+', Neighbours::default()), None);
        assert_eq!(
            geometry_char('|', n(Some('A'), Some('B'), Some('C'), Some('D'))),
            None
        );
        assert_eq!(
            geometry_char('*', n(Some('*'), Some('*'), Some('*'), Some('*'))),
            None,
            "the dotted style must stay broken"
        );
    }

    #[test]
    fn mapped_glyphs_come_from_the_geometry_table() {
        for ch in ['─', '│', '┌', '┐', '└', '┘', '├', '┤', '┬', '┴', '┼'] {
            assert!(
                crate::render::box_drawing::rects_for(ch).is_some(),
                "{ch} is not in the geometry table"
            );
        }
    }

    #[test]
    fn a_single_arm_does_not_invent_a_glyph() {
        // A hyphen with only one connected side has no table entry, so it keeps
        // its font glyph rather than becoming a half-line.
        assert_eq!(geometry_char('-', n(None, Some('-'), None, None)), None);
        assert_eq!(geometry_char('+', n(None, Some('-'), None, None)), None);
    }

    #[test]
    fn grid_neighbours_produce_a_connected_rectangle() {
        let mut grid = Grid::new(6, 4);
        for (x, y, ch) in [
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
        ] {
            grid.set_char(x, y, ch);
        }
        assert_eq!(geometry_char_in_grid(&grid, 0, 0), Some('┌'));
        assert_eq!(geometry_char_in_grid(&grid, 3, 0), Some('┐'));
        assert_eq!(geometry_char_in_grid(&grid, 0, 2), Some('└'));
        assert_eq!(geometry_char_in_grid(&grid, 3, 2), Some('┘'));
        assert_eq!(geometry_char_in_grid(&grid, 1, 0), Some('─'));
        assert_eq!(geometry_char_in_grid(&grid, 0, 1), Some('│'));
        grid.set_char(5, 1, '|');
        assert_eq!(
            geometry_char_in_grid(&grid, 5, 1),
            None,
            "a typed pipe away from the border stays text"
        );
    }
}
