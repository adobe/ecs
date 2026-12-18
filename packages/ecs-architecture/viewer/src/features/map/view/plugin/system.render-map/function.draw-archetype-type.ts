// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapRow } from "../../../elements/index.js";
import { part } from "./function.part.js";
import { row } from "./function.row.js";
import type { Drawing } from "./type.drawing.js";

/** The row of a TypeSpace's type as its file writes it, `type = Archetype.Row<typeof components>`. It has no ports and no node. */
export const drawArchetypeType = (drawing: Drawing, type: string): MapRow => row(drawing, "declaration", [part("type", "name"), part(" = "), part(type, "type")]);
