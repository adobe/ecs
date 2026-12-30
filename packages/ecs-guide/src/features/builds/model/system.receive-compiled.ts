// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import type { FileSystems } from "../../compiler/model/index.js";
import { revision } from "../../examples/model/index.js";
import { buildProblems } from "./component.build-problems.js";
import { consoleSeen } from "./component.console-seen.js";
import { described } from "./component.described.js";
import { logged } from "./component.logged.js";
import { page } from "./component.page.js";
import { run } from "./component.run.js";
import { runState } from "./component.run-state.js";
import type { Result } from "./internal/result/result.js";
import { Logged } from "./logged/logged.js";

/**
 * Takes the build's diagnostics of the chapter's latest revision, the run it compiled to and what its systems compile
 * to: no run when it failed, or when the compiler itself did, which `failed` says, and then the systems of the last
 * build that compiled, marked stale.
 */
export const receiveCompiled: System<CompiledResult> = System.create({
    target: "chapter",
    components: { with: [revision, buildProblems, run, page, runState, logged, consoleSeen, described] },
}, (row, _context, input: CompiledResult) => {
    if (input.revision !== row[revision]) return;
    const last = row[described];
    row[described] = input.compiled ? { systems: input.systems, stale: false } : last.systems.length === 0 || last.stale ? last : { systems: last.systems, stale: true };
    row[buildProblems] = input.diagnostics;
    row[run] = input.run;
    row[page] = input.page;
    row[runState] = input.failed ? "unavailable" : !input.compiled ? "rejected" : input.page === null ? "compiled" : "running";
    row[logged] = Logged.nothing;
    row[consoleSeen] = 0;
});

type CompiledResult = Result & { readonly run: number; readonly page: string | null; readonly systems: readonly FileSystems[]; readonly compiled: boolean; readonly failed: boolean };
