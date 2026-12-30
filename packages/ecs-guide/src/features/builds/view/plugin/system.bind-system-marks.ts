// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../../chapters/model/index.js";
import { fileShown, sources } from "../../../examples/model/index.js";
import { editor } from "../../../examples/view/index.js";
import { described } from "../../model/index.js";

/** Marks the shown file's systems in the editor at their calls. */
export const bindSystemMarks: System = System.create({
    readonly: true,
    components: { with: [shown, described, sources, fileShown], changed: [shown, described, fileShown] },
    resources: { is: [editor] },
}, (row, { resources }) => {
    const name = row[sources][row[fileShown]]?.name;
    resources[editor].systems = row[described].systems.find(file => file.file === name)?.systems ?? [];
    resources[editor].systemsStale = row[described].stale;
});
