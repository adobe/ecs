// © 2026 Adobe. MIT License. See /LICENSE for details.

/** A run of text TypeScript describes, by its kind: `keyword`, `className`, `parameterName`, `link` and the rest. */
export type Part = { readonly text: string; readonly kind: string };

export * as Part from "./index.js";
