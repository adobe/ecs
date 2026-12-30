// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Source } from "../../../model/index.js";

/** Its example files as the reader has edited them, in the same order. They live on the thread that shows them. */
export const sources = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [sources]: { type: readonly Source[]; thread: "main" };
    }
}
