// © 2026 Adobe. MIT License. See /LICENSE for details.

/** A file of a run, by its path in the run's folder, its text and its type. */
export type RunFile = { readonly path: string; readonly text: string; readonly type: string };

export * as RunFile from "./index.js";
