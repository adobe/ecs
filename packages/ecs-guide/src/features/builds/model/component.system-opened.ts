// © 2026 Adobe. MIT License. See /LICENSE for details.

/** The system the reader last opened in the Compiled tab. */
export const systemOpened = Symbol();

/** A system to open in the Compiled tab, by its file and its call's start, once for each `serial`. */
type SystemOpened = { readonly file: string; readonly start: number; readonly serial: number };

declare module "@adobe/ecs" {
    interface Components {
        [systemOpened]: { type: SystemOpened | null; thread: "main" };
    }
}
