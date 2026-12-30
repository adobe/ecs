// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Logged } from "./logged.js";

/** How many lines a run has logged. */
export const linesOf = (log: Logged): number => log.dropped + log.entries.length;
