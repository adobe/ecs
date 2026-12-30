// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * Lines of a file to show and select in the editor: lines the prose links, or a problem's; `serial` tells one request
 * from the last. They live on the thread that shows them.
 */
export const revealed = Symbol();

type Revealed = { readonly file: number; readonly from: number; readonly to: number; readonly column: number; readonly serial: number };

declare module "@adobe/ecs" {
    interface Components {
        [revealed]: { type: Revealed | null; thread: "main" };
    }
}
