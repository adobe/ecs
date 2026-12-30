// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { Chapter } from "../../chapters/model/index.js";
import { fileShown } from "./component.file-shown.js";
import { revealed } from "./component.revealed.js";
import { sources } from "./component.sources.js";

/** Shows lines of a chapter's file, by the chapter's address and the file's name: lines the prose links. */
export const reveal: System<{ readonly slug: string; readonly file: string; readonly from: number; readonly to: number }> = System.create({
    kernel: false,
    components: { with: [Chapter.slug, sources, fileShown, revealed] },
}, (row, _context, input: { readonly slug: string; readonly file: string; readonly from: number; readonly to: number }) => {
    if (row[Chapter.slug] !== input.slug) return;
    const file = row[sources].findIndex(item => item.name === input.file);
    if (file < 0) return;
    row[fileShown] = file;
    row[revealed] = { file, from: input.from, to: input.to, column: 1, serial: (row[revealed]?.serial ?? 0) + 1 };
});
