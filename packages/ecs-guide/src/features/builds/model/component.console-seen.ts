// © 2026 Adobe. MIT License. See /LICENSE for details.

/** How many of its run's lines the reader has seen in the Console. */
export const consoleSeen = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [consoleSeen]: { type: number };
    }
}
