// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../chapters/model/index.js";
import { systemOpened } from "./component.system-opened.js";
import { tab } from "./component.tab.js";
import { tabPicked } from "./component.tab-picked.js";

/** Opens a system of the shown chapter in the Compiled tab, from its mark in the editor. */
export const openSystem: System<{ readonly file: string; readonly start: number }> = System.create({
    kernel: false,
    components: { with: [shown, tab, tabPicked, systemOpened] },
}, (row, _context, input: { readonly file: string; readonly start: number }) => {
    row[tab] = "compiled";
    row[tabPicked] = true;
    row[systemOpened] = { file: input.file, start: input.start, serial: (row[systemOpened]?.serial ?? 0) + 1 };
});
