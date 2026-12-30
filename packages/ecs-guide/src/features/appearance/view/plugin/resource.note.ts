// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { GuideNote } from "../../elements/index.js";

/** The page's WebGPU note; null until the page provides it. */
export const note = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [note]: { type: GuideNote | null; thread: "main" };
    }
}
