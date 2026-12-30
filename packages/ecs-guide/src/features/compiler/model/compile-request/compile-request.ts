// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Source } from "../../../../model/index.js";
import type { Exported } from "../exported/exported.js";

/**
 * Compiles a run's modules, examples of `package`: on success puts its files in the cache under `runs`, the service
 * worker's folder of runs, its exports modules loading `runtime` and re-exporting each of `packages`' names from it;
 * with `runs` null, only compiles them.
 */
export type CompileRequest = {
    readonly kind: "compile"; readonly run: number; readonly package: string; readonly files: readonly Source[];
    readonly runs: string | null; readonly runtime: string; readonly packages: readonly Exported[];
};

export * as CompileRequest from "./index.js";
