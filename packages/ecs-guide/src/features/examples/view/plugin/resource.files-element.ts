// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { GuideFiles } from "../../elements/index.js";

/** The page's file tabs; null until the page provides them. */
export const filesElement = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [filesElement]: { type: GuideFiles | null; thread: "main" };
    }
}
