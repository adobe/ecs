// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";
import type { Diagnostic } from "../../../../../model/index.js";

/** The result of a chapter's files' revision, as a check or a compile of it gives it back. */
export type Result = { readonly chapter: Entity; readonly revision: number; readonly diagnostics: readonly Diagnostic[] };

export * as Result from "./index.js";
