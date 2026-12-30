// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Diagnostic } from "../../../../model/index.js";
import type { FileSystems } from "../file-systems/file-systems.js";

/**
 * A run compiled: the build's diagnostics, its page, null when a module failed or it had no folder of runs, whether
 * every module compiled, and what each module that compiled compiles each system to. `failure` says why the compiler itself failed, null when it didn't; `superseded` is set for
 * a request a later one replaced before it was compiled.
 */
export type CompileReply = {
    readonly kind: "compiled"; readonly run: number; readonly diagnostics: readonly Diagnostic[]; readonly page: string | null;
    readonly compiled: boolean; readonly systems: readonly FileSystems[]; readonly failure: string | null; readonly superseded: boolean;
};

export * as CompileReply from "./index.js";
