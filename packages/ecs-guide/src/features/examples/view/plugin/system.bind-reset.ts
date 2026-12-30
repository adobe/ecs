// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../../chapters/model/index.js";
import { originals, sources, unedited } from "../../model/index.js";
import { resetElement } from "./resource.reset-element.js";

/** Lets the reset button reset only a chapter edited. */
export const bindReset: System = System.create({
    readonly: true,
    components: { with: [shown, sources, originals], changed: [shown, sources] },
    resources: { is: [resetElement] },
}, (row, { resources }) => {
    resources[resetElement].disabled = unedited(row[sources], row[originals]);
});
