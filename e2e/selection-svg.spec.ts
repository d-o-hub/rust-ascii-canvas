import { expect, test } from '@playwright/test';
import { text } from 'node:stream/consumers';
import { clickGridCell, GLYPH_HEIGHT, GLYPH_WIDTH, openEditor } from './helpers';

test('downloaded selection SVG omits outside text and keeps editor state', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Desktop toolbar');
    await openEditor(page);
    const action = page.locator('#selection-svg-btn');
    await expect(action).toBeDisabled();
    await page.locator('[data-tool="text"]').click();
    await clickGridCell(page, 0, 0);
    await page.keyboard.type('OUT AB');
    await page.keyboard.press('Escape');
    await page.locator('[data-tool="select"]').click();
    const box = await page.locator('#canvas').boundingBox();
    if (!box) throw new Error('Missing canvas');
    await page.mouse.move(box.x + 6.5 * GLYPH_WIDTH, box.y + 1.5 * GLYPH_HEIGHT);
    await page.mouse.down();
    await page.mouse.move(box.x + 4.5 * GLYPH_WIDTH, box.y + 0.5 * GLYPH_HEIGHT, { steps: 5 });
    await page.mouse.up();
    await expect(action).toBeEnabled();
    const snapshot = () => page.evaluate(() => ({
        full: window.editor?.exportSvg(), selection: window.editor?.exportForCopy?.(),
        undo: window.editor?.can_undo, redo: window.editor?.can_redo,
    }));
    const before = await snapshot();
    expect(before.full).toContain('>O<');
    expect(before.selection).toContain('AB');
    const download = page.waitForEvent('download');
    await action.click();
    const svg = await text(await (await download).createReadStream());
    const parsed = await page.evaluate(source => {
        const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
        return [doc.documentElement.getAttribute('viewBox'), doc.documentElement.textContent];
    }, svg);
    expect(parsed).toEqual([`0 0 ${3 * GLYPH_WIDTH} ${2 * GLYPH_HEIGHT}`, 'AB']);
    expect(await snapshot()).toEqual(before);
});
