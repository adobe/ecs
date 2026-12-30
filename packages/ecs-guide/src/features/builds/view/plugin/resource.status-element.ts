// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { GuideStatus } from "../../elements/index.js";

/** The page's status of a run; null until the page provides it. */
export const statusElement = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [statusElement]: { type: GuideStatus | null; thread: "main" };
    }
}
