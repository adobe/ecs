// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import type { components } from "./components.js";

/** What a chapter's example files add to it: the guide's and the reader's, the one shown, and their revision. */
export type Example = Archetype.Row<typeof components>;

export * as Example from "./index.js";
