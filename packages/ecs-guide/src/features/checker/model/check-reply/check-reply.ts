// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Diagnostic } from "../../../../model/index.js";

/** A check's diagnostics; `failure` says why TypeScript itself failed, null when it didn't. */
export type CheckReply = { readonly kind: "checked"; readonly version: number; readonly diagnostics: readonly Diagnostic[]; readonly failure: string | null };

export * as CheckReply from "./index.js";
