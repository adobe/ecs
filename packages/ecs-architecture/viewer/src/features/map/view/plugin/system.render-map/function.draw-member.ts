// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import type { MapRow } from "../../../elements/index.js";
import { plain } from "./function.plain.js";
import { row } from "./function.row.js";
import type { Drawing } from "./drawing/drawing.js";

/**
 * A TypeSpace member's row, or a type's that is no TypeSpace: a function `name(…): result`, a constant `name : type`, a
 * type `name = definition`, a place of its node. It has no ports.
 */
export const drawMember = (drawing: Drawing, member: MapNode): MapRow => {
    const type = plain(member.type ?? "");
    const joint = member.declares === "function" ? "" : member.declares === "type" ? " = " : " : ";
    return row(drawing, "declaration", [{ text: member.name, style: "name" }, ...(type === "" ? [] : [{ text: joint }, { text: type, style: "type" as const }])], {}, member.id);
};
