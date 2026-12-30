// © 2026 Adobe. MIT License. See /LICENSE for details.

/** The page of the frame of the run shown; null for none. */
export const page = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [page]: { type: string | null };
    }
}
