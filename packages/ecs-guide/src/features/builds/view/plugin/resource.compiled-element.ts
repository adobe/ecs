// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { GuideCompiled } from "../../elements/index.js";

/** The page's list of what systems compile to; null until the page provides it. */
export const compiledElement = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [compiledElement]: { type: GuideCompiled | null; thread: "main" };
    }
}
