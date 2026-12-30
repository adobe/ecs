// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../../chapters/model/index.js";
import { buildProblems, consoleSeen, Logged, logged, tab, typeProblems } from "../../model/index.js";
import { tabsElement } from "./resource.tabs-element.js";

/**
 * Shows the shown chapter's tab of the run's window, and on each tab what it holds: the Console's lines logged since it
 * was last shown, and the Problems, each saying whether an error is among them.
 */
export const bindTabs: System = System.create({
    readonly: true,
    components: { with: [shown, tab, logged, consoleSeen, typeProblems, buildProblems], changed: [shown, tab, logged, consoleSeen, typeProblems, buildProblems] },
    resources: { is: [tabsElement] },
}, (row, { resources }) => {
    const log = row[logged];
    const unseen = log.entries.slice(Math.max(row[consoleSeen] - log.dropped, 0));
    const problems = [...row[buildProblems], ...row[typeProblems]];
    resources[tabsElement].selected = row[tab];
    resources[tabsElement].badges = {
        console: { count: Logged.linesOf(log) - row[consoleSeen], errors: unseen.some(entry => entry.level === "error" || entry.level === "uncaught") },
        output: { count: 0, errors: false },
        problems: { count: problems.length, errors: problems.some(problem => problem.severity === "error") },
        compiled: { count: 0, errors: false },
    };
});
