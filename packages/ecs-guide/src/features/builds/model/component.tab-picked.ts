// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Whether the reader picked the tab a chapter shows. */
export const tabPicked = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [tabPicked]: { type: boolean };
    }
}
