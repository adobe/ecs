// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Facet } from "@codemirror/state";
import type { HoverInfo } from "./hover-info/hover-info.js";

/** Asks what's at a position in the editor's document as it is now, or null for nothing. */
export const infoSource = Facet.define<(position: number) => Promise<HoverInfo | null>, (position: number) => Promise<HoverInfo | null>>({
    combine: values => values[0] ?? (async () => null),
});
