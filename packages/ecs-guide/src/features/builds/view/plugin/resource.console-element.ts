// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { GuideConsole } from "../../elements/index.js";

/** The page's console; null until the page provides it. */
export const consoleElement = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [consoleElement]: { type: GuideConsole | null; thread: "main" };
    }
}
