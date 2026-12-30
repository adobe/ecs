// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Its title. */
export const title = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [title]: { type: string; public: "read" };
    }
}
