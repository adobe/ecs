// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import type { RunMessage } from "../../../runs/model/index.js";
import { consoleSeen } from "../component.console-seen.js";
import { logged } from "../component.logged.js";
import { run } from "../component.run.js";
import { runState } from "../component.run-state.js";
import { tab } from "../component.tab.js";
import { tabPicked } from "../component.tab-picked.js";
import { Logged } from "../logged/logged.js";

/**
 * Takes what the frame of a chapter's latest run tells: what it logged, whether it rendered, which shows its Output
 * unless the reader picked a tab, and how it ended. An error nothing caught fails it, even while it goes on running,
 * as an animation does.
 */
export const receiveRun: System<{ readonly message: RunMessage }> = System.create({
    kernel: false,
    components: { with: [run, runState, logged, tab, tabPicked, consoleSeen] },
}, (row, _context, input: { readonly message: RunMessage }) => {
    const { message } = input;
    if (message.run !== row[run]) return;
    switch (message.kind) {
        case "logs":
            row[logged] = Logged.appended(row[logged], message.entries);
            // Lines logged while the Console shows are seen.
            if (row[tab] === "console") row[consoleSeen] = Logged.linesOf(row[logged]);
            if (message.entries.some(entry => entry.level === "uncaught")) row[runState] = "failed";
            break;
        case "rendered":
            if (!row[tabPicked]) row[tab] = "output";
            break;
        case "finished":
            if (row[runState] === "running") row[runState] = "finished";
            break;
        case "failed":
            row[runState] = "failed";
            break;
    }
});
