---
name: canvas-ux
description: Canvas editor interaction and accessibility checklist for ASCII Canvas. Read when changing tool behavior, keyboard navigation, focus handling, dynamic ARIA labels, status toasts, text caret rendering, clipboard export, shortcut discoverability, or zoom/pan behavior. Replaces the retired `.jules/palette.md` interaction notes.
---

# Canvas UX and Accessibility

Consolidated, durable interaction rules for the ASCII Canvas editor. They were
distilled from the retired `.jules/palette.md` scratch notes; the file is gone,
these rules are not. They complement the per-tool acceptance criteria in
[tool-validation](../tool-validation/SKILL.md): tool-validation asks "does the
tool work?", this skill asks "does the interaction feel and read right?"

## Procedure

When a change touches interaction, walk the matching rules below before the
verification tier. Each rule names the concrete UI contract to satisfy.

1. **Keyboard form submission** — text inputs in side-panel forms (draft
   naming, dimension fields, layer labels) must handle `Enter` (submit and
   restore canvas/main focus) and `Escape` (revert the value and restore
   canvas focus). Never leave focus stranded in an input after submit or
   cancel.
2. **Dynamic accessible labels** — dynamically created DOM entries (layers
   list, draft list) and every state-dependent control need explicit,
   contextual `aria-label`/`title` values set at render time. Static
   document-level labels cannot reach dynamic content.
3. **Explain disabled states** — when a control is disabled (undo with an
   empty stack, delete on the last draft, move on the top layer, create at
   the draft limit), the `aria-label`/`title` must say why ("Nothing to
   undo", "Cannot move the top layer further up"). Never ship a silent
   `disabled` toggle.
4. **Status toasts** — completing or rejecting an action (rename, save,
   create, delete, tool/option change) emits a `showToast` status message.
   Icon-only toolbar buttons pair an explicit, domain-scoped name
   ("Horizontal line direction") with a toast on change.
5. **Shortcut metadata and discoverability** — high-frequency actions
   (Select All, Reset Zoom) appear in the side-panel quick reference, not
   only in the help modal; toolbar buttons carry `aria-keyshortcuts`.
6. **Modifier-safe shortcuts** — shortcut handlers include character-level
   fallbacks for Shift/Alt chords (e.g. `)` for Shift+0) so international
   keyboard layouts do not lose actions.
7. **Text tool caret** — canvas text input renders a visible, blinking
   caret; newline resets the per-line buffer and start position so
   backspacing never desyncs from what is rendered.
8. **Clipboard fidelity** — copy/export paths normalize to CRLF, preserve
   right box borders, and keep uniform line widths, so pasted ASCII survives
   Notepad, TextEdit, and VS Code without wrapping or border drift.
9. **Modal and persistent-state hygiene** — modals move focus to a managed
   element and close on `Escape`; long-running keyboard-driven states such
   as Space-drag panning reset on window blur so switching context cannot
   leave a stuck UI state.
10. **Immediate tool feedback** — switching tools sets a tool-specific
    cursor and prints a short status-bar how-to hint; specialized tools
    (Eraser, Selection) get contextual feedback that shows what a gesture
    will affect.
11. **View centering** — zoom and fit-to-view actions recompute pan offsets
    so the grid stays centered in the viewport; Reset Zoom remains the
    escape hatch and stays documented.

## Failure and escalation

- A rule above conflicts with an existing acceptance criterion in
  [tool-validation](../tool-validation/SKILL.md): stop and record the
  conflict in `plans/` rather than silently picking one.
- New interaction patterns not covered here: extend this skill with the rule
  and the concrete contract, then update the root
  [AGENTS.md](../../../AGENTS.md) skills table only if the trigger scope
  changed.

## References

- Per-tool acceptance criteria: [tool-validation](../tool-validation/SKILL.md)
- Verification tiers and sensors: [verify](../verify/SKILL.md)
- Shared vocabulary: [.agents/references/glossary.md](../../references/glossary.md)
