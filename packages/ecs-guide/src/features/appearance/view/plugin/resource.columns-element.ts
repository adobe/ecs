// © 2026 Adobe. MIT License. See /LICENSE for details.

/** The splitter between the prose and the example; null until the page provides it. */
export const columnsElement = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [columnsElement]: { type: HTMLElement | null; thread: "main" };
    }
}
