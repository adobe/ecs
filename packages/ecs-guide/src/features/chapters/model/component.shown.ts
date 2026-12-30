// © 2026 Adobe. MIT License. See /LICENSE for details.

/** The chapter the page shows: one at a time. */
export const shown = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [shown]: { type: true };
    }
}
