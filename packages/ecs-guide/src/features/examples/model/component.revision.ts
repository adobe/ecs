// © 2026 Adobe. MIT License. See /LICENSE for details.

/** How many times its sources have been edited or shown, so a result can tell whether it's for the latest. */
export const revision = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [revision]: { type: number };
    }
}
