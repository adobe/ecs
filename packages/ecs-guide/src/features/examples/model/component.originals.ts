// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Source } from "../../../model/index.js";

/** A chapter's example files as the guide has them. They live on the thread that shows them. */
export const originals = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [originals]: { type: readonly Source[]; thread: "main" };
    }
}
