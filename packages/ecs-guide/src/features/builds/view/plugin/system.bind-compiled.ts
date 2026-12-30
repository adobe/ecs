// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../../chapters/model/index.js";
import { described, systemOpened } from "../../model/index.js";
import { compiledElement } from "./resource.compiled-element.js";

/** Lists what the shown chapter's systems compile to, and opens the one the reader chose. */
export const bindCompiled: System = System.create({
    readonly: true,
    components: { with: [shown, described, systemOpened], changed: [shown, described, systemOpened] },
    resources: { is: [compiledElement] },
}, (row, { resources }) => {
    resources[compiledElement].systems = row[described].systems;
    resources[compiledElement].stale = row[described].stale;
    resources[compiledElement].opened = row[systemOpened];
});
