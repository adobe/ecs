// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Part } from "../part/part.js";

/**
 * What TypeScript says of what's at a place: its span in the file, its signature, its documentation, and its TSDoc tags
 * (`param`, `returns`, `example` and the rest), each as parts.
 */
export type QuickInfo = {
    readonly start: number; readonly length: number;
    readonly display: readonly Part[]; readonly documentation: readonly Part[];
    readonly tags: readonly { readonly name: string; readonly text: readonly Part[] }[];
};

export * as QuickInfo from "./index.js";
