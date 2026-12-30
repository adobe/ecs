// © 2026 Adobe. MIT License. See /LICENSE for details.
import { isSources } from "../../../model/index.js";
import type { CompileRequest } from "./compile-request/compile-request.js";
import type { Exported } from "./exported/exported.js";

const isStrings = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(item => typeof item === "string");

const isExported = (value: unknown): value is readonly Exported[] => Array.isArray(value)
    && value.every(item => typeof item === "object" && item !== null && typeof Reflect.get(item, "name") === "string" && isStrings(Reflect.get(item, "names")));

/** A compile's request, from a message the page posted; null for anything else. */
export const compileRequestOf = (data: unknown): CompileRequest | null => {
    if (typeof data !== "object" || data === null || Reflect.get(data, "kind") !== "compile") return null;
    const run: unknown = Reflect.get(data, "run");
    const owner: unknown = Reflect.get(data, "package");
    const files: unknown = Reflect.get(data, "files");
    const runs: unknown = Reflect.get(data, "runs");
    const runtime: unknown = Reflect.get(data, "runtime");
    const packages: unknown = Reflect.get(data, "packages");
    return typeof run === "number" && typeof owner === "string" && isSources(files) && (runs === null || typeof runs === "string") && typeof runtime === "string" && isExported(packages)
        ? { kind: "compile", run, package: owner, files, runs, runtime, packages } : null;
};
