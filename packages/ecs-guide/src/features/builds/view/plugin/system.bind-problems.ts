// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../../chapters/model/index.js";
import { fileShown, sources } from "../../../examples/model/index.js";
import { editor } from "../../../examples/view/index.js";
import { buildProblems, typeProblems } from "../../model/index.js";
import { problemsElement } from "./resource.problems-element.js";

/** Lists the shown chapter's problems, and marks the shown file's in the editor. */
export const bindProblems: System = System.create({
    readonly: true,
    components: { with: [shown, typeProblems, buildProblems, sources, fileShown], changed: [shown, typeProblems, buildProblems, fileShown] },
    resources: { is: [problemsElement, editor] },
}, (row, { resources }) => {
    const all = [...row[buildProblems], ...row[typeProblems]];
    resources[problemsElement].problems = all;
    const name = row[sources][row[fileShown]]?.name;
    resources[editor].problems = all.filter(problem => problem.file === name);
});
