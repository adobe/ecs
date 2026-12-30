// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { GuideReset } from "../../elements/index.js";

/** The page's reset button; null until the page provides it. */
export const resetElement = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [resetElement]: { type: GuideReset | null; thread: "main" };
    }
}
