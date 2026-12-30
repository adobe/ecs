// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Its place in the guide's order. */
export const chapterOrder = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [chapterOrder]: { type: number; public: "read" };
    }
}
