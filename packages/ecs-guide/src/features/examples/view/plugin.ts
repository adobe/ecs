// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { linesOf } from "../../content/model/index.js";
import { examplesElements } from "../elements/index.js";
import { editSource, locate, resetExamples, reveal, showFile } from "../model/index.js";
import { all, define, on, root } from "../../../view/index.js";
import { findExamples } from "./plugin/system.find-examples.js";
import { bindEditor } from "./plugin/system.bind-editor.js";
import { bindRevealed } from "./plugin/system.bind-revealed.js";
import { bindReset } from "./plugin/system.bind-reset.js";

/** Each chapter's files, edited in place, reset to the guide's, and their lines shown from the prose. */
export const plugin: Plugin<typeof root> = {
    systems: [findExamples, bindEditor, bindRevealed, bindReset],
    connect: (world, { [root]: page }) => {
        define(examplesElements);
        const revealLines = (): void => {
            const found = linesOf(location.hash);
            if (found !== null) void world.run(reveal, { slug: found.slug, file: found.lines.file, from: found.lines.from, to: found.lines.to });
        };
        // A link to the lines the address already names changes nothing, so no hashchange shows them again.
        const followAgain = (event: MouseEvent): void => {
            const link = event.composedPath().find(item => item instanceof HTMLAnchorElement);
            if (link instanceof HTMLAnchorElement && link.hash === location.hash) revealLines();
        };
        addEventListener("hashchange", revealLines);
        revealLines();
        return all(
            () => removeEventListener("hashchange", revealLines),
            on(page, "click", followAgain),
            on(page, "guide-edit", event => void world.run(editSource, { name: event.detail.name, code: event.detail.code })),
            on(page, "guide-reset", () => void world.run(resetExamples)),
            on(page, "guide-select-file", event => void world.run(showFile, { file: event.detail.file })),
            on(page, "guide-locate", event => void world.run(locate, { file: event.detail.file, line: event.detail.line, column: event.detail.column })),
        );
    },
};
