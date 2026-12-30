// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Which of its files the editor shows, by index. */
export const fileShown = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [fileShown]: { type: number };
    }
}
