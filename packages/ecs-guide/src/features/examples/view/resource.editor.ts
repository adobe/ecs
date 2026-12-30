// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { GuideEditor } from "../elements/index.js";

/** The page's editor, which the builds mark; null until the page provides it. */
export const editor = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [editor]: { type: GuideEditor | null; thread: "main" };
    }
}
