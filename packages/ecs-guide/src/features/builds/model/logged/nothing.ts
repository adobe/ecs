// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Logged } from "./logged.js";

/** A console with no lines. */
export const nothing: Logged = { entries: [], dropped: 0 };
