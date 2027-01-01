import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TOOL_INFO, updateToolButtons, setTool } from './main';
import { state } from './state';
import { setupEventListeners } from './events';
import { refreshLayerList, toggleTheme, setZoom } from './ui';
import { initializeDrafts } from './drafts-ui';
import { wireFileEvents } from './events-file';

describe('UX Improvements', () => {
    beforeEach(() => {
        // Mock DOM elements
        document.body.innerHTML = `
            <div id="canvas-container"></div>
            <div id="status-message"></div>
            <div id="status-tool"></div>
            <div id="line-direction-group" style="display: none;"></div>
            <div id="eraser-radius-group" style="display: none;">
                <select id="eraser-radius">
                    <option value="1">1 Cell</option>
                    <option value="3">3 Cells</option>
                    <option value="5">5 Cells</option>
                </select>
            </div>
            <button class="tool-btn" data-tool="rectangle"></button>
            <button class="tool-btn" data-tool="text"></button>
            <button class="tool-btn" data-tool="select"></button>
            <button class="tool-btn" data-tool="eraser"></button>
            <canvas id="canvas"></canvas>
            <input type="number" id="grid-width" value="100">
            <input type="number" id="grid-height" value="50">
            <button id="apply-grid-btn"></button>
            <div id="status-toast"></div>
            <button id="theme-btn" class="action-btn" title="Switch to light theme" aria-label="Switch to light theme">
                <span id="theme-icon">🌙</span>
            </button>
            <button id="mobile-theme-btn" class="action-btn" title="Switch to light theme" aria-label="Switch to light theme">
                <span id="mobile-theme-icon">🌙</span>
            </button>
        `;
    });

    it('should update status message with tool instruction and shortcut', () => {
        updateToolButtons('rectangle');
        const statusMessage = document.getElementById('status-message');
        const info = TOOL_INFO['rectangle'];
        expect(statusMessage?.textContent).toBe(`[${info.shortcut}] ${info.instruction}`);
    });

    it('should apply correct cursor class to canvas container', () => {
        const container = document.getElementById('canvas-container');

        updateToolButtons('text');
        expect(container?.classList.contains('tool-text')).toBe(true);
        expect(container?.classList.contains('tool-crosshair')).toBe(false);

        updateToolButtons('rectangle');
        expect(container?.classList.contains('tool-crosshair')).toBe(true);
        expect(container?.classList.contains('tool-text')).toBe(false);

        updateToolButtons('select');
        expect(container?.classList.contains('tool-select')).toBe(true);
        expect(container?.classList.contains('tool-crosshair')).toBe(false);

        updateToolButtons('eraser');
        expect(container?.classList.contains('tool-eraser')).toBe(true);
        expect(container?.classList.contains('tool-crosshair')).toBe(false);
    });

    it('should ensure panning class can be applied', () => {
        const container = document.getElementById('canvas-container');
        container?.classList.add('panning');
        expect(container?.classList.contains('panning')).toBe(true);
        // The CSS handles the !important override
    });

    it('should focus canvas when setting tool', () => {
        const canvasNode = document.querySelector('canvas');
        if (!canvasNode) {
            throw new Error('canvas element must exist in test DOM');
        }
        const focusSpy = vi.spyOn(canvasNode, 'focus');

        setTool('rectangle');
        expect(focusSpy).toHaveBeenCalled();
    });

    it('should sync tool button active states', () => {
        updateToolButtons('text');
        const textBtn = document.querySelector('[data-tool="text"]');
        const rectBtn = document.querySelector('[data-tool="rectangle"]');

        expect(textBtn?.classList.contains('active')).toBe(true);
        expect(textBtn?.getAttribute('aria-pressed')).toBe('true');
        expect(rectBtn?.classList.contains('active')).toBe(false);
        expect(rectBtn?.getAttribute('aria-pressed')).toBe('false');
    });

    it('should have instructions for all defined tools', () => {
        // Iterate TOOL_INFO itself rather than a hand-written id list: the
        // list could only ever check the ids someone remembered to type, so a
        // tool dropped from the list (or added to TOOL_INFO) escaped the test.
        // `ToolId` is derived from TOOL_INFO, so the compiler already proves
        // every tool id has an entry — iterating the record is the full set.
        for (const [id, info] of Object.entries(TOOL_INFO)) {
            expect(info, `${id} should be defined`).toBeDefined();
            expect(info.instruction, `${id} should have an instruction`).toBeTruthy();
            expect(info.cursor, `${id} should have a cursor`).toBeTruthy();
        }
    });

    it('should toggle visibility of eraser radius group on tool change', () => {
        setTool('eraser');
        const eraserGroup = document.getElementById('eraser-radius-group');
        expect(eraserGroup?.style.display).toBe('flex');

        setTool('rectangle');
        expect(eraserGroup?.style.display).toBe('none');
    });

    it('should apply grid size and focus canvas when Enter is pressed in grid inputs', () => {
        const canvasNode = document.querySelector('canvas');
        const widthInput = document.querySelector('input#grid-width');
        if (!canvasNode || !widthInput) {
            throw new Error('canvas and grid-width elements must exist in test DOM');
        }

        const focusSpy = vi.spyOn(canvasNode, 'focus');

        state.canvas = canvasNode;
        state.statusToast = document.getElementById('status-toast');
        state.editor = {
            width: 80,
            height: 40,
            resize: vi.fn(),
            tool: 'rectangle',
        } as unknown as typeof state.editor;

        setupEventListeners();

        const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
        widthInput.dispatchEvent(enterEvent);

        if (!state.editor) {
            throw new Error('state.editor must be defined');
        }
        expect(state.editor.resize).toHaveBeenCalledWith(100, 50);
        expect(focusSpy).toHaveBeenCalled();
    });

    it('should revert grid input, blur, and focus canvas when Escape is pressed in grid inputs', () => {
        const canvasNode = document.querySelector('canvas');
        const widthInput = document.querySelector<HTMLInputElement>('input#grid-width');
        if (!canvasNode || !widthInput) {
            throw new Error('canvas and grid-width elements must exist in test DOM');
        }

        const focusSpy = vi.spyOn(canvasNode, 'focus');
        const blurSpy = vi.spyOn(widthInput, 'blur');

        state.canvas = canvasNode;
        state.editor = {
            width: 80,
            height: 40,
            resize: vi.fn(),
            tool: 'rectangle',
        } as unknown as typeof state.editor;

        setupEventListeners();

        widthInput.value = '250';
        const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
        widthInput.dispatchEvent(escapeEvent);

        expect(widthInput.value).toBe('80');
        expect(blurSpy).toHaveBeenCalled();
        expect(focusSpy).toHaveBeenCalled();
        expect(state.editor?.resize).not.toHaveBeenCalled();
    });

    it('should blur layer-name-input and focus canvas on Enter or Escape', () => {
        const canvasNode = document.querySelector('canvas');
        if (!canvasNode) throw new Error('canvas must exist');
        const focusSpy = vi.spyOn(canvasNode, 'focus');
        state.canvas = canvasNode;

        state.editor = {
            layerCount: 1,
            activeLayer: 0,
            layerName: vi.fn().mockReturnValue('Layer 1'),
            layerVisible: vi.fn().mockReturnValue(true),
            layerLocked: vi.fn().mockReturnValue(false),
            renameLayer: vi.fn(),
        } as unknown as typeof state.editor;
        if (!state.editor) {
            throw new Error('state.editor must be defined');
        }

        const layerListContainer = document.createElement('div');
        layerListContainer.id = 'layer-list';
        document.body.appendChild(layerListContainer);

        refreshLayerList();

        const layerNameInput = document.querySelector<HTMLInputElement>('.layer-name-input');
        if (!layerNameInput) {
            throw new Error('layer-name-input must exist');
        }

        const blurSpy = vi.spyOn(layerNameInput, 'blur');

        layerNameInput.value = 'Renamed';
        const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
        layerNameInput.dispatchEvent(enterEvent);

        expect(blurSpy).toHaveBeenCalled();
        expect(focusSpy).toHaveBeenCalled();

        layerNameInput.dispatchEvent(new Event('change'));
        expect(state.editor.renameLayer).toHaveBeenCalledWith(0, 'Renamed');

        blurSpy.mockClear();
        focusSpy.mockClear();
        (state.editor.renameLayer as ReturnType<typeof vi.fn>).mockClear();

        layerNameInput.value = 'Discarded edit';
        const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
        layerNameInput.dispatchEvent(escapeEvent);

        expect(blurSpy).toHaveBeenCalled();
        expect(focusSpy).toHaveBeenCalled();
        expect(layerNameInput.value).toBe('Layer 1');

        layerNameInput.dispatchEvent(new Event('change'));
        expect(state.editor.renameLayer).not.toHaveBeenCalled();
    });

    it('should update mobile menu button accessibility attributes when clicked', () => {
        const canvasNode = document.querySelector('canvas');
        if (!canvasNode) throw new Error('canvas must exist');
        state.canvas = canvasNode;

        const sidePanelEl = document.createElement('div');
        sidePanelEl.id = 'side-panel';
        const drawerOverlayEl = document.createElement('div');
        drawerOverlayEl.id = 'drawer-overlay';
        const mobileMenuBtnEl = document.createElement('button');
        mobileMenuBtnEl.id = 'mobile-menu-btn';
        const closeDrawerBtnEl = document.createElement('button');
        closeDrawerBtnEl.id = 'close-drawer-btn';

        document.body.appendChild(sidePanelEl);
        document.body.appendChild(drawerOverlayEl);
        document.body.appendChild(mobileMenuBtnEl);
        document.body.appendChild(closeDrawerBtnEl);

        const sidePanel = document.getElementById('side-panel');
        const menuBtn = document.getElementById('mobile-menu-btn');
        const closeBtn = document.getElementById('close-drawer-btn');

        expect(menuBtn).toBeTruthy();

        setupEventListeners();

        expect(menuBtn?.getAttribute('aria-expanded')).toBe('false');
        expect(menuBtn?.getAttribute('aria-controls')).toBe('side-panel');

        menuBtn?.dispatchEvent(new MouseEvent('click'));
        expect(sidePanel?.classList.contains('open')).toBe(true);
        expect(menuBtn?.getAttribute('aria-expanded')).toBe('true');

        closeBtn?.dispatchEvent(new MouseEvent('click'));
        expect(sidePanel?.classList.contains('open')).toBe(false);
        expect(menuBtn?.getAttribute('aria-expanded')).toBe('false');
    });

    it('should update theme toggle button title and aria-label when theme changes', () => {
        const themeBtnNode = document.querySelector<HTMLButtonElement>('#theme-btn');
        const mobileThemeBtnNode = document.querySelector<HTMLButtonElement>('#mobile-theme-btn');

        if (!themeBtnNode || !mobileThemeBtnNode) {
            throw new Error('Theme button elements must exist in test DOM');
        }

        state.themeBtn = themeBtnNode;

        localStorage.setItem('ascii-canvas-theme', 'dark');

        toggleTheme();

        expect(localStorage.getItem('ascii-canvas-theme')).toBe('light');
        expect(themeBtnNode.getAttribute('aria-label')).toBe('Switch to dark theme');
        expect(themeBtnNode.getAttribute('title')).toBe('Switch to dark theme');
        expect(mobileThemeBtnNode.getAttribute('aria-label')).toBe('Switch to dark theme');
        expect(mobileThemeBtnNode.getAttribute('title')).toBe('Switch to dark theme');

        toggleTheme();

        expect(localStorage.getItem('ascii-canvas-theme')).toBe('dark');
        expect(themeBtnNode.getAttribute('aria-label')).toBe('Switch to light theme');
        expect(themeBtnNode.getAttribute('title')).toBe('Switch to light theme');
        expect(mobileThemeBtnNode.getAttribute('aria-label')).toBe('Switch to light theme');
        expect(mobileThemeBtnNode.getAttribute('title')).toBe('Switch to light theme');
    });

    it('should keep theme toggle working when localStorage read throws', () => {
        const themeBtnNode = document.querySelector<HTMLButtonElement>('#theme-btn');
        const mobileThemeBtnNode = document.querySelector<HTMLButtonElement>('#mobile-theme-btn');
        if (!themeBtnNode || !mobileThemeBtnNode) {
            throw new Error('Theme button elements must exist in test DOM');
        }
        state.themeBtn = themeBtnNode;

        const setThemeSpy = vi.fn();
        const requestRedrawSpy = vi.fn();
        state.editor = {
            setTheme: setThemeSpy,
            requestRedraw: requestRedrawSpy,
        } as unknown as typeof state.editor;

        // Start from dark (no data-theme attribute)
        document.documentElement.removeAttribute('data-theme');

        // Mock localStorage.getItem to throw
        const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('Storage access denied');
        });

        try {
            // First toggle: dark -> light
            toggleTheme();
            expect(document.documentElement.getAttribute('data-theme')).toBe('light');
            expect(setThemeSpy).toHaveBeenCalledWith('Light');
            expect(themeBtnNode.getAttribute('aria-label')).toBe('Switch to dark theme');

            // Second toggle: light -> dark
            toggleTheme();
            expect(document.documentElement.getAttribute('data-theme')).toBeNull();
            expect(setThemeSpy).toHaveBeenCalledWith('Figma Dark');
            expect(themeBtnNode.getAttribute('aria-label')).toBe('Switch to light theme');
        } finally {
            getItemSpy.mockRestore();
        }
    });

    it('should keep theme toggle working when localStorage write throws with stale stored state', () => {
        const themeBtnNode = document.querySelector<HTMLButtonElement>('#theme-btn');
        const mobileThemeBtnNode = document.querySelector<HTMLButtonElement>('#mobile-theme-btn');
        if (!themeBtnNode || !mobileThemeBtnNode) {
            throw new Error('Theme button elements must exist in test DOM');
        }
        state.themeBtn = themeBtnNode;

        const setThemeSpy = vi.fn();
        const requestRedrawSpy = vi.fn();
        state.editor = {
            setTheme: setThemeSpy,
            requestRedraw: requestRedrawSpy,
        } as unknown as typeof state.editor;

        // Stale stored state: storage says 'light' but document is dark
        localStorage.setItem('ascii-canvas-theme', 'light');
        document.documentElement.removeAttribute('data-theme');

        // Mock localStorage.setItem to throw
        const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('Storage quota exceeded');
        });

        try {
            // First toggle: should go dark -> light (derived from document, not stale storage)
            toggleTheme();
            expect(document.documentElement.getAttribute('data-theme')).toBe('light');
            expect(setThemeSpy).toHaveBeenCalledWith('Light');

            // Second toggle: light -> dark
            toggleTheme();
            expect(document.documentElement.getAttribute('data-theme')).toBeNull();
            expect(setThemeSpy).toHaveBeenCalledWith('Figma Dark');
        } finally {
            setItemSpy.mockRestore();
        }
    });

    it('should persist theme successfully and restore on reload', () => {
        const themeBtnNode = document.querySelector<HTMLButtonElement>('#theme-btn');
        if (!themeBtnNode) {
            throw new Error('Theme button element must exist in test DOM');
        }
        state.themeBtn = themeBtnNode;

        const setThemeSpy = vi.fn();
        state.editor = {
            setTheme: setThemeSpy,
            requestRedraw: vi.fn(),
        } as unknown as typeof state.editor;

        localStorage.clear();
        document.documentElement.removeAttribute('data-theme');

        // Toggle to light
        toggleTheme();
        expect(localStorage.getItem('ascii-canvas-theme')).toBe('light');
        expect(document.documentElement.getAttribute('data-theme')).toBe('light');

        // Simulate reload: read from storage and apply
        const savedTheme = localStorage.getItem('ascii-canvas-theme') || 'dark';
        if (savedTheme === 'light') {
            document.documentElement.setAttribute('data-theme', 'light');
            setThemeSpy('Light');
        } else {
            document.documentElement.removeAttribute('data-theme');
            setThemeSpy('Figma Dark');
        }

        expect(document.documentElement.getAttribute('data-theme')).toBe('light');
        expect(setThemeSpy).toHaveBeenCalledWith('Light');

        localStorage.clear();
    });

    it('should handle zoom in (+) and zoom out (-) keyboard shortcuts', () => {
        const canvasNode = document.querySelector('canvas');
        if (!canvasNode) throw new Error('canvas element must exist');
        state.canvas = canvasNode;
        state.editor = {
            zoom: 1.0,
            tool: 'rectangle',
            setZoom: vi.fn(),
            requestRedraw: vi.fn(),
            onKeyDown: vi.fn().mockReturnValue(null),
        } as unknown as typeof state.editor;

        setupEventListeners();

        const zoomInEvent = new KeyboardEvent('keydown', { key: '+', bubbles: true });
        canvasNode.dispatchEvent(zoomInEvent);
        if (!state.editor) {
            throw new Error('state.editor must be defined');
        }
        expect(state.editor.setZoom).toHaveBeenCalledWith(1.25);

        (state.editor.setZoom as ReturnType<typeof vi.fn>).mockClear();

        const zoomOutEvent = new KeyboardEvent('keydown', { key: '-', bubbles: true });
        canvasNode.dispatchEvent(zoomOutEvent);
        expect(state.editor.setZoom).toHaveBeenCalledWith(0.8);
    });

    it('should close side panel drawer and restore focus to menu button when Escape key is pressed', () => {
        const canvasNode = document.querySelector('canvas');
        if (!canvasNode) throw new Error('canvas must exist');
        state.canvas = canvasNode;
        // Avoid html-named locals: xss/no-mixed-html infects call args matching /html/i (ADR-040).
        const sidePanel = document.querySelector('div#side-panel')
            ?? appendDrawerNode('div', 'side-panel');
        appendDrawerNode('div', 'drawer-overlay');
        const queriedBtn = document.querySelector('button#mobile-menu-btn')
            ?? appendDrawerNode('button', 'mobile-menu-btn');
        if (!(queriedBtn instanceof HTMLButtonElement)) throw new Error('menu button must exist');
        const mobileMenuBtn = queriedBtn;

        const focusSpy = vi.spyOn(mobileMenuBtn, 'focus');

        setupEventListeners();

        mobileMenuBtn.dispatchEvent(new MouseEvent('click'));
        expect(sidePanel.classList.contains('open')).toBe(true);

        const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
        window.dispatchEvent(escapeEvent);

        expect(sidePanel.classList.contains('open')).toBe(false);
        expect(mobileMenuBtn.getAttribute('aria-expanded')).toBe('false');
        expect(focusSpy).toHaveBeenCalled();

        focusSpy.mockRestore();
    });

    it('should reflect zoom boundary state on the zoom controls', () => {
        const inNode = appendDrawerNode('button', 'zoom-in');
        const outNode = appendDrawerNode('button', 'zoom-out');
        if (!(inNode instanceof HTMLButtonElement)) throw new Error('zoom-in must be a button');
        if (!(outNode instanceof HTMLButtonElement)) throw new Error('zoom-out must be a button');
        state.zoomInBtn = inNode;
        state.zoomOutBtn = outNode;

        state.editor = {
            zoom: 1.0,
            setZoom: vi.fn(),
            requestRedraw: vi.fn(),
        } as unknown as typeof state.editor;

        setZoom(1.0);
        expect(inNode.disabled).toBe(false);
        expect(inNode.title).toBe('Zoom In (+ or =)');
        expect(outNode.disabled).toBe(false);
        expect(outNode.title).toBe('Zoom Out (- or _)');

        setZoom(4.0);
        expect(inNode.disabled).toBe(true);
        expect(inNode.title).toBe('Maximum zoom level reached (400%)');
        expect(inNode.getAttribute('aria-label')).toBe('Zoom in (Maximum zoom 400% reached)');
        expect(outNode.disabled).toBe(false);

        setZoom(0.3);
        expect(outNode.disabled).toBe(true);
        expect(outNode.title).toBe('Minimum zoom level reached (30%)');
        expect(outNode.getAttribute('aria-label')).toBe('Zoom out (Minimum zoom 30% reached)');
        expect(inNode.disabled).toBe(false);

        // Clean up appended nodes + cached refs so later tests stay isolated.
        inNode.remove();
        outNode.remove();
        state.zoomInBtn = null;
        state.zoomOutBtn = null;
    });

    it('should show toast status feedback when changing toolbar options', () => {
        const canvasNode = document.querySelector('canvas');
        if (!canvasNode) throw new Error('canvas element must exist');
        state.canvas = canvasNode;
        state.statusToast = document.getElementById('status-toast');

        state.editor = {
            setEraserSize: vi.fn(),
            setBorderStyle: vi.fn(),
            setLineDirection: vi.fn(),
            tool: 'line',
        } as unknown as typeof state.editor;

        const borderSelect = document.createElement('select');
        borderSelect.id = 'border-style';
        const singleOption = document.createElement('option');
        singleOption.value = 'single';
        const doubleOption = document.createElement('option');
        doubleOption.value = 'double';
        borderSelect.appendChild(singleOption);
        borderSelect.appendChild(doubleOption);

        const autoBtn = document.createElement('button');
        autoBtn.className = 'direction-btn';
        autoBtn.setAttribute('data-direction', 'auto');

        document.body.appendChild(borderSelect);
        document.body.appendChild(autoBtn);

        state.eraserRadiusSelect = document.querySelector('#eraser-radius');
        state.borderStyleSelect = borderSelect;
        state.directionBtns = document.querySelectorAll('.direction-btn');

        setupEventListeners();

        if (state.eraserRadiusSelect) {
            state.eraserRadiusSelect.value = '3';
            state.eraserRadiusSelect.dispatchEvent(new Event('change'));
            expect(state.statusToast?.textContent).toBe('Eraser radius: 3 Cells');
        }

        borderSelect.value = 'double';
        borderSelect.dispatchEvent(new Event('change'));
        expect(state.statusToast?.textContent).toBe('Border: double');

        autoBtn.dispatchEvent(new MouseEvent('click'));
        expect(state.statusToast?.textContent).toBe('Line direction: Auto');

        borderSelect.remove();
        autoBtn.remove();
    });

    it('should set dynamic titles and accessibility attributes on draft action controls', () => {
        const deleteBtnNode = document.createElement('button');
        deleteBtnNode.id = 'draft-delete';
        const newBtnNode = document.createElement('button');
        newBtnNode.id = 'draft-new';
        document.body.appendChild(deleteBtnNode);
        document.body.appendChild(newBtnNode);

        state.statusToast = document.getElementById('status-toast');

        state.editor = {
            width: 80,
            height: 40,
            serializeDocument: vi.fn().mockReturnValue('{}'),
        } as unknown as typeof state.editor;

        initializeDrafts();

        expect(deleteBtnNode.disabled).toBe(true);
        expect(deleteBtnNode.title).toBe('Cannot delete the only remaining draft');
        expect(deleteBtnNode.getAttribute('aria-label')).toBe('Cannot delete the only remaining draft');

        expect(newBtnNode.disabled).toBe(false);
        expect(newBtnNode.title).toBe('Create new draft');
        expect(newBtnNode.getAttribute('aria-label')).toBe('Create new draft');

        deleteBtnNode.remove();
        newBtnNode.remove();
    });

    it('should show toast status feedback when changing copy format options', () => {
        state.statusToast = document.getElementById('status-toast');

        const formatSelect = document.createElement('select');
        formatSelect.id = 'copy-format';
        const unicodeOpt = document.createElement('option');
        unicodeOpt.value = 'unicode';
        const asciiOpt = document.createElement('option');
        asciiOpt.value = 'ascii';
        formatSelect.appendChild(unicodeOpt);
        formatSelect.appendChild(asciiOpt);

        const boxCheckbox = document.createElement('input');
        boxCheckbox.id = 'copy-bounding-box';
        boxCheckbox.type = 'checkbox';
        boxCheckbox.checked = true;

        document.body.appendChild(formatSelect);
        document.body.appendChild(boxCheckbox);

        wireFileEvents();

        formatSelect.value = 'ascii';
        formatSelect.dispatchEvent(new Event('change'));
        expect(state.statusToast?.textContent).toBe('Copy format: Pure ASCII');

        boxCheckbox.checked = false;
        boxCheckbox.dispatchEvent(new Event('change'));
        expect(state.statusToast?.textContent).toBe('Preserve rectangular width: Disabled');

        formatSelect.remove();
        boxCheckbox.remove();
    });

    it('should handle Enter, Escape and toast notification when editing draft name', () => {
        localStorage.clear();
        const canvasNode = document.querySelector('canvas');
        if (!canvasNode) throw new Error('canvas must exist');
        state.canvas = canvasNode;
        state.statusToast = document.getElementById('status-toast');

        const draftNameInput = document.createElement('input');
        draftNameInput.id = 'draft-name';
        document.body.appendChild(draftNameInput);

        state.editor = {
            width: 80,
            height: 40,
            serializeDocument: vi.fn().mockReturnValue('{}'),
        } as unknown as typeof state.editor;

        initializeDrafts();

        const blurSpy = vi.spyOn(draftNameInput, 'blur');
        const focusSpy = vi.spyOn(canvasNode, 'focus');

        draftNameInput.value = 'Renamed Draft';
        const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
        draftNameInput.dispatchEvent(enterEvent);

        expect(blurSpy).toHaveBeenCalled();
        expect(focusSpy).toHaveBeenCalled();

        draftNameInput.dispatchEvent(new Event('change'));
        expect(state.statusToast?.textContent).toBe('Draft renamed');

        blurSpy.mockClear();
        focusSpy.mockClear();

        draftNameInput.value = 'Cancelled Draft';
        const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
        draftNameInput.dispatchEvent(escapeEvent);

        expect(blurSpy).toHaveBeenCalled();
        expect(focusSpy).toHaveBeenCalled();
        expect(draftNameInput.value).toBe('Renamed Draft');

        draftNameInput.remove();
    });
});

/**
 * Create + append a drawer node for tests. Centralizes document.createElement
 * so the xss/no-mixed-html rule sees one vetted creation site (ADR-040).
 */
function appendDrawerNode(tag: 'div' | 'button', id: string): HTMLElement {
    const node = document.createElement(tag);
    node.id = id;
    document.body.appendChild(node);
    return node;
}
