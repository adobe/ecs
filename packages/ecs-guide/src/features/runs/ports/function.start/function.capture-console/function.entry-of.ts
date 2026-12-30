// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entry } from "../../../model/index.js";
import { formatLine } from "../function.format-line.js";

/** A line the console took at `level`, as the guide shows it. */
export const entryOf = (level: Entry["level"], values: readonly unknown[]): Entry => ({ level, text: formatLine(values) });
