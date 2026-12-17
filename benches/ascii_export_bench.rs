use ascii_canvas::core::ascii_export::{export_grid, ExportOptions};
use ascii_canvas::core::grid::Grid;
use std::time::Instant;

const HEIGHT: usize = 64;
const WIDTHS: [usize; 3] = [1024, 2048, 4096];
const ITERATIONS: usize = 20;

fn main() {
    println!(
        "ASCII export scaling (release build, fixed height {HEIGHT}, {ITERATIONS} iterations)"
    );
    println!("width | total | per call | ns per emitted column");

    for width in WIDTHS {
        let mut grid = Grid::new(width, HEIGHT);
        for y in 0..HEIGHT as i32 {
            for x in 0..width as i32 {
                grid.set_char(x, y, 'X');
            }
        }

        let options = ExportOptions {
            trim_borders: false,
            ..Default::default()
        };

        let _ = export_grid(&grid, &options);
        let start = Instant::now();
        for _ in 0..ITERATIONS {
            let output = export_grid(&grid, &options);
            std::hint::black_box(output);
        }
        let duration = start.elapsed();

        let per_call = duration / (ITERATIONS as u32);
        let emitted_columns = width * HEIGHT * ITERATIONS;
        let per_column_ns = duration.as_nanos() / emitted_columns as u128;
        println!("{width} | {duration:?} | {per_call:?} | {per_column_ns} ns");
    }
}
