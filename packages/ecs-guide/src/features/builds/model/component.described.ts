// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { FileSystems } from "../../compiler/model/index.js";

/** What each system of a chapter's files compiles to, as its last build that compiled said, and whether an edit since failed to compile. */
export const described = Symbol();

type Described = { readonly systems: readonly FileSystems[]; readonly stale: boolean };

declare module "@adobe/ecs" {
    interface Components {
        [described]: { type: Described; thread: "main" };
    }
}
