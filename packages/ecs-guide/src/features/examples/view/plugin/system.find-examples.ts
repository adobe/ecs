// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { root } from "../../../../view/index.js";
import { editor } from "../resource.editor.js";
import { filesElement } from "./resource.files-element.js";
import { resetElement } from "./resource.reset-element.js";
import { exampleArea } from "./resource.example-area.js";

/** Finds the editor, its file tabs, the reset button and the example area within the guide's root, as the root changes. */
export const findExamples: System = System.create({
    resources: { changed: [root] },
}, ({ resources }) => {
    const page = resources[root];
    resources[editor] = page?.querySelector("guide-editor") ?? null;
    resources[filesElement] = page?.querySelector("guide-files") ?? null;
    resources[resetElement] = page?.querySelector("guide-reset") ?? null;
    resources[exampleArea] = page?.querySelector<HTMLElement>(".example") ?? null;
});
