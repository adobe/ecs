// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Facet } from "@codemirror/state";

/** What choosing a system's mark does, by its call's start. */
export const openSystem = Facet.define<(start: number) => void, (start: number) => void>({ combine: values => values[0] ?? (() => {}) });
