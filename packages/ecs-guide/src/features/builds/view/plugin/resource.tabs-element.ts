// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { GuideTabs } from "../../elements/index.js";

/** The page's window of a run; null until the page provides it. */
export const tabsElement = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [tabsElement]: { type: GuideTabs | null; thread: "main" };
    }
}
