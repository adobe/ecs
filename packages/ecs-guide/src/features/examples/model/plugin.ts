// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { reviseShown } from "./system.revise-shown.js";

/** Starts a revision of a chapter's files each time it's shown. */
export const plugin: Plugin = {
    systems: [reviseShown],
};
