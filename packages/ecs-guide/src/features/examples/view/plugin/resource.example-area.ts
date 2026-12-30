// © 2026 Adobe. MIT License. See /LICENSE for details.

/** The page's example area; null until the page provides it. */
export const exampleArea = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [exampleArea]: { type: HTMLElement | null; thread: "main" };
    }
}
