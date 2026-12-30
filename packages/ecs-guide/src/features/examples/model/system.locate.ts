// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../chapters/model/index.js";
import { fileShown } from "./component.file-shown.js";
import { revealed } from "./component.revealed.js";
import { sources } from "./component.sources.js";

/** Shows a place in the shown chapter's file, by its name: a problem's. */
export const locate: System<{ readonly file: string; readonly line: number; readonly column: number }> = System.create({
    kernel: false,
    components: { with: [shown, sources, fileShown, revealed] },
}, (row, _context, input: { readonly file: string; readonly line: number; readonly column: number }) => {
    const file = row[sources].findIndex(item => item.name === input.file);
    if (file < 0) return;
    row[fileShown] = file;
    row[revealed] = { file, from: input.line, to: input.line, column: input.column, serial: (row[revealed]?.serial ?? 0) + 1 };
});
