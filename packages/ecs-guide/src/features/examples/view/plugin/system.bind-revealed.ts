// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../../chapters/model/index.js";
import { revealed } from "../../model/index.js";
import { editor } from "../resource.editor.js";

/** Shows the lines asked for in the editor. */
export const bindRevealed: System = System.create({
    readonly: true,
    components: { with: [shown, revealed], changed: [shown, revealed] },
    resources: { is: [editor] },
}, (row, { resources }) => {
    resources[editor].revealed = row[revealed];
});
