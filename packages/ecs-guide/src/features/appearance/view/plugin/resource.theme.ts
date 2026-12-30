// © 2026 Adobe. MIT License. See /LICENSE for details.

/** The page's Spectrum theme; null until the page provides it. */
export const theme = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [theme]: { type: HTMLElement | null; thread: "main" };
    }
}
