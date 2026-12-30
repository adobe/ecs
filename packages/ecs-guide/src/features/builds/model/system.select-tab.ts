// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../chapters/model/index.js";
import { consoleSeen } from "./component.console-seen.js";
import { logged } from "./component.logged.js";
import { tab } from "./component.tab.js";
import { tabPicked } from "./component.tab-picked.js";
import type { Tab } from "./internal/type.tab.js";
import { Logged } from "./logged/logged.js";

/** Shows the tab of the shown chapter's run window the reader picked; the Console shown, its lines are seen. */
export const selectTab: System<{ readonly tab: Tab }> = System.create({
    kernel: false,
    components: { with: [shown, tab, tabPicked, logged, consoleSeen] },
}, (row, _context, input: { readonly tab: Tab }) => {
    row[tab] = input.tab;
    row[tabPicked] = true;
    if (input.tab === "console") row[consoleSeen] = Logged.linesOf(row[logged]);
});
