// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, System } from "@adobe/ecs";
import { revision } from "../../examples/model/index.js";
import { runState } from "./component.run-state.js";

/** The compiler's worker failed as the chapter's latest revision compiled, and starts again. */
export const receiveRetrying: System<{ readonly chapter: Entity; readonly revision: number }> = System.create({
    target: "chapter",
    components: { with: [revision, runState] },
}, (row, _context, input: { readonly chapter: Entity; readonly revision: number }) => {
    if (input.revision === row[revision] && (row[runState] === "waiting" || row[runState] === "compiling")) row[runState] = "retrying";
});
