// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { GuideNav } from "../../elements/index.js";

/** The page's navigation; null until the page provides it. */
export const nav = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [nav]: { type: GuideNav | null; thread: "main" };
    }
}
