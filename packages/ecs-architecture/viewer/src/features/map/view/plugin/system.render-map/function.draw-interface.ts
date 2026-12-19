// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import type { MapBox } from "../../../elements/index.js";
import { byName } from "./function.by-name.js";
import { drawDeclaration } from "./function.draw-declaration.js";
import { drawArchetype } from "./function.draw-archetype.js";
import { drawArchetypeType } from "./function.draw-archetype-type.js";
import { drawMember } from "./function.draw-member.js";
import { drawIndex } from "./function.draw-index.js";
import { drawElement } from "./function.draw-element.js";
import { drawPlugin } from "./function.draw-plugin.js";
import { drawSystems } from "./function.draw-systems.js";
import { row } from "./function.row.js";
import type { Drawing } from "./drawing/drawing.js";

/**
 * A module's interface, top to bottom: a TypeSpace's type and members, a box of its other types, a box each of its components, archetypes, resources and indexes, its elements, a box of
 * its systems, and its plugins; each group by name, empty groups not shown; null for a module showing nothing of its own.
 */
export const drawInterface = (drawing: Drawing, module: MapNode): HTMLElement | null => {
    const parts = drawing.childrenOf(module.id);
    const of = (kind: MapNode["kind"]): MapNode[] => parts.filter(each => each.kind === kind).sort(byName);
    const systems = of("system");
    const elements = parts.filter(each => each.kind === "element");
    const plugins = of("plugin");
    const typeNode = parts.find(each => each.kind === "type" && each.typeSpace === module.id);
    const types = of("type").filter(each => each.typeSpace === undefined);
    const members = of("member");
    const data = (["component", "archetype", "resource", "index"] as const).map(kind => ({ kind, shown: of(kind) }));
    if (data.every(each => each.shown.length === 0) && systems.length + elements.length + plugins.length + members.length + types.length === 0 && typeNode === undefined) return null;
    const list = document.createElement("div");
    list.className = "interface";
    // A TypeSpace's type heads its box, then its public members.
    if (typeNode !== undefined || members.length > 0) {
        const box = group(drawing, "members", false);
        if (typeNode?.type !== undefined) box.append(drawArchetypeType(drawing, typeNode.type, typeNode.id));
        for (const each of members) box.append(drawMember(drawing, each));
        list.append(box);
    }
    // A module's types that are no TypeSpace, each as a TypeSpace's type is shown, without members.
    if (types.length > 0) {
        const box = group(drawing, "types", true);
        for (const each of types) box.append(drawMember(drawing, { ...each, declares: "type" }));
        list.append(box);
    }
    for (const { kind, shown } of data) {
        if (shown.length === 0) continue;
        // A TypeSpace's archetype is its member `components`, which its folder's heading already says is the archetype's.
        const box = group(drawing, variants[kind], !(kind === "archetype" && shown.some(each => each.typeSpace === module.id)));
        for (const each of shown) {
            // A TypeSpace's type is shown before its `components`, as the type it makes the archetype.
            if (kind === "archetype" && each.typeSpace === module.id && each.type !== undefined) box.append(drawArchetypeType(drawing, each.type));
            box.append(kind === "index" ? drawIndex(drawing, each) : kind === "archetype" ? drawArchetype(drawing, each) : drawDeclaration(drawing, each));
        }
        list.append(box);
    }
    for (const element of elements) list.append(drawElement(drawing, element));
    if (systems.length > 0) list.append(drawSystems(drawing, systems));
    for (const plugin of plugins) list.append(drawPlugin(drawing, plugin));
    return list;
};

/** The box of each kind of data. */
const variants = { component: "components", archetype: "archetypes", resource: "resources", index: "indexes" } as const;

/** A group's box, headed by what it holds. */
const group = (drawing: Drawing, variant: (typeof variants)[keyof typeof variants] | "members" | "types", headed: boolean): MapBox => {
    const box = document.createElement("map-box");
    box.variant = variant;
    if (headed) box.append(row(drawing, "heading", [{ text: variant, style: "group" }]));
    return box;
};

