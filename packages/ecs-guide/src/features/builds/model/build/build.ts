// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import type { components } from "./components.js";

/** What a chapter's builds leave: its problems, its run and what it logged, the tab shown, and what its systems compile to. */
export type Build = Archetype.Row<typeof components>;

export * as Build from "./index.js";
