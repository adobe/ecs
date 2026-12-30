// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../../chapters/model/index.js";
import { runState } from "../../model/index.js";
import { statusElement } from "./resource.status-element.js";

/** Shows where the shown chapter's run is. */
export const bindStatus: System = System.create({
    readonly: true,
    components: { with: [shown, runState], changed: [shown, runState] },
    resources: { is: [statusElement] },
}, (row, { resources }) => {
    resources[statusElement].state = row[runState];
});
