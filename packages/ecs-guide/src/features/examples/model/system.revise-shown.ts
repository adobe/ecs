// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../chapters/model/index.js";
import { revision } from "./component.revision.js";

/** Each chapter shown starts a new revision of its files, which builds them, so a chapter shown runs again. */
export const reviseShown: System = System.create({
    components: { with: [shown, revision], changed: [shown] },
}, row => {
    row[revision] += 1;
});
