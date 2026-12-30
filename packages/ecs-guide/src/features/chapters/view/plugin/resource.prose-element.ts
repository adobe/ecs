// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { GuideProse } from "../../elements/index.js";

/** The page's prose; null until the page provides it. */
export const proseElement = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [proseElement]: { type: GuideProse | null; thread: "main" };
    }
}
