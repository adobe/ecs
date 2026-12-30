// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entry } from "../entry/entry.js";

/** What a run's frame tells the guide's page, by `postMessage`, as its program runs. */
export type RunMessage =
    /** Lines the console took since the last message. */
    | { readonly kind: "logs"; readonly run: number; readonly entries: readonly Entry[] }
    /** Something was put in the page's `#output`, for the first time. */
    | { readonly kind: "rendered"; readonly run: number }
    /** Every module loaded and each `main` resolved. */
    | { readonly kind: "finished"; readonly run: number }
    /** A module failed to load, or its `main` rejected, which the last line says. */
    | { readonly kind: "failed"; readonly run: number };

export * as RunMessage from "./index.js";
