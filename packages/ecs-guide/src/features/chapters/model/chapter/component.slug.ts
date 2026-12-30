// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Its address: its title's anchor, as `resources`. */
export const slug = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [slug]: { type: string; public: "read" };
    }
}
