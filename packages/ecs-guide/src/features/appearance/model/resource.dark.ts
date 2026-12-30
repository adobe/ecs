// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Whether the system prefers a dark color scheme. */
export const dark = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [dark]: { type: boolean };
    }
}
