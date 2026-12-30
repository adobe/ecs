// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MarkedBackend } from "../marked-backend/marked-backend.js";

/** A system as the editor marks it: where its call starts, counted from 1, and what each backend gives it. */
export type MarkedSystem = {
    readonly start: number;
    readonly line: number;
    readonly column: number;
    readonly binding: string | null;
    readonly runs: string;
    readonly js: MarkedBackend;
    readonly wasm: MarkedBackend;
    readonly wgsl: MarkedBackend;
};

export * as MarkedSystem from "./index.js";
