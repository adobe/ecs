// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../chapters/model/index.js";
import { originals } from "./component.originals.js";
import { revision } from "./component.revision.js";
import { sources } from "./component.sources.js";
import { unedited } from "./function.unedited.js";

/** Resets the shown chapter's files to the guide's. */
export const resetExamples: System = System.create({
    kernel: false,
    components: { with: [shown, sources, originals, revision] },
}, row => {
    if (unedited(row[sources], row[originals])) return;
    row[sources] = row[originals];
    row[revision] += 1;
});
