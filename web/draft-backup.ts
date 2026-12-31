import type { DraftSession, PreparedDocument } from './drafts.js';
import type { ToastFn } from './clipboard.js';

export const MAX_DRAFTS = 20;
const FORMAT = 'ascii-canvas-drafts';
const MAX_BYTES = 16_000_000;
interface Snapshot { name: string; document: string }

export function encodeBackup(drafts: Snapshot[]): string {
    return JSON.stringify({ format: FORMAT, version: 1, drafts });
}

/** Allocate names in file order, including collisions within the bundle. */
export function readBackup(raw: string, existing: string[], prepare: (json: string) => PreparedDocument) {
    if (new Blob([raw]).size > MAX_BYTES) throw new Error('Backup exceeds 16 MB');
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== 'object' || !('format' in data) || data.format !== FORMAT ||
        !('version' in data) || data.version !== 1 || !('drafts' in data) || !Array.isArray(data.drafts) ||
        !data.drafts.length || data.drafts.length > MAX_DRAFTS) throw new Error('Invalid or unsupported backup');
    const names = new Set(existing);
    const preview: string[] = [];
    const snapshots = data.drafts.map((item: unknown): Snapshot => {
        if (!item || typeof item !== 'object' || !('name' in item) || typeof item.name !== 'string' ||
            !item.name.trim() || item.name.length > 80 || !('document' in item) ||
            typeof item.document !== 'string') throw new Error('Invalid draft in backup');
        const base = item.name.trim();
        let name = base;
        for (let i = 2; names.has(name); i++) {
            const suffix = ` (${i})`;
            name = base.slice(0, 80 - suffix.length) + suffix;
        }
        names.add(name);
        preview.push(name === base ? name : `${base} → ${name}`);
        const next = prepare(item.document);
        try { return { name, document: next.json }; }
        finally { next.dispose(); }
    });
    return { snapshots, preview };
}

export function wireBackup(session: DraftSession, toast: ToastFn): void {
    document.getElementById('draft-backup')?.addEventListener('click', () => {
        const json = session.backup();
        if (!json) { toast('Failed to save. Backup cancelled. Download a .asc copy.', true); return; }
        const link = document.createElement('a');
        link.download = 'ascii-canvas-drafts.json';
        link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        try { link.click(); } finally { setTimeout(() => { URL.revokeObjectURL(link.href); }, 100); }
    });
    const input = document.querySelector<HTMLInputElement>('#draft-bundle');
    document.getElementById('draft-restore')?.addEventListener('click', () => input?.click());
    input?.addEventListener('change', () => {
        const file = input.files?.[0];
        input.value = '';
        if (file) void restoreFile(file);
    });

    async function restoreFile(file: File): Promise<void> {
        try {
            if (file.size > MAX_BYTES) throw new Error('Backup exceeds 16 MB');
            if (session.restore(await file.text(), message => confirm(message))) toast('Restored as new drafts');
        } catch (error) {
            toast(error instanceof Error ? error.message : 'Cannot read backup', true);
        }
    }
}
