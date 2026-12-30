// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../../chapters/model/index.js";
import { fileShown, sources } from "../../model/index.js";
import { editor } from "../resource.editor.js";
import { exampleArea } from "./resource.example-area.js";
import { filesElement } from "./resource.files-element.js";

/** Puts the shown chapter's shown file in the editor, and its files in the tabs; a chapter without examples hides them. */
export const bindEditor: System = System.create({
    readonly: true,
    components: { with: [shown, sources, fileShown], changed: [shown, sources, fileShown] },
    resources: { is: [editor, filesElement, exampleArea] },
}, (row, { resources }) => {
    const file = row[sources][row[fileShown]];
    resources[exampleArea].hidden = file === undefined;
    resources[editor].file = file ?? { name: "", code: "" };
    resources[filesElement].names = row[sources].map(item => item.name);
    resources[filesElement].selected = row[fileShown];
});
