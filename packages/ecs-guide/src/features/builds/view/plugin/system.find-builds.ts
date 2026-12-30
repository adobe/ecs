// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { root } from "../../../../view/index.js";
import { compiledElement } from "./resource.compiled-element.js";
import { consoleElement } from "./resource.console-element.js";
import { outputElement } from "./resource.output-element.js";
import { problemsElement } from "./resource.problems-element.js";
import { statusElement } from "./resource.status-element.js";
import { tabsElement } from "./resource.tabs-element.js";

/** Finds the elements showing builds within the guide's root, as the root changes. */
export const findBuilds: System = System.create({
    resources: { changed: [root] },
}, ({ resources }) => {
    const page = resources[root];
    resources[compiledElement] = page?.querySelector("guide-compiled") ?? null;
    resources[consoleElement] = page?.querySelector("guide-console") ?? null;
    resources[outputElement] = page?.querySelector("guide-output") ?? null;
    resources[problemsElement] = page?.querySelector("guide-problems") ?? null;
    resources[statusElement] = page?.querySelector("guide-status") ?? null;
    resources[tabsElement] = page?.querySelector("guide-tabs") ?? null;
});
