// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import type { Source } from "../../../model/index.js";
import { Chapter } from "../../chapters/model/index.js";
import { Example } from "./example/example.js";
import { fileShown } from "./component.file-shown.js";
import { originals } from "./component.originals.js";
import { revealed } from "./component.revealed.js";
import { revision } from "./component.revision.js";
import { sources } from "./component.sources.js";

/** Gives each chapter its example files, by its address. */
export const addExamples: System<{ readonly examples: readonly { readonly slug: string; readonly files: readonly Source[] }[] }> = System.create({
    kernel: false,
    components: { with: [Chapter.chapter, Chapter.slug] },
}, (row, { commands }, input: { readonly examples: readonly { readonly slug: string; readonly files: readonly Source[] }[] }) => {
    const files = input.examples.find(item => item.slug === row[Chapter.slug])?.files ?? [];
    commands.add(row.entity, Example.components, { [originals]: files, [sources]: files, [fileShown]: 0, [revealed]: null, [revision]: 0 });
});
