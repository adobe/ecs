// © 2026 Adobe. MIT License. See /LICENSE for details.

/** How wide the reader made the prose beside the example, in pixels; 0 for as the page lays it out. */
export const proseWidth = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [proseWidth]: { type: number };
    }
}
