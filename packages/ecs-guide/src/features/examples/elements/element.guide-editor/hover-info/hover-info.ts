// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { InfoPart } from "../info-part/info-part.js";

/** What's at a place: its span, its signature, its documentation and its TSDoc tags. */
export type HoverInfo = {
    readonly start: number; readonly length: number;
    readonly display: readonly InfoPart[]; readonly documentation: readonly InfoPart[];
    readonly tags: readonly { readonly name: string; readonly text: readonly InfoPart[] }[];
};

export * as HoverInfo from "./index.js";
