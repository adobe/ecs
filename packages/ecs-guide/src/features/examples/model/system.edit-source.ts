// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shown } from "../../chapters/model/index.js";
import { revision } from "./component.revision.js";
import { sources } from "./component.sources.js";

/** Edits a file of the shown chapter. */
export const editSource: System<{ readonly name: string; readonly code: string }> = System.create({
    kernel: false,
    components: { with: [shown, sources, revision] },
}, (row, _context, input: { readonly name: string; readonly code: string }) => {
    const current = row[sources];
    const index = current.findIndex(file => file.name === input.name);
    if (index < 0 || current[index]?.code === input.code) return;
    row[sources] = current.map((file, at) => at === index ? { name: file.name, code: input.code } : file);
    row[revision] += 1;
});
