// © 2026 Adobe. MIT License. See /LICENSE for details.

/** The part of the guide it's in, empty for one before the index's first part. */
export const part = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [part]: { type: string; public: "read" };
    }
}
