// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { GuideOutput } from "../../elements/index.js";

/** The page's frame of a run; null until the page provides it. */
export const outputElement = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [outputElement]: { type: GuideOutput | null; thread: "main" };
    }
}
