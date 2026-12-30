// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../chapters/model/index.js";
import { consoleSeen } from "./component.console-seen.js";
import { logged } from "./component.logged.js";
import { page } from "./component.page.js";
import { run } from "./component.run.js";
import { Logged } from "./logged/logged.js";

/**
 * A chapter no longer shown forgets its last run, so showing it again frames nothing until its new revision compiles,
 * and its program's effects happen once per revision.
 */
export const forgetHiddenRun: System = System.create({
    kernel: false,
    components: { with: [run, page, logged, consoleSeen], not: [shown] },
}, row => {
    if (row[page] === null && row[run] === 0) return;
    row[run] = 0;
    row[page] = null;
    row[logged] = Logged.nothing;
    row[consoleSeen] = 0;
});
