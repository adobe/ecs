// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Diagnostic } from "./diagnostic/diagnostic.js";

const isCount = (value: unknown): boolean => value === null || typeof value === "number";

/** Whether a worker's message holds a diagnostic. */
export const isDiagnostic = (value: unknown): value is Diagnostic => typeof value === "object" && value !== null
    && (Reflect.get(value, "kind") === "typescript" || Reflect.get(value, "kind") === "build")
    && (Reflect.get(value, "severity") === "error" || Reflect.get(value, "severity") === "warning")
    && typeof Reflect.get(value, "file") === "string" && typeof Reflect.get(value, "message") === "string"
    && isCount(Reflect.get(value, "line")) && isCount(Reflect.get(value, "column")) && isCount(Reflect.get(value, "length"));
