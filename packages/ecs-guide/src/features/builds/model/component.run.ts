// © 2026 Adobe. MIT License. See /LICENSE for details.

/** The run of a chapter's files the page shows, by its number: 0 before the first. */
export const run = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [run]: { type: number };
    }
}
