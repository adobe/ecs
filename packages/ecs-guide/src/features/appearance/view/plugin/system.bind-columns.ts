// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../../chapters/model/index.js";
import { sources } from "../../../examples/model/index.js";
import { proseWidth, stacked } from "../../model/index.js";
import { columnsElement } from "./resource.columns-element.js";

/**
 * Lets the reader resize the prose beside the example, side by side, to the width they last made it; stacked, or
 * without an example, there's nothing to resize.
 */
export const bindColumns: System = System.create({
    readonly: true,
    components: { with: [shown, sources] },
    resources: { is: [columnsElement] },
}, (row, { resources }) => {
    const element = resources[columnsElement];
    const resizable = !resources[stacked] && row[sources].length > 0;
    if (Reflect.get(element, "resizable") !== resizable) Reflect.set(element, "resizable", resizable);
    const width = resources[proseWidth];
    // A width the splitter already has, as it does while it's dragged, isn't written back.
    if (width > 0 && Math.round(Number(Reflect.get(element, "splitterPos"))) !== Math.round(width)) Reflect.set(element, "primarySize", `${Math.round(width)}px`);
});
