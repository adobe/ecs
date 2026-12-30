// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { root } from "../../../../view/index.js";
import { nav } from "./resource.nav.js";
import { proseElement } from "./resource.prose-element.js";

/** Finds the navigation and the prose within the guide's root, as the root changes. */
export const findChapters: System = System.create({
    resources: { changed: [root] },
}, ({ resources }) => {
    const page = resources[root];
    resources[nav] = page?.querySelector("guide-nav") ?? null;
    resources[proseElement] = page?.querySelector("guide-prose") ?? null;
});
