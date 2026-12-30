// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import { fileShown } from "../component.file-shown.js";
import { originals } from "../component.originals.js";
import { revealed } from "../component.revealed.js";
import { revision } from "../component.revision.js";
import { sources } from "../component.sources.js";

/** What a chapter is given with its example files. */
export const components = [originals, sources, fileShown, revealed, revision] as const satisfies Archetype;
