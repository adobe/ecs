// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../chapters/model/index.js";
import { fileShown } from "./component.file-shown.js";
import { sources } from "./component.sources.js";

/** Shows another of the shown chapter's files. */
export const showFile: System<{ readonly file: number }> = System.create({
    kernel: false,
    components: { with: [shown, sources, fileShown] },
}, (row, _context, input: { readonly file: number }) => {
    if (input.file >= 0 && input.file < row[sources].length) row[fileShown] = input.file;
});
