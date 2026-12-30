// © 2026 Adobe. MIT License. See /LICENSE for details.
import { formatLine } from "./function.format-line.js";

/** An error by its name and message, and anything else thrown as the console writes it. */
export const describeError = (error: unknown): string => error instanceof Error ? `${error.name}: ${error.message}` : formatLine([error]);
