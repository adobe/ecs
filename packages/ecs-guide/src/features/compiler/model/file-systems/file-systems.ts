// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { SystemDescription } from "../../../../../../ecs/src/implementation/compiler/memory-compiler.js";

/**
 * What each system of an example's file compiles to, by the file's name: located by its call's offsets, line and column
 * in the file's code as the request gave it.
 */
export type FileSystems = { readonly file: string; readonly systems: readonly SystemDescription[] };

export * as FileSystems from "./index.js";
