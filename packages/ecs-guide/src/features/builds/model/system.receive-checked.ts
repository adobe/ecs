// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { revision } from "../../examples/model/index.js";
import { typeProblems } from "./component.type-problems.js";
import type { Result } from "./internal/result/result.js";

/** Takes TypeScript's diagnostics of the chapter's latest revision. */
export const receiveChecked: System<Result> = System.create({
    target: "chapter",
    components: { with: [revision, typeProblems] },
}, (row, _context, input: Result) => {
    if (input.revision === row[revision]) row[typeProblems] = input.diagnostics;
});
