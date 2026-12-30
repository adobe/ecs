// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Whether the page is narrow enough to stack its columns, the prose above the example. */
export const stacked = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [stacked]: { type: boolean };
    }
}
