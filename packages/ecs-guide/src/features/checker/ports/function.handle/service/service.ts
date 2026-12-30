// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Diagnostic, Source } from "../../../../../model/index.js";
import type { QuickInfo } from "../../../model/index.js";

/**
 * TypeScript's language service over examples of a package, `owner`, by their names, kept between requests: `check`
 * gives each file's diagnostics, and `info` what's at a place in one, each of the files as given.
 */
export type Service = {
    readonly check: (owner: string, sources: readonly Source[]) => readonly Diagnostic[];
    readonly info: (owner: string, sources: readonly Source[], name: string, position: number) => QuickInfo | null;
};

export * as Service from "./index.js";
