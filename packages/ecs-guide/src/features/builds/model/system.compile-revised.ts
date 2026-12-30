// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { revision, reviseShown, sources } from "../../examples/model/index.js";
import { runState } from "./component.run-state.js";

/** A chapter whose files were revised compiles again. */
export const compileRevised: System = System.create({
    kernel: false,
    components: { with: [revision, sources, runState], changed: [revision] },
    after: [reviseShown],
}, row => {
    if (row[revision] > 0 && row[sources].length > 0) row[runState] = "compiling";
});
