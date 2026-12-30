// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * A problem with an example, located in its file, counted from 1: TypeScript's, or the ECS build's (`Compiler.plugin()`
 * as the guide runs it in the browser). `length` is how many characters it spans, when its source tells.
 */
export type Diagnostic = {
    readonly kind: "typescript" | "build";
    readonly severity: "error" | "warning";
    readonly file: string;
    readonly message: string;
    readonly line: number | null;
    readonly column: number | null;
    readonly length: number | null;
};

export * as Diagnostic from "./index.js";
