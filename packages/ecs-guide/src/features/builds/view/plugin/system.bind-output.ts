// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../../chapters/model/index.js";
import { page } from "../../model/index.js";
import { outputElement } from "./resource.output-element.js";

/** Frames the shown chapter's latest run. */
export const bindOutput: System = System.create({
    readonly: true,
    components: { with: [shown, page], changed: [shown, page] },
    resources: { is: [outputElement] },
}, (row, { resources }) => {
    resources[outputElement].page = row[page];
});
