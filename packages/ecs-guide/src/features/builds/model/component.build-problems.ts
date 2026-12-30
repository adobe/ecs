// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Diagnostic } from "../../../model/index.js";

/** The ECS build's diagnostics of a chapter's files, as of their last compile. */
export const buildProblems = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [buildProblems]: { type: readonly Diagnostic[]; thread: "main" };
    }
}
