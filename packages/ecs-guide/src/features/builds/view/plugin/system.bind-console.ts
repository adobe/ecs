// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../../chapters/model/index.js";
import { logged } from "../../model/index.js";
import { consoleElement } from "./resource.console-element.js";

/** Shows what the shown chapter's run logged. */
export const bindConsole: System = System.create({
    readonly: true,
    components: { with: [shown, logged], changed: [shown, logged] },
    resources: { is: [consoleElement] },
}, (row, { resources }) => {
    resources[consoleElement].logged = row[logged];
});
