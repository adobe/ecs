// © 2026 Adobe. MIT License. See /LICENSE for details.

/** A package a run's frame imports: its name, and the names it exports, which its exports module re-exports. */
export type Exported = { readonly name: string; readonly names: readonly string[] };

export * as Exported from "./index.js";
