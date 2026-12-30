// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Diagnostic } from "../../../model/index.js";

/** TypeScript's diagnostics of a chapter's files, as of their last check. */
export const typeProblems = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [typeProblems]: { type: readonly Diagnostic[]; thread: "main" };
    }
}
