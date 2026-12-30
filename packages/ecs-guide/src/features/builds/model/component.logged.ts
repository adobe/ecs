// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Logged } from "./logged/logged.js";

/** What a chapter's latest run logged. */
export const logged = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [logged]: { type: Logged; thread: "main" };
    }
}
