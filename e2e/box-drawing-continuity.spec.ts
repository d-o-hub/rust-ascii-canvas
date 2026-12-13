/** Assert that box-drawing borders are continuous after rasterization. */
import { expect, test } from '@playwright/test';
import { openEditor, requireAsciiContent } from './helpers';
import {
    borderProfile,
    cellCentre,
    cellInk,
    expectContinuous,
    RECT,
    waitForPaint,
} from './border-profile';

test.describe('Box-drawing border continuity', () => {
    test.beforeEach(async ({ page }) => {
        await openEditor(page);
        await page.click('[data-tool="rectangle"]');

        const from = await cellCentre(page, RECT.left, RECT.top);
        const to = await cellCentre(page, RECT.right, RECT.bottom);
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 10 });
        await page.mouse.up();
        await waitForPaint(page);
    });

    test('the document really contains vertical border glyphs', async ({ page }) => {
        const ascii = await requireAsciiContent(page);
        const rows = ascii.split('\n').filter((row) => row.includes('│'));
        expect(rows.length).toBeGreaterThanOrEqual(RECT.bottom - RECT.top - 1);
    });

    test('renders the horizontal border as one continuous line', async ({ page }) => {
        expectContinuous(await borderProfile(page, 'h'), 'h');
    });

    test('renders the vertical border as one continuous line', async ({ page }) => {
        expectContinuous(await borderProfile(page, 'v'), 'v');
    });
});

/**
 * Pasted junctions must be geometry, not the `?` fallback.
 *
 * `├ ┤ ┬ ┴ ┼` were absent from the atlas until 4b81b5f, so a pasted one missed
 * the atlas and `render_glyph` fell back to `?` — one wide glyph with no ink on
 * the stem axes. This asserts the user-visible result instead of the lookup: a
 * pasted junction inks the arms of its own topology end to end.
 */
test.describe('Pasted box-drawing junctions', () => {
    test.beforeEach(async ({ page }) => {
        await openEditor(page);
    });

    test('renders a pasted junction as connected arms, not ?', async ({ page }) => {
        // A one-row selection fixes the paste origin at cell (5, 3).
        await page.click('[data-tool="select"]');
        const from = await cellCentre(page, 5, 3);
        const to = await cellCentre(page, 9, 3);
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 5 });
        await page.mouse.up();
        await waitForPaint(page);

        await page.evaluate(() => {
            const paste = new ClipboardEvent('paste', {
                bubbles: true,
                cancelable: true,
                clipboardData: new DataTransfer(),
            });
            // Firefox drops data passed to the constructor; set it on the event.
            paste.clipboardData?.setData('text/plain', '├┤┬┴┼');
            window.dispatchEvent(paste);
        });
        await waitForPaint(page);

        const ascii = await requireAsciiContent(page);
        expect(ascii).toContain('├┤┬┴┼');

        const [teeRight, teeLeft, teeDown, teeUp, cross] = await cellInk(page, [
            { x: 5, y: 3 },
            { x: 6, y: 3 },
            { x: 7, y: 3 },
            { x: 8, y: 3 },
            { x: 9, y: 3 },
        ]);

        const expectInked = (values: number[], label: string): void => {
            expect(values.length, `${label} sampled nothing`).toBeGreaterThan(0);
            expect(
                values.every((value) => value > 120),
                `${label} is not continuous: ${JSON.stringify(values)}`
            ).toBe(true);
        };

        // Each tee inks the three arms of its own topology. A `?` inks none of
        // these runs, so the first failing label names the missing glyph.
        expectInked(teeRight.row.slice(3), '├ right arm');
        expectInked(teeRight.col, '├ vertical stem');
        expectInked(teeLeft.row.slice(0, 4), '┤ left arm');
        expectInked(teeLeft.col, '┤ vertical stem');
        expectInked(teeDown.row, '┬ horizontal stem');
        expectInked(teeDown.col.slice(7), '┬ down arm');
        expectInked(teeUp.row, '┴ horizontal stem');
        expectInked(teeUp.col.slice(0, 8), '┴ up arm');
        expectInked(cross.row, '┼ horizontal stem');
        expectInked(cross.col, '┼ vertical stem');
    });
});
