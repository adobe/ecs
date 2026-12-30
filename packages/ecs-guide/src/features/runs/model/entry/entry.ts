// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * A line of a run's console: what it logged at a level, or an error nothing caught, `uncaught`, as a run of a world
 * left unawaited rejects.
 */
export type Entry = { readonly level: "log" | "info" | "warn" | "error" | "debug" | "uncaught"; readonly text: string };

export * as Entry from "./index.js";
