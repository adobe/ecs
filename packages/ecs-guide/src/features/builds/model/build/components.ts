// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import { buildProblems } from "../component.build-problems.js";
import { consoleSeen } from "../component.console-seen.js";
import { described } from "../component.described.js";
import { logged } from "../component.logged.js";
import { page } from "../component.page.js";
import { run } from "../component.run.js";
import { runState } from "../component.run-state.js";
import { systemOpened } from "../component.system-opened.js";
import { tab } from "../component.tab.js";
import { tabPicked } from "../component.tab-picked.js";
import { typeProblems } from "../component.type-problems.js";

/** What a chapter with examples is given for its builds. */
export const components = [typeProblems, buildProblems, run, page, runState, logged, tab, tabPicked, consoleSeen, described, systemOpened] as const satisfies Archetype;
