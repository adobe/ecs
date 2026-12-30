// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { chaptersElements } from "../elements/index.js";
import { showChapter } from "../model/index.js";
import { define, root } from "../../../view/index.js";
import { findChapters } from "./plugin/system.find-chapters.js";
import { bindChapters } from "./plugin/system.bind-chapters.js";
import { bindShown } from "./plugin/system.bind-shown.js";

/** The chapter an address names: its first part, as `#resources` or its lines' `#resources/…`. */
const slugOfHash = (hash: string): string => hash.slice(1).split("/")[0] ?? "";

/** The guide's sections, listed in the navigation, one shown with its prose at a time, as the page's address names it. */
export const plugin: Plugin<typeof root> = {
    systems: [findChapters, bindChapters, bindShown],
    connect: world => {
        define(chaptersElements);
        const show = (): void => void world.run(showChapter, { slug: slugOfHash(location.hash) });
        addEventListener("hashchange", show);
        show();
        return () => removeEventListener("hashchange", show);
    },
};
