// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { addBuilds } from "./system.add-builds.js";
import { compileRevised } from "./system.compile-revised.js";
import { forgetHiddenRun } from "./system.forget-hidden-run.js";

/** Gives each chapter with examples what its builds leave, and compiles it again as its files are revised. */
export const plugin: Plugin = {
    systems: [addBuilds, forgetHiddenRun, compileRevised],
};
