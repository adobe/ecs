// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { Chapter } from "../../chapters/model/index.js";
import { revision } from "../../examples/model/index.js";
import { Build } from "./build/build.js";
import { buildProblems } from "./component.build-problems.js";
import { consoleSeen } from "./component.console-seen.js";
import { described } from "./component.described.js";
import { logged } from "./component.logged.js";
import { page } from "./component.page.js";
import { run } from "./component.run.js";
import { runState } from "./component.run-state.js";
import { systemOpened } from "./component.system-opened.js";
import { tab } from "./component.tab.js";
import { tabPicked } from "./component.tab-picked.js";
import { typeProblems } from "./component.type-problems.js";
import { Logged } from "./logged/logged.js";

/** Gives each chapter with examples what its builds leave: nothing checked, compiled or run yet. */
export const addBuilds: System = System.create({
    kernel: false,
    components: { with: [Chapter.chapter, revision], not: [run] },
}, (row, { commands }) => {
    commands.add(row.entity, Build.components, { [typeProblems]: [], [buildProblems]: [], [run]: 0, [page]: null, [runState]: "waiting", [logged]: Logged.nothing, [tab]: "console", [tabPicked]: false, [consoleSeen]: 0, [described]: { systems: [], stale: false }, [systemOpened]: null });
});
