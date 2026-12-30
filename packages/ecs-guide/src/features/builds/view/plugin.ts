// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { runMessageOf } from "../../runs/model/index.js";
import { buildsElements } from "../elements/index.js";
import { Build, openSystem, receiveChecked, receiveCompiled, receiveRetrying, selectTab } from "../model/index.js";
import { all, define, on, root } from "../../../view/index.js";
import { findBuilds } from "./plugin/system.find-builds.js";
import { requestBuilds } from "./plugin/system.request-builds.js";
import { bindProblems } from "./plugin/system.bind-problems.js";
import { bindStatus } from "./plugin/system.bind-status.js";
import { bindConsole } from "./plugin/system.bind-console.js";
import { bindTabs } from "./plugin/system.bind-tabs.js";
import { bindOutput } from "./plugin/system.bind-output.js";
import { bindCompiled } from "./plugin/system.bind-compiled.js";
import { bindSystemMarks } from "./plugin/system.bind-system-marks.js";
import { bindQuickInfo } from "./plugin/system.bind-quick-info.js";

/** Each chapter's files checked, compiled and run as they change, and their problems and what they logged shown. */
export const plugin: Plugin<typeof root> = {
    systems: [findBuilds, requestBuilds, bindProblems, bindStatus, bindConsole, bindTabs, bindOutput, bindCompiled, bindSystemMarks, bindQuickInfo],
    connect: (world, { [root]: page }) => {
        define(buildsElements);
        return all(
            on(page, "guide-checked", event => void world.run(receiveChecked, event.detail)),
            on(page, "guide-retrying", event => void world.run(receiveRetrying, { chapter: event.detail.chapter, revision: event.detail.revision })),
            on(page, "guide-compiled", event => void world.run(receiveCompiled, event.detail)),
            on(page, "guide-select-tab", event => void world.run(selectTab, { tab: event.detail.tab })),
            on(page, "guide-open-system", event => void world.run(openSystem, { file: event.detail.file, start: event.detail.start })),
            on(page, "guide-run", event => {
                const message = runMessageOf(event.detail.message);
                if (message !== null) void world.run(Build.receiveRun, { message });
            }),
        );
    },
};
