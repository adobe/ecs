// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Source } from "../../../../model/index.js";

/** Checks a chapter's files, examples of the package `owner`, by their names: TypeScript's diagnostics for each, as of `version`. */
export type CheckRequest = { readonly kind: "check"; readonly version: number; readonly owner: string; readonly files: readonly Source[] };

export * as CheckRequest from "./index.js";
