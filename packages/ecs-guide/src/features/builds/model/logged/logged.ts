// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entry } from "../../../runs/model/index.js";

/** A run's console: its latest lines, at most `keptLines`, and how many came before them. */
export type Logged = { readonly entries: readonly Entry[]; readonly dropped: number };

export * as Logged from "./index.js";
