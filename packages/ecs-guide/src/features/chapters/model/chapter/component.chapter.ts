// © 2026 Adobe. MIT License. See /LICENSE for details.

/** A chapter of the guide. */
export const chapter = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [chapter]: { type: true; public: "read" };
    }
}
