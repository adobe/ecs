// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import type { components } from "./components.js";

/** A chapter of the guide: its place, its address and title, whose it is, and its prose. */
export type Chapter = Archetype.Row<typeof components>;

export * as Chapter from "./index.js";
