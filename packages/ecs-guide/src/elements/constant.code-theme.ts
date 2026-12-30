// © 2026 Adobe. MIT License. See /LICENSE for details.
import { EditorView } from "@codemirror/view";

/** The editor's look, shared by every view of code. */
export const codeTheme = EditorView.theme({
    "&": { height: "100%", fontSize: "var(--spectrum-font-size-75, 12px)", color: "var(--guide-code-text)", backgroundColor: "var(--guide-code-background)" },
    ".cm-scroller": { fontFamily: "var(--guide-code-font, ui-monospace, monospace)", lineHeight: "1.6" },
    ".cm-content": { padding: "var(--spectrum-spacing-100, 8px) 0" },
    ".cm-gutters": { backgroundColor: "var(--guide-code-background)", color: "var(--guide-code-gutter)", border: "none", paddingInlineStart: "var(--spectrum-spacing-75, 4px)" },
    ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--guide-code-active)" },
    ".cm-activeLineGutter": { color: "var(--guide-code-text)" },
    // drawSelection hides the native caret and draws its own, by its left border.
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--guide-code-caret)", borderLeftWidth: "2px" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionLayer .cm-selectionBackground": { backgroundColor: "var(--guide-code-selection)" },
    // Spectrum's focus indicator, inside the panel's edge, in place of CodeMirror's own.
    "&.cm-editor.cm-focused": { outline: "2px solid var(--spectrum-focus-indicator-color)", outlineOffset: "-2px" },
    // Every tooltip and panel CodeMirror can show, in place of its light base theme: lint's, autocomplete's and search's.
    ".cm-tooltip": {
        border: "1px solid var(--spectrum-gray-300)", borderRadius: "var(--spectrum-corner-radius-100, 4px)", overflow: "hidden",
        backgroundColor: "var(--spectrum-background-layer-2-color, var(--spectrum-gray-75))", color: "var(--spectrum-gray-800)",
        boxShadow: "var(--guide-elevation, 0 2px 8px rgba(0, 0, 0, 0.3))",
        font: "var(--spectrum-font-size-75, 12px)/1.45 var(--spectrum-sans-font-family-stack, system-ui, sans-serif)",
    },
    ".cm-tooltip-lint": { maxWidth: "min(560px, 90vw)" },
    ".cm-diagnostic": { padding: "6px 10px 6px 8px", color: "var(--spectrum-gray-800)" },
    ".cm-diagnostic + .cm-diagnostic": { borderTop: "1px solid var(--spectrum-gray-200)" },
    ".cm-diagnostic-error": { borderLeft: "3px solid var(--spectrum-negative-visual-color, var(--spectrum-red-900))" },
    ".cm-diagnostic-warning": { borderLeft: "3px solid var(--spectrum-notice-visual-color, var(--spectrum-orange-900))" },
    ".cm-diagnostic-info, .cm-diagnostic-hint": { borderLeft: "3px solid var(--spectrum-informative-visual-color, var(--spectrum-blue-900))" },
    ".cm-diagnosticSource": { color: "var(--spectrum-gray-700)", opacity: "1" },
    ".cm-diagnosticAction": { backgroundColor: "var(--spectrum-accent-background-color-default)", color: "var(--spectrum-white, white)" },
    ".cm-panels": { backgroundColor: "var(--spectrum-background-layer-2-color, var(--spectrum-gray-75))", color: "var(--spectrum-gray-800)", borderColor: "var(--spectrum-gray-300)" },
    ".cm-panel.cm-panel-lint ul [aria-selected], .cm-tooltip-autocomplete ul li[aria-selected]": {
        backgroundColor: "rgba(var(--spectrum-blue-500-rgb), 0.3)", color: "var(--spectrum-gray-900)",
    },
    ".cm-panel input, .cm-panel button, .cm-textfield": {
        backgroundColor: "var(--spectrum-background-layer-1-color)", color: "var(--spectrum-gray-800)", border: "1px solid var(--spectrum-gray-400)",
    },
});
