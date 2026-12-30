// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { root } from "../../../../view/index.js";
import { dark, proseWidth, stacked } from "../../model/index.js";
import { columnsElement } from "./resource.columns-element.js";
import { note } from "./resource.note.js";
import { theme } from "./resource.theme.js";
import { proseWidthKey } from "./constant.prose-width-key.js";
import { stackedBelow } from "./constant.stacked-below.js";

/**
 * Finds the theme, the note and the splitter within the guide's root, as the root changes, and how the page starts:
 * dark or light, stacked or not, and the prose's width the reader last made it.
 */
export const findAppearance: System = System.create({
    resources: { changed: [root] },
}, ({ resources }) => {
    const page = resources[root];
    resources[theme] = page?.closest<HTMLElement>("sp-theme") ?? null;
    resources[note] = page?.querySelector("guide-note") ?? null;
    resources[columnsElement] = page?.querySelector<HTMLElement>("sp-split-view.columns") ?? null;
    resources[dark] = matchMedia("(prefers-color-scheme: dark)").matches;
    resources[stacked] = matchMedia(`(max-width: ${stackedBelow}px)`).matches;
    resources[proseWidth] = keptWidth();
});

/** The prose's width the reader last made it, if the browser kept it. */
const keptWidth = (): number => {
    try {
        const kept = Number(localStorage.getItem(proseWidthKey) ?? "");
        return Number.isFinite(kept) && kept > 0 ? kept : 0;
    } catch {
        return 0;
    }
};
