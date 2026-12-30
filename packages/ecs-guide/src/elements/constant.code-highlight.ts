// © 2026 Adobe. MIT License. See /LICENSE for details.
import { HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";

/** How the guide's code is highlighted: its editor's and the compiled code's. */
export const codeHighlight = HighlightStyle.define([
    { tag: tags.keyword, color: "var(--guide-code-keyword)" },
    { tag: [tags.string, tags.regexp], color: "var(--guide-code-string)" },
    { tag: [tags.number, tags.bool, tags.null], color: "var(--guide-code-number)" },
    { tag: tags.comment, color: "var(--guide-code-comment)", fontStyle: "italic" },
    { tag: [tags.typeName, tags.className], color: "var(--guide-code-type)" },
    { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "var(--guide-code-function)" },
    { tag: tags.propertyName, color: "var(--guide-code-property)" },
    // WAT's and WGSL's instructions and names, which only their views mark.
    { tag: tags.atom, color: "var(--guide-code-function)" },
    { tag: tags.labelName, color: "var(--guide-code-property)" },
]);
