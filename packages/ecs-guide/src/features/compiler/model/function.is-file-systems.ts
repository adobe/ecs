// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { SystemDescription } from "../../../../../ecs/src/implementation/compiler/memory-compiler.js";
import type { FileSystems } from "./file-systems/file-systems.js";

const backendKinds: ReadonlySet<unknown> = new Set(["compiled", "eligible", "registration", "none"]);

const isBackend = (value: unknown): boolean => typeof value === "object" && value !== null && backendKinds.has(Reflect.get(value, "kind"))
    && (typeof Reflect.get(value, "code") === "string" || typeof Reflect.get(value, "reason") === "string");

const isSystem = (value: unknown): value is SystemDescription => typeof value === "object" && value !== null
    && ["start", "end", "line", "column"].every(field => typeof Reflect.get(value, field) === "number")
    && typeof Reflect.get(value, "runs") === "string" && typeof Reflect.get(value, "kind") === "string"
    && ["js", "wasm", "wgsl"].every(field => isBackend(Reflect.get(value, field)));

/** Whether a value is what a reply says of each file's systems, as the page takes it from the compiler's worker. */
export const isFileSystems = (value: unknown): value is readonly FileSystems[] => Array.isArray(value) && value.every(item => {
    if (typeof item !== "object" || item === null || typeof Reflect.get(item, "file") !== "string") return false;
    const systems: unknown = Reflect.get(item, "systems");
    return Array.isArray(systems) && systems.every(isSystem);
});
