// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../../chapters/model/index.js";
import { editor } from "../../../examples/view/index.js";
import { builds } from "../../model/index.js";

/** Lets the editor ask TypeScript what's at a place in the shown chapter's files. */
export const bindQuickInfo: System = System.create({
    readonly: true,
    components: { with: [shown], changed: [shown] },
    resources: { is: [editor, builds] },
}, (row, { resources }) => {
    const { entity } = row;
    const service = resources[builds];
    resources[editor].quickInfo = (file, code, position) => service.info(entity, file, code, position);
});
