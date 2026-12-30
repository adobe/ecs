// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { Chapter, shown } from "../../../chapters/model/index.js";
import { note } from "./resource.note.js";

/** Shows the note in the chapter on GPU kernels only. */
export const bindNote: System = System.create({
    readonly: true,
    components: { with: [shown, Chapter.slug], changed: [shown] },
    resources: { is: [note] },
}, (row, { resources }) => {
    resources[note].hidden = row[Chapter.slug] !== gpuChapter;
});

/** The chapter on GPU kernels, which says whether this browser has WebGPU. */
const gpuChapter = "gpu-kernels-and-render-systems";
