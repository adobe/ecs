// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { F32 } from "@adobe/ecs";

/** A material's place among the document's, from 0, in the order they were added. */
export const materialOrder = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [materialOrder]: { type: F32 };
    }
}
