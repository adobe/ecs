// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Builds } from "./builds/builds.js";

/** The builds the page's examples go to; null until the app provides them. */
export const builds = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [builds]: { type: Builds | null; thread: "main" };
    }
}
