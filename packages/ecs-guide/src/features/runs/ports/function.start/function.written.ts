// © 2026 Adobe. MIT License. See /LICENSE for details.
import { inspect } from "./function.inspect.js";

/** A value as the console writes it on its own: a string as it is. */
export const written = (value: unknown): string => typeof value === "string" ? value : inspect(value);
