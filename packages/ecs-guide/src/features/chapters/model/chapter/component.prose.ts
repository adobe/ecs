// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Its prose, as HTML. */
export const prose = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [prose]: { type: string; public: "read" };
    }
}
